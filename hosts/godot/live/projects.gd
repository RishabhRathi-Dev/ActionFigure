extends RefCounted

# Default projects select a bundled motion. Custom actions carry the editor
# inputs through to a separate compiler, never a solved pose sequence.
const Profiles = preload("res://profiles.gd")
const Takes = preload("res://takes.gd")
const ASSISTED_GROUPS := [0, 2, 3]
const UNASSISTED_GROUPS := [1, 4, 5]
const KEYS := ["version", "species", "stride", "lift", "action", "acting", "speed", "travel", "keys"]
const OPTIONS := ["movement", "friction", "load", "strength", "kick", "assisted"]
const MAX_BYTES := 256 * 1024
# The remaining fields cover project controls, physics and drive condition.
const MAX_NUMBERS := 32 + Profiles.STRIDE * Takes.MAX_ROUTES + Takes.KEY_WIDTH * Takes.MAX_KEYS
# AFM2 walks and AFM3 flights share the first eight controls. Only walks
# append joint, stride step and three additive rotations in degrees.
const DEFAULT_WALK := [1.0, 1.0, 1.0, 1.0, 9.81, 0.8, 1.0, 1.0]
const MIN_WALK := [0.25, 0.5, 0.5, 0.0, 0.0, 0.0, 0.1, 0.0]
const MAX_WALK := [2.0, 1.2, 1.5, 1.0, 30.0, 2.0, 5.0, 2.0]
const INVALID := "Invalid Studio project. Check the file, rig and controls."
const LIVE_ONLY := "Save a live take to retain impulses or a prop release."


static func _index(x: Variant, low: int, high: int) -> bool:
    return Profiles.numeric(x) and low <= x and x <= high and x == floor(x)


static func _only(data: Dictionary, allowed: Array) -> bool:
    for key in data:
        if key not in allowed:
            return false
    return true


static func _safe_json(text: String) -> bool:
    return Takes.safe_json(text, MAX_BYTES)


# The engine's decimal conversion can move a speed across a tick-count
# boundary. Replace unquoted numbers with small integer slots and let the
# JSON parser read the structure. Restore binary64 values by slot, without
# depending on dictionary order or treating a quoted number as numeric.
static func _restore_numbers(container: Variant, numbers: PackedFloat64Array) -> bool:
    var keys: Array = range(container.size()) if container is Array else container.keys()
    for key in keys:
        var item: Variant = container[key]
        if item is Array or item is Dictionary:
            if not _restore_numbers(item, numbers):
                return false
        elif item is float or item is int:
            if not _index(item, 0, numbers.size() - 1):
                return false
            container[key] = numbers[int(item)]
    return true


static func _parse_project(text: String) -> Dictionary:
    if not _safe_json(text):
        return {}
    var compiler := AFWalkCompiler.new()
    var parts := PackedStringArray()
    var numbers := PackedFloat64Array()
    var i := 0
    var start := 0
    while i < text.length():
        var ch := text[i]
        if ch == '"':
            i += 1
            while i < text.length() and text[i] != '"':
                i += 2 if text[i] == "\\" else 1
            i += 1
            continue
        if ch in "{}[],: \r\n\t":
            i += 1
            continue
        var token_start := i
        while i < text.length() and text[i] not in "{}[],: \r\n\t":
            i += 1
        var token := text.substr(token_start, i - token_start)
        if token in ["false", "true", "null"]:
            continue
        if numbers.size() >= MAX_NUMBERS:
            return {}
        var value := compiler.parse_number(token)
        if not is_finite(value):
            return {}
        parts.append(text.substr(start, token_start - start))
        parts.append(str(numbers.size()))
        numbers.append(value)
        start = i
    parts.append(text.substr(start))
    var parser := JSON.new()
    if parser.parse("".join(parts)) != OK or not parser.data is Dictionary:
        return {}
    return parser.data if _restore_numbers(parser.data, numbers) else {}


# Serialize only a freshly generated project. Keep string escaping and
# boolean formatting native to Godot and use shortest round-trip doubles.
static func _project_text(value: Variant, compiler: AFWalkCompiler, indent := "") -> String:
    if value is float:
        return compiler.format_number(value)
    if not value is Dictionary and not value is Array:
        return JSON.stringify(value)
    var object := value is Dictionary
    var keys: Array = value.keys() if object else range(value.size())
    var parts := PackedStringArray()
    var pad := indent + "  "
    for key in keys:
        var prefix := JSON.stringify(key) + ": " if object else ""
        parts.append(pad + prefix + _project_text(value[key], compiler, pad))
    var body := "" if parts.is_empty() else "\n" + ",\n".join(parts) + "\n" + indent
    return "{" + body + "}" if object else "[" + body + "]"


static func _recipe(data: Dictionary, p: Dictionary) -> PackedFloat64Array:
    var invalid := PackedFloat64Array()
    if data.keys.size() > Takes.MAX_KEYS:
        return invalid
    var result := PackedFloat64Array()
    var controls := [data.speed, data.stride, data.lift, data.action,
                     p.get("gravity", 9.81), p.friction, p.load, p.strength]
    for i in range(controls.size()):
        var value: Variant = controls[i]
        if not Profiles.numeric(value) or value < MIN_WALK[i] or value > MAX_WALK[i]:
            return invalid
        result.append(value)
    var seen := {}
    for key in data.keys:
        if not key is Dictionary or key.size() != 3 or not key.has_all(["joint", "step", "degrees"]):
            return invalid
        if not _index(key.joint, 0, 79) or not _index(key.step, 0, 119):
            return invalid
        var slot := int(key.joint) * 120 + int(key.step)
        if seen.has(slot) or not key.degrees is Array or key.degrees.size() != 3:
            return invalid
        seen[slot] = true
        result.append(key.joint)
        result.append(key.step)
        for angle in key.degrees:
            if not Profiles.numeric(angle) or absf(angle) > 180:
                return invalid
            result.append(angle)
    return result


static func _apply_recipe(take: Dictionary, p: Dictionary, recipe: PackedFloat64Array) -> void:
    take.speed = recipe[0]
    take.stride = recipe[1]
    take.lift = recipe[2]
    take.action = recipe[3]
    p.gravity = recipe[4]
    p.friction = recipe[5]
    p.load = recipe[6]
    p.strength = recipe[7]
    for i in range(Takes.RECIPE_HEADER, recipe.size(), Takes.KEY_WIDTH):
        take.keys.append({"joint": int(recipe[i]), "step": int(recipe[i + 1]),
                          "degrees": [recipe[i + 2], recipe[i + 3], recipe[i + 4]]})


static func decode(text: String) -> Dictionary:
    var data := _parse_project(text)
    if data.is_empty():
        return {"error": INVALID}
    if data.get("format") == Takes.FORMAT:
        return {"error": "Use Open take to restore a recorded live take."}
    if data.has("review"):
        return {"error": "Use Studio for projects with comparison or protected poses."}
    if not data.has_all(KEYS) or not _only(data, KEYS + ["muscles", "physics", "preview"]):
        return {"error": INVALID}
    if not _index(data.version, 1, 1) or not _index(data.species, 0, 5):
        return {"error": INVALID}
    if not data.acting is bool or not data.travel is bool or not data.keys is Array:
        return {"error": INVALID}
    if data.has("preview") and data.preview not in ["muscles", "physics"]:
        return {"error": INVALID}
    var p: Variant = data.get("physics", {"movement": 0, "assisted": true, "friction": 0.8,
                                          "load": 1, "strength": 1, "kick": 0})
    if not p is Dictionary or not p.has_all(OPTIONS):
        return {"error": INVALID}
    if not _only(p, OPTIONS + ["capacity", "muscleOnly", "condition", "cycles", "gravity"]):
        return {"error": "Unsupported physics settings. Open this project in Studio."}
    if not _index(p.movement, 0, 2) or not p.assisted is bool or not p.get("muscleOnly", false) is bool:
        return {"error": INVALID}
    var muscles: bool = p.get("muscleOnly", false)
    var capacity: Variant = p.get("capacity", 1.0)
    var cycles: Variant = p.get("cycles", 1)
    if muscles and p.assisted or not Profiles.numeric(capacity) or capacity < 0 or capacity > 2:
        return {"error": INVALID}
    if not muscles and (capacity != 1 or p.has("condition")):
        return {"error": INVALID}
    if not _index(cycles, 1, Takes.MAX_CYCLES) or (cycles > 1 and (not muscles or p.movement != 0)):
        return {"error": "Multiple cycles require a muscle-driven walk."}
    if not Takes.valid_kick(p.kick):
        return {"error": "Lateral kick must be between −0.3 and 0.3 m/s."}
    var recipe := _recipe(data, p)
    if recipe.is_empty():
        return {"error": "Invalid gait settings, physics or pose keys."}
    # A kick alone requires the same clock as the portable preview.
    var kick := float(p.kick)
    var custom := recipe != PackedFloat64Array(DEFAULT_WALK) or kick != 0
    if p.movement != 0 and not Takes.valid_air_recipe(recipe):
        return {"error": "Jumps and leaps require 1× speed, 9.81 m/s² gravity and no walk keys."}
    var condition := PackedFloat64Array(Takes.DEFAULT_CONDITION)
    if p.has("condition"):
        var c: Variant = p.condition
        if not c is Dictionary or c.size() != 4 or not c.has_all(["point", "channel", "scale", "responseMs"]):
            return {"error": INVALID}
        if not _index(c.point, 0, 80) or not _index(c.channel, -1, 5):
            return {"error": INVALID}
        if not Profiles.numeric(c.scale) or not Profiles.numeric(c.responseMs):
            return {"error": INVALID}
        condition = PackedFloat64Array([c.point, c.channel, c.scale, c.responseMs])
    var species := int(data.species)
    if not data.has("muscles"):
        data.muscles = []
    var profile := Profiles.from_document(data, species)
    if profile.is_empty():
        return {"error": "Invalid muscle routes or settings."}
    var groups := ASSISTED_GROUPS if p.assisted else UNASSISTED_GROUPS
    var id: int = 12 * groups[int(p.movement)] + 2 * species + int(data.acting)
    # select_rig stages both bodies and validates condition, route geometry
    # and motion compatibility before replacing the active editor state.
    var record := {"id": id, "tick": 0, "names": profile.names, "values": profile["values"],
                   "muscle_only": muscles, "capacity": float(capacity), "condition": condition,
                   "cycles": int(cycles), "travel": data.travel, "impulses": {}, "drop_at_apex": false}
    if custom:
        record.recipe = recipe
    if kick != 0:
        record.kick = kick
    return record


static func _matches(expected: PackedFloat64Array, actual: PackedFloat64Array) -> bool:
    if expected.size() != actual.size():
        return false
    for i in range(expected.size()):
        if absf(expected[i] - actual[i]) > 1e-13 * absf(expected[i]):
            return false
    return true


static func encode(body: AFBody, names: PackedStringArray, events: Dictionary, drop: bool,
                   travel := true) -> String:
    if not is_instance_valid(body) or drop or not events.is_empty():
        return ""
    var id := body.get_motion_id()
    var recipe := body.get_motion_recipe()
    if id < 0 or id >= Takes.VARIANTS or Takes.verified_asset(body, recipe).is_empty():
        return ""
    var values := body.get_profile()
    if names.size() * Profiles.STRIDE != values.size():
        return ""
    var take := Profiles.document((id % 12) >> 1, names, values, id % 2 == 1)
    var group := int(id / 12)
    var assisted := group in ASSISTED_GROUPS
    var movement := ASSISTED_GROUPS.find(group) if assisted else UNASSISTED_GROUPS.find(group)
    var drive := body.get_drive()
    if drive.size() != 8 or body.get_action_steps() <= 0:
        return ""
    var cycles := roundi(float(body.get_steps()) / body.get_action_steps()) if movement == 0 else 1
    var kick := body.get_project_kick()
    if not Takes.valid_kick(kick):
        return ""
    var physics := {"movement": movement, "assisted": assisted, "friction": 0.8, "load": 1,
                    "kick": kick, "strength": 1, "gravity": 9.81, "muscleOnly": drive[0] == 1, "capacity": drive[1]}
    if not recipe.is_empty():
        _apply_recipe(take, physics, recipe)
    var condition := PackedFloat64Array(Takes.DEFAULT_CONDITION)
    if physics.muscleOnly:
        condition = body.get_condition()
        if condition.size() != 4:
            return ""
        if condition != PackedFloat64Array(Takes.DEFAULT_CONDITION):
            physics.condition = {"point": int(condition[0]), "channel": int(condition[1]),
                                 "scale": condition[2], "responseMs": condition[3]}
    if cycles > 1:
        physics.cycles = cycles
    take.physics = physics
    take.preview = "physics"
    take.travel = travel
    var text := _project_text(take, AFWalkCompiler.new())
    var round_trip := decode(text)
    if round_trip.has("error") or round_trip.names != names or values != round_trip["values"]:
        return ""
    if condition != round_trip.condition or round_trip.capacity != drive[1]:
        return ""
    if round_trip.get("recipe", PackedFloat64Array()) != recipe or round_trip.get("kick", 0.0) != kick:
        return ""
    return text


static func read(path: String) -> Dictionary:
    var text := Profiles.read_text(path, MAX_BYTES)
    if text.is_empty():
        return {"error": "Open a UTF-8 Studio project up to 256 KiB."}
    return decode(text)
