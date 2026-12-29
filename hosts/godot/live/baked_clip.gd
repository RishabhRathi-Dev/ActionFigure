extends RefCounted

# The player accepts the animation-only GLB layout emitted by ActionFigure.
# It never resolves URIs, loads external resources or instantiates file nodes.
const Projects = preload("res://projects.gd")
const Profiles = preload("res://profiles.gd")
const RIGS := ["Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant"]
const PROPS := ["Sword", "Stone", "Fish", "Fish", "Grass", "Tree"]
const MAX_BYTES := 2097152
const MAX_FRAMES := 601
# A half hour at 60 Hz fills the sample budget. Longer captures can
# keep closely spaced keys at takeoff and landing on an irregular clock.
const MAX_CAPTURE_BYTES := 256 * 1024 * 1024
const MAX_CAPTURE_FRAMES := 108001
const MAX_CAPTURE_SECONDS := 86400

var rig: AFBody
var species := -1
var loaded := false
var custom := false
var capture := false
var size_scale := 1.0
var radii := PackedFloat64Array()
var labels := PackedStringArray()
var roles := PackedStringArray()
var parents := PackedInt32Array()
var times := PackedFloat32Array()
var origin := Vector3.ZERO
var offsets: Array[PackedFloat32Array] = []
var rotations: Array[PackedFloat32Array] = []
var prop_length := 0.0
var title := ""
var _video_pads := PackedInt32Array()


static func _only_one(items: Variant) -> bool:
    return items is Array and items.size() == 1 and items[0] is Dictionary


static func _has_number(data: Dictionary, key: String, expected: int) -> bool:
    return Profiles.numeric(data.get(key)) and data[key] == expected


static func _is_pad(role: String) -> bool:
    return role.ends_with(" foot") or role.ends_with(" paw")


# Return one dense float accessor. Both byte ranges must fit the current
# chunk regardless of the counts or offsets supplied by the document.
func _array(doc: Dictionary, bytes: PackedByteArray, base: int, index: int, width: int) -> PackedFloat32Array:
    var empty := PackedFloat32Array()
    var a: Variant = doc.accessors[index]
    var view: Variant = doc.bufferViews[index]
    if not a is Dictionary or not view is Dictionary:
        return empty
    var kind: String = "SCALAR" if width == 1 else "VEC%d" % width
    if not a.get("type") is String or a.type != kind or not _has_number(a, "componentType", 5126):
        return empty
    if not _has_number(a, "bufferView", index) or not _has_number(view, "buffer", 0):
        return empty
    if a.has("sparse") or a.has("normalized") or a.has("byteOffset") or view.has("byteStride"):
        return empty
    var limit := MAX_CAPTURE_FRAMES if capture else MAX_FRAMES
    if not Projects._index(a.get("count"), 2, limit) or not Projects._index(view.get("byteOffset"), 0, bytes.size() - base):
        return empty
    var size := int(a.count) * width * 4
    var start := base + int(view.byteOffset)
    if start % 4 or not _has_number(view, "byteLength", size) or start + size > bytes.size():
        return empty
    var values := bytes.slice(start, start + size).to_float32_array()
    var bound := MAX_CAPTURE_SECONDS if capture and width == 1 else 1000
    for value in values:
        if not is_finite(value) or absf(value) > bound:
            return empty
    return values


# A GLB supplies only the rendering information for a custom skeleton.
# Retain driver roles separately from the artist's freely renamed labels.
func _custom_binding(meta: Dictionary) -> bool:
    var basis := rig.get_labels()
    var original := rig.get_parents()
    var count := labels.size()
    if count > 80 or not Projects._index(meta.get("grip"), 0, count - 1):
        return false
    if not Profiles.numeric(meta.get("size")) or meta["size"] < 0.5 or meta["size"] > 2:
        return false
    size_scale = meta["size"]
    for key in ["radii", "sources"]:
        if not meta.get(key) is Array or meta[key].size() != count:
            return false
    var required := {0: true, 1: true, 2: true}
    var refitted := {}
    for i in range(basis.size()):
        if _is_pad(basis[i]):
            for j in range(i - 3, i + 2):
                required[j] = true
                if j != i - 3:
                    refitted[j] = true
    var mapped := {}
    var minimum := 0
    for i in range(count):
        if not Projects._index(meta.sources[i], -1, basis.size() - 1):
            return false
        if not Profiles.numeric(meta.radii[i]) or meta.radii[i] < 0.001 or meta.radii[i] > 2:
            return false
        var source := int(meta.sources[i])
        if source == -1:
            if i == 0 or refitted.has(int(meta.sources[parents[i]])):
                return false
            minimum = basis.size()
            roles.append("")
        else:
            if source < minimum or parents[i] != mapped.get(original[source], -1 if source == 0 else -2):
                return false
            required.erase(source)
            mapped[source] = i
            minimum = source + 1
            roles.append(basis[source])
        radii.append(meta.radii[i] * size_scale)
    var grip := int(meta.grip)
    return required.is_empty() and not refitted.has(int(meta.sources[grip])) and (not loaded or parents[-1] == grip)


func _bind(nodes: Array, name: String, extra: Dictionary) -> bool:
    custom = extra.has("actionFigureRig")
    var meta: Variant = extra.get("actionFigureRig", {})
    if custom:
        if not meta is Dictionary or not Projects._index(meta.get("species"), 0, RIGS.size() - 1):
            return false
        species = int(meta.species)
    else:
        species = RIGS.find(name.get_slice(" · ", 0))
    if species < 0 or not nodes[-1] is Dictionary or not nodes[-1].get("name") is String:
        return false
    loaded = nodes[-1].name == "Prop " + PROPS[species]
    var id := species * 2 + int(loaded)
    rig = AFBody.new()
    if not rig.load_motion(id, FileAccess.get_file_as_bytes("res://%d.afmotion" % id), true):
        return false
    var expected := rig.get_parents()
    if loaded:
        var socket: Variant = nodes[-1].get("extras")
        if not socket is Dictionary or not Profiles.numeric(socket.get("length")):
            return false
        prop_length = socket.length
        var points := rig.get_positions()
        var length := 2 * points[-1].distance_to(points[expected[-1]])
        if absf(prop_length - length) > 0.00001:
            return false
    parents.resize(nodes.size())
    parents.fill(-1)
    for i in range(nodes.size()):
        var node: Variant = nodes[i]
        if not node is Dictionary or not node.get("name") is String or (i > 0 and parents[i] < 0):
            return false
        if not loaded or i < nodes.size() - 1:
            if node.name.is_empty() or node.name.to_utf8_buffer().size() > 48 or labels.has(node.name):
                return false
            labels.append(node.name)
        for key in ["matrix", "scale", "skin", "mesh", "extensions"]:
            if node.has(key):
                return false
        var children: Variant = node.get("children", [])
        if not children is Array or children.size() >= nodes.size():
            return false
        for child in children:
            if not Projects._index(child, i + 1, nodes.size() - 1) or parents[int(child)] != -1:
                return false
            parents[int(child)] = i
    if custom:
        return _custom_binding(meta)
    roles = rig.get_labels()
    radii = rig.get_radii()
    return labels == roles and parents == expected


# Bind once, after verifying the stock hierarchy or mapping the design's
# source drivers. Removing optional branches shifts the dense indices.
# Ignore artist labels, including a free segment named "Left foot".
func _bind_video() -> bool:
    _video_pads.clear()
    if not capture or not title.ends_with(" · Video motion"):
        return true
    for pad in range(roles.size()):
        if not _is_pad(roles[pad]):
            continue
        if pad < 3 or pad + 1 >= roles.size():
            return false
        # The solver refits the four contiguous links below the mount.
        for joint in range(pad - 2, pad + 2):
            if parents[joint] != joint - 1:
                return false
        _video_pads.append(pad)
    return not _video_pads.is_empty()


# Materialize only the two keys needed for interpolation. The validated
# arrays stay packed even for a full day of playback.
static func _position(data: PackedFloat32Array, frame: int) -> Vector3:
    var i := 3 * frame
    return Vector3(data[i], data[i + 1], data[i + 2])


static func _rotation(data: PackedFloat32Array, frame: int) -> Quaternion:
    var i := 4 * frame
    return Quaternion(data[i], data[i + 1], data[i + 2], data[i + 3])


func _tracks(doc: Dictionary, bytes: PackedByteArray, base: int) -> bool:
    var n := parents.size()
    var animation: Dictionary = doc.animations[0]
    for key in ["samplers", "channels"]:
        if not animation.get(key) is Array or animation[key].size() != 2 * n:
            return false
    for key in ["accessors", "bufferViews"]:
        if not doc.get(key) is Array or doc[key].size() != 2 * n + 1:
            return false
    times = _array(doc, bytes, base, 0, 1)
    if times.size() < 2 or times[0] != 0 or times[-1] > (MAX_CAPTURE_SECONDS if capture else 120):
        return false
    if bytes.size() - base != 4 * (1 + 7 * n) * times.size():
        return false
    for i in range(1, times.size()):
        if times[i] - times[i - 1] < 0.0001:
            return false
    var cursor := 4 * times.size()
    if not _has_number(doc.bufferViews[0], "byteOffset", 0):
        return false
    for i in range(2 * n):
        var channel: Variant = animation.channels[i]
        var sampler: Variant = animation.samplers[i]
        if not channel is Dictionary or not sampler is Dictionary or not channel.get("target") is Dictionary:
            return false
        var path: String = "translation" if i % 2 == 0 else "rotation"
        if not channel.target.get("path") is String or channel.target.path != path or not _has_number(channel.target, "node", i >> 1):
            return false
        if not _has_number(channel, "sampler", i) or not _has_number(sampler, "input", 0) or not _has_number(sampler, "output", i + 1):
            return false
        if not sampler.get("interpolation") is String or sampler.interpolation != "LINEAR":
            return false
        var width := 3 + i % 2
        var data := _array(doc, bytes, base, i + 1, width)
        if data.size() != width * times.size():
            return false
        if not _has_number(doc.bufferViews[i + 1], "byteOffset", cursor):
            return false
        cursor += 4 * data.size()
        if width == 3:
            offsets.append(data)
            continue
        var joint := i >> 1
        var prop := loaded and joint == n - 1
        var track := offsets[joint]
        var rest := _position(track, 0).length()
        if joint > 0 and not prop and rest < 0.0001:
            return false
        for frame in range(times.size()):
            var q := _rotation(data, frame)
            if absf(q.length() - 1) > 0.0001:
                return false
            var vector := _position(track, frame)
            if prop:
                if vector.length_squared() > 1e-12:
                    return false
            elif joint > 0:
                # Each rigid incoming link points down its local +Y axis.
                var size := vector.length()
                var axis := q.normalized() * Vector3.UP
                if absf(size - rest) > 0.0001 or vector.distance_to(axis * size) > 0.0001:
                    return false
        rotations.append(data)
    origin = _position(offsets[0], 0)
    return cursor == bytes.size() - base


# Decode into a fresh owner. Failure cannot partially replace an open clip.
func decode(bytes: PackedByteArray) -> bool:
    if rig or bytes.size() < 28 or bytes.size() > MAX_CAPTURE_BYTES:
        return false
    if bytes.decode_u32(0) != 0x46546c67 or bytes.decode_u32(4) != 2 or bytes.decode_u32(8) != bytes.size():
        return false
    var split := 20 + bytes.decode_u32(12)
    if split % 4 or split > 20 + Projects.MAX_BYTES or split + 8 > bytes.size() or bytes.decode_u32(16) != 0x4e4f534a:
        return false
    if bytes.decode_u32(split + 4) != 0x004e4942 or split + 8 + bytes.decode_u32(split) != bytes.size():
        return false
    var raw := bytes.slice(20, split)
    var text := raw.get_string_from_utf8()
    if text.to_utf8_buffer() != raw or not Projects._safe_json(text):
        return false
    var doc: Variant = JSON.parse_string(text)
    if not doc is Dictionary or not doc.get("asset") is Dictionary or not doc.get("nodes") is Array:
        return false
    if doc.nodes.size() < 2 or doc.nodes.size() > 81 or not _only_one(doc.get("animations")) or not _only_one(doc.get("buffers")):
        return false
    if not doc.asset.get("version") is String or doc.asset.version != "2.0":
        return false
    if not doc.asset.get("generator") is String or doc.asset.generator != "ActionFigure Studio":
        return false
    var extra: Variant = doc.asset.get("extras", {})
    if not extra is Dictionary:
        return false
    capture = extra.has("actionFigureCapture")
    if capture:
        var meta: Variant = extra.actionFigureCapture
        if not meta is Dictionary or meta.size() != 2 or not _has_number(meta, "version", 1):
            return false
        if not meta.get("loop") is bool or meta.loop:
            return false
    elif bytes.size() > MAX_BYTES:
        return false
    if not Projects._only(doc, ["asset", "scene", "scenes", "nodes", "buffers", "bufferViews", "accessors", "animations"]):
        return false
    if not _has_number(doc, "scene", 0) or not _only_one(doc.get("scenes")):
        return false
    var roots: Variant = doc.scenes[0].get("nodes")
    if not roots is Array or roots.size() != 1 or not Projects._index(roots[0], 0, 0):
        return false
    if doc.buffers[0].has("uri") or not _has_number(doc.buffers[0], "byteLength", bytes.size() - split - 8):
        return false
    if not doc.animations[0].get("name") is String or doc.animations[0].name.length() > 128:
        return false
    title = doc.animations[0].name
    return _bind(doc.nodes, title, extra) and _bind_video() and _tracks(doc, bytes, split + 8)


func read(path: String) -> bool:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file:
        return false
    var size := file.get_length()
    if size < 28 or size > MAX_CAPTURE_BYTES:
        return false
    var bytes := file.get_buffer(size)
    return bytes.size() == size and file.get_length() == size and decode(bytes)


# Keep the playhead in double precision. Near 24 hours, converting the
# query to a float32 key before searching can shift it by almost 4 ms.
func key_index(seconds: float, before := true) -> int:
    var low := 0
    var high := times.size()
    while low < high:
        var mid := (low + high) >> 1
        if times[mid] < seconds or (not before and times[mid] == seconds):
            low = mid + 1
        else:
            high = mid
    return low


# A rotation arc can dip below the floor even if both keys are clear.
# Translate the sole as one piece, then find the knee on the intersection
# of the two spheres, preserving the bend side. Reject singular or
# unreachable configurations before replacing any of the points.
static func _lift_sole(points: PackedVector3Array, pad: int) -> void:
    var rise := -minf(points[pad - 1].y, minf(points[pad].y, points[pad + 1].y))
    if rise <= 0.000001:
        return
    var hip := points[pad - 3]
    var knee := points[pad - 2]
    var ankle := points[pad - 1]
    var upper := hip.distance_to(knee)
    var lower := ankle.distance_to(knee)
    var shift := Vector3.UP * rise
    var axis := ankle + shift - hip
    var span := axis.length()
    if span < 0.000001 or span < absf(upper - lower) or span > upper + lower:
        return
    axis /= span
    var along := (span * span + upper * upper - lower * lower) / (2 * span)
    var center := hip + axis * along
    var bend := (knee - center).slide(axis)
    if bend.length_squared() < 1e-12:
        return
    var projected := center + bend.normalized() * sqrt(maxf(0, upper * upper - along * along))
    if projected.y < 0 or not projected.is_finite():
        return
    points[pad - 2] = projected
    for i in range(pad - 1, pad + 2):
        points[i] += shift


func _clear_prop(points: PackedVector3Array, a: int, b: int) -> void:
    var grip := parents[-1]
    var socket := points[grip]
    # A low interpolated socket can leave the midpoint below the floor
    # even if the tip is clear. Rotate about the actual grip in both cases.
    var drop := minf(socket.y, 2 * socket.y)
    if minf(points[-1].y, 2 * points[-1].y - socket.y) >= -0.000001 or absf(drop) > prop_length:
        return
    var direction := points[-1] - socket
    direction.y = 0
    # Uncorrected footage may intentionally carry a low prop. Avoid
    # changing that trajectory or introducing a snap next to the key.
    for key in [a, b]:
        var pose := _compose(key, key, 0)
        # Allow float32 hierarchy roundoff at a grounded source key.
        if minf(pose[-1].y, 2 * pose[-1].y - pose[grip].y) < -0.00001:
            return
        # At a vertical crossing every ground heading is equally close.
        # Use the first available key direction to keep the swing plane.
        if direction.length_squared() < 1e-12:
            direction = pose[-1] - pose[grip]
            direction.y = 0
    if direction.length_squared() < 1e-12:
        return
    var reach := sqrt(maxf(0, prop_length * prop_length - drop * drop))
    points[-1] = socket + (direction.normalized() * reach - Vector3.UP * drop) * 0.5


func sample(seconds: float) -> PackedVector3Array:
    if not is_finite(seconds) or times.size() < 2 or rotations.size() != parents.size():
        return PackedVector3Array()
    var t := clampf(seconds, 0, times[-1])
    var b := clampi(key_index(t), 1, times.size() - 1)
    var a := b - 1
    var fraction := clampf((t - times[a]) / (times[b] - times[a]), 0, 1)
    var points := _compose(a, b, fraction)
    if not _video_pads.is_empty() and fraction > 0 and fraction < 1:
        for pad in _video_pads:
            _lift_sole(points, pad)
        if loaded:
            _clear_prop(points, a, b)
    return points


# Evaluate local transforms before composing the hierarchy. Use the prop
# node's rotated +Y and socket length to recover the physical midpoint.
func _compose(a: int, b: int, fraction: float) -> PackedVector3Array:
    var points := PackedVector3Array()
    var world: Array[Quaternion] = []
    for i in range(parents.size()):
        var v := _position(offsets[i], a).lerp(_position(offsets[i], b), fraction)
        var q := _rotation(rotations[i], a).normalized().slerp(_rotation(rotations[i], b).normalized(), fraction)
        var parent := parents[i]
        if parent >= 0:
            # Sparse recording keys can span a wide rotation. Follow the
            # link's arc between keys so a chord cannot shorten the bone.
            if capture and fraction > 0 and fraction < 1 and not (loaded and i == parents.size() - 1):
                v = q.normalized() * Vector3.UP * _position(offsets[i], 0).length()
            v = points[parent] + world[parent] * v
            q = (world[parent] * q).normalized()
        world.append(q)
        if loaded and i == parents.size() - 1:
            v += q * Vector3.UP * (prop_length * 0.5)
        points.append(v)
    return points
