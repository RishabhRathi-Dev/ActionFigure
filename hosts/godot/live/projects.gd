extends RefCounted

# Portable project inputs select a bundled motion. Live event playback and
# physical assets stay in the runtime, fixing both the clock and initial pose.
const Profiles = preload("res://profiles.gd")
const Takes = preload("res://takes.gd")
const ASSISTED_GROUPS := [0, 2, 3]
const UNASSISTED_GROUPS := [1, 4, 5]
const KEYS := ["version", "species", "stride", "lift", "action", "acting", "speed", "travel", "keys"]
const OPTIONS := ["movement", "friction", "load", "strength", "kick", "assisted"]
const MAX_BYTES := 256 * 1024
const INVALID := "Invalid Studio project. Check the file, rig and controls."
const LIVE_ONLY := "Save a live take to retain impulses or a prop release."


static func _index(x: Variant, low: int, high: int) -> bool:
    return Profiles.numeric(x) and low <= x and x <= high and x == floor(x)


static func _only(data: Dictionary, allowed: Array) -> bool:
    for key in data:
        if key not in allowed:
            return false
    return true


# Godot accepts duplicate object fields and trailing commas. Inspect keys
# before parsing, so a later value cannot silently replace an earlier one.
static func _safe_json(text: String) -> bool:
    if text.is_empty() or text.length() > MAX_BYTES or text.to_utf8_buffer().size() > MAX_BYTES:
        return false
    if Profiles.has_nul_escape(text):
        return false
    var objects: Array[Dictionary] = []
    var depth := 0
    var comma := false
    var i := 0
    while i < text.length():
        var ch := text[i]
        i += 1
        if ch in " \t\n\r":
            continue
        if ch == '"':
            var start := i
            while i < text.length() and text[i] != '"':
                if text.unicode_at(i) < 32:
                    return false
                if text[i] == "\\":
                    i += 1
                i += 1
            if i >= text.length():
                return false
            var end := i
            i += 1
            while i < text.length() and text[i] in " \t\n\r":
                i += 1
            if i < text.length() and text[i] == ":":
                var key := text.substr(start, end - start)
                if "\\" in key: # Decode escaped Unicode in field names.
                    var decoded: Variant = JSON.parse_string('"' + key + '"')
                    if not decoded is String:
                        return false
                    key = decoded
                if objects.is_empty() or objects[-1].has(key):
                    return false
                objects[-1][key] = true
        elif ch in "{[":
            depth += 1
            if depth > 16:
                return false
            if ch == "{":
                objects.append({})
        elif ch in "}]":
            depth -= 1
            if depth < 0 or comma:
                return false
            if ch == "}":
                if objects.is_empty():
                    return false
                objects.pop_back()
        comma = ch == ","
    return depth == 0


static func decode(text: String) -> Dictionary:
    if not _safe_json(text):
        return {"error": INVALID}
    var parser := JSON.new()
    if parser.parse(text) != OK or not parser.data is Dictionary:
        return {"error": INVALID}
    var data: Dictionary = parser.data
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
    if not data.keys.is_empty():
        return {"error": "Live playback needs a project without pose keys. Use Studio for keyed poses."}
    for field in ["stride", "lift", "action", "speed"]:
        if not _index(data[field], 1, 1):
            return {"error": "Bundled live motions require %s at 1.0." % field}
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
    if not _index(p.kick, 0, 0):
        return {"error": "Offline kicks use a different clock. Set kick to 0 and add the impulse in Godot."}
    var required := {"load": 1, "strength": 1, "friction": 0.8, "gravity": 9.81}
    for key in required:
        if p.has(key) and (not Profiles.numeric(p[key]) or p[key] != required[key]):
            return {"error": "Bundled live motions require %s at %s." % [key, required[key]]}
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
    return {"id": id, "tick": 0, "names": profile.names, "values": profile["values"],
            "muscle_only": muscles, "capacity": float(capacity), "condition": condition,
            "cycles": int(cycles), "travel": data.travel, "impulses": {}, "drop_at_apex": false}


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
    if id < 0 or id >= Takes.VARIANTS or not body.matches_motion(FileAccess.get_file_as_bytes("res://%d.afmotion" % id)):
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
    var physics := {"movement": movement, "assisted": assisted, "friction": 0.8, "load": 1,
                    "kick": 0, "strength": 1, "gravity": 9.81, "muscleOnly": drive[0] == 1, "capacity": drive[1]}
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
    var text := JSON.stringify(take, "  ", true, true)
    # Full-precision JSON still rounds very small values to zero in Godot.
    var round_trip := decode(text)
    if round_trip.has("error") or round_trip.names != names or not _matches(values, round_trip["values"]):
        return ""
    if not _matches(condition, round_trip.condition) or absf(round_trip.capacity - drive[1]) > 1e-13 * drive[1]:
        return ""
    return text


static func read(path: String) -> Dictionary:
    var text := Profiles.read_text(path, MAX_BYTES)
    if text.is_empty():
        return {"error": "Open a UTF-8 Studio project up to 256 KiB."}
    return decode(text)
