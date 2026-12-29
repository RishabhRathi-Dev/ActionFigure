"""Import a Studio take as a separate armature and Action."""

bl_info = {
    "name": "ActionFigure Studio",
    "author": "ActionFigure",
    "version": (0, 11, 0),
    "blender": (4, 5, 0),
    "location": "3D View > Sidebar > ActionFigure and File > Import",
    "description": "Design a rig, author muscles and bake ActionFigure trials to armatures or GLB clips",
    "category": "Import-Export",
}

from math import pi
from pathlib import Path
from struct import pack, unpack

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, FloatVectorProperty, StringProperty
from bpy_extras.io_utils import ImportHelper
from mathutils import Matrix, Quaternion, Vector

from . import help as help_panel
from . import muscles, worker
from .contact import clear_video_contacts
from .reader import read_clip


def _poses(clip, *, rest_only=False):
    """Convert node origins to incoming bones. Root and prop use their own origins."""
    basis = Matrix.Rotation(pi / 2, 4, "X")  # glTF (x,y,z) to Blender (x,-z,y)
    lengths = []
    poses = []
    for key in range(1 if rest_only else len(clip.times)):
        worlds = []
        bones = []
        for i, track in enumerate(clip.tracks):
            x, y, z, w = track.rotations[key]
            local = Quaternion((w, x, y, z)).normalized().to_matrix().to_4x4()
            local.translation = track.translations[key]
            parent = basis if i == 0 else worlds[track.parent]
            world = parent @ local
            worlds.append(world)
            bone = world.copy()
            if i == 0 or track.prop_length is not None:
                length = track.prop_length or 0.12
            else:
                displacement = world.translation - parent.translation
                length = displacement.length
                direction = world.to_3x3().col[1]
                if length < 0.0001 or (displacement - direction * length).length > 1e-4:
                    raise ValueError(f"Invalid bone direction at {track.name}")
                bone.translation = parent.translation
            if key == 0:
                lengths.append(length)
            elif abs(length - lengths[i]) > 1e-4:
                raise ValueError(f"Changing bone length at {track.name}")
            bones.append(bone)
        poses.append(bones)
    return lengths, poses


def _build_rest(armature, tracks, lengths, rest):
    if "FINISHED" not in bpy.ops.object.mode_set(mode="EDIT"):
        raise RuntimeError("Cannot enter armature Edit Mode")
    try:
        bones = []
        for i, track in enumerate(tracks):
            bone = armature.edit_bones.new(track.name)
            if bone.name != track.name:
                raise ValueError("Blender could not preserve a bone name")
            if i:
                bone.parent = bones[track.parent]
            bone.head = rest[i].translation
            axes = rest[i].to_3x3()
            bone.tail = bone.head + axes.col[1] * lengths[i]
            bone.align_roll(axes.col[2])
            bones.append(bone)
    finally:
        bpy.ops.object.mode_set(mode="OBJECT")


def _deltas(poses, index, parent, inverse_rest):
    for pose in poses:
        # Remove the parent pose, then undo the bone's rest transform.
        local = pose[parent].inverted() @ pose[index] if index else pose[index]
        delta = inverse_rest @ local
        yield delta.to_quaternion(), delta.translation


def _quaternion(x, y, z, w):
    return Quaternion((w, x, y, z)).normalized()


def _capture_deltas(tracks, index, length, inverse_rest):
    """Stream one bone at a time without building a frames × bones matrix grid."""
    track = tracks[index]
    parent = track.parent
    if not index:
        inverse_rest = inverse_rest @ Matrix.Rotation(pi / 2, 4, "X")
    undo_rotation = inverse_rest.to_quaternion()
    for key, (position, rotation) in enumerate(zip(track.translations, track.rotations)):
        q = _quaternion(*rotation)
        v = Vector(position)
        if index and track.prop_length is None:
            size = v.length
            if size < 0.0001 or abs(size - length) > 1e-4:
                raise ValueError(f"Changing bone length at {track.name}")
            if (v - q @ Vector((0, size, 0))).length > 1e-4:
                raise ValueError(f"Invalid bone direction at {track.name}")
        if index:
            # GLB nodes sit at the incoming bone tip. The Blender bone
            # starts at its parent's tip, expressed in the parent's axes.
            # Children of the synthetic root start at the root origin.
            v.zero()
            if parent:
                p = tracks[parent]
                v = _quaternion(*p.rotations[key]).conjugated() @ Vector(p.translations[key])
        yield undo_rotation @ q, inverse_rest @ v


def _animate(rig, action, tracks, frames, poses, capture_lengths=None, video_pads=()):
    slot = action.slots.new(id_type="OBJECT", name=rig.name)
    layer = action.layers.new("ActionFigure")
    bag = layer.strips.new(type="KEYFRAME").channelbags.new(slot)
    rests = [rig.data.bones[track.name].matrix_local.copy() for track in tracks]
    curves = [[] for _ in tracks]
    for i, track in enumerate(tracks):
        bone = rig.pose.bones[track.name]
        bone.rotation_mode = "QUATERNION"
        p = track.parent
        inverse_rest = rests[i].inverted()
        if i:
            inverse_rest = inverse_rest @ rests[p]
        rotations, positions = [], []
        values = (_capture_deltas(tracks, i, capture_lengths[i], inverse_rest)
                  if capture_lengths else _deltas(poses, i, p, inverse_rest))
        for rotation, position in values:
            if rotations and rotation.dot(rotations[-1]) < 0:
                rotation.negate()
            rotations.append(rotation)
            positions.append(position)
        for prop, values in (("location", positions), ("rotation_quaternion", rotations)):
            # Rigid children stay at their rest attachment. Avoid millions
            # of zero location keys when only float32 roundoff remains.
            if capture_lengths and i and prop == "location" and all(v.length_squared < 1e-12 for v in values):
                continue
            for component in range(len(values[0])):
                curve = bag.fcurves.new(bone.path_from_id(prop), index=component)
                points = curve.keyframe_points
                points.add(len(frames))
                for point, time, value in zip(points, frames, values):
                    point.co = (time, value[component])
                    point.interpolation = "LINEAR"
                curve.update()
                if len(curve.keyframe_points) != len(frames):
                    raise ValueError("Frame rate too low to retain all keys")
                if video_pads and prop == "rotation_quaternion":
                    curves[i].append(curve)
    if video_pads:
        clear_video_contacts(tracks, capture_lengths, video_pads, curves)
    animation = rig.animation_data_create()
    animation.action = action
    animation.action_slot = slot


def _bake(context, title, tracks, times, lengths, poses, *, capture=False, video_pads=()):
    if context.mode != "OBJECT":
        raise ValueError("Switch to Object Mode before importing")
    scene = context.scene
    fps = scene.render.fps / scene.render.fps_base
    frames = [scene.frame_current + t * fps for t in times]
    # Blender stores frame coordinates as floats. Avoid merging adjacent samples
    # when importing a short, densely keyed clip far from the timeline origin.
    rounded = [unpack("f", pack("f", frame))[0] for frame in frames]
    if capture and frames[-1] > 1048574:
        limit = (1048574 - scene.frame_current) / times[-1]
        raise ValueError(f"Capture exceeds Blender's frame range. Start earlier or use at most {int(limit)} fps")
    if frames[-1] > 1048574 or any(b - a < 0.001 for a, b in zip(rounded, rounded[1:])):
        raise ValueError("Keys exceed the supported frame range or precision")

    name = "AF " + title[:40]
    selected = tuple(context.selected_objects)
    active = context.view_layer.objects.active
    data = bpy.data.armatures.new(name)
    rig = action = None
    try:
        rig = bpy.data.objects.new(name, data)
        scene.collection.objects.link(rig)
        for obj in selected:
            obj.select_set(False)
        rig.select_set(True)
        context.view_layer.objects.active = rig
        _build_rest(data, tracks, lengths, poses[0])
        action = bpy.data.actions.new(name)
        _animate(rig, action, tracks, frames, poses, lengths if capture else None, video_pads)
        rig.show_in_front = True
        context.view_layer.update()
        return rig
    except Exception:
        # Remove only data created by this import, then restore the original selection.
        if rig is not None:
            bpy.data.objects.remove(rig, do_unlink=True)
        if action is not None:
            bpy.data.actions.remove(action)
        bpy.data.armatures.remove(data)
        for obj in selected:
            obj.select_set(True)
        context.view_layer.objects.active = active
        raise


def import_take(context, path):
    clip = read_clip(path)
    return _bake(context, Path(path).stem, clip.tracks, clip.times,
                 *_poses(clip, rest_only=clip.capture), capture=clip.capture,
                 video_pads=clip.video_pads)


class IMPORT_OT_actionfigure_worker(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.actionfigure_worker"
    bl_label = "Run ActionFigure Worker"
    bl_description = "Run a trusted local ActionFigure executable and bake a new take"
    bl_options = {"UNDO"}
    filter_glob: StringProperty(default="actionfigure-worker;actionfigure-worker.exe", options={"HIDDEN"})
    relative_path: BoolProperty(default=False, options={"HIDDEN"})
    species: EnumProperty(name="Rig", items=[(s, s.title(), "") for s in worker.RIGS])
    acting: BoolProperty(name="Hold and act with prop")
    stride: FloatProperty(name="Stride", default=1, min=0.5, max=1.2)
    lift: FloatProperty(name="Foot lift", default=1, min=0.5, max=1.5)
    action: FloatProperty(name="Gesture strength", default=1, min=0, max=1)
    travel: BoolProperty(name="Forward travel")

    @classmethod
    def poll(cls, context):
        return context.mode == "OBJECT"

    def draw(self, context):
        self.layout.label(text="Select a trusted worker executable", icon="INFO")
        self.layout.prop(self, "species")
        self.layout.prop(self, "stride")
        self.layout.prop(self, "lift")
        self.layout.prop(self, "travel")
        self.layout.prop(self, "acting")
        if self.acting:
            self.layout.prop(self, "action")

    def execute(self, context):
        title = self.species.title() + (" action" if self.acting else " walk")
        try:
            # Blender stores float properties in single precision, including the 1.2 bound.
            result = worker.evaluate(self.filepath, self.species, self.acting, round(self.stride, 6),
                                     self.lift, self.action, self.travel)
            rig = _bake(context, title, *result)
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        start, end = rig.animation_data.action.frame_range
        self.report({"INFO"}, f"Imported {rig.name} on frames {start:g} to {end:g}")
        return {"FINISHED"}


def _physics_changed(operator, _context):
    if operator.movement != "walk" or not operator.muscle_only:
        operator.cycles = 1


class IMPORT_OT_actionfigure_physics(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.actionfigure_physics"
    bl_label = "Run ActionFigure Physics"
    bl_description = "Run a trusted local ActionFigure physics executable and bake the simulated motion"
    bl_options = {"UNDO"}
    filter_glob: StringProperty(default="actionfigure-physics;actionfigure-physics.exe", options={"HIDDEN"})
    relative_path: BoolProperty(default=False, options={"HIDDEN"})
    species: EnumProperty(name="Rig", items=[(s, s.title(), "") for s in worker.PHYSICS_RIGS])
    movement: EnumProperty(name="Motion", update=_physics_changed, items=[(m, m.title(), "") for m in worker.MOVEMENTS])
    acting: BoolProperty(name="Hold prop")
    stride: FloatProperty(name="Stride or distance", default=1, min=.5, max=1.2)
    lift: FloatProperty(name="Lift", default=1, min=.5, max=1.5)
    action: FloatProperty(name="Gesture strength", default=1, min=0, max=1)
    load: FloatProperty(name="Prop mass scale", default=1, min=.1, max=5)
    muscle_only: BoolProperty(name="Muscles only", default=False, update=_physics_changed)
    cycles: muscles.walk_cycles_property()
    capacity: FloatProperty(name="Tension scale", default=1, min=0, max=2)
    strength: FloatProperty(name="Drive strength", default=1, min=0, max=2)
    friction: FloatProperty(name="Floor friction", default=.8, min=0, max=2)
    assisted: BoolProperty(name="Stance guide", default=True,
                           description="Apply a stabilising torque during support")
    push: FloatVectorProperty(name="Push (N s)", size=3, min=-100, max=100,
                              description="World XYZ impulse applied to the chest at 25% of the clip")

    @classmethod
    def poll(cls, context):
        return context.mode == "OBJECT"

    def draw(self, context):
        self.layout.label(text="Select a trusted physics executable", icon="INFO")
        self.layout.prop(self, "species")
        self.layout.prop(self, "movement")
        if self.movement != "jump":
            self.layout.prop(self, "stride")
        self.layout.prop(self, "lift")
        self.layout.prop(self, "acting")
        if self.acting:
            self.layout.prop(self, "action")
            self.layout.prop(self, "load")
        self.layout.prop(self, "strength")
        self.layout.prop(self, "friction")
        self.layout.prop(self, "push")
        self.layout.prop(self, "muscle_only")
        self.layout.label(text="Edit routes in Sidebar > ActionFigure")
        if self.muscle_only:
            if self.movement == "walk":
                self.layout.prop(self, "cycles")
            self.layout.prop(self, "capacity")
        else:
            self.layout.prop(self, "assisted")
        if self.muscle_only or not self.assisted:
            self.layout.label(text="Unguided trials can lose balance", icon="INFO")

    def execute(self, context):
        title = f"{self.species.title()} {self.movement} physics"
        if self.cycles > 1:
            title = f"{self.species.title()} walk muscles {self.cycles} cycles"
        elif self.muscle_only:
            title += " muscles"
        elif not self.assisted:
            title += " free"
        if self.acting:
            title += " prop"
        try:
            # Round Blender's single-precision controls back to visible values.
            result = worker.simulate(
                self.filepath, self.species, self.movement, self.acting, round(self.stride, 6),
                round(self.lift, 6), round(self.action, 6), round(self.load, 6),
                round(self.strength, 6), round(self.friction, 6), self.assisted and not self.muscle_only,
                tuple(round(v, 6) for v in self.push), self.muscle_only,
                round(self.capacity, 6) if self.muscle_only else 1, cycles=self.cycles)
            rig = _bake(context, title, *result)
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        start, end = rig.animation_data.action.frame_range
        self.report({"INFO"}, f"Imported {rig.name} on frames {start:g} to {end:g}")
        return {"FINISHED"}


class IMPORT_OT_actionfigure(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.actionfigure"
    bl_label = "Import ActionFigure Studio"
    bl_options = {"REGISTER", "UNDO"}
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb", options={"HIDDEN"})

    def execute(self, context):
        try:
            rig = import_take(context, self.filepath)
        except (ValueError, RuntimeError, OSError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        start, end = rig.animation_data.action.frame_range
        self.report({"INFO"}, f"Imported {rig.name} on frames {start:g} to {end:g}")
        return {"FINISHED"}


def _import_menu(self, context):
    self.layout.operator(IMPORT_OT_actionfigure.bl_idname, text="ActionFigure Studio (.glb)")
    self.layout.operator(IMPORT_OT_actionfigure_worker.bl_idname, text="ActionFigure Worker Take")
    self.layout.operator(IMPORT_OT_actionfigure_physics.bl_idname, text="ActionFigure Physics Trial")


def register():
    help_panel.register()
    muscles.register()
    bpy.utils.register_class(IMPORT_OT_actionfigure)
    bpy.utils.register_class(IMPORT_OT_actionfigure_worker)
    bpy.utils.register_class(IMPORT_OT_actionfigure_physics)
    bpy.types.TOPBAR_MT_file_import.append(_import_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_import_menu)
    bpy.utils.unregister_class(IMPORT_OT_actionfigure_physics)
    bpy.utils.unregister_class(IMPORT_OT_actionfigure_worker)
    bpy.utils.unregister_class(IMPORT_OT_actionfigure)
    muscles.unregister()
    help_panel.unregister()
