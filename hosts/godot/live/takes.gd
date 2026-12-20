extends RefCounted

# V1 identifies a motor-driven take. V2 adds the muscle-only drive and
# its force capacity. V3 includes a local reduction or response change.
# V4 stores a multi-cycle walk and the exact drive condition.
# Save inputs only. The simulator reconstructs drive history and limits.
const Profiles = preload("res://profiles.gd")
const FORMAT := "ActionFigure.LiveTake"
const MOTOR_VERSION := 1
const MUSCLE_VERSION := 2
const CONDITION_VERSION := 3
const WALK_VERSION := 4
const MAX_CYCLES := 5
const DEFAULT_CONDITION := [0.0, -1.0, 1.0, 2.0]
const MAX_BYTES := 1048576
const VARIANTS := 72
const MAX_ROUTES := 32
const MAX_IMPULSE_NS := 100000.0
const FIELDS := ["format", "version", "id", "species", "loaded", "assisted",
                 "motion_sha256", "dt", "steps", "action_steps", "tick", "drop_at_apex",
                 "names", "values_f64le", "impulses"]
const MUSCLE_FIELDS := ["muscle_only", "capacity_f64le"]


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


static func _valid_hex(value: Variant, doubles: int) -> bool:
    if not value is String or value.length() != doubles * 16:
        return false
    for digit in value:
        if digit not in "0123456789abcdef":
            return false
    return true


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
    var bytes := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
    if not body.matches_motion(bytes):
        return ""
    var digest := _digest(bytes)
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
    if drive[0] == 1:
        record.version = MUSCLE_VERSION
        record.muscle_only = true
        record.capacity_f64le = drive.slice(1, 2).to_byte_array().hex_encode()
        var condition: PackedFloat64Array = body.get_condition()
        if condition.size() != 4:
            return ""
        if condition != PackedFloat64Array(DEFAULT_CONDITION):
            record.version = CONDITION_VERSION
            record.condition_f64le = condition.to_byte_array().hex_encode()
        if cycles > 1:
            record.version = WALK_VERSION
            record.walk_cycles = cycles
            record.condition_f64le = condition.to_byte_array().hex_encode()
    var text := JSON.stringify(record, "  ", true, true)
    # Godot rounds some tiny numbers to zero even in full-precision mode.
    # Refuse a lossy export instead of silently replaying a different kick.
    var saved: Dictionary = JSON.parse_string(text)
    for event in saved.impulses:
        if Vector3(event[1], event[2], event[3]) != impulses[int(event[0])]:
            return ""
    return text


static func decode(text: String) -> Dictionary:
    if text.is_empty() or text.length() > MAX_BYTES or text.to_utf8_buffer().size() > MAX_BYTES:
        return {}
    var source := JSON.new()
    if Profiles.has_nul_escape(text) or source.parse(text) != OK or not source.data is Dictionary:
        return {}
    var data: Dictionary = source.data
    if not data.has_all(FIELDS) or not data.format is String or data.format != FORMAT:
        return {}
    if not _index(data.version, MOTOR_VERSION, WALK_VERSION):
        return {}
    var muscle_only := int(data.version) >= MUSCLE_VERSION
    var adjusted := int(data.version) >= CONDITION_VERSION
    var continuous := int(data.version) == WALK_VERSION
    var cycles := 1
    if continuous:
        if not _index(data.get("walk_cycles"), 2, MAX_CYCLES):
            return {}
        cycles = int(data.walk_cycles)
    var condition := PackedFloat64Array(DEFAULT_CONDITION)
    var capacity := 1.0
    if muscle_only:
        if data.size() != FIELDS.size() + MUSCLE_FIELDS.size() + int(adjusted) + int(continuous) or not data.has_all(MUSCLE_FIELDS):
            return {}
        if not data.muscle_only is bool or not data.muscle_only or not _valid_hex(data.capacity_f64le, 1):
            return {}
        capacity = data.capacity_f64le.hex_decode().decode_double(0)
        if not is_finite(capacity) or capacity < 0 or capacity > 2:
            return {}
        if adjusted:
            if not _valid_hex(data.get("condition_f64le"), 4):
                return {}
            condition = data.condition_f64le.hex_decode().to_float64_array()
    elif data.size() != FIELDS.size():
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
    var asset := FileAccess.get_file_as_bytes("res://%d.afmotion" % id)
    var body := AFBody.new()
    if data.motion_sha256 != _digest(asset) or not body.load_motion(id, asset, data.assisted, muscle_only, capacity):
        return {}
    # Validate against the original attachment topology before a recorded drop.
    if adjusted:
        if not _index(condition[0], 0, body.get_positions().size() - 1) or not _index(condition[1], -1, 5):
            return {}
        if not is_finite(condition[2]) or not is_finite(condition[3]):
            return {}
        if not body.set_condition(int(condition[0]), int(condition[1]), condition[2], condition[3]):
            return {}
    if continuous and not body.set_walk_cycles(cycles):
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
    return {"id": id, "tick": int(data.tick), "names": names, "values": values,
            "muscle_only": muscle_only, "capacity": capacity, "condition": condition, "cycles": cycles,
            "impulses": events, "drop_at_apex": data.drop_at_apex}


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
