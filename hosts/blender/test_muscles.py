"""Background Blender integration checks for the ActionFigure muscle editor."""

import json
from math import isclose
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
exe = Path(args[0]).resolve()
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


def check_rejections(state, profile):
    initial = muscles._snapshot(state)
    original = bpy.context.active_object
    count = len(bpy.data.actions)
    valid = profile.read_bytes()
    with patch.object(worker, "_run", side_effect=AssertionError("Invalid input reached the engine")):
        for key, value, reason in (
                ("species", True, "rig"), ("muscles", [None] * 33, "32"), ("version", 2, "version"),
                ("excitation", float("nan"), "Excitation"), ("onset", 1, "Onset"),
                ("onset", .999999999, "too short"),
                ("restLength", 0, "Slack"), ("origin", {"joint": 0, "fraction": 1}, "segment"),
                ("capacity", 100001, "Force"), ("name", " ", "route name"),
                ("activationTime", 0, "Response"), ("guide", {"joint": 99, "fraction": 1}, "guide")):
            invalid = json.loads(valid)
            target = invalid if key in invalid else invalid["muscles"][0]
            target[key] = value
            profile.write_text(json.dumps(invalid), encoding="utf-8")
            rejected(lambda: bpy.ops.actionfigure.open_profile(filepath=str(profile)), reason)
        profile.write_bytes(b" " * (worker.MAX_PROFILE + 1))
        rejected(lambda: bpy.ops.actionfigure.open_profile(filepath=str(profile)), "1 MiB")
        require(muscles._snapshot(state) == initial, "Invalid file partially replaced editor state")
        state.routes[0].release = 0
        rejected(bpy.ops.actionfigure.bake, "Onset")
        rejected(lambda: bpy.ops.actionfigure.save_profile(filepath=str(profile)), "Onset")
        require(profile.stat().st_size == worker.MAX_PROFILE + 1, "Invalid edit replaced an existing profile")
        state.routes[0].release = initial["muscles"][0]["release"]
        for condition in ((0, 4, 1, 2), (25, -1, 1, 2), (1, 6, 1, 2), (1, 1, 1, 51)):
            rejected(lambda: worker.simulate(str(exe), "human", "walk", assisted=False, muscle_only=True,
                                             condition=condition), "condition")
    require(original == bpy.context.active_object and count == len(bpy.data.actions),
            "Rejected profile changed scene or active selection")


def edit(state, species, profile):
    ops = bpy.ops.actionfigure
    state.species = species
    require("FINISHED" in ops.presets(), "Preset loading failed")
    expected = {"human": 9, "elephant": 11}.get(species, 10)
    require(len(state.routes) == expected, "Wrong preset count")
    state.acting = True
    state.point, state.channel, state.scale, state.response = len(state.joints), "1", .3, 3
    state.acting = False
    require((state.point, state.channel, state.scale, state.response) == (0, "-1", 1, 3),
            "Unloading retained a removed grip or reset the response")
    for i, route in enumerate(state.routes):
        state.index = i
        previous = route.restLength
        ops.route(operation="FIT")
        require(abs(previous - route.restLength) < 1e-5, "Reference fit differs from native preset")
    state.index = 0
    ops.route(operation="ADD")
    route = state.routes[state.index]
    route.name = "Timed pull"
    route.use_guide = True
    route.guide = "Chest"
    route.guide_fraction = .5
    route.origin_fraction = .4
    route.insertion_fraction = .65
    route.excitation = .05
    route.onset, route.release = .2, .7
    route.activationTime = .06
    route.stiffness, route.damping = .2, .01
    ops.route(operation="FIT")
    require(route.restLength > state.routes[0].restLength, "Guide was ignored in fit")
    state.drive, state.point, state.channel, state.scale, state.response = "MUSCLES", 4, "2", .97, 2.2
    original = muscles._snapshot(state)
    ops.save_profile(filepath=str(profile))
    require(json.loads(profile.read_bytes()) == original, "Saved settings differ")
    ops.route(operation="REMOVE")
    require(len(state.routes) == expected, "Remove left unexpected route count")
    ops.route(operation="CLEAR")
    ops.route(operation="ADD")
    require(len(state.routes) == 1 and not state.routes[0].use_guide, "Empty profile add failed")
    state.drive = "GUIDED"
    state.response, state.scale = 5, .2
    ops.open_profile(filepath=str(profile))
    require(muscles._snapshot(state) == original, "Profile failed to round-trip")
    if species == "human":
        check_rejections(state, profile)


def anatomy(state, species, profile):
    ops = bpy.ops.actionfigure
    state.species = species
    require("FINISHED" in ops.presets(anatomy=True), "Anatomical presets failed")
    expected = {"human": 13, "giraffe": 16}.get(species, 15)
    require(len(state.routes) == expected, "Missing anatomical routes")
    state.drive, state.response = "MUSCLES", 2
    route = state.routes[0]
    require(route.name == "Left knee" and isclose(route.excitation, .01, abs_tol=1e-8),
            "Missing demonstration pull")
    for i, current in enumerate(state.routes):
        state.index = i
        length = current.restLength
        ops.route(operation="FIT")
        require(abs(length - current.restLength) < 1e-5, "Anatomical slack differs from native fit")
    state.index = 0
    reference = route.capacity
    require(muscles._estimate_inputs(str(exe), state)[2:] == (15, 300), "Wrong prior or specific tension units")
    ops.estimate()
    require(isclose(reference, route.capacity, rel_tol=2e-7), "Estimate failed to recover native capacity")

    # A custom name should use the generic reference. At 60 degrees the axial
    # force is half the 300 N parallel-fibre result for 10 cm² of area.
    ops.route(operation="ADD")
    new = state.routes[state.index]
    require(muscles._estimate_inputs(str(exe), state) == (.106, 100, 0, 300), "Wrong custom fallback")
    ops.estimate(pennation_deg=60)
    require(abs(new.capacity - 150) < 1e-4, "Estimator units or pennation incorrect")
    if species == "human":
        for bad in (b'{"areaM2":0,"forceN":1}', b'{"areaM2":0.001,"forceN":100001}'):
            with patch.object(worker, "_run", return_value=bad):
                rejected(lambda: ops.estimate(mass_kg=.106, fibre_mm=100, pennation_deg=0, stress_kpa=300),
                         "force")
        rejected(lambda: ops.estimate(mass_kg=10000, fibre_mm=1, pennation_deg=0, stress_kpa=300),
                 "rejected")
        require(abs(new.capacity - 150) < 1e-4, "Bad estimate changed force")
        initial = muscles._snapshot(state)
        invalid = {**initial, "architecture": []}
        with patch.object(worker, "preset_document", return_value=json.dumps(invalid).encode()):
            rejected(lambda: ops.presets(anatomy=True), "one architecture")
        require(muscles._snapshot(state) == initial, "Invalid architecture replaced current routes")
    ops.save_profile(filepath=str(profile))
    saved = json.loads(profile.read_bytes())
    require("architecture" not in saved and "massKg" not in saved["muscles"][-1], "Estimator inputs leaked")
    ops.open_profile(filepath=str(profile))
    require(abs(state.routes[-1].capacity - 150) < 1e-4, "Applied force was lost")
    state.index = len(state.routes) - 1
    ops.route(operation="REMOVE")
    require(len(state.routes) == expected, "Incorrect calibrated route count")


def trial(state, movement, prop, *, calibrated=False, cycles=1):
    state.movement, state.acting = movement, prop
    state.cycles = cycles
    original = worker._run
    snapshots = []

    def inspect(path, program, arguments):
        snapshot = Path(arguments[arguments.index("--profile") + 1])
        require(json.loads(snapshot.read_bytes()) == muscles._snapshot(state), "Wrong native profile")
        snapshots.append(snapshot)
        require("--muscles" in arguments, "Muscle-only drive missing")
        if cycles > 1:
            require(arguments.count("--cycles") == 1 and arguments[arguments.index("--cycles") + 1] == str(cycles),
                    "Wrong cycle count passed to native physics")
        else:
            require("--cycles" not in arguments, "Single cycles changed the command line")
        if calibrated:
            require("--condition" not in arguments, "Unexpected local condition in anatomy trial")
        else:
            i = arguments.index("--condition")
            require(arguments[i+1:i+3] == ["4", "2"], "Missing local conditioning")
        return original(path, program, arguments)

    with patch.object(worker, "_run", side_effect=inspect):
        require("FINISHED" in bpy.ops.actionfigure.bake(), "Muscle bake failed")
    require(len(snapshots) == 1 and not snapshots[0].exists(), "Temporary profile leaked")
    obj = bpy.context.active_object
    action = obj.animation_data.action
    require(obj.type == "ARMATURE" and "muscles" in obj.name, "Missing baked muscle armature")
    require(("Prop " + worker.RIGS[state.species][0].title() in obj.pose.bones) == prop, "Incorrect prop")
    bag = action.layers[0].strips[0].channelbags[0]
    require(len(bag.fcurves) == 7 * len(obj.data.bones) and
            all(len(c.keyframe_points) == worker.STEPS * cycles + 1 for c in bag.fcurves), "Incomplete baked motion")
    if cycles > 1:
        require(f"{cycles} cycles" in obj.name, "Missing cycle count in armature label")
        path = obj.pose.bones["Pelvis"].path_from_id("location")
        root = next(c for c in bag.fcurves if c.data_path == path and c.array_index == 0)
        values = [key.co.y for key in root.keyframe_points]
        for i in range(worker.STEPS, len(values), worker.STEPS):
            require(values[i] > values[i - worker.STEPS], "Root travel reset at cycle boundary")
            if i + 1 < len(values):
                require(abs(values[i+1] - values[i-1]) < .25, "Discontinuous root position")
    # Release each test's dense animation before baking the next combination.
    armature = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.actions.remove(action)
    bpy.data.armatures.remove(armature)
    monitor(state)


def monitor(state):
    state.monitor_joint = "Left knee"
    state.monitor_grip = state.acting
    point = len(state.joints) if state.acting else state.joints.find("Left knee")
    original = worker._run
    replies = []

    def inspect(path, program, arguments):
        snapshot = Path(arguments[arguments.index("--profile") + 1])
        require(json.loads(snapshot.read_bytes()) == muscles._snapshot(state), "Trace ignored profile edits")
        require(arguments[arguments.index("--trace") + 1] == str(point), "Wrong drive point")
        replies.append(original(path, program, arguments))
        return replies[-1]

    count = worker.STEPS * state.cycles
    with patch.object(worker, "_run", side_effect=inspect):
        require("FINISHED" in bpy.ops.actionfigure.refresh_drive(), "Drive refresh failed")
        trace = muscles._cached_trace(str(exe), state)
        require(trace and len(trace.samples) == count, "Missing drive samples")
        state.monitor_step = 600
        require(state.monitor_step == count, "Monitor step exceeded the sample count")
        require(len(trace.samples[-1].channels) == 6 and trace.samples[-1].tick == count * trace.samples[0].tick,
                "Incorrect drive channels or time grid")
        require(any(t > 0 for sample in trace.samples for _, t in sample.channels), "Inactive drive trace")
        for step in (1, count // 2, count):
            state.monitor_step = step
            require(muscles._cached_trace(str(exe), state) is trace, "Scrubbing lost the trace")
        with TemporaryDirectory() as folder:
            output = Path(folder) / "monitor.csv"
            bpy.ops.actionfigure.export_drive(filepath=str(output))
            require(output.read_bytes() == trace.csv and
                    trace.csv.replace(b"\r\n", b"\n") == replies[0].replace(b"\r\n", b"\n"),
                    "CSV export changed native samples")
        require(len(replies) == 1, "Scrubbing or exporting restarted the worker")


def check_monitor_errors(state, folder):
    ops = bpy.ops.actionfigure
    state.species = "human"
    ops.presets()
    state.acting, state.drive, state.movement, state.cycles = False, "MUSCLES", "walk", 1
    state.monitor_joint = "Left ankle"
    ops.refresh_drive()
    valid = muscles._cached_trace(str(exe), state)
    output = Path(folder) / "keep.csv"
    output.write_bytes(b"existing")
    with patch.object(worker, "_run", side_effect=AssertionError("Stale display launched a worker")):
        state.routes[0].excitation = .2
        rejected(lambda: ops.export_drive(filepath=str(output)), "Refresh")
        require(output.read_bytes() == b"existing", "Stale export replaced an existing file")
        state.routes[0].excitation = 0
        require(muscles._cached_trace(str(exe), state) is valid, "Restored controls lost matching trace")
        state.monitor_joint = "Chest"
        require(muscles._cached_trace(str(exe), state) is None, "Stale joint displayed")
        state.monitor_joint = "Left ankle"
        state.strength = .9
        require(muscles._cached_trace(str(exe), state) is None, "Stale settings displayed")
        state.strength = 1
        for point in (0, True, 24, -1):
            rejected(lambda: worker.simulate(str(exe), "human", "walk", assisted=False,
                                             muscle_only=True, trace_point=point), "active joint")
        rejected(lambda: worker.simulate(str(exe), "human", "walk", trace_point=1), "Muscles only")
        state.monitor_joint = "Pelvis"
        rejected(ops.refresh_drive, "non-root")
    state.monitor_joint = "Left ankle"
    lines = valid.csv.decode("ascii").splitlines()
    invalid = [valid.csv[:-2], valid.csv.replace(b"tick", b"bad", 1), b"x" * (worker.MAX_TRACE + 1)]
    for column, bad in ((0, "3"), (1, "1"), (2, "1"), (3, "4"), (4, "1"), (5, "999"), (6, ".2"),
                        (7, "nan"), (8, "-1"), (9, "1.1"), (10, "99999999"), (12, "=2+2"), (18, "1e999")):
        cells = lines[2].split(",")
        cells[column] = bad
        invalid.append(("\n".join([*lines[:2], ",".join(cells), *lines[3:]]) + "\n").encode("ascii"))
    for payload in invalid:
        with patch.object(worker, "_run", return_value=payload):
            rejected(ops.refresh_drive, "drive trace")
            require(muscles._monitor_cache is None, "Failed refresh retained old data")
    with patch.object(worker, "MAX_TRACE", 128):
        rejected(ops.refresh_drive, "exceeds")
    ops.route(operation="CLEAR")
    ops.refresh_drive()
    require(muscles._cached_trace(str(exe), state) is not None, "Empty route list prevented drive sampling")


def continuous(state, profile):
    ops = bpy.ops.actionfigure
    state.drive, state.movement = "MUSCLES", "walk"
    state.cycles = worker.MAX_WALK_CYCLES
    ops.save_profile(filepath=str(profile))
    data = json.loads(profile.read_bytes())
    require(data["physics"]["cycles"] == 5, "Saved profile lost walk cycles")
    state.movement = "jump"
    require(state.cycles == 1 and "cycles" not in muscles._snapshot(state)["physics"],
            "Jump retained walk cycles")
    ops.open_profile(filepath=str(profile))
    require(state.cycles == 5 and state.movement == "walk", "Cannot reopen multi-cycle profile")
    if state.species == "human":
        before = muscles._snapshot(state)
        for invalid in (True, None, -1, 0, 1.5, 6):
            bad = {**data, "physics": {**data["physics"], "cycles": invalid}}
            profile.write_text(json.dumps(bad), encoding="utf-8")
            rejected(lambda: ops.open_profile(filepath=str(profile)), "walk cycles")
        for invalid in ({"muscleOnly": False}, {"movement": 1}, {"movement": 2}):
            bad = {**data, "physics": {**data["physics"], **invalid}}
            profile.write_text(json.dumps(bad), encoding="utf-8")
            rejected(lambda: ops.open_profile(filepath=str(profile)), "Continuous walks")
        require(muscles._snapshot(state) == before, "Invalid cycles changed editor state")
    for prop in (False, True):
        trial(state, "walk", prop, calibrated=True, cycles=5)
    state.drive = "FREE"
    require(state.cycles == 1 and "cycles" not in muscles._snapshot(state)["physics"],
            "Motor drive retained walk cycles")


def check_cycle_requests():
    with patch.object(worker, "_run", side_effect=AssertionError("Invalid cycles reached the engine")):
        for count in (True, 1.5, 0, -2, 6):
            rejected(lambda: worker.simulate(str(exe), "human", "walk", assisted=False,
                                             muscle_only=True, cycles=count), "cycle count")
        for motion, muscles_only in (("walk", False), ("jump", True), ("leap", True)):
            rejected(lambda: worker.simulate(str(exe), "human", motion, assisted=False,
                                             muscle_only=muscles_only, cycles=2), "Continuous walks")
    args = ["human", "walk", "--muscles", "--cycles", "2"]
    reply = worker._run(str(exe), "actionfigure-physics", args)
    pushed = worker._run(str(exe), "actionfigure-physics", [*args, "--push", "0", ".25", "0"])
    first_changed = next((a for a, b in zip(reply.splitlines(), pushed.splitlines()) if a != b), b"")
    require(first_changed.startswith(b"60,"), "Push should start 25% into the two-cycle take")
    rejected(lambda: worker._parse_physics(reply, "human", False, 1, False), "Incomplete")
    rejected(lambda: worker._parse_physics(reply[:-1], "human", False, 1, False, 2), "Incomplete")
    reset = reply.replace(b"\n120,", b"\n0,", 1)
    rejected(lambda: worker._parse_physics(reset, "human", False, 1, False, 2), "Invalid physics sample")
    with patch.object(worker, "MAX_REPLY", 128):
        rejected(lambda: worker._run(str(exe), "actionfigure-physics", args), "exceeds")
    for cycles in (2, 3, 4):
        result = bpy.ops.import_scene.actionfigure_physics(
            filepath=str(exe), species="human", movement="walk", muscle_only=True,
            cycles=cycles, acting=True, push=(0, .25, 0))
        obj = bpy.context.active_object
        require("FINISHED" in result and f"{cycles} cycles" in obj.name, "Direct walk import failed")
        keys = obj.animation_data.action.layers[0].strips[0].channelbags[0].fcurves[0].keyframe_points
        require(len(keys) == worker.STEPS * cycles + 1, "Wrong direct import sample count")


def other_drives(state):
    state.movement = "walk"
    state.acting = True
    state.kick = .04  # A loaded elephant needs over 100 N s to reach this impulse per kilogram.
    for drive in ("FREE", "GUIDED"):
        state.drive = drive
        require("condition" not in muscles._snapshot(state)["physics"], "Inactive condition leaked into motor trial")
        require("FINISHED" in bpy.ops.actionfigure.bake(), "Motor trial rejected profile")
        require(drive.lower() in bpy.context.active_object.name, "Wrong drive label")


def main():
    addon.register()
    try:
        bpy.context.window_manager.af_engine = str(exe)
        state = bpy.context.scene.actionfigure
        with TemporaryDirectory() as folder:
            for species in muscles.SPECIES:
                for setup in (edit, anatomy):
                    setup(state, species, Path(folder) / f"{species}.af.json")
                    for movement in worker.MOVEMENTS:
                        for prop in (False, True):
                            trial(state, movement, prop, calibrated=setup is anatomy)
                continuous(state, Path(folder) / f"{species}-walk.af.json")
            other_drives(state)
            check_cycle_requests()
            check_monitor_errors(state, folder)
        print("Passed 36 edited, 36 anatomical and 12 five-cycle trials for all six rigs with and without props")
    finally:
        addon.unregister()
    require(not hasattr(bpy.types.Scene, "actionfigure"), "Leaked editor registration")
    require(muscles._monitor_cache is None, "Unregister retained a drive trace")


if __name__ == "__main__":
    main()
