"""Read only the skeletal animation subset written by ActionFigure Studio."""

from dataclasses import dataclass
import json
import math
import struct


MAX_BYTES = 8 * 1024 * 1024
MAX_KEYS = 601
MAX_NODES = 81
# Longer recordings share a sample budget and can use an irregular clock.
# Worker replies and ordinary GLBs keep their original limits.
MAX_CAPTURE_BYTES = 256 * 1024 * 1024
MAX_CAPTURE_KEYS = 108001
MAX_CAPTURE_SECONDS = 86400


@dataclass(frozen=True)
class _Samples:
    """A validated packed track. Unpack only the requested sample."""

    data: memoryview
    layout: struct.Struct

    def __len__(self):
        return len(self.data) // self.layout.size

    def __iter__(self):
        return self.layout.iter_unpack(self.data)

    def __getitem__(self, key):
        if not -len(self) <= key < len(self):
            raise IndexError("Sample out of range")
        return self.layout.unpack_from(self.data, key * self.layout.size)


@dataclass(frozen=True)
class Bone:
    name: str
    parent: int


@dataclass(frozen=True)
class Track(Bone):
    translations: _Samples
    rotations: _Samples
    prop_length: float | None


@dataclass(frozen=True)
class Clip:
    times: tuple[float, ...]
    tracks: tuple[Track, ...]
    capture: bool = False
    video_pads: tuple[int, ...] = ()


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _integer(value, upper):
    _require(type(value) is int and 0 <= value <= upper, "Invalid index, count or offset")
    return value


def _at(values, index):
    _require(isinstance(values, list), "Expected an array")
    return values[_integer(index, len(values) - 1)]


def _unique(entries):
    result = dict(entries)
    _require(len(entries) == len(result), "Duplicate GLB metadata field")
    return result


def _chunks(data):
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    _require(magic == b"glTF" and version == 2 and size == len(data) <= MAX_CAPTURE_BYTES,
             "Expected a GLB 2.0 file no larger than 256 MiB")
    _require(kind == b"JSON" and length % 4 == 0 and length <= 1024 * 1024, "Invalid JSON chunk")
    offset = 20 + length
    byte_count, kind = struct.unpack_from("<I4s", data, offset)
    _require(kind == b"BIN\0" and byte_count % 4 == 0 and offset + 8 + byte_count == size,
             "Invalid embedded animation data")
    doc = json.loads(data[20:offset].decode("utf-8"), object_pairs_hook=_unique)
    extras = doc["asset"].get("extras", {})
    _require(isinstance(extras, dict), "Invalid Studio asset metadata")
    capture = "actionFigureCapture" in extras
    if capture:
        marker = extras["actionFigureCapture"]
        _require(isinstance(marker, dict) and set(marker) == {"version", "loop"} and
                 type(marker["version"]) in (int, float) and marker["version"] == 1 and
                 marker["loop"] is False, "Invalid non-looping capture metadata")
    else:
        _require(size <= MAX_BYTES, "Expected a Studio clip no larger than 8 MiB")
    return doc, memoryview(data)[offset + 8:], capture


def _accessor(doc, binary, index, kind, limit):
    acc = _at(doc["accessors"], index)
    _require(acc["type"] == kind and acc["componentType"] == 5126 and
             not acc.get("normalized") and "sparse" not in acc, "Expected dense float32 samples")
    view = _at(doc["bufferViews"], acc["bufferView"])
    _require(view["buffer"] == 0 and "byteStride" not in view, "Expected contiguous data")
    start = _integer(view.get("byteOffset", 0), len(binary))
    end = start + _integer(view["byteLength"], len(binary))
    offset = start + _integer(acc.get("byteOffset", 0), len(binary))
    count = _integer(acc["count"], limit)
    unpacker = struct.Struct({"SCALAR": "<f", "VEC3": "<3f", "VEC4": "<4f"}[kind])
    stop = offset + count * unpacker.size
    _require(count >= 2 and offset % 4 == 0 and stop <= end <= len(binary),
             "Sample data outside the buffer view")
    values = _Samples(binary[offset:stop], unpacker)
    bound = MAX_CAPTURE_SECONDS if kind == "SCALAR" else 1000
    _require(all(math.isfinite(n) and abs(n) <= bound for row in values for n in row),
             "Nonfinite or out-of-range samples")
    if kind == "VEC4":
        _require(all(abs(math.hypot(*q) - 1) < 1e-4 for q in values), "Non-unit rotation")
    return values


def _video_pads(animation, extras, tracks):
    """Resolve only complete, unbranched support chains in Studio video motion."""
    name = animation.get("name")
    tag = " · Video motion"
    if not isinstance(name, str) or not name.endswith(tag):
        return ()
    rigs = ("Human", "Dinosaur", "Crocodile", "Cheetah", "Giraffe", "Elephant")
    loaded = tracks[-1].prop_length is not None
    n = len(tracks) - int(loaded)
    if any(t.prop_length is not None for t in tracks[:n]):
        return ()
    custom = "actionFigureRig" in extras
    if custom:
        design = extras["actionFigureRig"]
        if not isinstance(design, dict):
            return ()
        species = design.get("species")
        sources = design.get("sources")
        if (type(species) is not int or not 0 <= species < len(rigs) or
                not isinstance(sources, list) or len(sources) != n or
                not all(type(index) is int and -1 <= index < MAX_NODES for index in sources)):
            return ()
        if loaded and (type(design.get("grip")) is not int or design["grip"] != tracks[-1].parent):
            return ()
        canonical = [s for s in sources if s >= 0]
        if (sources[:3] != [0, 1, 2] or sources[:len(canonical)] != canonical or
                canonical != sorted(set(canonical))):
            return ()
    else:
        if name[:-len(tag)] not in rigs:
            return ()
        species = rigs.index(name[:-len(tag)])
        sources = list(range(n))

    children = [[] for _ in tracks]
    for j, track in enumerate(tracks[1:], start=1):
        children[track.parent].append(j)
    pads = []
    for pad in ((6, 15) if species < 2 else (6, 11, 16, 21)):
        if sources.count(pad) != 1:
            return ()
        i = sources.index(pad)
        if i < 3 or sources[i-3:i+2] != list(range(pad-3, pad+2)):
            return ()
        if not custom:
            side = "Left" if pad < 15 else "Right"
            roles = (("hip", "knee", "ankle", "foot", "toe") if pad in (6, 15, 16)
                     else ("shoulder", "elbow", "wrist", "paw", "claw"))
            if any(track.name != f"{side} {role}" for track, role in zip(tracks[i-3:i+2], roles)):
                return ()
        # Rotating a bend, ankle or sole must never displace an unrelated
        # branch, even when a hand-authored file advertises video metadata.
        if tracks[i-2].parent != i-3 or any(children[j] != [j+1] for j in range(i-2, i+1)):
            return ()
        if children[i+1]:
            return ()
        pads.append(i)
    return tuple(pads)


def _parse(doc, binary, capture, expected_name=None):
    _require(doc["asset"]["version"] == "2.0" and doc["asset"]["generator"] == "ActionFigure Studio",
             "Select a GLB exported by ActionFigure Studio")
    _require(not any(doc.get(k) for k in ("extensionsRequired", "meshes", "skins")),
             "Expected an animation-only Studio export")
    buffer, = doc["buffers"]
    size = _integer(buffer["byteLength"], len(binary))
    _require("uri" not in buffer and len(binary) - size <= 3, "Expected one embedded buffer")
    binary = binary[:size]
    nodes = doc["nodes"]
    _require(isinstance(nodes, list) and 2 <= len(nodes) <= MAX_NODES, "Invalid skeleton size")
    if "scenes" in doc:
        scene, = doc["scenes"]
        _require(scene["nodes"] == [0] and doc.get("scene", 0) == 0, "Expected one rooted scene")
    parents = [-1] * len(nodes)
    names = set()
    for i, node in enumerate(nodes):
        name = node["name"]
        _require(isinstance(name, str) and name.isprintable() and name.strip() and len(name.encode()) <= 63
                 and name not in names, "Invalid or duplicate bone name")
        names.add(name)
        _require(not any(k in node for k in ("matrix", "scale", "mesh", "skin")),
                 "Unsupported node transform or mesh")
        for child in node.get("children", []):
            _integer(child, len(nodes) - 1)
            _require(i < child and parents[child] == -1, "Expected a parent-first tree")
            parents[child] = i
    _require(parents.count(-1) == 1, "Expected a single root")

    animation, = doc["animations"]
    if expected_name is not None:
        _require(animation.get("name") == expected_name, "Unexpected GLB motion or rig")
    _require(len(animation["channels"]) == 2 * len(nodes), "Incomplete skeletal animation")
    times_index = animation["samplers"][0]["input"]
    limit = MAX_CAPTURE_KEYS if capture else MAX_KEYS
    times = tuple(v for v, in _accessor(doc, binary, times_index, "SCALAR", limit))
    _require(times[0] == 0 and times[-1] <= (MAX_CAPTURE_SECONDS if capture else 120) and
             all(b - a >= 0.0001 for a, b in zip(times, times[1:])), "Invalid sample times")
    if capture:
        _require(size == 4 * (1 + 7 * len(nodes)) * len(times), "Invalid capture payload size")
    channels = {}
    for channel in animation["channels"]:
        sampler = _at(animation["samplers"], channel["sampler"])
        _require(sampler["input"] == times_index and sampler.get("interpolation", "LINEAR") == "LINEAR",
                 "Expected one shared timeline with linear interpolation")
        target = channel["target"]
        i = _integer(target["node"], len(nodes) - 1)
        path = target["path"]
        _require(path in ("translation", "rotation") and (i, path) not in channels,
                 "Unknown or duplicate channel")
        kind = "VEC3" if path == "translation" else "VEC4"
        samples = _accessor(doc, binary, sampler["output"], kind, len(times))
        _require(len(samples) == len(times), "Mismatched key count")
        channels[i, path] = samples

    tracks = []
    has_prop = False
    for i, node in enumerate(nodes):
        length = None
        # A custom branch may use a descriptive name such as “Prop mount”.
        # Only the actual terminal accessory has a length in node extras.
        if node["name"] in ("Prop Sword", "Prop Stone", "Prop Fish", "Prop Grass", "Prop Tree"):
            length = node["extras"]["length"]
            _require(type(length) in (int, float) and 0.0001 <= length <= 100 and
                     not has_prop and not node.get("children") and i > 0, "Invalid prop")
            _require(all(math.hypot(*v) < 1e-6 for v in channels[i, "translation"]), "Detached prop")
            has_prop = True
        tracks.append(Track(node["name"], parents[i], channels[i, "translation"],
                            channels[i, "rotation"], length))
    return Clip(times, tuple(tracks), capture,
                _video_pads(animation, doc["asset"]["extras"], tracks) if capture else ())


def read_clip(path):
    with open(path, "rb") as source:
        size = source.seek(0, 2)
        _require(28 <= size <= MAX_CAPTURE_BYTES, "Invalid ActionFigure GLB size")
        source.seek(0)
        data = source.read(size + 1)
        _require(len(data) == size, "The GLB changed during import")
    return decode_clip(data)


def decode_clip(data, *, expected_name=None):
    """Validate the exact bytes that will be imported or published."""
    try:
        _require(len(data) <= MAX_CAPTURE_BYTES, "ActionFigure GLB exceeds 256 MiB")
        # Packed tracks outlive this call. Own a snapshot of mutable inputs.
        return _parse(*_chunks(bytes(data)), expected_name=expected_name)
    except (AttributeError, IndexError, KeyError, TypeError, RecursionError, struct.error) as exc:
        raise ValueError("Malformed ActionFigure clip") from exc
