extends RefCounted

# V1 identifies a motor-driven take. V2 adds the muscle-only drive and
# its force capacity. V3 includes a local reduction or response change.
# V4 stores a multi-cycle walk and the exact drive condition.
# V5 stores a compiled walk's exact inputs and refinement level. The digest
# binds them to the regenerated targets, timing and physical settings.
# V6 adds a nonzero project kick in m/s at one quarter of the full run.
# It is independent of tick-indexed live impulses in N·s.
# V7 is for custom jumps and leaps only. It requires a single action and
# stores its kick (including zero) at one quarter of the pre-hold action.
# Save inputs only. The simulator reconstructs drive history and limits.
const Profiles = preload("res://profiles.gd")
const FORMAT := "ActionFigure.LiveTake"
const MOTOR_VERSION := 1
const MUSCLE_VERSION := 2
const CONDITION_VERSION := 3
const WALK_VERSION := 4
const RECIPE_VERSION := 5
const KICK_VERSION := 6
const AIR_VERSION := 7
const RECIPE_HEADER := 8
const KEY_WIDTH := 5
const MAX_KEYS := 256
const MAX_REFINEMENT := 4
const MAX_CYCLES := 5
const DEFAULT_CONDITION := [0.0, -1.0, 1.0, 2.0]
const MAX_BYTES := 1048576
const VARIANTS := 72
const MAX_ROUTES := 32
const MAX_IMPULSE_NS := 100000.0
const MAX_KICK_MPS := 0.3
const FIELDS := ["format", "version", "id", "species", "loaded", "assisted",
                 "motion_sha256", "dt", "steps", "action_steps", "tick", "drop_at_apex",
                 "names", "values_f64le", "impulses"]
const MUSCLE_FIELDS := ["muscle_only", "capacity_f64le"]
const RECIPE_FIELDS := ["recipe_f64le", "refinement", "walk_cycles", "condition_f64le"]


# Godot accepts duplicate object fields and trailing commas. Inspect keys
# before parsing, so a later value cannot silently replace an earlier one.
static func safe_json(text: String, limit: int) -> bool:
    if text.is_empty() or text.length() > limit or text.to_utf8_buffer().size() > limit:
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


static func _index(x: Variant, minimum: int, maximum: int) -> bool:
    return Profiles.numeric(x) and x >= minimum and x <= maximum and floor(x) == x


static func _assisted(id: int) -> bool:
    return id < 12 or (id >= 24 and id < 48)


static func _can_drop(id: int) -> bool:
    return id >= 48 and id % 2 == 1


static func _digest(asset: PackedByteArray) -> String:
    var hash := HashingContext.new()
    if asset.is_empty() or hash.start(HashingContext.HASH_SHA256) != OK or hash.update(asset) != OK:
        return ""
    return hash.finish().hex_encode()


static func _valid_impulse(v: Vector3) -> bool:
    return v.is_finite() and v.x * v.x + v.y * v.y + v.z * v.z <= MAX_IMPULSE_NS * MAX_IMPULSE_NS


static func valid_kick(x: Variant) -> bool:
    return Profiles.numeric(x) and absf(x) <= MAX_KICK_MPS


static func valid_air_recipe(recipe: PackedFloat64Array) -> bool:
    return recipe.size() == RECIPE_HEADER and recipe[0] == 1.0 and recipe[4] == 9.81


static func _valid_hex(value: Variant, doubles: int) -> bool:
    if not value is String or value.length() != doubles * 16:
        return false
    for digit in value:
        if digit not in "0123456789abcdef":
            return false
    return true


static func motion_asset(id: int, recipe: PackedFloat64Array, refinement: int) -> PackedByteArray:
    if id < 0 or id >= VARIANTS or refinement < 0 or refinement > MAX_REFINEMENT:
        return PackedByteArray()
    if recipe.is_empty():
        return FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
    if id < 24:
        return AFWalkCompiler.new().compile_walk(id, recipe, refinement)
    if not valid_air_recipe(recipe):
        return PackedByteArray()
    return AFWalkCompiler.new().compile_air(id, recipe, refinement)


# A body can be supplied by another host. Verify that the saved inputs
# actually reproduce its asset before accepting a project or live take.
static func verified_asset(body: AFBody, recipe: PackedFloat64Array) -> PackedByteArray:
    var bytes := motion_asset(body.get_motion_id(), recipe, body.get_refinement())
    return bytes if body.matches_motion(bytes) else PackedByteArray()


static func _decode_recipe(encoded: Variant) -> PackedFloat64Array:
    if not encoded is String:
        return PackedFloat64Array()
    var count: int = encoded.length() >> 4
    if count < RECIPE_HEADER or count > RECIPE_HEADER + MAX_KEYS * KEY_WIDTH:
        return PackedFloat64Array()
    if (count - RECIPE_HEADER) % KEY_WIDTH or not _valid_hex(encoded, count):
        return PackedFloat64Array()
    return encoded.hex_decode().to_float64_array()


static func encode(id: int, tick: int, body: AFBody, names: PackedStringArray,
                   impulses: Dictionary, drop_at_apex: bool) -> String:
    if not is_instance_valid(body) or id < 0 or id >= VARIANTS or body.get_motion_id() != id:
        return ""
    var steps := body.get_steps()
    # Longer runs are available to live hosts. The editor bounds seek
    # and synchronous take validation to five continuous strides.
    var cycles := roundi(float(steps) / body.get_action_steps()) if id < 24 else 1
    if cycles < 1 or cycles > MAX_CYCLES:
        return ""
    if tick < 0 or tick > steps or impulses.size() > steps or (drop_at_apex and not _can_drop(id)):
        return ""
    var values := body.get_profile()
    if names.size() > MAX_ROUTES or names.size() * Profiles.STRIDE != values.size():
        return ""
    for title in names:
        if not Profiles.valid_name(title):
            return ""
    var ticks := impulses.keys()
    for key in ticks:
        if not key is int or key < 1 or key > steps:
            return ""
        if not impulses[key] is Vector3 or not _valid_impulse(impulses[key]):
            return ""
    ticks.sort()
    var events := []
    for key in ticks:
        var v: Vector3 = impulses[key]
        events.append([key, v.x, v.y, v.z])
    var recipe := body.get_motion_recipe()
    var kick := body.get_project_kick()
    if not valid_kick(kick) or (kick != 0 and recipe.is_empty()):
        return ""
    var digest := _digest(verified_asset(body, recipe))
    if digest.is_empty():
        return ""
    # Profile values retain all 64 bits in the same little-endian format
    # as the native motion asset. Event vectors are Godot coordinates in N·s.
    var drive := body.get_drive()
    if drive.size() != 8:
        return ""
    var record := {
        "format": FORMAT, "version": MOTOR_VERSION, "id": id,
        "species": (id % 12) >> 1, "loaded": id % 2 == 1, "assisted": _assisted(id),
        "motion_sha256": digest, "dt": body.get_dt(), "steps": steps,
        "action_steps": body.get_action_steps(), "tick": tick, "drop_at_apex": drop_at_apex,
        "names": Array(names), "values_f64le": values.to_byte_array().hex_encode(),
        "impulses": events,
    }
    var muscles := drive[0] == 1
    var custom := not recipe.is_empty()
    if muscles or custom:
        record.version = MUSCLE_VERSION
        record.muscle_only = muscles
        record.capacity_f64le = drive.slice(1, 2).to_byte_array().hex_encode()
        var condition := body.get_condition() if muscles else PackedFloat64Array(DEFAULT_CONDITION)
        if condition.size() != 4:
            return ""
        if custom or cycles > 1 or condition != PackedFloat64Array(DEFAULT_CONDITION):
            record.version = CONDITION_VERSION
            record.condition_f64le = condition.to_byte_array().hex_encode()
        if custom or cycles > 1:
            record.version = WALK_VERSION
            record.walk_cycles = cycles
        if custom:
            record.version = RECIPE_VERSION
            record.recipe_f64le = recipe.to_byte_array().hex_encode()
            record.refinement = body.get_refinement()
            if id >= 24 or kick != 0:
                record.version = AIR_VERSION if id >= 24 else KICK_VERSION
                record.kick_f64le = PackedFloat64Array([kick]).to_byte_array().hex_encode()
    var text := JSON.stringify(record, "  ", true, true)
    # Godot rounds some tiny numbers to zero even in full-precision mode.
    # Refuse a lossy export instead of silently replaying a different kick.
    var saved: Dictionary = JSON.parse_string(text)
    for event in saved.impulses:
        if Vector3(event[1], event[2], event[3]) != impulses[int(event[0])]:
            return ""
    return text


static func decode(text: String) -> Dictionary:
    if not safe_json(text, MAX_BYTES):
        return {}
    var source := JSON.new()
    if source.parse(text) != OK or not source.data is Dictionary:
        return {}
    var data: Dictionary = source.data
    if not data.has_all(FIELDS) or not data.format is String or data.format != FORMAT:
        return {}
    if not _index(data.version, MOTOR_VERSION, AIR_VERSION):
        return {}
    var version := int(data.version)
    var custom := version >= RECIPE_VERSION
    var kick := 0.0
    var has_drive := version >= MUSCLE_VERSION
    var adjusted := version >= CONDITION_VERSION
    var continuous := version >= WALK_VERSION
    var field_count := FIELDS.size() + (MUSCLE_FIELDS.size() if has_drive else 0)
    if version >= KICK_VERSION:
        if not _valid_hex(data.get("kick_f64le"), 1):
            return {}
        kick = data.kick_f64le.hex_decode().decode_double(0)
        if not valid_kick(kick) or (version == KICK_VERSION and kick == 0):
            return {}
        field_count += 1
    if custom:
        if not data.has_all(RECIPE_FIELDS):
            return {}
        field_count += RECIPE_FIELDS.size()
    else:
        field_count += int(adjusted) + int(continuous)
    if data.size() != field_count:
        return {}
    var cycles := 1
    if continuous:
        if not _index(data.get("walk_cycles"), 1 if custom else 2, MAX_CYCLES):
            return {}
        cycles = int(data.walk_cycles)
    var condition := PackedFloat64Array(DEFAULT_CONDITION)
    var capacity := 1.0
    var muscle_only := false
    if has_drive:
        if not data.has_all(MUSCLE_FIELDS) or not data.muscle_only is bool:
            return {}
        muscle_only = data.muscle_only
        if not muscle_only and (not custom or cycles != 1):
            return {}
        if not _valid_hex(data.capacity_f64le, 1):
            return {}
        capacity = data.capacity_f64le.hex_decode().decode_double(0)
        if not is_finite(capacity) or capacity < 0 or capacity > 2:
            return {}
        if adjusted:
            if not _valid_hex(data.get("condition_f64le"), 4):
                return {}
            condition = data.condition_f64le.hex_decode().to_float64_array()
        if not muscle_only and (capacity != 1 or condition != PackedFloat64Array(DEFAULT_CONDITION)):
            return {}
    if not _index(data.id, 0, VARIANTS - 1):
        return {}
    var id := int(data.id)
    var species := (id % 12) >> 1
    if not _index(data.species, species, species) or not data.loaded is bool or data.loaded != (id % 2 == 1):
        return {}
    if not data.assisted is bool or data.assisted != _assisted(id) or (muscle_only and data.assisted):
        return {}
    if not data.drop_at_apex is bool or (data.drop_at_apex and not _can_drop(id)):
        return {}
    if not data.motion_sha256 is String or data.motion_sha256.length() != 64:
        return {}
    var recipe := PackedFloat64Array()
    var refinement := 0
    if custom:
        # Never interpret a V5/6 walk as a V7 flight or the reverse.
        if (id >= 24) != (version == AIR_VERSION) or not _index(data.refinement, 0, MAX_REFINEMENT):
            return {}
        if version == AIR_VERSION and (cycles != 1 or not _valid_hex(data.recipe_f64le, RECIPE_HEADER)):
            return {}
        refinement = int(data.refinement)
        recipe = _decode_recipe(data.recipe_f64le)
        if recipe.is_empty():
            return {}
    var asset := motion_asset(id, recipe, refinement)
    var body := AFBody.new()
    if asset.is_empty() or data.motion_sha256 != _digest(asset):
        return {}
    if not body.load_motion(id, asset, data.assisted, muscle_only, capacity):
        return {}
    # Validate against the original attachment topology before a recorded drop.
    if adjusted and muscle_only:
        if not _index(condition[0], 0, body.get_positions().size() - 1) or not _index(condition[1], -1, 5):
            return {}
        if not is_finite(condition[2]) or not is_finite(condition[3]):
            return {}
        if not body.set_condition(int(condition[0]), int(condition[1]), condition[2], condition[3]):
            return {}
    if cycles > 1 and not body.set_walk_cycles(cycles):
        return {}
    if kick != 0 and not body.set_project_kick(kick):
        return {}
    var steps := body.get_steps()
    var action := body.get_action_steps()
    if not _index(data.steps, steps, steps) or not _index(data.action_steps, action, action):
        return {}
    if not _index(data.tick, 0, steps) or not Profiles.numeric(data.dt) or absf(data.dt - body.get_dt()) > 1e-15:
        return {}

    var names := PackedStringArray()
    if not data.names is Array or data.names.size() > MAX_ROUTES:
        return {}
    for title in data.names:
        if not title is String or not Profiles.valid_name(title):
            return {}
        names.append(title)
    if not _valid_hex(data.values_f64le, names.size() * Profiles.STRIDE):
        return {}
    var bytes: PackedByteArray = data.values_f64le.hex_decode()
    var values := bytes.to_float64_array()
    # Exact round-trip also rejects zero rest lengths, which are requests
    # to refit the route in the editor and would silently change a replay.
    if not body.set_profile(values) or body.get_profile().to_byte_array() != bytes:
        return {}

    if not data.impulses is Array or data.impulses.size() > steps:
        return {}
    var events := {}
    var last := 0
    for event in data.impulses:
        if not event is Array or event.size() != 4 or not _index(event[0], last + 1, steps):
            return {}
        for i in range(1, 4):
            if not Profiles.numeric(event[i]) or absf(event[i]) > MAX_IMPULSE_NS:
                return {}
        var v := Vector3(event[1], event[2], event[3])
        if not _valid_impulse(v):
            return {}
        last = int(event[0])
        events[last] = v
    var record := {"id": id, "tick": int(data.tick), "names": names, "values": values,
                   "muscle_only": muscle_only, "capacity": capacity, "condition": condition, "cycles": cycles,
                   "impulses": events, "drop_at_apex": data.drop_at_apex}
    if custom:
        record.recipe = recipe
        record.refinement = refinement
    if kick != 0:
        record.kick = kick
    return record


static func read(path: String) -> Dictionary:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file:
        return {}
    var size := file.get_length()
    if size <= 0 or size > MAX_BYTES:
        return {}
    var raw := file.get_buffer(size)
    if raw.size() != size or file.get_length() != size:
        return {}
    var text := raw.get_string_from_utf8()
    if text.to_utf8_buffer() != raw:
        return {}
    return decode(text)


static func write(path: String, text: String) -> bool:
    if path.is_empty() or decode(text).is_empty():
        return false
    var temp := path + "." + str(Time.get_ticks_usec()) + ".part"
    if FileAccess.file_exists(temp):
        return false
    var file := FileAccess.open(temp, FileAccess.WRITE)
    if not file:
        return false
    var ok := file.store_string(text)
    file.flush()
    ok = ok and file.get_error() == OK and file.get_length() == text.to_utf8_buffer().size()
    file.close()
    if ok and DirAccess.rename_absolute(temp, path) == OK:
        return true
    DirAccess.remove_absolute(temp)
    return false
