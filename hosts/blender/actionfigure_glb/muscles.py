"""Scene-local muscle authoring and native ActionFigure physics baking."""

import json
from math import dist
from pathlib import Path
from struct import pack, unpack
from tempfile import NamedTemporaryFile

import bpy
from bpy.props import (BoolProperty, CollectionProperty, EnumProperty, FloatProperty,
                       FloatVectorProperty, IntProperty, PointerProperty, StringProperty)
from bpy_extras.io_utils import ExportHelper, ImportHelper

from . import worker


SPECIES = tuple(worker.PHYSICS_RIGS)
SITES = ("origin", "guide", "insertion")
LIMITS = {
    "capacity": ("Force (N)", 0, 100000),
    "excitation": ("Excitation", 0, 1),
    "onset": ("Onset", 0, 1),
    "release": ("Release", 0, 1),
    "activationTime": ("Response (s)", .001, 2),
    "restLength": ("Slack (m)", .00001, 100),
    "stiffness": ("Stiffness (N/m)", 0, 200000),
    "damping": ("Damping (N s/m)", 0, 5000),
}
TRIAL = {
    "stride": ("Stride or distance", .5, 1.2, 1),
    "lift": ("Lift", .5, 1.5, 1),
    "action": ("Gesture strength", 0, 1, 1),
    "load": ("Prop mass scale", .1, 5, 1),
    "strength": ("Drive strength", 0, 2, 1),
    "friction": ("Floor friction", 0, 2, .8),
    "kick": ("Side impulse (N s/kg)", -.3, .3, 0),
    "capacity": ("Tension scale", 0, 2, 1),
}
BASE = ("stride", "lift", "action")
DEFAULT_CONDITION = {"point": 0, "channel": -1, "scale": 1, "responseMs": 2}
MAX_ROUTES = 32
GENERIC_ARCHITECTURE = (.106, .1, 0, 300000)  # kg, m, degrees, Pa
_engine = ""
# One immutable worker reply at most. No scene, RNA or executable handles.
_monitor_cache = None


def _engine_path(_owner):
    return _engine


def _choose_engine(_owner, value):
    # Keep explicit user selection in this add-on session, outside scene files.
    global _engine, _monitor_cache
    _engine = bpy.path.abspath(value) if value else ""
    _monitor_cache = None


def _number(value, minimum, maximum, label, *, integral=False):
    if (type(value) not in (float, int) or not minimum <= value <= maximum or
            (integral and int(value) != value)):
        raise ValueError(f"Invalid {label}, expected {minimum} to {maximum}")
    return int(value) if integral else value


def _object(value):
    if not isinstance(value, dict):
        raise ValueError("Expected a profile object")
    return value


def _unique(entries):
    result = dict(entries)
    if len(result) != len(entries):
        raise ValueError("Duplicate JSON field")
    return result


def _fit(row, skeleton):
    """Reproduce the native piecewise-linear cable on the unloaded bind pose."""
    segments, sites = set(), []
    for key in SITES:
        a = _object(row.get(key))
        joint = _number(a.get("joint"), -1, len(skeleton) - 1, key, integral=True)
        fraction = _number(a.get("fraction"), 0, 1, f"{key} position")
        if joint == -1 and key == "guide":
            continue
        if joint <= 0:
            raise ValueError(f"Choose a segment for {key}")
        parent = skeleton[joint][1]
        if not 0 <= parent < joint:
            raise ValueError("Reload the rig presets")
        start, end = skeleton[parent][2], skeleton[joint][2]
        sites.append(tuple(u + (v - u) * fraction for u, v in zip(start, end)))
        segments.add(joint)
    lengths = [dist(a, b) for a, b in zip(sites, sites[1:])]
    if len(segments) < 2 or not all(.00001 <= n <= 100 for n in lengths) or sum(lengths) > 100:
        raise ValueError("Choose distinct attachment points spanning at least two segments")
    return sum(lengths)


def _validate(row, skeleton):
    name = _object(row).get("name")
    if (not isinstance(name, str) or not name.strip() or not name.isprintable() or
            len(name.encode("utf-16-le")) > 128):
        raise ValueError("Use a non-empty, printable route name up to 64 UTF-16 units")
    _fit(row, skeleton)
    row.setdefault("onset", 0)
    row.setdefault("release", 1)
    for key, (label, low, high) in LIMITS.items():
        _number(row.get(key), low, high, label)
    if row["onset"] >= row["release"]:
        raise ValueError("Onset must be before release")
    # A valid double interval can collapse in a pair of RNA float controls.
    start, end = unpack("ff", pack("ff", row["onset"], row["release"]))
    if start >= end:
        raise ValueError("Excitation interval is too short for Blender")


def _controls(data, count):
    physics = _object(data.get("physics", {}))
    acting = data.get("acting", False)
    muscles = physics.get("muscleOnly", False)
    assisted = physics.get("assisted", True)
    if not all(type(x) is bool for x in (acting, muscles, assisted)) or (muscles and assisted):
        raise ValueError("Invalid prop or assistance settings")
    movement = _number(physics.get("movement", 0), 0, len(worker.MOVEMENTS) - 1, "motion", integral=True)
    cycles = _number(physics.get("cycles", 1), 1, worker.MAX_WALK_CYCLES, "walk cycles", integral=True)
    if cycles > 1 and (not muscles or worker.MOVEMENTS[movement] != "walk"):
        raise ValueError("Continuous walks require muscle-only drive")
    result = {"acting": acting, "movement": worker.MOVEMENTS[movement],
              "drive": "MUSCLES" if muscles else ("GUIDED" if assisted else "FREE"), "cycles": cycles}
    for key, (label, low, high, default) in TRIAL.items():
        source = data if key in BASE else physics
        result[key] = _number(source.get(key, default), low, high, label)
    if not muscles and ("condition" in physics or result["capacity"] != 1):
        raise ValueError("Drive conditions require Muscles only")
    c = _object(physics.get("condition", DEFAULT_CONDITION))
    point = _number(c.get("point"), 0, count - 1 + int(acting), "drive point", integral=True)
    channel = _number(c.get("channel"), -1, 5, "channel", integral=True)
    scale = _number(c.get("scale"), 0, 1, "channel scale")
    if point == 0 and (channel != -1 or scale != 1):
        raise ValueError("Choose a segment to weaken")
    return {**result, "point": point, "channel": str(channel), "scale": scale,
            "response": _number(c.get("responseMs"), 1, 50, "response time")}


def _document(payload):
    if len(payload) > worker.MAX_PROFILE:
        raise ValueError("Profile exceeds 1 MiB")
    return _object(json.loads(payload.decode("utf-8-sig"), object_pairs_hook=_unique))


def _decode(payload, species, skeleton, *, anatomy=False):
    data = _document(payload)
    data = _object(data.get("take", data))
    index = SPECIES.index(species)
    _number(data.get("version"), 1, 1, "version")
    _number(data.get("species"), index, index, "rig")
    rows = data.get("muscles")
    if not isinstance(rows, list) or len(rows) > MAX_ROUTES:
        raise ValueError("Expected at most 32 muscle routes")
    for row in rows:
        _validate(row, skeleton)
    priors = {}
    if anatomy:
        inputs = data.get("architecture")
        if not isinstance(inputs, list) or not rows or len(inputs) != len(rows):
            raise ValueError("Expected one architecture per anatomical route")
        for row, source in zip(rows, inputs):
            a = _object(source)
            if row["name"] in priors:
                raise ValueError("Duplicate anatomical route name")
            priors[row["name"]] = worker.architecture(
                a.get("massKg"), a.get("fibreM"), a.get("pennationDeg"), a.get("stressPa"))
    return rows, _controls(data, len(skeleton)), priors


def _skeleton(state):
    if state.loaded != state.species or len(state.joints) != worker.PHYSICS_RIGS[state.species][0]:
        raise ValueError("Load presets for the selected rig first")
    return [(joint.name, joint.parent, tuple(joint.position)) for joint in state.joints]


def _assign(route, row, skeleton):
    route.name = row["name"]
    route.use_guide = row["guide"]["joint"] >= 0
    for key in SITES:
        anchor = row[key]
        point = int(anchor["joint"])
        setattr(route, key, "" if point < 0 else skeleton[point][0])
        setattr(route, key + "_fraction", anchor["fraction"])
    for key in LIMITS:
        setattr(route, key, row[key])


def _replace(state, rows, skeleton):
    state.routes.clear()
    for row in rows:
        _assign(state.routes.add(), row, skeleton)
    state.index = 0


def _row(route, skeleton):
    names = {joint[0]: i for i, joint in enumerate(skeleton)}
    result = {"name": route.name.strip()}
    for key in SITES:
        name = getattr(route, key)
        if key == "guide" and not route.use_guide:
            result[key] = {"joint": -1, "fraction": 1}
            continue
        if name not in names:
            raise ValueError(f"Choose a segment for {key}")
        result[key] = {"joint": names[name], "fraction": getattr(route, key + "_fraction")}
    # Blender RNA stores single precision. Restore the inclusive 10 µm limit.
    for key in LIMITS:
        result[key] = getattr(route, key)
    if result["restLength"] == unpack("f", pack("f", .00001))[0]:
        result["restLength"] = .00001
    return result


def _snapshot(state):
    skeleton = _skeleton(state)
    if len(state.routes) > MAX_ROUTES:
        raise ValueError("Too many muscle routes")
    rows = [_row(route, skeleton) for route in state.routes]
    for row in rows:
        _validate(row, skeleton)
    physics = {"movement": worker.MOVEMENTS.index(state.movement),
               "assisted": state.drive == "GUIDED", "muscleOnly": state.drive == "MUSCLES"}
    if state.cycles > 1:
        physics["cycles"] = state.cycles
    data = {"version": 1, "species": SPECIES.index(state.species), "acting": state.acting,
            "travel": True, "speed": 1, "keys": [], "muscles": rows, "physics": physics}
    for key in TRIAL:
        destination = data if key in BASE else physics
        destination[key] = round(getattr(state, key), 6)
    if state.drive == "MUSCLES":
        if state.point or state.response != 2:
            physics["condition"] = {"point": state.point, "channel": int(state.channel) if state.point else -1,
                                    "scale": state.scale if state.point else 1, "responseMs": state.response}
    else:
        physics["capacity"] = 1
    _controls(data, len(skeleton))
    return data


def _encode(data):
    return (json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")


def _save(path, payload, suffix=".af.json"):
    if not path.name.lower().endswith(suffix):
        raise ValueError(f"Choose a file ending in {suffix}")
    temporary = NamedTemporaryFile(dir=path.parent, delete=False)
    try:
        with temporary:
            temporary.write(payload)
        Path(temporary.name).replace(path)
    finally:
        Path(temporary.name).unlink(missing_ok=True)


class AF_Joint(bpy.types.PropertyGroup):
    parent: IntProperty()
    position: FloatVectorProperty(size=3)


class AF_Route(bpy.types.PropertyGroup):
    use_guide: BoolProperty(name="Via guide")
    for key in SITES:
        __annotations__[key] = StringProperty(name=key.title())
        __annotations__[key + "_fraction"] = FloatProperty(
            name="Position", description="0 at parent, 1 at child", default=1, min=0, max=1, precision=4)
    for key, (label, low, high) in LIMITS.items():
        __annotations__[key] = FloatProperty(name=label, min=low, max=high, default=low, precision=5)


def _prop_changed(state, _context):
    # The grip is the extra point after the skeleton. Removing a load
    # discards its local reduction and preserves the global response time.
    if not state.acting:
        state.monitor_grip = False
        if state.point and state.point == len(state.joints):
            state.point, state.channel, state.scale = 0, "-1", 1


def _scrub_changed(state, _context):
    last = state.cycles * worker.STEPS
    if state.monitor_step > last:
        state.monitor_step = last


def walk_cycles_property(**kwargs):
    return IntProperty(name="Walk cycles", default=1, min=1, max=worker.MAX_WALK_CYCLES,
                       description="Simulate consecutive cycles without resetting. Apply one push at 25% of the take",
                       **kwargs)


def _motion_changed(state, _context):
    if state.movement != "walk" or state.drive != "MUSCLES":
        state.cycles = 1


class AF_Editor(bpy.types.PropertyGroup):
    species: EnumProperty(name="Rig", items=[(s, s.title(), "") for s in SPECIES])
    loaded: StringProperty()
    joints: CollectionProperty(type=AF_Joint)
    routes: CollectionProperty(type=AF_Route)
    index: IntProperty(min=0)
    acting: BoolProperty(name="Hold and act with prop", update=_prop_changed)
    movement: EnumProperty(name="Motion", update=_motion_changed, items=[(m, m.title(), "") for m in worker.MOVEMENTS])
    drive: EnumProperty(name="Drive", update=_motion_changed, items=[("MUSCLES", "Muscles only", ""),
                       ("FREE", "Free motors", ""), ("GUIDED", "Guided motors", "")])
    cycles: walk_cycles_property(update=_scrub_changed)
    monitor_joint: StringProperty(name="Joint", default="Left ankle")
    monitor_grip: BoolProperty(name="Monitor grip")
    monitor_step: IntProperty(name="Step", min=1, max=worker.MAX_WALK_CYCLES * worker.STEPS,
                              default=1, update=_scrub_changed)
    point: IntProperty(name="Weaken segment", min=0, max=47, description="0 leaves every segment at full strength")
    channel: EnumProperty(name="Channel", items=[(str(i - 1), label, "") for i, label in
                          enumerate(("All", "+X", "-X", "+Y", "-Y", "+Z", "-Z"))])
    scale: FloatProperty(name="Remaining force", min=0, max=1, default=1)
    response: FloatProperty(name="Drive response (ms)", min=1, max=50, default=2)
    for key, (label, low, high, default) in TRIAL.items():
        __annotations__[key] = FloatProperty(name=label, min=low, max=high, default=default)


class _Edit:
    def execute(self, context):
        try:
            self.apply(context, context.scene.actionfigure)
        except (OSError, ValueError, RuntimeError, OverflowError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        return {"FINISHED"}


class AF_OT_presets(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.presets"
    bl_label = "Load Rig Presets"
    bl_description = "Replace routes with presets and reference joints from the selected local executable"
    bl_options = {"UNDO"}
    anatomy: BoolProperty(name="Anatomical calibration", default=False, options={"SKIP_SAVE"})

    def apply(self, context, state):
        document, bones, points = worker.presets(
            context.window_manager.af_engine, state.species, anatomy=self.anatomy)
        skeleton = [(b.name, b.parent, tuple(point)) for b, point in zip(bones, points)]
        rows, _, _ = _decode(document, state.species, skeleton, anatomy=self.anatomy)
        if not rows:
            raise ValueError("No presets for this rig")
        state.joints.clear()
        for name, parent, position in skeleton:
            joint = state.joints.add()
            joint.name, joint.parent, joint.position = name, parent, position
        _replace(state, rows, skeleton)
        state.loaded = state.species
        state.point = 0
        state.monitor_joint, state.monitor_grip, state.monitor_step = "Left ankle", False, 1


def _selected(state):
    if state.loaded != state.species or state.index >= len(state.routes):
        raise ValueError("Select a muscle route for this rig")
    return state.routes[state.index]


def _estimate_inputs(path, state):
    name = _selected(state).name
    document = worker.preset_document(path, state.species, anatomy=True)
    _, _, priors = _decode(document, state.species, _skeleton(state), anatomy=True)
    mass, fibre, angle, stress = priors.get(name, GENERIC_ARCHITECTURE)
    return mass, fibre * 1000, angle, stress / 1000


class AF_OT_estimate(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.estimate"
    bl_label = "Estimate Route Force"
    bl_description = "Use illustrative architecture to set the selected route's force capacity"
    bl_options = {"UNDO"}
    fields = ("mass_kg", "fibre_mm", "pennation_deg", "stress_kpa")
    mass_kg: FloatProperty(name="Muscle mass (kg)", min=0, max=10000, precision=6, options={"SKIP_SAVE"})
    fibre_mm: FloatProperty(name="Fibre length (mm)", min=.1, max=100000, default=100,
                            precision=4, options={"SKIP_SAVE"})
    pennation_deg: FloatProperty(name="Pennation (°)", min=0, max=89.99999, precision=4, options={"SKIP_SAVE"})
    stress_kpa: FloatProperty(name="Specific tension (kPa)", min=0, max=10000, default=300, options={"SKIP_SAVE"})

    def _defaults(self, context):
        if not all(self.properties.is_property_set(key) for key in self.fields):
            inputs = _estimate_inputs(context.window_manager.af_engine, context.scene.actionfigure)
            for key, value in zip(self.fields, inputs):
                if not self.properties.is_property_set(key):
                    setattr(self, key, value)

    def invoke(self, context, event):
        state = context.scene.actionfigure
        try:
            self._defaults(context)
            self._target = (state.species, state.index, _selected(state).name)
        except (OSError, ValueError, RuntimeError, OverflowError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        return context.window_manager.invoke_props_dialog(self, width=340, confirm_text="Apply Force")

    def draw(self, context):
        self.layout.label(text=self._target[2])
        self.layout.label(text="Illustrative estimates for animation", icon="INFO")
        for key in self.fields:
            self.layout.prop(self, key)
        self.layout.label(text="Only the resulting force is saved.")

    def apply(self, context, state):
        route = _selected(state)
        target = (state.species, state.index, route.name)
        if getattr(self, "_target", target) != target:
            raise ValueError("Selection changed. Reopen the force estimator.")
        self._defaults(context)
        result = _document(worker.estimate(context.window_manager.af_engine, self.mass_kg,
                                           self.fibre_mm / 1000, self.pennation_deg, self.stress_kpa * 1000))
        area = _number(result.get("areaM2"), 0, 100000, "cross-sectional area")
        force = _number(result.get("forceN"), 0, LIMITS["capacity"][2], "force")
        if area <= 0 or force <= 0:
            raise ValueError("Expected positive area and force")
        route.capacity = force
        self.report({"INFO"}, f"Estimated {force:.5g} N from {area * 10000:.5g} cm²")


class AF_OT_route(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.route"
    bl_label = "Edit Muscle Route"
    bl_options = {"UNDO"}
    operation: EnumProperty(items=[(key, key.title(), "") for key in ("ADD", "REMOVE", "CLEAR", "FIT")])

    def apply(self, context, state):
        skeleton = _skeleton(state)
        routes = state.routes
        if self.operation == "CLEAR":
            routes.clear()
            state.index = 0
            return
        active = routes[state.index] if state.index < len(routes) else None
        if self.operation == "ADD":
            if len(routes) >= MAX_ROUTES:
                raise ValueError("A profile supports 32 routes")
            if active:
                row = _row(active, skeleton)
            else:
                row = {"origin": {"joint": 4, "fraction": .35},
                       "insertion": {"joint": 5, "fraction": .6},
                       "guide": {"joint": -1, "fraction": 1}, "capacity": 10,
                       "onset": 0, "release": 1, "activationTime": .04}
                row["restLength"] = _fit(row, skeleton)
            row.update(name=f"Muscle {len(routes) + 1}", excitation=0, stiffness=0, damping=0)
            _assign(routes.add(), row, skeleton)
            state.index = len(routes) - 1
        elif not active:
            raise ValueError("Select a muscle route")
        elif self.operation == "REMOVE":
            routes.remove(state.index)
            state.index = max(0, min(state.index, len(routes) - 1))
        else:
            active.restLength = _fit(_row(active, skeleton), skeleton)


class AF_OT_open(_Edit, bpy.types.Operator, ImportHelper):
    bl_idname = "actionfigure.open_profile"
    bl_label = "Open Muscle Profile"
    bl_options = {"UNDO"}
    filter_glob: StringProperty(default="*.af.json", options={"HIDDEN"})

    def apply(self, context, state):
        skeleton = _skeleton(state)
        with Path(bpy.path.abspath(self.filepath)).open("rb") as source:
            rows, settings, _ = _decode(source.read(worker.MAX_PROFILE + 1), state.species, skeleton)
        _replace(state, rows, skeleton)
        for key, value in settings.items():
            setattr(state, key, value)
        self.report({"INFO"}, "Loaded routes and trial controls. Pose keys and speed stay in Studio.")


class AF_OT_save(_Edit, bpy.types.Operator, ExportHelper):
    bl_idname = "actionfigure.save_profile"
    bl_label = "Save Muscle Profile"
    filename_ext = ".af.json"
    filter_glob: StringProperty(default="*.af.json", options={"HIDDEN"})

    def apply(self, context, state):
        _save(Path(bpy.path.abspath(self.filepath)), _encode(_snapshot(state)))


def _trial(engine, data, trace_point=None):
    """Run exactly the same inputs for the armature and the drive monitor."""
    options = data["physics"]
    c = options.get("condition")
    return worker.simulate(
        engine, SPECIES[data["species"]], worker.MOVEMENTS[options["movement"]], data["acting"],
        data["stride"], data["lift"], data["action"], options["load"], options["strength"],
        options["friction"], options["assisted"], kick=options["kick"], muscle_only=options["muscleOnly"],
        capacity=options["capacity"], profile=_encode(data) if data["muscles"] else None,
        cycles=options.get("cycles", 1), trace_point=trace_point,
        condition=(c["point"], c["channel"], c["scale"], c["responseMs"]) if c else None)


def _monitor_point(state):
    if state.drive != "MUSCLES" or state.loaded != state.species:
        raise ValueError("Load a rig and choose Muscles only")
    if state.monitor_grip and state.acting:
        return len(state.joints)
    point = state.joints.find(state.monitor_joint)
    if point < 1:
        raise ValueError("Choose a non-root joint or a loaded grip")
    return point


def _trace_key(engine, state, data, point):
    return (engine, state.id_data.session_uid, point, _encode(data))


def _cached_trace(engine, state):
    if _monitor_cache is None:
        return None
    key, trace = _monitor_cache
    try:
        current = _trace_key(engine, state, _snapshot(state), _monitor_point(state))
    except (ValueError, OverflowError):
        # The user may be midway through editing a route.
        return None
    return trace if key == current else None


class AF_OT_refresh_drive(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.refresh_drive"
    bl_label = "Refresh Drive"
    bl_description = "Sample the selected drive channels using the current physics settings"

    def apply(self, context, state):
        global _monitor_cache
        _monitor_cache = None
        engine = context.window_manager.af_engine
        point = _monitor_point(state)
        data = _snapshot(state)
        trace = _trial(engine, data, trace_point=point)
        _monitor_cache = _trace_key(engine, state, data, point), trace
        state.monitor_step = min(state.monitor_step, len(trace.samples))


class AF_OT_export_drive(_Edit, bpy.types.Operator, ExportHelper):
    bl_idname = "actionfigure.export_drive"
    bl_label = "Export Drive CSV"
    filename_ext = ".csv"
    filter_glob: StringProperty(default="*.csv", options={"HIDDEN"})

    def apply(self, context, state):
        trace = _cached_trace(context.window_manager.af_engine, state)
        if trace is None:
            raise ValueError("Refresh the drive before exporting")
        _save(Path(bpy.path.abspath(self.filepath)), trace.csv, ".csv")


class AF_OT_bake(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.bake"
    bl_label = "Bake Muscle Trial"
    bl_description = "Run the selected local physics executable and bake a new armature and Action"
    bl_options = {"UNDO"}

    @classmethod
    def poll(cls, context):
        return context.mode == "OBJECT"

    def apply(self, context, state):
        from . import _bake
        result = _trial(context.window_manager.af_engine, _snapshot(state))
        title = f"{state.species.title()} {state.movement} {state.drive.lower()}"
        if state.cycles > 1:
            title += f" {state.cycles} cycles"
        rig = _bake(context, title + (" prop" if state.acting else ""), *result)
        start, end = rig.animation_data.action.frame_range
        self.report({"INFO"}, f"Imported {rig.name} on frames {start:g} to {end:g}")


class AF_PT_muscles(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "ActionFigure"
    bl_label = "Muscle Editor"

    def draw(self, context):
        layout, state = self.layout, context.scene.actionfigure
        layout.label(text="Trusted actionfigure-physics", icon="INFO")
        layout.prop(context.window_manager, "af_engine", text="")
        layout.prop(state, "species")
        layout.operator("actionfigure.presets", icon="FILE_REFRESH").anatomy = False
        layout.operator("actionfigure.presets", text="Load Anatomy", icon="ARMATURE_DATA").anatomy = True
        if state.loaded != state.species:
            return
        row = layout.row(align=True)
        row.operator("actionfigure.open_profile", text="Open", icon="FILE_FOLDER")
        row.operator("actionfigure.save_profile", text="Save As", icon="FILE_TICK")
        layout.template_list("UI_UL_list", "muscles", state, "routes", state, "index", rows=3)
        row = layout.row(align=True)
        for op in ("ADD", "REMOVE", "CLEAR"):
            row.operator("actionfigure.route", text=op.title()).operation = op
        if state.index >= len(state.routes):
            return
        route = state.routes[state.index]
        box = layout.box()
        box.prop(route, "name", text="")
        for key in SITES:
            if key == "guide":
                box.prop(route, "use_guide")
                if not route.use_guide:
                    continue
            box.prop_search(route, key, state, "joints")
            box.prop(route, key + "_fraction", slider=True)
        box.operator("actionfigure.route", text="Fit Slack to Rig").operation = "FIT"
        for key in LIMITS:
            box.prop(route, key, slider=key in ("excitation", "onset", "release"))
            if key == "capacity":
                box.operator("actionfigure.estimate")


class AF_PT_physics(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "ActionFigure"
    bl_label = "Physics Trial"

    @classmethod
    def poll(cls, context):
        state = context.scene.actionfigure
        return state.loaded == state.species

    def draw(self, context):
        layout, state = self.layout, context.scene.actionfigure
        layout.prop(state, "movement")
        if state.movement != "jump":
            layout.prop(state, "stride")
        layout.prop(state, "lift")
        layout.prop(state, "acting")
        if state.acting:
            layout.prop(state, "action")
            layout.prop(state, "load")
        layout.prop(state, "friction")
        layout.prop(state, "kick")
        layout.prop(state, "drive")
        layout.prop(state, "strength")
        if state.drive == "MUSCLES":
            if state.movement == "walk":
                layout.prop(state, "cycles")
            layout.prop(state, "capacity")
            layout.prop(state, "response")
            layout.prop(state, "point")
            if state.point:
                if state.point < len(state.joints):
                    layout.label(text=state.joints[state.point].name)
                elif state.acting and state.point == len(state.joints):
                    layout.label(text="Prop centre")
                else:
                    layout.label(text="Choose a valid segment", icon="ERROR")
                layout.prop(state, "channel")
                layout.prop(state, "scale", slider=True)
        layout.operator("actionfigure.bake", icon="ACTION")


class AF_PT_drive(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "ActionFigure"
    bl_label = "Drive Monitor"

    @classmethod
    def poll(cls, context):
        state = context.scene.actionfigure
        return state.loaded == state.species and state.drive == "MUSCLES"

    def draw(self, context):
        layout, state = self.layout, context.scene.actionfigure
        if state.acting:
            prop = worker.RIGS[state.species][0].title()
            layout.prop(state, "monitor_grip", text=f"Monitor {prop} grip")
        if not (state.acting and state.monitor_grip):
            layout.prop_search(state, "monitor_joint", state, "joints")
            if state.joints.find(state.monitor_joint) < 1:
                layout.label(text="Choose a non-root joint", icon="INFO")
                return
        layout.operator("actionfigure.refresh_drive", icon="FILE_REFRESH")
        trace = _cached_trace(context.window_manager.af_engine, state)
        if trace is None:
            layout.label(text="Refresh to sample this drive", icon="INFO")
            return
        count = len(trace.samples)
        layout.prop(state, "monitor_step", text=f"Step (1–{count})")
        sample = trace.samples[min(state.monitor_step, count) - 1]
        layout.label(text=f"Tick {sample.tick} · {sample.seconds:.5f} s")
        grid = layout.grid_flow(row_major=True, columns=3, align=True)
        for label in ("Axis", "Activation", "Mean N"):
            grid.label(text=label)
        for axis, (activation, tension) in zip(worker.TRACE_CHANNELS, sample.channels):
            grid.label(text=axis)
            grid.label(text=f"{activation:.2%}")
            grid.label(text=f"{tension:.5g}")
        layout.operator("actionfigure.export_drive", icon="EXPORT")


_CLASSES = (AF_Joint, AF_Route, AF_Editor, AF_OT_presets, AF_OT_estimate, AF_OT_route, AF_OT_open,
            AF_OT_save, AF_OT_refresh_drive, AF_OT_export_drive, AF_OT_bake, AF_PT_muscles,
            AF_PT_physics, AF_PT_drive)


def register():
    for cls in _CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.actionfigure = PointerProperty(type=AF_Editor)
    # Never read an executable path from the profile or from scene data.
    bpy.types.WindowManager.af_engine = StringProperty(
        name="Physics executable", subtype="FILE_PATH", options={"SKIP_SAVE"},
        get=_engine_path, set=_choose_engine)


def unregister():
    global _monitor_cache, _engine
    _monitor_cache = None
    _engine = ""
    del bpy.types.WindowManager.af_engine
    del bpy.types.Scene.actionfigure
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)
