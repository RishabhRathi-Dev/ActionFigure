"""Scene-local muscle authoring and native ActionFigure physics baking."""

import json
from math import dist, isclose
from pathlib import Path
from struct import pack, unpack
from sys import float_info
from tempfile import NamedTemporaryFile

import bpy
from bpy.props import (BoolProperty, CollectionProperty, EnumProperty, FloatProperty,
                       FloatVectorProperty, IntProperty, PointerProperty, StringProperty)
from bpy_extras.io_utils import ExportHelper, ImportHelper

from . import reader, worker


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
    "gravity": ("Gravity (m/s²)", 0, 30, 9.81),
    "capacity": ("Tension scale", 0, 2, 1),
}
BASE = ("stride", "lift", "action")
DEFAULT_CONDITION = {"point": 0, "channel": -1, "scale": 1, "responseMs": 2}
MAX_ROUTES = 32
MAX_KEYS = 256
AXES = ("x", "y", "z")
GENERIC_ARCHITECTURE = (.106, .1, 0, 300000)  # kg, m, degrees, Pa
_engine = ""
# One immutable reply per tool at most. No scene, RNA or executable handles.
_monitor_cache = None
_peak_cache = None


def _engine_path(_owner):
    return _engine


def _choose_engine(_owner, value):
    # Keep explicit user selection in this add-on session, outside scene files.
    global _engine, _monitor_cache, _peak_cache
    _engine = bpy.path.abspath(value) if value else ""
    _monitor_cache = None
    _peak_cache = None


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
    if (not isinstance(name, str) or not name.strip() or any(ord(c) < 32 or ord(c) == 127 for c in name) or
            len(name.encode("utf-16-le")) > 128):
        raise ValueError("Use a non-empty route name up to 64 UTF-16 units without control characters")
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


def _pose_keys(data, count):
    keys = data.get("keys", [])
    if not isinstance(keys, list) or len(keys) > MAX_KEYS:
        raise ValueError("Expected at most 256 pose keys")
    seen = set()
    for key in keys:
        joint = _number(_object(key).get("joint"), 0, count - 1, "key joint", integral=True)
        step = _number(key.get("step"), 0, worker.STEPS - 1, "key step", integral=True)
        if (joint, step) in seen:
            raise ValueError(f"Duplicate pose key on joint {joint} at step {step}")
        seen.add((joint, step))
        angles = key.get("degrees")
        if not isinstance(angles, list) or len(angles) != 3:
            raise ValueError("Expected three key angles in degrees")
        for angle in angles:
            _number(angle, -180, 180, "angle")
    return keys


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
    result["speed"] = _number(data.get("speed", 1), .25, 2, "speed")
    result["travel"] = data.get("travel", True)
    if type(result["travel"]) is not bool:
        raise ValueError("Invalid root motion flag")
    result["pose_keys"] = _pose_keys(data, count)
    if movement and (result["pose_keys"] or result["speed"] != 1 or result["gravity"] != 9.81):
        raise ValueError("Jumps and leaps require no pose keys, 1× speed and 9.81 m/s² gravity")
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
    try:
        return _object(json.loads(payload.decode("utf-8-sig"), object_pairs_hook=_unique))
    except RecursionError as exc:
        raise ValueError("Project nesting is too deep") from exc


def _design(data, species):
    """Keep only known structural data, never executable paths or Blender references."""
    if "design" not in data:
        return None
    raw = _object(data["design"])
    rows = raw.get("bones")
    if not isinstance(rows, list) or not 2 <= len(rows) < reader.MAX_NODES:
        raise ValueError("Expected a custom design with at most 80 bones")

    def label(value):
        if (not isinstance(value, str) or not value.strip() or not value.isprintable() or
                len(value.encode("utf-8")) > 48 or value[0] in "=+-@ " or
                value.endswith(" ") or '"' in value or "," in value):
            raise ValueError("Invalid rig or bone name")
        return value

    names, bones = set(), []
    for i, row in enumerate(rows):
        name = label(_object(row).get("name"))
        offset = row.get("offset")
        if name in names or not isinstance(offset, list) or len(offset) != 3:
            raise ValueError("Duplicate bone or missing XYZ offset")
        names.add(name)
        bones.append({
            "name": name,
            "parent": _number(row.get("parent"), 0 if i else -1, i - 1, "parent", integral=True),
            "source": _number(row.get("source"), -1, worker.PHYSICS_RIGS[species][0] - 1, "source", integral=True),
            "mass": _number(row.get("mass"), .001, 10000, "bone mass"),
            "radius": _number(row.get("radius"), .001, 2, "bone radius"),
            "scale": _number(row.get("scale"), .25, 4, "bone scale"),
            "offset": [_number(v, -5, 5, "bone offset") for v in offset],
        })
    return {"name": label(raw.get("name")), "bones": bones,
            "size": _number(raw.get("size"), .5, 2, "rig size"),
            "grip": _number(raw.get("grip"), 0, len(rows) - 1, "grip", integral=True)}


def _stored_design(state):
    if not state.design_json:
        return None
    return _design({"design": _document(state.design_json.encode("utf-8"))}, state.species)


def _reference(species, design):
    # Ask the native compiler to validate the driver roles and hierarchy.
    # The unloaded, unkeyed walk at sample zero matches Studio's slack fit.
    return _encode({"version": 1, "species": SPECIES.index(species), "design": design,
                    "stride": 1, "lift": 1, "action": 1, "speed": 1, "travel": False,
                    "acting": False, "keys": []})


def _decode(payload, species, skeleton, *, anatomy=False):
    return _decode_take(_document(payload), species, skeleton, anatomy=anatomy)


def _decode_take(data, species, skeleton, *, anatomy=False, project=False):
    data = _object(data.get("take", data))
    index = SPECIES.index(species)
    _number(data.get("version"), 1, 1, "version")
    _number(data.get("species"), index, index, "rig")
    rows = data.get("muscles", [] if project else None)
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
    if state.loaded != state.species:
        raise ValueError("Load presets for the selected rig first")
    design = _stored_design(state)
    if design:
        if [(j.name, j.parent) for j in state.joints] != [(j["name"], j["parent"]) for j in design["bones"]]:
            raise ValueError("The custom skeleton changed. Reopen the project.")
    elif len(state.joints) != worker.PHYSICS_RIGS[state.species][0]:
        raise ValueError("Load presets for the selected rig first")
    return [(joint.name, joint.parent, tuple(joint.position)) for joint in state.joints]


def _float32(value):
    return unpack("f", pack("f", value))[0]


def _assign_values(owner, fields):
    # RNA floats round to 32 bits. Retain validated input precision in
    # scene-owned double properties while the visible value is unchanged.
    owner["_af_import"] = {k: float(v) for k, v in fields.items() if type(v) in (float, int)}
    for name, value in fields.items():
        setattr(owner, name, value)


def _value(owner, name, exact_values=()):
    current = getattr(owner, name)
    original = owner.get("_af_import")
    source = original.get(name) if hasattr(original, "get") else None
    if type(source) is float and abs(source) <= 1e6 and current == _float32(source):
        return source
    for exact in exact_values:
        if current == _float32(exact):
            return exact
    return current


def _assign(route, row, skeleton):
    route.name = row["name"]
    route.use_guide = row["guide"]["joint"] >= 0
    fields = {key: row[key] for key in LIMITS}
    for key in SITES:
        anchor = row[key]
        point = int(anchor["joint"])
        setattr(route, key, "" if point < 0 else skeleton[point][0])
        fields[key + "_fraction"] = anchor["fraction"]
    _assign_values(route, fields)


def _replace(state, rows, skeleton):
    state.routes.clear()
    for row in rows:
        _assign(state.routes.add(), row, skeleton)
    state.index = 0


def _row(route, skeleton):
    names = {joint[0]: i for i, joint in enumerate(skeleton)}
    result = {"name": route.name}
    for key in SITES:
        name = getattr(route, key)
        if key == "guide" and not route.use_guide:
            result[key] = {"joint": -1, "fraction": _value(route, "guide_fraction")}
            continue
        if name not in names:
            raise ValueError(f"Choose a segment for {key}")
        result[key] = {"joint": names[name], "fraction": _value(route, key + "_fraction")}
    # Blender RNA stores single precision. Restore the inclusive 10 µm limit.
    for key in LIMITS:
        result[key] = _value(route, key)
    if result["restLength"] == _float32(.00001):
        result["restLength"] = .00001
    return result


def _keys(state, skeleton):
    if len(state.pose_keys) > MAX_KEYS:
        raise ValueError("Too many pose keys")
    names = {joint[0]: i for i, joint in enumerate(skeleton)}
    return [{"joint": names.get(key.joint), "step": key.step,
             "degrees": [_value(key, axis) for axis in AXES]} for key in state.pose_keys]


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
            "travel": state.travel, "speed": _value(state, "speed"), "keys": _keys(state, skeleton),
            "muscles": rows, "physics": physics, "preview": "physics"}
    if state.design_json:
        data["design"] = _stored_design(state)
    for key in TRIAL:
        destination = data if key in BASE else physics
        destination[key] = _value(state, key, TRIAL[key][1:])
    if state.drive == "MUSCLES":
        if state.point or _value(state, "response") != 2:
            physics["condition"] = {"point": state.point, "channel": int(state.channel) if state.point else -1,
                                    "scale": _value(state, "scale") if state.point else 1,
                                    "responseMs": _value(state, "response")}
    else:
        physics["capacity"] = 1
    _controls(data, len(skeleton))
    return data


def _encode(data):
    payload = (json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")
    if len(payload) > worker.MAX_PROFILE:
        raise ValueError("Project exceeds 1 MiB")
    return payload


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


class AF_StoredRig(bpy.types.PropertyGroup):
    payload: StringProperty(options={"HIDDEN"})
    source: StringProperty(options={"HIDDEN"})


def _key_label(key, _context):
    key.name = f"{key.step:03}   {key.joint}"


class AF_Key(bpy.types.PropertyGroup):
    joint: StringProperty(name="Joint", update=_key_label)
    step: IntProperty(name="Step", min=0, max=worker.STEPS - 1, update=_key_label)
    for axis in AXES:
        __annotations__[axis] = FloatProperty(name=f"{axis.upper()} (°)", min=-180, max=180, precision=3)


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
    # Do not round design parameters to Blender's 32-bit RNA precision.
    design_json: StringProperty(options={"HIDDEN"})
    design_name: StringProperty(options={"HIDDEN"})
    design_bone: StringProperty(name="Segment")
    stored: CollectionProperty(type=AF_StoredRig)
    stored_index: IntProperty(min=0)
    joints: CollectionProperty(type=AF_Joint)
    routes: CollectionProperty(type=AF_Route)
    index: IntProperty(min=0)
    pose_keys: CollectionProperty(type=AF_Key)
    key_index: IntProperty(min=0)
    speed: FloatProperty(name="Speed", default=1, min=.25, max=2, precision=3)
    travel: BoolProperty(name="Root motion", default=True,
                         description="Include planned forward travel in the Action or exported GLB")
    acting: BoolProperty(name="Hold and act with prop", update=_prop_changed)
    movement: EnumProperty(name="Motion", update=_motion_changed, items=[(m, m.title(), "") for m in worker.MOVEMENTS])
    drive: EnumProperty(name="Drive", update=_motion_changed, items=[("MUSCLES", "Muscles only", ""),
                       ("FREE", "Free motors", ""), ("GUIDED", "Guided motors", "")])
    cycles: walk_cycles_property(update=_scrub_changed)
    monitor_joint: StringProperty(name="Joint", default="Left ankle")
    monitor_grip: BoolProperty(name="Monitor grip")
    monitor_step: IntProperty(name="Step", min=1, max=worker.MAX_WALK_CYCLES * worker.STEPS,
                              default=1, update=_scrub_changed)
    point: IntProperty(name="Weaken segment", min=0, max=reader.MAX_NODES - 1,
                       description="0 leaves every segment at full strength")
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


def _set_skeleton(state, species, skeleton, design=None):
    encoded = _encode(design).decode("utf-8") if design else ""
    if state.loaded != species or encoded != state.design_json:
        state.pose_keys.clear()
        state.key_index = 0
    state.species = species
    state.design_json = encoded
    state.design_name = design["name"] if design else ""
    state.joints.clear()
    for name, parent, position in skeleton:
        joint = state.joints.add()
        joint.name, joint.parent, joint.position = name, parent, position
    state.loaded = species
    state.design_bone = skeleton[2 if len(skeleton) > 2 else 1][0]
    state.point = 0
    state.monitor_joint, state.monitor_grip, state.monitor_step = "Left ankle", False, 1
    if design:
        state.monitor_joint = next((b["name"] for b in design["bones"] if b["source"] == 5), skeleton[1][0])


def _slot_name(species, custom):
    return f"{species.title()} / {custom}" if custom else species.title()


def _suspend(state, species, design, *, switching=False):
    # Keep a complete project per named design, including a separate template
    # slot. A template selector change does not itself change the loaded rig.
    if not state.loaded or (not switching and not state.design_json and not design):
        return
    name = _slot_name(state.loaded, state.design_name)
    if not switching and name == _slot_name(species, design["name"] if design else ""):
        return
    if state.loaded not in SPECIES:
        raise ValueError("Unknown loaded rig")
    previous = state.species
    try:
        state.species = state.loaded
        encoded = _encode(_snapshot(state)).decode("utf-8")
    finally:
        state.species = previous
    # Opening an external file can reuse a name that already has unsaved
    # edits in this scene. Keep those versions independently resumable.
    label = name
    version = 1
    while state.stored.get(label) is not None:
        version += 1
        label = f"({version}) {name}"
    slot = state.stored.add()
    slot.name, slot.source = label, name
    slot.payload = encoded
    state.stored_index = len(state.stored) - 1


class AF_OT_presets(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.presets"
    bl_label = "Load Rig Presets"
    bl_description = "Replace routes with presets and reference joints from the selected local executable"
    bl_options = {"UNDO"}
    anatomy: BoolProperty(name="Anatomical calibration", default=False, options={"SKIP_SAVE"})
    original: BoolProperty(name="Return to built-in rig", default=False, options={"SKIP_SAVE"})

    def apply(self, context, state):
        if self.original and state.design_json:
            saved = state.stored.get(_slot_name(state.species, ""))
            if saved is not None:
                _resume(context, state, saved)
                return
        if state.loaded == state.species and state.design_json and not self.original:
            skeleton = _skeleton(state)
            document = worker.preset_document(
                context.window_manager.af_engine, state.species, anatomy=self.anatomy,
                project_payload=_reference(state.species, _stored_design(state)))
            rows, _, _ = _decode(document, state.species, skeleton, anatomy=self.anatomy)
            if not rows:
                raise ValueError("No presets for this design. Add a muscle by hand.")
            _replace(state, rows, skeleton)
            return
        document, bones, points = worker.presets(
            context.window_manager.af_engine, state.species, anatomy=self.anatomy)
        skeleton = [(b.name, b.parent, tuple(point)) for b, point in zip(bones, points)]
        rows, _, _ = _decode(document, state.species, skeleton, anatomy=self.anatomy)
        if not rows:
            raise ValueError("No presets for this rig")
        _suspend(state, state.species, None)
        if state.design_json:
            # A fresh built-in does not inherit the custom slot's trial.
            settings = _controls({}, len(skeleton))
            settings["drive"] = "MUSCLES"
            _set_skeleton(state, state.species, skeleton)
            _restore(state, rows, skeleton, settings)
            return
        _set_skeleton(state, state.species, skeleton)
        _replace(state, rows, skeleton)


def _selected(state):
    if state.loaded != state.species or state.index >= len(state.routes):
        raise ValueError("Select a muscle route for this rig")
    return state.routes[state.index]


def _estimate_inputs(path, state):
    name = _selected(state).name
    payload = _reference(state.species, _stored_design(state)) if state.design_json else None
    document = worker.preset_document(path, state.species, anatomy=True, project_payload=payload)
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
            self._target = (state.species, state.index, _selected(state).name, state.design_json)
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
        target = (state.species, state.index, route.name, state.design_json)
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


class AF_OT_pose_key(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.pose_key"
    bl_label = "Edit Pose Keys"
    bl_options = {"UNDO"}
    operation: EnumProperty(items=[(key, key.title(), "") for key in ("ADD", "REMOVE", "CLEAR", "RESET")])

    def apply(self, context, state):
        skeleton = _skeleton(state)
        keys = state.pose_keys
        if self.operation in ("CLEAR", "RESET"):
            keys.clear()
            state.key_index = 0
            if self.operation == "RESET":
                state.speed, state.gravity = 1, 9.81
                # A sub-ULP difference can display as the default yet still
                # fail the jump rule. Reset both visible and saved values.
                source = state.get("_af_import")
                if hasattr(source, "get"):
                    for key in ("speed", "gravity"):
                        if key in source:
                            del source[key]
        elif self.operation == "REMOVE":
            if state.key_index >= len(keys):
                raise ValueError("Select a pose key")
            keys.remove(state.key_index)
            state.key_index = max(0, min(state.key_index, len(keys) - 1))
        else:
            if state.movement != "walk" or len(keys) >= MAX_KEYS:
                raise ValueError("Choose a walk with fewer than 256 pose keys")
            # Start a new channel at zero, or continue the selected channel
            # using an unused step after its last selected pose.
            current = keys[state.key_index] if state.key_index < len(keys) else None
            joint = current.joint if current else skeleton[0][0]
            used = {(key.joint, key.step) for key in keys}
            start = (current.step + worker.STEPS // 4) if current else 0
            for name in [joint, *(bone[0] for bone in skeleton)]:
                for offset in range(worker.STEPS):
                    step = (start + offset) % worker.STEPS
                    if (name, step) not in used:
                        key = keys.add()
                        key.joint, key.step = name, step
                        state.key_index = len(keys) - 1
                        return
            raise ValueError("No available key step")


def _restore(state, rows, skeleton, settings):
    poses = settings.pop("pose_keys")
    _replace(state, rows, skeleton)
    _assign_values(state, settings)
    state.pose_keys.clear()
    for pose in poses:
        key = state.pose_keys.add()
        key.joint = skeleton[int(pose["joint"])][0]
        key.step = int(pose["step"])
        _assign_values(key, dict(zip(AXES, pose["degrees"])))
    state.key_index = 0


def _read(path):
    with Path(bpy.path.abspath(path)).open("rb") as source:
        data = _document(source.read(worker.MAX_PROFILE + 1))
    if "review" in data or "review" in _object(data.get("take", data)):
        raise ValueError("This project has Studio review history. Use an unprotected copy.")
    return data


def _publish_project(context, state, data, *, refit=False, switching=False):
    if "take" in data or not {"version", "species", *BASE, "acting", "speed", "travel", "keys"} <= data.keys():
        raise ValueError("Expected a complete Studio project")
    required = {"movement", "assisted", "load", "friction", "strength", "kick"}
    if "physics" in data and not required <= _object(data["physics"]).keys():
        raise ValueError("Incomplete physics settings")
    _number(data["version"], 1, 1, "version")
    species = SPECIES[_number(data["species"], 0, len(SPECIES) - 1, "rig", integral=True)]
    design = _design(data, species)
    _controls(data, len(design["bones"]) if design else worker.PHYSICS_RIGS[species][0])
    # Resolve the neutral skeleton through the trusted session executable.
    # No path or scene object is taken from the project document.
    if design:
        bones, points = worker.project(context.window_manager.af_engine, _reference(species, design),
                                       species, False, {"load": 1, "assisted": True},
                                       design=design, reference=True)
    else:
        _, bones, points = worker.presets(context.window_manager.af_engine, species)
    skeleton = [(b.name, b.parent, tuple(point)) for b, point in zip(bones, points)]
    if refit:
        for row in data.get("muscles", []):
            row["restLength"] = _fit(row, skeleton)
    rows, settings, _ = _decode_take(data, species, skeleton, project=True)
    _encode(data)
    _suspend(state, species, design, switching=switching)
    _set_skeleton(state, species, skeleton, design)
    _restore(state, rows, skeleton, settings)


def _resume(context, state, saved):
    target = next(i for i, slot in enumerate(state.stored) if slot == saved)
    data = _document(saved.payload.encode("utf-8"))
    species = SPECIES[_number(data.get("species"), 0, len(SPECIES) - 1, "rig", integral=True)]
    design = _design(data, species)
    if saved.source != _slot_name(species, design["name"] if design else ""):
        raise ValueError("Stored rig no longer matches its slot")
    _publish_project(context, state, data, switching=True)
    # _publish_project can append to the RNA collection and invalidate the
    # original saved reference. Consume the old slot only on success.
    state.stored.remove(target)
    state.stored_index = max(0, len(state.stored) - 1)


class AF_OT_resume(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.resume_rig"
    bl_label = "Resume Selected Rig"
    bl_description = "Restore the selected rig and keep this project in the scene"
    bl_options = {"UNDO"}

    def apply(self, context, state):
        if state.stored_index >= len(state.stored):
            raise ValueError("Select a stored rig")
        _resume(context, state, state.stored[state.stored_index])


class AF_OT_create_rig(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.create_rig"
    bl_label = "Create Rig"
    bl_description = "Create an independent project from the selected motion base"
    bl_options = {"UNDO"}
    rig_name: StringProperty(name="Rig name", default="New rig", options={"SKIP_SAVE"})
    size: FloatProperty(name="Body scale", min=.5, max=2, default=1, options={"SKIP_SAVE"})

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self, width=340)

    def apply(self, context, state):
        slot = _slot_name(state.species, self.rig_name)
        if (not self.rig_name.strip() or slot == _slot_name(state.loaded, state.design_name) or
                state.stored.get(slot) is not None):
            raise ValueError("Choose a new rig name or resume a stored rig")
        data = _document(worker.design_template(context.window_manager.af_engine, state.species))
        design = _design(data, state.species)
        if not design or data.get("species") != SPECIES.index(state.species):
            raise ValueError("Expected a matching rig template from actionfigure-physics")
        design.update(name=self.rig_name, size=self.size)
        _publish_project(context, state, {**data, "design": design})


class AF_OT_design_bone(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.design_bone"
    bl_label = "Edit Segment"
    bl_description = "Validate a segment change and rebuild the neutral skeleton before applying it"
    bl_options = {"UNDO"}
    add_child: BoolProperty(default=False, options={"HIDDEN", "SKIP_SAVE"})
    segment: StringProperty(name="Name", default="New bone", options={"SKIP_SAVE"})
    mass: FloatProperty(name="Mass (kg)", default=.1, min=.001, max=10000, precision=5, options={"SKIP_SAVE"})
    radius: FloatProperty(name="Radius (m)", default=.02, min=.001, max=2, precision=5, options={"SKIP_SAVE"})
    scale: FloatProperty(name="Length scale", default=1, min=.25, max=4, options={"SKIP_SAVE"})
    offset: FloatVectorProperty(name="Offset (m)", default=(.1, 0, .1), min=-5, max=5, options={"SKIP_SAVE"})
    make_grip: BoolProperty(name="Hold prop at this segment", options={"SKIP_SAVE"})
    refit: BoolProperty(name="Refit all muscle slack lengths", options={"SKIP_SAVE"},
                        description="Replace manual slack lengths using the new neutral pose")

    def _target(self, state):
        if not state.design_json or state.species != state.loaded:
            raise ValueError("Create or open a custom rig first")
        index = state.joints.find(state.design_bone)
        if index < 0:
            raise ValueError("Select a segment")
        return index

    def invoke(self, context, event):
        state = context.scene.actionfigure
        try:
            index = self._target(state)
            design = _stored_design(state)
            self._source = (state.design_json, index)
            bone = design["bones"][index]
            self._free = self.add_child or bone["source"] == -1
            if not self.add_child:
                self.segment = bone["name"]
                self.mass, self.radius = bone["mass"], bone["radius"]
                self.offset, self.scale = bone["offset"], bone["scale"]
        except (ValueError, IndexError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        return context.window_manager.invoke_props_dialog(self, width=375)

    def draw(self, context):
        layout = self.layout
        if self.add_child:
            layout.label(text=f"Child of {context.scene.actionfigure.design_bone}")
        for field in ("segment", "mass", "radius"):
            layout.prop(self, field)
        if getattr(self, "_free", self.add_child):
            layout.label(text="X forward · Y left · Z up")
            layout.prop(self, "offset")
        else:
            layout.prop(self, "scale")
            layout.label(text="Required gait segments keep length scale 1.")
        layout.prop(self, "make_grip")
        layout.prop(self, "refit")

    def apply(self, context, state):
        index = self._target(state)
        if hasattr(self, "_source") and self._source != (state.design_json, index):
            raise ValueError("Rig changed while editing. Select the segment again.")
        data = _snapshot(state)
        design = data["design"]
        bones = design["bones"]
        if self.add_child:
            if len(bones) >= reader.MAX_NODES - 1:
                raise ValueError("A rig supports at most 80 bones")
            # The prop particle follows all bones, including the new one.
            condition = data["physics"].get("condition")
            if condition and condition["point"] == len(bones):
                condition["point"] += 1
            bones.append({"name": self.segment, "source": -1, "parent": index,
                          "offset": list(self.offset), "mass": self.mass, "radius": self.radius, "scale": 1})
            index = len(bones) - 1
        else:
            bone = bones[index]
            if self.properties.is_property_set("segment"):
                bone["name"] = self.segment
            fields = ("mass", "radius") if bone["source"] < 0 else ("mass", "radius", "scale")
            for field in fields:
                value = getattr(self, field)
                if self.properties.is_property_set(field) and _float32(bone[field]) != value:
                    bone[field] = value
            if bone["source"] < 0 and self.properties.is_property_set("offset"):
                bone["offset"] = [old if _float32(old) == new else new
                                  for old, new in zip(bone["offset"], self.offset)]
        if self.make_grip:
            design["grip"] = index
        route = state.index
        key = state.key_index
        _publish_project(context, state, data, refit=self.refit)
        state.design_bone = state.joints[index].name
        state.index, state.key_index = route, key


class AF_OT_open_project(_Edit, bpy.types.Operator, ImportHelper):
    bl_idname = "actionfigure.open_project"
    bl_label = "Open Project"
    bl_description = "Replace the scene's ActionFigure settings with a Studio project, including its rig and pose keys"
    bl_options = {"UNDO"}
    filter_glob: StringProperty(default="*.af.json", options={"HIDDEN"})

    def apply(self, context, state):
        _publish_project(context, state, _read(self.filepath))
        self.report({"INFO"}, f"Loaded {state.design_name or state.species.title()} with {len(state.pose_keys)} pose keys")


class AF_OT_open(_Edit, bpy.types.Operator, ImportHelper):
    bl_idname = "actionfigure.open_profile"
    bl_label = "Open Muscle Profile"
    bl_options = {"UNDO"}
    filter_glob: StringProperty(default="*.af.json", options={"HIDDEN"})

    def apply(self, context, state):
        skeleton = _skeleton(state)
        data = _read(self.filepath)
        if _design(_object(data.get("take", data)), state.species) != _stored_design(state):
            raise ValueError("This profile uses a different rig design. Open the matching project first.")
        rows, settings, _ = _decode_take(data, state.species, skeleton)
        _restore(state, rows, skeleton, settings)
        self.report({"INFO"}, "Loaded muscle routes and trial settings")


class AF_OT_save(_Edit, bpy.types.Operator, ExportHelper):
    bl_idname = "actionfigure.save_profile"
    bl_label = "Save Project As"
    bl_description = "Save the complete editable physical project including pose keys, motion and muscles"
    filename_ext = ".af.json"
    filter_glob: StringProperty(default="*.af.json", options={"HIDDEN"})

    def apply(self, context, state):
        _save(Path(bpy.path.abspath(self.filepath)), _encode(_snapshot(state)))


def _trial(engine, data, trace_point=None, *, glb=False):
    """Run exactly the same inputs for the armature, GLB and drive monitor."""
    return worker.project(engine, _encode(data), SPECIES[data["species"]], data["acting"],
                          data["physics"], trace_point, glb=glb, design=data.get("design"))


def _monitor_point(state):
    if state.drive != "MUSCLES" or state.loaded != state.species:
        raise ValueError("Load a rig and choose Muscles only")
    if state.monitor_grip and state.acting:
        return len(state.joints)
    point = state.joints.find(state.monitor_joint)
    if point < 1:
        raise ValueError("Choose a non-root joint or a loaded grip")
    return point


def _decode_peak(payload, cycles):
    data = _document(payload)
    force = _number(data.get("forceN"), 0, float_info.max, "peak force")
    ticks = _number(data.get("ticks"), worker.STEPS, 240000, "solver steps", integral=True)
    tick = _number(data.get("tick"), 0, ticks, "peak tick", integral=True)
    duration = _number(data.get("duration"), 0, 120, "duration")
    seconds = _number(data.get("seconds"), 0, 120, "peak time")
    if (ticks % (worker.STEPS * cycles) or not .0005 <= duration / ticks <= 1 / 240 + 1e-15 or
            (tick == 0) != (force == 0) or not isclose(seconds, duration * tick / ticks, abs_tol=1e-12)):
        raise ValueError("Inconsistent solver steps or peak timing")
    return force, tick, seconds


def _cached_peak(engine, state):
    if _peak_cache is None:
        return None
    key, peak = _peak_cache
    try:
        current = (engine, state.id_data.session_uid, _encode(_snapshot(state)))
    except (ValueError, OverflowError):
        return None
    return peak if key == current else None


class AF_OT_floor_peak(_Edit, bpy.types.Operator):
    bl_idname = "actionfigure.floor_peak"
    bl_label = "Measure Peak Floor Force"
    bl_description = "Find the highest vertical floor reaction, including solver steps between baked frames"

    def apply(self, context, state):
        global _peak_cache
        _peak_cache = None
        engine = context.window_manager.af_engine
        data = _snapshot(state)
        payload = _encode(data)
        reply = worker.project(engine, payload, SPECIES[data["species"]], data["acting"],
                               data["physics"], design=data.get("design"), floor_peak=True)
        peak = _decode_peak(reply, data["physics"].get("cycles", 1))
        _peak_cache = (engine, state.id_data.session_uid, payload), peak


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


def _validate_glb(payload, state):
    from . import _poses
    motion = "Turning leap" if state.movement == "leap" else state.movement.title()
    design = _stored_design(state)
    title = f"{design['name'] if design else state.species.title()} · {motion} · Physics"
    clip = reader.decode_clip(payload, expected_name=title)
    steps = worker.STEPS * state.cycles
    # Compare float32 sample times against the final float32 duration.
    if len(clip.times) != steps + 1 or any(
            not isclose(t, i * clip.times[-1] / steps, rel_tol=2e-7)
            for i, t in enumerate(clip.times)):
        raise ValueError("Unexpected physical GLB timeline")
    expected = [(name, parent) for name, parent, _ in _skeleton(state)]
    if state.acting:
        prop, grip = worker.RIGS[state.species]
        expected.append(("Prop " + prop.title(), design["grip"] if design else state.joints.find(grip)))
    if [(t.name, t.parent) for t in clip.tracks] != expected:
        raise ValueError("Unexpected physical GLB hierarchy or prop")
    # Use the importer's complete direction and length checks without
    # creating a Blender object or changing the playhead.
    _poses(clip)


class AF_OT_export_glb(_Edit, bpy.types.Operator, ExportHelper):
    bl_idname = "actionfigure.export_glb"
    bl_label = "Export Physical GLB"
    bl_description = "Simulate the current sidebar project and export its motion as a Studio GLB"
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb", options={"HIDDEN"})

    def apply(self, context, state):
        path = Path(bpy.path.abspath(self.filepath))
        if path.suffix.lower() != self.filename_ext:
            raise ValueError("Choose a file ending in .glb")
        payload = _trial(context.window_manager.af_engine, _snapshot(state), glb=True)
        _validate_glb(payload, state)
        _save(path, payload, self.filename_ext)
        self.report({"INFO"}, f"Exported {worker.STEPS * state.cycles + 1} samples to {path.name}")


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
        title = f"{state.design_name or state.species.title()} {state.movement} {state.drive.lower()}"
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
        layout.operator("actionfigure.open_project", icon="FILE_FOLDER")
        save = layout.row()
        save.enabled = state.loaded == state.species
        save.operator("actionfigure.save_profile", icon="FILE_TICK")
        custom = state.design_json and state.species == state.loaded
        layout.prop(state, "species", text="Motion base" if custom else "Rig")
        layout.operator("actionfigure.create_rig", icon="ADD")
        if custom:
            box = layout.box()
            box.label(text=f"{state.design_name} · {len(state.joints)} joints", icon="ARMATURE_DATA")
            box.prop_search(state, "design_bone", state, "joints")
            row = box.row(align=True)
            row.operator("actionfigure.design_bone", text="Edit Segment").add_child = False
            row.operator("actionfigure.design_bone", text="Add Child").add_child = True
            layout.operator("actionfigure.presets", text="Return to Built-in Rig").original = True
        if state.stored:
            layout.template_list("UI_UL_list", "rigs", state, "stored", state, "stored_index", rows=2)
            layout.operator("actionfigure.resume_rig", icon="LOOP_BACK")
        if state.loaded and state.species != state.loaded and state.pose_keys:
            layout.label(text="Switching rigs clears pose keys", icon="INFO")
        layout.operator("actionfigure.presets", text="Load Design Presets" if custom else "Load Rig Presets",
                        icon="FILE_REFRESH").anatomy = False
        layout.operator("actionfigure.presets", text="Load Anatomy", icon="ARMATURE_DATA").anatomy = True
        if state.loaded != state.species:
            return
        layout.operator("actionfigure.open_profile", text="Open Profile for This Rig", icon="FILE_FOLDER")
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


class AF_PT_keys(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "ActionFigure"
    bl_label = "Walk Pose Keys"
    bl_options = {"DEFAULT_CLOSED"}

    @classmethod
    def poll(cls, context):
        state = context.scene.actionfigure
        return state.loaded == state.species and state.movement == "walk"

    def draw(self, context):
        layout, state = self.layout, context.scene.actionfigure
        layout.label(text="Steps 0–119 repeat every stride")
        layout.template_list("UI_UL_list", "poses", state, "pose_keys", state, "key_index", rows=3)
        row = layout.row(align=True)
        for op in ("ADD", "REMOVE", "CLEAR"):
            row.operator("actionfigure.pose_key", text=op.title()).operation = op
        if state.key_index < len(state.pose_keys):
            key = state.pose_keys[state.key_index]
            layout.prop_search(key, "joint", state, "joints")
            layout.prop(key, "step")
            for axis in AXES:
                layout.prop(key, axis)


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
        layout.prop(state, "travel")
        if state.movement == "walk":
            layout.prop(state, "speed")
            layout.prop(state, "gravity")
        elif state.pose_keys or _value(state, "speed") != 1 or _value(state, "gravity", (9.81,)) != 9.81:
            layout.label(text="Walk overrides are active", icon="ERROR")
            layout.label(text="Jumps need 1× speed and 9.81 m/s²")
            layout.operator("actionfigure.pose_key", text="Clear Keys and Reset Speed + Gravity").operation = "RESET"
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
        layout.operator("actionfigure.floor_peak", icon="FILE_REFRESH")
        peak = _cached_peak(context.window_manager.af_engine, state)
        if peak is not None:
            force, tick, seconds = peak
            layout.label(text=f"Peak floor force {force:.1f} N")
            if tick:
                layout.label(text=f"Tick {tick} · {seconds:.5f} s")
        layout.operator("actionfigure.bake", icon="ACTION")
        layout.operator("actionfigure.export_glb", icon="EXPORT")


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


_CLASSES = (AF_Joint, AF_StoredRig, AF_Key, AF_Route, AF_Editor, AF_OT_presets, AF_OT_estimate, AF_OT_route,
            AF_OT_create_rig, AF_OT_design_bone, AF_OT_resume, AF_OT_floor_peak,
            AF_OT_pose_key, AF_OT_open_project, AF_OT_open, AF_OT_save, AF_OT_refresh_drive,
            AF_OT_export_drive, AF_OT_export_glb, AF_OT_bake, AF_PT_muscles, AF_PT_keys, AF_PT_physics, AF_PT_drive)


def register():
    for cls in _CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.actionfigure = PointerProperty(type=AF_Editor)
    # Never read an executable path from the profile or from scene data.
    bpy.types.WindowManager.af_engine = StringProperty(
        name="Physics executable", subtype="FILE_PATH", options={"SKIP_SAVE"},
        get=_engine_path, set=_choose_engine)


def unregister():
    global _monitor_cache, _engine, _peak_cache
    _monitor_cache = None
    _peak_cache = None
    _engine = ""
    del bpy.types.WindowManager.af_engine
    del bpy.types.Scene.actionfigure
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)
