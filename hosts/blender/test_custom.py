"""Exercise named, reparented-grip designs through the packaged Blender sidebar."""

from copy import deepcopy
import json
from math import floor
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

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


def custom_take(species, acting):
    take = json.loads(worker._run(exe, "actionfigure-physics", [species, "--design"]))
    design = take["design"]
    design["name"] = f"Écho {species}"
    bones = design["bones"]
    for bone in bones:
        bone["name"] = "Δ " + bone["name"]
    bones.append({"name": "Prise θ", "source": -1, "parent": design["grip"],
                  "offset": [.04, 0, .03], "radius": .015, "mass": .030123456789, "scale": 1})
    tip = len(bones) - 1
    design["grip"] = tip
    take["keys"] = [{"joint": tip, "step": 0, "degrees": [0, 0, 0]},
                    {"joint": tip, "step": 48, "degrees": [0, 2, 0]}]
    take["physics"].update(muscleOnly=True, assisted=False)
    take["acting"] = acting
    return take


def compare_endpoints(obj, clip, bones, times, samples):
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    lengths, poses = addon._poses(clip)
    require([(b.name, b.parent) for b in bones] == [(b.name, b.parent) for b in clip.tracks], "GLB hierarchy")
    require(len(samples) == len(poses) == len(times), "Unexpected frame count")
    peak = 0.0
    for seconds, sample, pose in zip(times, samples, poses):
        frame = obj.animation_data.action.frame_range[0] + seconds * fps
        scene.frame_set(floor(frame), subframe=frame % 1)
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        for i, bone in enumerate(bones):
            current = evaluated.pose.bones[bone.name]
            endpoint = current.tail if i else current.head
            baked = pose[i].translation
            if i:
                baked = baked + pose[i].to_3x3().col[1] * lengths[i]
            peak = max(peak, (sample[i] - endpoint).length, (sample[i] - baked).length)
    require(peak < .0001, f"Custom Action or GLB mismatch of {peak} m")
    return peak


def run_case(folder, state, species, acting):
    ops = bpy.ops.actionfigure
    path = folder / "custom.af.json"
    glb = folder / "custom.glb"
    take = custom_take(species, acting)
    design = take["design"]
    path.write_bytes(muscles._encode(take))
    ops.open_project(filepath=str(path))
    require(muscles._snapshot(state) == take, "Project changed on import")
    require(state.monitor_joint == "Δ Left ankle", "Remapped monitor")
    ops.presets(anatomy=True)
    require(muscles._snapshot(state)["design"] == design, "Presets lost design")
    ops.presets(anatomy=False)
    skeleton = muscles._skeleton(state)
    routes = muscles._snapshot(state)["muscles"]
    slack = max(abs(muscles._fit(m, skeleton) - m["restLength"]) for m in routes)
    require(slack < 1e-6, f"Neutral slack mismatch {slack} m")
    ops.route(operation="ADD")
    muscle = state.routes[state.index]
    muscle.name = "Tip pull"
    muscle.origin = design["bones"][design["bones"][-1]["parent"]]["name"]
    muscle.insertion = "Prise θ"
    muscle.excitation, muscle.capacity = .15, 1
    ops.route(operation="FIT")
    updated = muscles._snapshot(state)
    require(updated["keys"] == take["keys"], "Lost keyed branch")
    require(updated["muscles"][-1]["insertion"]["joint"] == design["grip"], "Wrong insertion")
    ops.save_profile(filepath=str(path))
    ops.open_project(filepath=str(path))
    require(muscles._snapshot(state) == updated == json.loads(path.read_bytes()), "Saved design changed")
    state.monitor_joint = "Prise θ"
    state.monitor_grip = acting
    ops.refresh_drive()
    require(len(muscles._cached_trace(exe, state).samples) == worker.STEPS, "Missing custom trace")
    raw = worker._run(exe, "actionfigure-physics", ["--project", str(path), "--bake"],
                      bake=(species, acting, 1, len(design["bones"])))
    bones, times, points = worker._parse_physics(raw, species, acting, 1, False, design=design)
    ops.floor_peak()
    force, tick, seconds = muscles._cached_peak(exe, state)
    force_index = worker.PHYSICS_HEADER.split(",").index("floor_z_N")
    sampled = max(float(row.split(b",")[force_index]) for row in raw.splitlines()[1:])
    # Particle CSV carries 15 significant digits. The peak retains all 17.
    require(force >= sampled * (1 - 1e-14) and tick > 0 and 0 < seconds <= times[-1] + 1e-12,
            f"Floor peak {force} N at {tick} ({seconds} s), sampled {sampled} N")
    bpy.context.scene.frame_set(1)
    ops.bake()
    obj = bpy.context.active_object
    require(design["name"] in obj.name, "Lost rig identity")
    ops.export_glb(filepath=str(glb))
    peak = compare_endpoints(obj, addon.read_clip(glb), bones, times, points)
    action, armature = obj.animation_data.action, obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.actions.remove(action)
    bpy.data.armatures.remove(armature)
    ops.pose_key(operation="RESET")
    require(muscles._cached_peak(exe, state) is None, "Stale solver peak after editing")
    for movement in ("jump", "leap"):
        state.movement = movement
        ops.export_glb(filepath=str(glb))
        tracks = addon.read_clip(glb).tracks
        require([(t.name, t.parent) for t in tracks] == [(b.name, b.parent) for b in bones],
                f"Lost {movement} hierarchy for {species}")
    return peak, slack


def check_rejection(folder, state):
    ops = bpy.ops.actionfigure
    before = muscles._snapshot(state)
    path = folder / "broken.af.json"
    for change in ("duplicate", "parent", "driver", "null", "profile"):
        bad = deepcopy(before)
        bones = bad["design"]["bones"]
        if change == "duplicate":
            bones[-1]["name"] = bones[0]["name"]
        elif change == "parent":
            bones[-1]["parent"] = len(bones)
        elif change == "driver":
            bones[1]["source"] = 0
        elif change == "null":
            bad["design"] = None
        else:
            del bad["design"]
        path.write_bytes(muscles._encode(bad))
        try:
            (ops.open_profile if change == "profile" else ops.open_project)(filepath=str(path))
        except RuntimeError:
            pass
        else:
            raise AssertionError(f"Accepted {change}")
        require(muscles._snapshot(state) == before, "Rejected input changed scene")
    ops.presets(original=True)
    require(not state.design_json and not state.pose_keys, "Failed to return to built-in rig")


def check_creation(folder, state):
    ops = bpy.ops.actionfigure
    state.species = "human"
    ops.presets()
    ops.pose_key(operation="ADD")
    state.pose_keys[0].y = .125
    state.speed = .9375
    original = muscles._snapshot(state)
    ops.create_rig(rig_name="Northwind", size=1.05)
    require(state.design_name == "Northwind" and not state.pose_keys, "Template editing leaked")
    state.drive, state.acting = "MUSCLES", True
    state.point, state.scale = len(state.joints), .7
    ops.presets()
    state.design_bone = "Right hand"
    previous = muscles._snapshot(state)
    for kwargs in ({"add_child": True, "segment": "Chest"},
                   {"add_child": True, "segment": "Bad", "offset": (0, 0, 0)}):
        try:
            ops.design_bone(**kwargs)
        except RuntimeError:
            pass
        else:
            raise AssertionError("Accepted bad branch")
        require(muscles._snapshot(state) == previous, "Failed edit mutated design")
    ops.design_bone(add_child=True, segment="Socket", offset=(.04, 0, .02), make_grip=True)
    require(state.point == len(state.joints) == 25, "Prop drive lost its target")
    ops.pose_key(operation="ADD")
    state.pose_keys[0].joint = "Socket"
    state.routes[0].insertion = "Socket"
    ops.design_bone(segment="Cutlass", mass=.075, offset=(.04, 0, .06), refit=True)
    require(state.pose_keys[0].joint == state.routes[0].insertion == "Cutlass", "Lost renamed bone")
    custom = muscles._snapshot(state)
    require(custom["design"]["grip"] == 24 and custom["keys"][0]["joint"] == 24, "Bad socket")
    require(abs(muscles._fit(custom["muscles"][0], muscles._skeleton(state)) -
                custom["muscles"][0]["restLength"]) < 1e-6, "Stale custom slack")
    ops.export_glb(filepath=str(folder / "new.glb"))
    ops.presets(original=True)
    require(muscles._snapshot(state) == original, "Lost template edits")
    ops.resume_rig()
    require(muscles._snapshot(state) == custom, "Custom slot leaked or was lost")
    ops.create_rig(rig_name="Second rig")
    require(state.design_name == "Second rig", "Missing second custom rig")
    ops.resume_rig()
    require(muscles._snapshot(state) == custom, "Switching designs lost edits")
    ops.presets(original=True)
    external = deepcopy(custom)
    external["speed"] = .875
    path = folder / "external.af.json"
    path.write_bytes(muscles._encode(external))
    ops.open_project(filepath=str(path))
    state.stored_index = state.stored.find("Human / Northwind")
    ops.resume_rig()
    require(muscles._snapshot(state) == custom, "Opening a namesake overwrote scene edits")
    ops.resume_rig()
    require(muscles._snapshot(state) == external, "Lost independently imported namesake")
    print("Passed template isolation, rig creation, branch, rename, neutral refit, grip and resume")


def check_capacity(folder, state):
    ops = bpy.ops.actionfigure
    data = custom_take("human", True)
    bones = data["design"]["bones"]
    for i in range(len(bones), 80):
        bones.append({"name": f"Prop mount {i}", "source": -1, "parent": 20,
                      "offset": [.1 + i / 500, .01, .07], "radius": .004, "mass": .003, "scale": 1})
    data["design"]["grip"] = 79
    path = folder / "capacity.af.json"
    path.write_bytes(muscles._encode(data))
    ops.open_project(filepath=str(path))
    state.monitor_grip = True
    state.point = 80
    ops.refresh_drive()
    require(len(muscles._cached_trace(exe, state).samples) == worker.STEPS, "Missing full-capacity trace")
    glb = folder / "capacity.glb"
    ops.export_glb(filepath=str(glb))
    tracks = addon.read_clip(glb).tracks
    require(len(tracks) == 81 and tracks[-1].parent == 79, "Invalid full-capacity GLB grip")
    before = muscles._snapshot(state)
    try:
        ops.design_bone(add_child=True, segment="Overflow")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Accepted a rig over 80 joints")
    require(muscles._snapshot(state) == before, "Overflow changed project")
    print("Passed 80 joints with prop, grip trace and overflow rejection")


def main():
    addon.register()
    try:
        bpy.context.window_manager.af_engine = exe
        state = bpy.context.scene.actionfigure
        with TemporaryDirectory() as temp:
            check_creation(Path(temp), state)
            cases = [run_case(Path(temp), state, species, acting)
                     for species in muscles.SPECIES for acting in (False, True)]
            check_rejection(Path(temp), state)
            check_capacity(Path(temp), state)
            print(f"Passed {len(cases)} custom projects, presets, traces, Walk Actions and walk/jump/leap GLBs. "
                  f"Peak endpoint error {max(p for p, _ in cases):.9f} m, "
                  f"slack error {max(s for _, s in cases):.9f} m")
    finally:
        addon.unregister()


if __name__ == "__main__":
    main()
