"""Round-trip Studio physical projects and verify both Actions and exported GLBs."""

import json
from math import floor, isclose
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
exe = str(Path(args[0]).resolve())
archive = Path(args[1]).resolve() if len(args) > 1 else Path(__file__).resolve().parents[2] / "out/ActionFigure-Blender.zip"
sys.path.insert(0, str(archive))
import actionfigure_glb as addon
from actionfigure_glb import muscles, worker


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def rejected(call, reason):
    try:
        call()
    except (ValueError, RuntimeError) as exc:
        require(reason in str(exc), f"Expected {reason}, got {exc}")
    else:
        raise AssertionError(f"Missing rejection for {reason}")


def write(path, data):
    path.write_bytes(muscles._encode(data))


def make_take(species, acting):
    payload, bones, _ = worker.presets(exe, species, anatomy=True)
    routes = json.loads(payload)["muscles"]
    head = next(i for i, b in enumerate(bones) if b.name == "Head")
    routes[0]["name"] = "膝の曲げ / Left knee"
    keys = [{"joint": head, "step": 0, "degrees": [0, 0, 0]},
            {"joint": head, "step": 43, "degrees": [.521213323, 1.145124332, 2.32323232]},
            {"joint": 1, "step": 40, "degrees": [0, .04, 0]},
            {"joint": 1, "step": 75, "degrees": [-.01, .01, .02]},
            {"joint": 7, "step": 74, "degrees": [0, 0, 0]},
            {"joint": 7, "step": 88, "degrees": [0, -10, 0]},
            {"joint": 7, "step": 99, "degrees": [0, 0, 0]}]
    physics = {"movement": 0, "load": 1, "strength": 1, "friction": .8, "gravity": 9.75,
               "assisted": False, "muscleOnly": True, "capacity": 1, "kick": 0,
               "condition": {"point": 4, "channel": 2, "scale": .9777777, "responseMs": 2.3343444}}
    return {"version": 1, "species": muscles.SPECIES.index(species), "stride": 1, "lift": 1, "action": 1,
            "speed": .9375412345, "travel": acting, "acting": acting, "keys": keys,
            "muscles": routes, "physics": physics, "preview": "physics"}


def check_glb(source, state, bones, times, points):
    output = source.with_name("θ-trial.glb")
    scene = bpy.context.scene
    before = (len(bpy.data.objects), len(bpy.data.actions), bpy.context.active_object, scene.frame_current_final)
    require("FINISHED" in bpy.ops.actionfigure.export_glb(filepath=str(output)), "Export failed")
    after = (len(bpy.data.objects), len(bpy.data.actions), bpy.context.active_object, scene.frame_current_final)
    require(before == after, "Export changed the scene")
    clip = addon.read_clip(output)
    require([(t.name, t.parent) for t in clip.tracks] == [(b.name, b.parent) for b in bones], "Different bones")
    require(len(clip.times) == len(times) and all(isclose(a, b, rel_tol=1e-7)
            for a, b in zip(clip.times, times)), "Different GLB timing")
    lengths, poses = addon._poses(clip)
    peak = 0.0
    for sample, pose in zip(points, poses):
        for i, transform in enumerate(pose):
            endpoint = transform.translation
            if i:
                endpoint = endpoint + transform.to_3x3().col[1] * lengths[i]
            peak = max(peak, (sample[i] - endpoint).length)
    require(peak < .0001, f"GLB pose or prop mismatch of {peak} m")
    return peak


def check_motions(source, state):
    bpy.ops.actionfigure.pose_key(operation="RESET")
    peak = 0.0
    # Exercise both root-motion settings for every rig and prop state.
    state.travel = not state.travel
    for motion, cycles in (("walk", 5), ("jump", 1), ("leap", 1)):
        state.movement = motion
        state.cycles = cycles
        write(source, muscles._snapshot(state))
        raw = worker._run(exe, "actionfigure-physics", ["--project", str(source), "--bake"],
                          bake=(state.species, state.acting, cycles))
        samples = worker._parse_physics(raw, state.species, state.acting, 1, False, cycles)
        peak = max(peak, check_glb(source, state, *samples))
    return peak


def check_bake(source, state, take):
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    scene.frame_set(7)
    # This independent CLI preview reads the original file, before RNA.
    raw = worker._run(exe, "actionfigure-physics", ["--project", str(source), "--bake"])
    bones, times, points = worker._parse_physics(raw, state.species, state.acting, 1, False)
    baseline = worker._run(exe, "actionfigure-physics", [state.species, "walk"])
    _, nominal, _ = worker._parse_physics(baseline, state.species, False, 1, True)
    require(isclose(times[-1] * take["speed"], nominal[-1]), "Wrong retiming")
    travel = points[-1][0].x - points[0][0].x
    require(travel > .1 if state.travel else abs(travel) < .1, "Wrong root motion")
    require("FINISHED" in bpy.ops.actionfigure.bake(), "Cannot bake the project")
    obj = bpy.context.active_object
    action = obj.animation_data.action
    first, last = action.frame_range
    require(first == 7 and abs(last - (7 + times[-1] * fps)) < .00001, "Wrong Action duration")
    peak = 0.0
    for seconds, sample in zip(times, points):
        frame = first + seconds * fps
        scene.frame_set(floor(frame), subframe=frame % 1)
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        for index, bone in enumerate(bones):
            actual = evaluated.pose.bones[bone.name]
            target = actual.tail if index else actual.head
            peak = max(peak, (sample[index] - target).length)
    require(peak < .0001, f"Pose or prop mismatch of {peak} m")
    armature = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.actions.remove(action)
    bpy.data.armatures.remove(armature)
    return max(peak, check_glb(source, state, bones, times, points))


def check_take(folder, state, species, acting):
    ops = bpy.ops.actionfigure
    take = make_take(species, acting)
    source, destination = folder / "θ-project.af.json", folder / "output.af.json"
    write(source, take)
    require("FINISHED" in ops.open_project(filepath=str(source)), "Cannot load Studio project")
    require(state.species == species and state.pose_keys[1].joint == "Head", "Wrong rig or key")
    require("FINISHED" in ops.save_profile(filepath=str(destination)), "Cannot save complete project")
    require(json.loads(destination.read_bytes()) == take, "Lost project fields or numeric precision")
    error = check_bake(source, state, take)
    state.monitor_grip = acting
    state.monitor_joint = "Left knee"
    ops.refresh_drive()
    trace = muscles._cached_trace(exe, state)
    point = len(state.joints) if acting else state.joints.find("Left knee")
    expected = worker._run(exe, "actionfigure-physics", ["--project", str(source), "--trace", str(point)])
    require(trace.csv.replace(b"\r\n", b"\n") == expected.replace(b"\r\n", b"\n"), "Different trace input")
    state.pose_keys[1].x = .625
    require(muscles._cached_trace(exe, state) is None, "Editing a pose key left a stale monitor")
    ops.pose_key(operation="ADD")
    require(len(state.pose_keys) == 8 and state.key_index == 7, "Cannot add a key")
    ops.pose_key(operation="REMOVE")
    take["keys"][1]["degrees"][0] = .625
    ops.save_profile(filepath=str(destination))
    require(json.loads(destination.read_bytes()) == take, "Editing one field changed another")
    ops.pose_key(operation="CLEAR")
    require(not state.pose_keys, "Cannot remove pose keys")
    return max(error, check_motions(source, state))


def check_export_errors(folder, state):
    output = folder / "θ-trial.glb"
    valid = output.read_bytes()
    previous = b"keep this file"
    output.write_bytes(previous)
    before = muscles._snapshot(state)
    paths = []

    def export():
        return bpy.ops.actionfigure.export_glb(filepath=str(output))

    def simulate(path, program, args):
        project, temporary = Path(args[1]), Path(args[3])
        paths.extend((project, temporary))
        require(path == exe and program == "actionfigure-physics", "Wrong executable")
        require(args[0::2] == ["--project", "--glb"], "Unexpected GLB options")
        require(project.parent == temporary.parent != folder and not temporary.exists(), "Unprotected output")
        require(json.loads(project.read_bytes()) == before, "Changed project")
        if payload is not None:
            temporary.write_bytes(payload)
        return b""

    with patch.object(worker, "_run", side_effect=simulate):
        for payload, reason in ((None, "Expected one"), (b"bad", "Malformed"),
                                (valid.replace(b"Physics", b"Runtime"), "motion"),
                                (valid.replace(b"Pelvis", b"NoBody"), "hierarchy")):
            rejected(export, reason)
            require(output.read_bytes() == previous, "Invalid GLB replaced an existing file")
        payload = valid
        with patch.object(worker, "MAX_BYTES", len(valid) - 1):
            rejected(export, "exceeds")
    require(output.read_bytes() == previous and muscles._snapshot(state) == before, "Rejected GLB changed state")
    require(all(not p.parent.exists() for p in paths), "GLB temporary files leaked")
    with patch.object(worker, "_run", side_effect=AssertionError("Invalid path reached worker")):
        rejected(lambda: bpy.ops.actionfigure.export_glb(filepath=str(folder / "bad.af.json")), ".glb")


def check_errors(folder, state):
    ops = bpy.ops.actionfigure
    original = muscles._snapshot(state)
    objects = len(bpy.data.objects), len(bpy.data.actions)
    path = folder / "invalid.af.json"
    take = make_take("human", True)
    key = take["keys"][0]
    invalid = [
        ({"speed": 0}, "speed"), ({"review": {}}, "review"), ({"travel": 1}, "root motion"),
        ({"keys": [key] * 257}, "256"), ({"keys": [key, key]}, "Duplicate"),
        ({"keys": [{**key, "degrees": [0, 0, 181]}]}, "angle"),
        ({"keys": [{**key, "joint": 24}]}, "key joint"),
        ({"keys": [{**key, "step": True}]}, "key step"),
        ({"keys": [{**key, "step": 120}]}, "key step"),
        ({"physics": {**take["physics"], "gravity": 30.0001}}, "Gravity"),
        ({"physics": {**take["physics"], "movement": 1}}, "Jumps"),
        ({"physics": {"movement": 0}}, "Incomplete"),
    ]
    with patch.object(worker, "_run", side_effect=AssertionError("Invalid project reached worker")):
        for patch_data, reason in invalid:
            write(path, {**take, **patch_data})
            rejected(lambda: ops.open_project(filepath=str(path)), reason)
        path.write_bytes(b'{"version":1,"version":1}')
        rejected(lambda: ops.open_project(filepath=str(path)), "Duplicate")
        path.write_bytes(b"[" * 5000 + b"]" * 5000)
        rejected(lambda: ops.open_project(filepath=str(path)), "nesting")
    write(path, {**take, "muscles": [{**take["muscles"][0], "restLength": -1}]})
    rejected(lambda: ops.open_project(filepath=str(path)), "Slack")
    require(muscles._snapshot(state) == original, "Rejected project changed the editor")
    write(path, take)
    ops.open_project(filepath=str(path))
    state.pose_keys[1].step = 0
    rejected(lambda: ops.save_profile(filepath=str(path)), "Duplicate")
    rejected(lambda: ops.export_glb(filepath=str(folder / "invalid.glb")), "Duplicate")
    require(not (folder / "invalid.glb").exists(), "Invalid edit produced a clip")
    require(json.loads(path.read_bytes()) == take, "Rejected edit overwrote the project")
    state.pose_keys[1].step = 43
    state.movement = "leap"
    rejected(ops.bake, "Jumps")
    state.movement = "walk"
    require(muscles._snapshot(state) == take, "Switching motion erased the walk")
    with patch.object(worker, "MAX_REPLY", 80):
        rejected(ops.bake, "exceeds")
    state.movement = "jump"
    ops.pose_key(operation="RESET")
    reset = muscles._snapshot(state)
    require(reset["keys"] == [] and reset["speed"] == 1 and reset["physics"]["gravity"] == 9.81,
            "Jump retained a walk override")
    require(reset["muscles"] == take["muscles"] and reset["physics"]["condition"] == take["physics"]["condition"],
            "Resetting walk overrides changed other controls")
    for missing in ("muscles", "physics"):
        take.pop(missing)
    write(path, take)
    ops.open_project(filepath=str(path))
    require(not state.routes and state.drive == "GUIDED", "Incorrect initial take defaults")
    require(objects == (len(bpy.data.objects), len(bpy.data.actions)), "An invalid project mutated scene objects")


def main():
    addon.register()
    try:
        bpy.context.window_manager.af_engine = exe
        state = bpy.context.scene.actionfigure
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            peak = max(check_take(folder, state, species, acting)
                       for species in muscles.SPECIES for acting in (False, True))
            if len(args) > 2:
                captures = Path(args[2])
                maximum = 0.0
                for index in range(12):
                    source = folder / f"video-{index}.af.json"
                    source.write_bytes((captures / f"{index}.af.json").read_bytes())
                    take = json.loads(source.read_bytes())
                    require("FINISHED" in bpy.ops.actionfigure.open_project(filepath=str(source)),
                            "Cannot load captured motion")
                    require(state.species == muscles.SPECIES[index // 2] and state.acting == bool(index % 2)
                            and len(state.pose_keys) == len(take["keys"]) > 0, "Lost captured keys or rig")
                    maximum = max(maximum, check_bake(source, state, take))
                print(f"Passed 12 video transfers through Action and GLB. Peak endpoint error {maximum:.9f} m")
            check_export_errors(folder, state)
            check_errors(folder, state)
            print("Passed 12 keyed, retimed projects, bakes and drive traces and 48 GLB exports. "
                  f"Peak endpoint error {peak:.9f} m")
    finally:
        addon.unregister()


if __name__ == "__main__":
    main()
