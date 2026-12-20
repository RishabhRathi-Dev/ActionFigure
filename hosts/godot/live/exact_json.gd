extends RefCounted

# The JSON parser drops escaped NUL characters. Remove escaped backslash
# pairs first so a literal backslash followed by "u0000" is preserved.
static func has_nul_escape(text: String) -> bool:
    return text.replace("\\\\", "").contains("\\u0000")


# Godot accepts duplicate object fields and trailing commas. Inspect keys
# before parsing, so a later value cannot silently replace an earlier one.
static func safe_json(text: String, limit: int) -> bool:
    if text.is_empty() or text.length() > limit or text.to_utf8_buffer().size() > limit:
        return false
    if has_nul_escape(text):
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
            if item < 0 or item >= numbers.size() or floor(item) != item:
                return false
            container[key] = numbers[int(item)]
    return true


static func parse_document(text: String, max_bytes: int, max_numbers: int) -> Dictionary:
    if not safe_json(text, max_bytes):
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
        if numbers.size() >= max_numbers:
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


# Serialize only freshly generated documents. Keep string escaping and
# boolean formatting native to Godot and use shortest round-trip doubles.
static func format_document(value: Variant, compiler: AFWalkCompiler, indent := "") -> String:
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
        parts.append(pad + prefix + format_document(value[key], compiler, pad))
    var body := "" if parts.is_empty() else "\n" + ",\n".join(parts) + "\n" + indent
    return "{" + body + "}" if object else "[" + body + "]"
