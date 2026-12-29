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
from actionfigure_glb.reader import Clip, Track, _video_pads


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def blender_point(point):
    return Vector((point.x, -point.z, point.y))


def test_pose(path, worker_path=None, physics_path=None, *, long_capture=False):
    clip = addon.read_clip(path)
    scene = bpy.context.scene
    scene.frame_set(7)
    if long_capture:
        require(clip.capture and clip.times[-1] > 120, "Expected a long video GLB")
        scene.render.fps = 24
        if 7 + clip.times[-1] * scene.render.fps / scene.render.fps_base > 1048574:
            original = (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object)
            try:
                addon.import_take(bpy.context, path)
            except ValueError as exc:
                require("frame range" in str(exc), "Unexpected oversized timeline failure")
            else:
                raise AssertionError("Accepted a capture beyond the scene frame range")
            require(original == (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object),
                    "Frame range rejection changed the scene")
            scene.render.fps = math.floor((1048574 - 7) / clip.times[-1])
    if physics_path:
        continuous = path.parent.name == "Walks"
        stem = path.stem.removesuffix("-prop")
        species, trial = (stem, "anatomy") if continuous else stem.split("-", 1)
        calibrated = trial.startswith("anatomy")
        muscle_only = calibrated or trial.startswith("muscle")
        assisted = not muscle_only and not trial.startswith("free")
        motion = ("walk" if trial in {"free", "muscle", "anatomy"}
                  else trial.removeprefix("free-").removeprefix("muscle-").removeprefix("anatomy-"))
        require(motion in addon.worker.MOVEMENTS, "Unexpected physical trial name")
        if calibrated:
            bpy.context.window_manager.af_engine = physics_path
            state = scene.actionfigure
            state.species = species
            require("FINISHED" in bpy.ops.actionfigure.presets(), "Missing anatomy reference bones")
            profile = (path.with_suffix(".af.json") if continuous else
                       path.parent.parent / "Anatomy" / (species + ".af.json"))
            require("FINISHED" in bpy.ops.actionfigure.open_profile(filepath=str(profile)),
                    "Cannot load the matching Studio muscle profile")
            require(state.drive == "MUSCLES" and len(state.routes) >= 13, "Incomplete anatomy")
            if continuous:
                require(state.cycles == 5 and len(clip.times) == 601, "Short continuous walk")
            state.movement = motion
            state.acting = path.stem.endswith("-prop")
            result = bpy.ops.actionfigure.bake()
        else:
            result = bpy.ops.import_scene.actionfigure_physics(
                filepath=physics_path, species=species, movement=motion,
                assisted=assisted, muscle_only=muscle_only, acting=path.stem.endswith("-prop"))
    elif worker_path:
        result = bpy.ops.import_scene.actionfigure_worker(
            filepath=worker_path, species=path.stem.split("-")[0], acting=not path.stem.endswith("-walk"))
    else:
        result = bpy.ops.import_scene.actionfigure(filepath=str(path))
    require("FINISHED" in result, "Operator failed")
    obj = bpy.context.active_object
    if physics_path:
        require((" free" in obj.name) == (not assisted and not muscle_only), "Wrong assistance label")
        require((" muscles" in obj.name) == muscle_only, "Wrong muscle label")
    require(obj.type == "ARMATURE" and len(obj.data.bones) == len(clip.tracks), "Missing bones")
    require(obj.animation_data and obj.animation_data.action, "Missing Action")
    first, last = obj.animation_data.action.frame_range
    # Frame coordinates are stored as float32. Native CSV uses float64 seconds
    # while a GLB stores float32 seconds, so allow one ULP for that conversion.
    expected = 7 + clip.times[-1] * scene.render.fps / scene.render.fps_base
    rounded = struct.unpack("f", struct.pack("f", expected))[0]
    spacing = math.ldexp(1.0, math.frexp(rounded)[1] - 24)
    require(first == 7 and abs(last - rounded) <= (spacing if physics_path or worker_path else 0),
            "Timing changed")
    if clip.capture:
        require(not worker_path and not physics_path, "Video capture expected a direct GLB import")
        # Inspect every channel, including the prop. A simulated landing can
        # have a final stance quite different from the first video pose.
        layer = obj.animation_data.action.layers[0]
        for curve in layer.strips[0].channelbags[0].fcurves:
            keys = curve.keyframe_points
            require(len(keys) == len(clip.times), "Capture keys lost")
            for i in (1, len(keys) // 2, len(keys) - 2):
                t = 7 + clip.times[i] * (scene.render.fps / scene.render.fps_base)
                require(keys[i].co.x == struct.unpack("f", struct.pack("f", t))[0],
                        "Capture timestamp changed")
            require(curve.evaluate(last + 10) == keys[-1].co.y, "Capture did not hold its final pose")
    maximum = 0.0
    # Inspect every channel's key count and hold above. In the long-clip
    # stress test, spread dependency graph evaluations across the timeline.
    keys = range(len(clip.times))
    if long_capture:
        keys = sorted({0, 1, keys[-2], keys[-1], *keys[::max(1, len(keys) // 128)]})
    for key in keys:
        time = clip.times[key]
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
            if not (worker_path or physics_path):  # Direct routes export points without roll.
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
    route = "Physics" if physics_path else "Worker" if worker_path else "GLB"
    print(f"{route} {path.name} {len(clip.tracks)} bones, {len(clip.times)} keys, max error {maximum:.8g} m")
    return obj


def malformed(data):
    yield data[:32]
    size, = struct.unpack_from("<I", data, 12)
    json_bytes = data[20:20 + size]
    chunk = data[20 + size:]
    yield data[:28 + size] + struct.pack("<f", math.nan) + data[32 + size:]
    yield data[:32 + size] + struct.pack("<f", 0) + data[36 + size:]
    for change in (
        lambda doc: doc["nodes"][-1].update(children=[0]),
        lambda doc: doc["nodes"][1].update(name=doc["nodes"][0]["name"]),
        lambda doc: doc["buffers"][0].update(uri="sidecar.bin"),
        lambda doc: doc["bufferViews"][0].update(byteOffset=len(data)),
        lambda doc: doc["animations"][0]["channels"].pop(),
        lambda doc: doc["asset"].update(extras={"actionFigureCapture": {"version": True, "loop": False}}),
        lambda doc: doc["asset"].update(extras={"actionFigureCapture": {"version": 1, "loop": 0}}),
        lambda doc: doc["asset"].update(extras={"actionFigureCapture": {"version": 1, "loop": True}}),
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


def test_video_contacts():
    """Build a renamed, reduced biped with a free grip and two clear endpoint poses."""
    parents = (-1, 0, 1, 0, 3, 4, 5, 6, 0, 8, 9, 10, 11, 2, 13)
    sources = [*range(8), *range(12, 17), -1]
    tracks = [Track(f"Bone {i}" if i < 13 else ("Left paw" if i == 13 else "Prop Sword"),
                    parent, [], [], 1.0 if i == 14 else None) for i, parent in enumerate(parents)]
    times = (0.0, 0.4, 0.7, 1.0)
    for flip in (False, True, True, False):
        # Both toe and prop point through vertical between clear keys.
        angle = 1.0 if flip else -0.8
        swing = 0.6 if flip else -0.4
        points = [(0, 0.9, 0), (0, 1.05, 0), (0, 1.2, 0)]
        for z in (-0.15, 0.15):
            points.extend([(0, 0.9, z), (0.15, 0.49, z), (0.01, 0.17, z), (0.01, 0.15, z),
                           (0.01 + 0.18 * math.sin(angle), 0.15 - 0.18 * math.cos(angle), z)])
        points.extend([(0.4, 0.95, 0), (0.4 + math.sin(swing), 0.95 - math.cos(swing), 0)])
        worlds = []
        for i, track in enumerate(tracks):
            offset = Vector(points[i])
            world = Quaternion()
            if i:
                offset -= Vector(points[track.parent])
                world = Vector((0, 1, 0)).rotation_difference(offset)
                offset = worlds[track.parent].conjugated() @ offset
            worlds.append(world)
            q = worlds[track.parent].conjugated() @ world if i else world
            track.rotations.append((q.x, q.y, q.z, q.w))
            track.translations.append((0, 0, 0) if track.prop_length else tuple(offset))
    animation = {"name": "Renamed rig · Video motion"}
    metadata = {"actionFigureRig": {"species": 0, "grip": 13, "sources": sources}}
    pads = _video_pads(animation, metadata, tracks)
    require(pads == (6, 11), "Did not resolve reduced rig support chains")
    require(not _video_pads({"name": "Tracked poses"}, metadata, tracks), "Changed raw video")
    require(not _video_pads(animation, {}, tracks), "Guessed support roles from artist labels")
    for change in ({"grip": 2}, {"sources": sources[:-1] + [6]}, {"species": True}):
        extras = {"actionFigureRig": {**metadata["actionFigureRig"], **change}}
        require(not _video_pads(animation, extras, tracks), "Trusted ambiguous rig metadata")

    scene = bpy.context.scene
    scene.frame_set(7)
    rigs = []
    try:
        for supports in ((), pads):
            clip = Clip(times, tracks, True, supports)
            with patch.object(addon, "read_clip", return_value=clip):
                rigs.append(addon.import_take(bpy.context, "test-video.glb"))
        raw, fixed = rigs
        curves = [obj.animation_data.action.layers[0].strips[0].channelbags[0].fcurves
                  for obj in rigs]
        require(len(curves[0]) == len(curves[1]), "Added channels")
        editable = {fixed.pose.bones[tracks[i].name].path_from_id("rotation_quaternion")
                    for i in (4, 5, 6, 9, 10, 11, 14)}
        for a, b in zip(*curves):
            require([tuple(k.co) for k in a.keyframe_points] == [tuple(k.co) for k in b.keyframe_points],
                    "A contact edit changed saved poses or timestamps")
            require(all(k.interpolation == "LINEAR" for k in a.keyframe_points), "Changed raw playback")
            require(b.keyframe_points[1].interpolation == "LINEAR", "Changed clear interval")
            if b.data_path not in editable:
                require(all(k.interpolation == "LINEAR" for k in b.keyframe_points),
                        "Changed an unrelated channel")
        for i in range(1, 32):
            frame = 7 + times[1] * (i / 32) * scene.render.fps / scene.render.fps_base
            scene.frame_set(math.floor(frame), subframe=frame % 1)
            for j in (7, 12, 14):
                name = tracks[j].name
                if i == 16:
                    require(raw.pose.bones[name].tail.z < -0.01, "Missing control floor crossing")
                require(fixed.pose.bones[name].tail.z > -1e-5, f"{name} crossed the floor")
            prop = fixed.pose.bones["Prop Sword"]
            require((prop.head - fixed.pose.bones["Left paw"].tail).length < 1e-5 and
                    abs((prop.tail - prop.head).length - 1) < 1e-5, "Prop attachment or length changed")
    finally:
        for obj in rigs:
            data, action = obj.data, obj.animation_data.action
            bpy.data.objects.remove(obj, do_unlink=True)
            bpy.data.actions.remove(action)
            bpy.data.armatures.remove(data)


def test_worker(path):
    worker = addon.worker
    request = "AF1 457 human act --frames 120\n"
    for invalid_path in ("actionfigure-worker.exe", str(Path(__file__).resolve())):
        try:
            worker._request(invalid_path, request)
        except ValueError:
            continue
        raise AssertionError("Accepted an invalid worker path")
    with patch.object(worker, "MAX_REPLY", 128):
        try:
            worker._request(path, request)
        except ValueError as exc:
            require("exceeds" in str(exc), "Wrong response cap failure")
        else:
            raise AssertionError("Accepted oversized worker output")
    reply = worker._request(path, request)
    stale = worker._request(path, request + "AF1 456 human walk\n")
    require(stale.rstrip().endswith(b"AF1 456 ERROR stale"), "Worker accepted a stale request")
    original = (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object)
    with patch.object(worker, "_request", return_value=reply):
        try:
            bpy.ops.import_scene.actionfigure_worker(filepath=path, species="human", acting=True)
        except RuntimeError as exc:
            require("Stale" in str(exc), "Wrong rejection reason")
        else:
            raise AssertionError("Blender accepted a stale reply")
    require(original == (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object),
            "Stale reply changed the scene")
    for invalid in (reply[:-12], reply.replace(b"Pelvis", b"Jaw", 1),
                    reply.replace(b",sword,", b",fish,", 1), reply.replace(b",0,0,0,0", b",nan,0,0,0", 1)):
        try:
            worker._parse(invalid, 457, "sword", "Right hand")
        except ValueError:
            continue
        raise AssertionError("Accepted malformed worker output")
    result = bpy.ops.import_scene.actionfigure_worker(filepath=path, species="human", acting=True,
                                                     stride=1.2, lift=1.5, action=0.5, travel=True)
    require("FINISHED" in result, "Control extrema failed")
    obj = bpy.context.active_object
    first, last = obj.animation_data.action.frame_range
    locations = []
    for frame in (first, last):
        bpy.context.scene.frame_set(math.floor(frame), subframe=frame % 1)
        locations.append(obj.pose.bones["Pelvis"].head.x)
    require(abs(locations[1] - locations[0] - 1.2 * 1.06) < 1e-5, "Worker travel lost")


def test_physics(path):
    worker = addon.worker
    for invalid_path in ("actionfigure-physics.exe", str(Path(__file__).resolve())):
        try:
            worker.simulate(invalid_path, "human", "walk")
        except ValueError:
            continue
        raise AssertionError("Accepted an invalid physics executable")
    with patch.object(worker, "MAX_REPLY", 128):
        try:
            worker.simulate(path, "human", "jump")
        except ValueError as exc:
            require("exceeds" in str(exc), "Wrong physics response cap failure")
        else:
            raise AssertionError("Accepted oversized physics output")
    reply = worker._run(path, "actionfigure-physics", ["human", "jump", "--prop"])
    original = (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object)
    corrupt = []
    for column, invalid in ((0, "2"), (1, "nan"), (2, "Fake root"), (3, "42"), (4, "inf"),
                            (7, "1"), (8, "999"), (9, "0"), (12, "nan"), (20, "7")):
        rows = reply.decode("ascii").splitlines()
        fields = rows[1].split(",")
        fields[column] = invalid
        rows[1] = ",".join(fields)
        corrupt.append(("\n".join(rows) + "\n").encode("ascii"))
    corrupt.extend([reply[:-12], reply.replace(b"Prop centre", b"Prop other", 1)])
    for invalid in corrupt:
        try:
            worker._parse_physics(invalid, "human", True, 1, True)
        except ValueError:
            continue
        raise AssertionError("Accepted malformed physics data")
    with patch.object(worker, "_run", return_value=reply):
        try:
            worker.simulate(path, "human", "jump", acting=True, assisted=False)
        except ValueError as exc:
            require("Unexpected stance assistance" in str(exc), "Wrong guide mismatch rejection")
        else:
            raise AssertionError("Accepted a guided jump for an unassisted request")
    with patch.object(worker, "_run", return_value=corrupt[0]):
        try:
            bpy.ops.import_scene.actionfigure_physics(filepath=path, species="human",
                                                      movement="jump", acting=True)
        except RuntimeError as exc:
            require("Invalid physics sample" in str(exc), "Wrong physics rejection reason")
        else:
            raise AssertionError("Blender accepted a malformed physics clip")
    require(original == (len(bpy.data.armatures), len(bpy.data.actions), bpy.context.active_object),
            "Rejected physics trial changed the scene")
    result = bpy.ops.import_scene.actionfigure_physics(
        filepath=path, species="human", movement="walk", acting=True, load=2, action=0,
        stride=1.1, lift=1.1, strength=.9, friction=1.1, push=(.5, 0, 0))
    require("FINISHED" in result, "Custom physics controls failed")
    require("Prop Sword" in bpy.context.active_object.pose.bones, "Physical load disappeared")


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    long_capture = args[0:1] == ["--long-capture"]
    if long_capture:
        args = args[1:]
    worker_path = physics_path = None
    if "--physics" in args:
        physics_path = str(Path(args[args.index("--physics") + 1]).resolve())
        args = args[:args.index("--physics")]
    if "--worker" in args:
        worker_path = str(Path(args[args.index("--worker") + 1]).resolve())
        args = args[:args.index("--worker")]
    paths = [Path(name).resolve() for name in args]
    require(paths, "Pass at least one Studio GLB after --")
    scene = bpy.context.scene
    scene.render.fps_base = 1.001
    source = bpy.context.active_object
    source.keyframe_insert("location", frame=1)
    original = source.animation_data.action
    addon.register()
    try:
        if long_capture:
            for path in paths:
                rig = test_pose(path, long_capture=True)
                action = rig.animation_data.action
                data = rig.data
                bpy.data.objects.remove(rig, do_unlink=True)
                bpy.data.actions.remove(action)
                bpy.data.armatures.remove(data)
            return
        with patch.object(addon.worker, "_run", side_effect=AssertionError("GLB launched an executable")):
            test_rollback(paths[0])
            test_video_contacts()
            rigs = [test_pose(path) for path in paths]
            rigs.append(test_pose(paths[0]))
        if worker_path:
            test_worker(worker_path)
            rigs.extend(test_pose(path, worker_path) for path in paths)
        if physics_path:
            test_physics(physics_path)
            rigs.extend(test_pose(path, physics_path=physics_path) for path in paths)
        require(source.animation_data.action == original, "Replaced original Action")
        require(len({obj.animation_data.action for obj in rigs}) == len(rigs), "Reused an Action")
    finally:
        addon.unregister()


if __name__ == "__main__":
    main()
