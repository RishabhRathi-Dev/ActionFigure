extends RefCounted

const ExactJson = preload("res://exact_json.gd")
const MAX_BYTES := 1024 * 1024
const STRIDE := 14
const ANCHORS := ["origin", "insertion", "guide"]
const COEFFICIENTS := ["capacity", "excitation", "restLength", "stiffness", "damping",
                       "activationTime", "onset", "release"]


static func document(species: int, names: PackedStringArray, values: PackedFloat64Array, prop := false) -> Dictionary:
    var muscles := []
    for i in range(names.size()):
        var row := {"name": names[i]}
        var offset := STRIDE * i
        for key in ANCHORS:
            row[key] = {"joint": int(values[offset]), "fraction": values[offset + 1]}
            offset += 2
        for key in COEFFICIENTS:
            row[key] = values[offset]
            offset += 1
        muscles.append(row)
    return {"version": 1, "species": species, "muscles": muscles, "stride": 1,
            "lift": 1, "action": 1, "speed": 1, "acting": prop, "travel": true, "keys": []}


static func encode(species: int, names: PackedStringArray, values: PackedFloat64Array,
                   prop := false, design: Dictionary = {}) -> String:
    if species < 0 or species > 5 or names.size() > 32 or values.size() != names.size() * STRIDE:
        return ""
    for title in names:
        if not valid_name(title):
            return ""
    for i in range(values.size()):
        var value := values[i]
        if not is_finite(value):
            return ""
        # Match AFBody's joint index domain before the integer conversion.
        if i % STRIDE in [0, 2, 4] and (value < -1 or value >= 80 or floor(value) != value):
            return ""
    var project := document(species, names, values, prop)
    if not design.is_empty():
        project.design = design
    return ExactJson.format_document(project, AFWalkCompiler.new())


static func numeric(x: Variant) -> bool:
    return (x is float or x is int) and is_finite(x)


# Accept a local preset or the muscle array in a Studio take for this rig.
# Native set_profile checks the full model before any state is replaced.
static func decode(text: String, species: int, design: Dictionary = {}) -> Dictionary:
    # A review wrapper can include numeric data outside the muscle array.
    # Even one-digit numbers require a separator in a valid document.
    var parsed := ExactJson.parse_document(text, MAX_BYTES, MAX_BYTES >> 1)
    if parsed.has("take") and parsed.take is Dictionary:
        parsed = parsed.take
    return from_document(parsed, species, design)


static func from_document(parsed: Dictionary, species: int, design: Dictionary = {}) -> Dictionary:
    var empty := {}
    if parsed.has("design") != (not design.is_empty()) or parsed.get("design", {}) != design:
        return empty
    if not numeric(parsed.get("species")) or parsed.species != species:
        return empty
    if not numeric(parsed.get("version")) or parsed.version != 1 or not parsed.get("muscles") is Array:
        return empty
    if parsed.muscles.size() > 32:
        return empty
    var names := PackedStringArray()
    var result := PackedFloat64Array()
    for row in parsed.muscles:
        if not row is Dictionary or not row.get("name") is String or not valid_name(row.name):
            return empty
        names.append(row.name)
        for key in ANCHORS:
            var anchor: Variant = row.get(key)
            if not anchor is Dictionary or not numeric(anchor.get("joint")) or not numeric(anchor.get("fraction")):
                return empty
            result.append(anchor.joint)
            result.append(anchor.fraction)
        if not row.has("onset"):
            row.onset = 0
        if not row.has("release"):
            row.release = 1
        for key in COEFFICIENTS:
            if not numeric(row.get(key)):
                return empty
            result.append(row[key])
        if row.restLength <= 0 or row.onset < 0 or row.release > 1 or row.onset >= row.release:
            return empty
    return {"values": result, "names": names}


static func valid_name(title: String) -> bool:
    if title.strip_edges().is_empty() or title.to_utf16_buffer().size() > 128:
        return false
    for i in range(title.length()):
        var code := title.unicode_at(i)
        if code < 32 or code == 127:
            return false
    return true


static func read(path: String, species: int, design: Dictionary = {}) -> Dictionary:
    return decode(read_text(path, MAX_BYTES), species, design)


static func read_text(path: String, limit: int) -> String:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file:
        return ""
    var size := file.get_length()
    if size <= 0 or size > limit:
        return ""
    var raw := file.get_buffer(size)
    if raw.size() != size or file.get_length() != size:
        return ""
    var text := raw.get_string_from_utf8()
    if text.to_utf8_buffer() != raw:
        return ""
    return text


static func write(path: String, species: int, names: PackedStringArray, values: PackedFloat64Array,
                  prop: bool, design: Dictionary = {}) -> bool:
    return write_text(path, encode(species, names, values, prop, design))


static func write_text(path: String, text: String) -> bool:
    if path.is_empty() or text.is_empty():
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
