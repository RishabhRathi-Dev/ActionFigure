"""Import a Studio take as a separate armature and Action."""

bl_info = {
    "name": "ActionFigure Studio",
    "author": "ActionFigure",
    "version": (0, 1, 0),
    "blender": (4, 5, 0),
    "location": "File > Import > ActionFigure Studio (.glb)",
    "description": "Bake a standalone ActionFigure clip onto a new editable armature",
    "category": "Import-Export",
}

from math import pi
from pathlib import Path
from struct import pack, unpack

import bpy
from bpy.props import StringProperty
from bpy_extras.io_utils import ImportHelper
from mathutils import Matrix, Quaternion

from .reader import read_clip


def _poses(clip):
    """Convert node origins to incoming bones. Root and prop use their own origins."""
    basis = Matrix.Rotation(pi / 2, 4, "X")  # glTF (x,y,z) to Blender (x,-z,y)
    lengths = []
    poses = []
    for key in range(len(clip.times)):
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


def _animate(rig, action, tracks, frames, poses):
    slot = action.slots.new(id_type="OBJECT", name=rig.name)
    layer = action.layers.new("ActionFigure")
    bag = layer.strips.new(type="KEYFRAME").channelbags.new(slot)
    rests = [rig.data.bones[track.name].matrix_local.copy() for track in tracks]
    for i, track in enumerate(tracks):
        bone = rig.pose.bones[track.name]
        bone.rotation_mode = "QUATERNION"
        p = track.parent
        inverse_rest = rests[i].inverted()
        if i:
            inverse_rest = inverse_rest @ rests[p]
        rotations, positions = [], []
        for pose in poses:
            # Remove the parent pose, then undo the bone's rest transform.
            local = pose[p].inverted() @ pose[i] if i else pose[i]
            delta = inverse_rest @ local
            rotation = delta.to_quaternion()
            if rotations and rotation.dot(rotations[-1]) < 0:
                rotation.negate()
            rotations.append(rotation)
            positions.append(delta.translation)
        for prop, values in (("location", positions), ("rotation_quaternion", rotations)):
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
    animation = rig.animation_data_create()
    animation.action = action
    animation.action_slot = slot


def import_take(context, path):
    if context.mode != "OBJECT":
        raise ValueError("Switch to Object Mode before importing")
    clip = read_clip(path)
    lengths, poses = _poses(clip)
    scene = context.scene
    fps = scene.render.fps / scene.render.fps_base
    frames = [scene.frame_current + t * fps for t in clip.times]
    # Blender stores frame coordinates as floats. Avoid merging adjacent samples
    # when importing a short, densely keyed clip far from the timeline origin.
    rounded = [unpack("f", pack("f", frame))[0] for frame in frames]
    if frames[-1] > 1048574 or any(b - a < 0.001 for a, b in zip(rounded, rounded[1:])):
        raise ValueError("Keys exceed the supported frame range or precision")

    name = "AF " + Path(path).stem[:40]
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
        _build_rest(data, clip.tracks, lengths, poses[0])
        action = bpy.data.actions.new(name)
        _animate(rig, action, clip.tracks, frames, poses)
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


def register():
    bpy.utils.register_class(IMPORT_OT_actionfigure)
    bpy.types.TOPBAR_MT_file_import.append(_import_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_import_menu)
    bpy.utils.unregister_class(IMPORT_OT_actionfigure)
