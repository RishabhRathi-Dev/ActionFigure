"""Background Blender integration checks for the ActionFigure muscle editor."""

import json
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


def trial(state, movement, prop):
    state.movement, state.acting = movement, prop
    original = worker._run
    snapshots = []

    def inspect(path, program, arguments):
        snapshot = Path(arguments[arguments.index("--profile") + 1])
        require(json.loads(snapshot.read_bytes()) == muscles._snapshot(state), "Wrong native profile")
        snapshots.append(snapshot)
        i = arguments.index("--condition")
        require("--muscles" in arguments and arguments[i+1:i+3] == ["4", "2"], "Missing local conditioning")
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
            all(len(c.keyframe_points) == worker.STEPS + 1 for c in bag.fcurves), "Incomplete baked motion")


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
                edit(state, species, Path(folder) / f"{species}.af.json")
                for movement in worker.MOVEMENTS:
                    for prop in (False, True):
                        trial(state, movement, prop)
            other_drives(state)
        print("Passed 36 edited muscle trials for all six rigs with and without props")
    finally:
        addon.unregister()
    require(not hasattr(bpy.types.Scene, "actionfigure"), "Leaked editor registration")


if __name__ == "__main__":
    main()
