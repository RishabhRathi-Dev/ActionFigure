"""Run inside a background factory Blender against one or more Studio GLBs."""

import json
import math
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import bpy
from mathutils import Quaternion, Vector

archive = Path(__file__).resolve().parents[2] / "out" / "ActionFigure-Blender.zip"
sys.path.insert(0, str(archive))
import actionfigure_glb as addon


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def blender_point(point):
    return Vector((point.x, -point.z, point.y))


def test_pose(path):
    clip = addon.read_clip(path)
    scene = bpy.context.scene
    scene.frame_set(7)
    result = bpy.ops.import_scene.actionfigure(filepath=str(path))
    require("FINISHED" in result, "Operator failed")
    obj = bpy.context.active_object
    require(obj.type == "ARMATURE" and len(obj.data.bones) == len(clip.tracks), "Missing bones")
    require(obj.animation_data and obj.animation_data.action, "Missing Action")
    maximum = 0.0
    for key, time in enumerate(clip.times):
        frame = 7 + time * scene.render.fps / scene.render.fps_base
        scene.frame_set(math.floor(frame), subframe=frame % 1)
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        worlds = []
        for i, track in enumerate(clip.tracks):
            x, y, z, w = track.rotations[key]
            rotation = Quaternion((w, x, y, z)).normalized()
            point = Vector(track.translations[key])
            if i:
                parent_point, parent_rotation = worlds[track.parent]
                point = parent_point + parent_rotation @ point
                rotation = parent_rotation @ rotation
            worlds.append((point, rotation))
            bone = evaluated.pose.bones[track.name]
            expected_x = blender_point(rotation @ Vector((1, 0, 0)))
            require((expected_x - bone.matrix.to_3x3().col[0]).length < 1e-4,
                    f"{track.name} roll differs at {frame}")
            if track.prop_length is not None or not i:
                tip = point + rotation @ Vector((0, track.prop_length or 0.12, 0))
                head = point
            else:
                head, tip = parent_point, point
            for expected, actual in ((head, bone.head), (tip, bone.tail)):
                error = (blender_point(expected) - actual).length
                require(error < 0.0001, f"{path} {track.name} at {frame}: {error} m")
                maximum = max(error, maximum)
    print(f"{path.name} {len(clip.tracks)} bones, {len(clip.times)} keys, max error {maximum:.8g} m")
    return obj


def malformed(data):
    yield data[:32]
    size, = struct.unpack_from("<I", data, 12)
    json_bytes = data[20:20 + size]
    chunk = data[20 + size:]
    yield data[:28 + size] + struct.pack("<f", math.nan) + data[32 + size:]
    for change in (
        lambda doc: doc["nodes"][-1].update(children=[0]),
        lambda doc: doc["nodes"][1].update(name=doc["nodes"][0]["name"]),
        lambda doc: doc["buffers"][0].update(uri="sidecar.bin"),
        lambda doc: doc["bufferViews"][0].update(byteOffset=len(data)),
        lambda doc: doc["animations"][0]["channels"].pop(),
    ):
        doc = json.loads(json_bytes)
        change(doc)
        encoded = json.dumps(doc).encode()
        encoded += b" " * (-len(encoded) % 4)
        yield (struct.pack("<4sIII4s", b"glTF", 2, 20 + len(encoded) + len(chunk), len(encoded), b"JSON")
               + encoded + chunk)


def test_rollback(path):
    def state():
        return (len(bpy.data.objects), len(bpy.data.actions), len(bpy.data.armatures),
                bpy.context.active_object, set(bpy.context.selected_objects), bpy.context.mode)

    original = state()
    with TemporaryDirectory() as folder:
        broken = Path(folder) / "invalid.glb"
        for i, data in enumerate(malformed(path.read_bytes())):
            broken.write_bytes(data)
            try:
                addon.import_take(bpy.context, broken)
            except ValueError:
                continue
            raise AssertionError(f"Malformed clip {i} accepted")
    require(state() == original, "Invalid clip changed the scene")
    with patch.object(addon, "_animate", side_effect=RuntimeError("Injected failure")):
        try:
            addon.import_take(bpy.context, path)
        except RuntimeError as exc:
            require(str(exc) == "Injected failure", "Unexpected failure during setup")
        else:
            raise AssertionError("Animation failure ignored")
    require(state() == original, "Import rollback left stale data or changed selection")


def main():
    paths = [Path(name).resolve() for name in sys.argv[sys.argv.index("--") + 1:]]
    require(paths, "Pass at least one Studio GLB after --")
    scene = bpy.context.scene
    scene.render.fps_base = 1.001
    source = bpy.context.active_object
    source.keyframe_insert("location", frame=1)
    original = source.animation_data.action
    addon.register()
    try:
        test_rollback(paths[0])
        rigs = [test_pose(path) for path in paths]
        rigs.append(test_pose(paths[0]))
        require(source.animation_data.action == original, "Replaced original Action")
        require(len({obj.animation_data.action for obj in rigs}) == len(rigs), "Reused an Action")
    finally:
        addon.unregister()


if __name__ == "__main__":
    main()
