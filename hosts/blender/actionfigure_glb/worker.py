"""Bounded local AF1 and physics clients. No Blender data is mutated here."""

from dataclasses import dataclass
from itertools import count
import math
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from threading import Timer

from mathutils import Matrix, Vector

from .reader import Bone, MAX_BYTES, MAX_NODES


RIGS = {
    "human": ("sword", "Right hand"),
    "dinosaur": ("stone", "Right hand"),
    "crocodile": ("fish", "Jaw"),
    "cheetah": ("fish", "Jaw"),
    "giraffe": ("grass", "Jaw"),
    "elephant": ("tree", "Trunk tip"),
}
STEPS = 120
MAX_WALK_CYCLES = 5
MAX_REPLY = 4 * 1024 * 1024
MAX_PHYSICS_ROW = 512
TRACE_CHANNELS = ("+X", "-X", "+Y", "-Y", "+Z", "-Z")
TRACE_HEADER = "species,movement,loaded,point,step,tick,seconds" + "".join(
    f",activation_{sign}_{axis},mean_tension_N_{sign}_{axis}"
    for axis in "XYZ" for sign in ("pos", "neg"))
MAX_TRACE = (STEPS * MAX_WALK_CYCLES + 1) * (MAX_PHYSICS_ROW + 2)
_DECIMAL = re.compile(r"[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")
HEADER = ("frame,seconds,phase,joint,parent,name,x_m,y_m,z_m,radius_m,foot,planted,"
          "prop,axis_x,axis_y,axis_z,length_m")
PHYSICS_HEADER = ("frame,time_s,point,parent,x_m,y_m,z_m,loaded_pad,mass_kg,prop_kg,"
                  "com_x,com_y,com_z,floor_x_N,floor_y_N,floor_z_N,guide_N,"
                  "tracking_m,stretch_m,slip_m_s,contacts")
# Built-in joint counts and the nominal body and prop masses in kilograms.
PHYSICS_RIGS = {
    "human": (24, 75, 1.2), "dinosaur": (34, 330, 5),
    "crocodile": (36, 150, 1.2), "cheetah": (37, 40, .65),
    "giraffe": (40, 850, .4), "elephant": (47, 3200, 28),
}
MOVEMENTS = ("walk", "jump", "leap")
MAX_PROFILE = 1024 * 1024
_revisions = count(1)


def _check_cycles(cycles):
    if type(cycles) is not int or not 1 <= cycles <= MAX_WALK_CYCLES:
        raise ValueError("Invalid walk cycle count")


def _physics_limit(species, acting, cycles, joint_count=None):
    _check_cycles(cycles)
    if joint_count is not None:
        if type(joint_count) is not int or not 2 <= joint_count < MAX_NODES:
            raise ValueError("Invalid custom skeleton size")
        # Up to 80 bones plus the optional grip. Account for UTF-8 labels
        # and CRLF while keeping a hard ceiling independent of input sizes.
        rows = 1 + (joint_count + int(acting)) * (STEPS * cycles + 1)
        return min(2 * MAX_REPLY * cycles, rows * (MAX_PHYSICS_ROW + 2))
    if cycles == 1:
        return MAX_REPLY
    # Budget one bounded CSV row (including CRLF) for each requested point
    # and sample. Other commands retain the original 4 MiB response cap.
    width = PHYSICS_RIGS[species][0] + int(acting)
    rows = 1 + width * (STEPS * cycles + 1)
    return min(MAX_REPLY * cycles, rows * (MAX_PHYSICS_ROW + 2))


def _run(path, program, arguments, text="", *, bake=None):
    if program not in ("actionfigure-worker", "actionfigure-physics"):
        raise ValueError("Unknown ActionFigure program")
    limit = MAX_REPLY
    if program == "actionfigure-physics" and "--floor-peak" in arguments:
        limit = 512
    elif program == "actionfigure-physics" and "--trace" in arguments:
        limit = min(MAX_REPLY, MAX_TRACE)
    elif bake is not None:
        if program != "actionfigure-physics" or arguments[0] != "--project" or arguments[-1] != "--bake":
            raise ValueError("Invalid project bake request")
        limit = _physics_limit(*bake)
    elif (program == "actionfigure-physics" and len(arguments) >= 5 and arguments[1] == "walk"
            and "--muscles" in arguments and "--cycles" in arguments):
        index = arguments.index("--cycles") + 1
        if index >= len(arguments) or arguments[0] not in PHYSICS_RIGS:
            raise ValueError("Invalid continuous walk arguments")
        limit = _physics_limit(arguments[0], "--prop" in arguments, int(arguments[index]))
    executable = Path(path)
    if not executable.is_absolute() or executable.as_posix().startswith("//"):
        raise ValueError(f"Choose an absolute path to your local {program} executable")
    executable = executable.resolve(strict=True)
    if (executable.as_posix().startswith("//") or
            executable.name.lower() not in (program + ".exe", program) or
            not executable.is_file()):
        raise ValueError(f"Choose the {program} executable")
    with subprocess.Popen([str(executable), *arguments], shell=False, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as child:
        # The watchdog never touches Blender. Join it before returning to the host.
        deadline = Timer(8, child.kill)
        deadline.start()
        try:
            child.stdin.write(text.encode("ascii"))
            child.stdin.close()
            reply = child.stdout.read(limit + 1)
            if len(reply) > limit:
                raise ValueError(f"{program} output exceeds {limit} bytes")
            if child.wait() != 0:
                raise RuntimeError(f"{program} rejected the trial or timed out")
            return reply
        finally:
            deadline.cancel()
            deadline.join()
            if child.poll() is None:
                child.kill()


def _request(path, text):
    return _run(path, "actionfigure-worker", (), text)


def _check_bone(bones, index, name, parent, *, custom=False):
    bone = Bone(name, int(parent))
    if len(bones) == index:
        valid_parent = bone.parent == -1 if index == 0 else 0 <= bone.parent < index
        if (not valid_parent or not name.strip() or len(name) > 63 or not name.isprintable() or
                (not custom and (name.startswith("Prop ") or (index == 0 and name != "Pelvis"))) or
                any(b.name == name for b in bones)):
            raise ValueError("Invalid worker skeleton")
        bones.append(bone)
    elif bones[index] != bone:
        raise ValueError("Worker hierarchy changed within a take")


def _parse(reply, revision, prop, grip):
    lines = reply.decode("ascii").splitlines()
    if len(lines) < 4 or lines[0] != f"AF1 {revision} BEGIN {STEPS + 1}" or lines[-1] != f"AF1 {revision} END":
        raise ValueError("Stale or incomplete ActionFigure worker reply")
    joint_count, remainder = divmod(len(lines) - 3, STEPS + 1)
    if lines[1] != HEADER or remainder or not 2 <= joint_count < MAX_NODES:
        raise ValueError("Unexpected worker output layout")
    bones, times, points = [], [], []
    grip_index = None
    for frame in range(STEPS + 1):
        positions = []
        tip = None
        for i in range(joint_count):
            line = lines[2 + frame * joint_count + i]
            if len(line) > 512:
                raise ValueError("Oversized worker row")
            f, t, phase, index, parent, name, x, y, z, r, foot, planted, kind, ax, ay, az, size = line.split(",")
            seconds, u, x, y, z, r, ax, ay, az, size = map(float, (t, phase, x, y, z, r, ax, ay, az, size))
            if (int(f) != frame or int(index) != i or not 0 <= seconds <= 120 or
                    not math.isclose(u, frame / STEPS, abs_tol=1e-8) or not 0 < r <= 100 or
                    not all(abs(v) <= 100 for v in (x, y, z, ax, ay, az, size)) or
                    (foot, planted) not in (("0", "0"), ("1", "0"), ("1", "1"))):
                raise ValueError("Invalid worker sample")
            if i == 0:
                if (frame == 0 and seconds != 0) or (frame and seconds <= times[-1]):
                    raise ValueError("Invalid worker timing")
                times.append(seconds)
            _check_bone(bones, i, name, parent)
            if seconds != times[-1]:
                raise ValueError("Worker timing changed within a frame")
            point = Vector((x, y, z))
            positions.append(point)
            if kind == "none":
                if any((ax, ay, az, size)):
                    raise ValueError("Unexpected worker attachment data")
            else:
                if (kind != prop or name != grip or tip is not None or not 0 < size <= 100 or
                        abs(math.hypot(ax, ay, az) - 1) > 1e-6):
                    raise ValueError("Invalid worker attachment")
                tip = point + size * Vector((ax, ay, az))
                if frame == 0:
                    grip_index = i
        if prop:
            if tip is None or grip_index is None:
                raise ValueError("Missing worker attachment")
            positions.append(tip)
        points.append(positions)
    if prop:
        bones.append(Bone("Prop " + prop.title(), grip_index))
    return bones, times, points


def _parse_physics(reply, species, acting, load, assisted, cycles=1, *, design=None):
    custom = design["bones"] if design is not None else None
    limit = _physics_limit(species, acting, cycles, len(custom) if custom is not None else None)
    if cycles > 1 and assisted:
        raise ValueError("Continuous walks require muscle-only drive")
    count, mass, prop_mass = PHYSICS_RIGS[species]
    prop, grip = RIGS[species]
    pads = {"Left foot", "Right foot", "Left paw", "Right paw"}
    if custom:
        count = len(custom)
        mass = math.fsum(b["mass"] for b in custom)
        grip = custom[design["grip"]]["name"]
        # Required contact drivers in the native biped / quadruped template.
        # The artist may rename a pad and prune optional branches before it.
        sources = (6, 15) if species in ("human", "dinosaur") else (6, 11, 16, 21)
        pads = {b["name"] for b in custom if b["source"] in sources}
    prop_mass = prop_mass * load if acting else 0
    width = count + int(acting)
    steps = STEPS * cycles
    expected = 1 + width * (steps + 1)
    if len(reply) > limit or reply.count(b"\n") != expected:
        raise ValueError("Incomplete or excessive physics response")
    # Split on the counted separator so malformed control bytes cannot
    # expand one oversized row into an unbounded list of short lines.
    lines = reply.decode("utf-8" if custom else "ascii").split("\n")
    if lines[-1] or lines[0].removesuffix("\r") != PHYSICS_HEADER:
        raise ValueError("Unexpected physics output layout")
    bones, times, points = [], [], []
    for frame in range(steps + 1):
        positions = []
        loaded = 0
        for i in range(width):
            line = lines[1 + frame * width + i].removesuffix("\r")
            if len(line) > MAX_PHYSICS_ROW or "\r" in line or line.count(",") != 20:
                raise ValueError("Malformed physics row")
            f, time, name, parent, x, y, z, pad, *metrics = line.split(",")
            seconds = float(time)
            xyz = tuple(map(float, (x, y, z)))
            if (int(f) != frame or not 0 <= seconds <= 120 or pad not in ("0", "1") or
                    not all(abs(v) <= 100 for v in xyz) or xyz[2] < -1e-6):
                raise ValueError("Invalid physics sample")
            if not i:
                if (frame == 0 and seconds != 0) or (frame and seconds <= times[-1]):
                    raise ValueError("Invalid physics timing")
                times.append(seconds)
                summary = metrics
                values = tuple(map(float, metrics[:-1]))
                contacts = int(metrics[-1])
                if (not all(math.isfinite(v) for v in values) or
                        not math.isclose(values[0], mass + prop_mass) or
                        not math.isclose(values[1], prop_mass) or min(values[7:]) < 0 or
                        not 0 <= contacts <= 4):
                    raise ValueError("Invalid physics mass or diagnostics")
                # Column 16 is the force supplied by the optional stance guide.
                if not assisted and values[8] != 0:
                    raise ValueError("Unexpected stance assistance in an unassisted trial")
            elif seconds != times[-1] or metrics != summary:
                raise ValueError("Physics frame contains inconsistent timing or diagnostics")
            if pad == "1":
                if name not in pads or abs(xyz[2]) > 1e-6:
                    raise ValueError("Invalid loaded pad")
                loaded += 1
            point = Vector(xyz)
            if i == count:
                anchor = int(parent)
                if name != "Prop centre" or not 0 <= anchor < count or bones[anchor].name != grip:
                    raise ValueError("Invalid physics attachment")
                if not frame:
                    bones.append(Bone("Prop " + prop.title(), anchor))
                # The physical particle represents the midpoint. The editable
                # bone must extend all the way from the grip to the prop tip.
                point = 2 * point - positions[anchor]
            else:
                if custom and (name != custom[i]["name"] or int(parent) != custom[i]["parent"]):
                    raise ValueError("Unexpected project bone or parent")
                _check_bone(bones, i, name, parent, custom=bool(custom))
            positions.append(point)
        if loaded != contacts:
            raise ValueError("Physics pad count differs from the reported contacts")
        points.append(positions)
    if any(abs(t - i * times[-1] / steps) > 1e-7 for i, t in enumerate(times)):
        raise ValueError("Unexpected physics sampling interval")
    return bones, times, points


def _transforms(bones, points):
    lengths = [0.12]
    poses = []
    for sample in points:
        root = Matrix.Rotation(math.pi / 2, 4, "X")
        root.translation = sample[0]
        poses.append([root])
    for i, bone in enumerate(bones[1:], 1):
        vectors = [p[i] - p[bone.parent] for p in points]
        length = vectors[0].length
        if length < 0.0001 or any(abs(v.length - length) > 1e-4 for v in vectors):
            raise ValueError(f"Invalid or changing length at {bone.name}")
        lengths.append(length)
        # Pick one roll reference for the full cycle to avoid vertical-axis flips.
        directions = [v.normalized() for v in vectors]
        axes = [Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
        pole = min(axes, key=lambda axis: max(abs(axis.dot(y)) for y in directions))
        for y, sample, pose in zip(directions, points, poses):
            x = y.cross(pole)
            if x.length < 1e-5:
                raise ValueError("Ambiguous worker bone orientation")
            x.normalize()
            transform = Matrix((x, y, x.cross(y))).transposed().to_4x4()
            transform.translation = sample[bone.parent]
            pose.append(transform)
    return lengths, poses


def evaluate(path, species, acting, stride, lift, action, travel):
    if (species not in RIGS or not 0.5 <= stride <= 1.2 or
            not 0.5 <= lift <= 1.5 or not 0 <= action <= 1):
        raise ValueError("Invalid ActionFigure controls")
    revision = next(_revisions)
    message = (f"AF1 {revision} {species} {'act' if acting else 'walk'} --frames {STEPS} "
               f"--stride {stride:.7g} --lift {lift:.7g} --action {action:.7g}"
               + (" --travel" if travel else "") + "\n")
    prop, grip = RIGS[species]
    bones, times, points = _parse(_request(path, message), revision, prop if acting else None, grip)
    return bones, times, *_transforms(bones, points)


def design_template(path, species):
    if species not in PHYSICS_RIGS:
        raise ValueError("Unknown rig")
    return _run(path, "actionfigure-physics", [species, "--design"])


def preset_document(path, species, *, anatomy=False, project_payload=None):
    if species not in PHYSICS_RIGS:
        raise ValueError("Unknown rig")
    arguments = [species, "--presets"]
    if anatomy:
        arguments.append("--anatomy")
    if project_payload is None:
        return _run(path, "actionfigure-physics", arguments)
    if not isinstance(project_payload, bytes) or not 0 < len(project_payload) <= MAX_PROFILE:
        raise ValueError("Invalid preset project")
    with TemporaryDirectory(prefix="actionfigure-") as directory:
        snapshot = Path(directory).resolve() / "reference.af.json"
        snapshot.write_bytes(project_payload)
        return _run(path, "actionfigure-physics", ["--project", str(snapshot), *arguments[1:]])


def presets(path, species, *, anatomy=False):
    document = preset_document(path, species, anatomy=anatomy)
    # The first frame of the unloaded default walk is Studio's reference pose.
    csv = _run(path, "actionfigure-physics", [species, "walk"])
    bones, _, samples = _parse_physics(csv, species, False, 1, True)
    return document, bones, samples[0]


def architecture(mass_kg, fibre_m, pennation_deg, stress_pa):
    values = (mass_kg, fibre_m, pennation_deg, stress_pa)
    if (any(type(v) not in (float, int) for v in values) or
            not 0 < mass_kg <= 10000 or not .0001 <= fibre_m <= 100 or
            not 0 <= pennation_deg < 90 or not 0 < stress_pa <= 1e7):
        raise ValueError("Invalid muscle architecture")
    return values


def estimate(path, mass_kg, fibre_m, pennation_deg, stress_pa):
    values = architecture(mass_kg, fibre_m, pennation_deg, stress_pa)
    return _run(path, "actionfigure-physics", ["--estimate", *map(str, values)])


@dataclass(frozen=True, slots=True)
class DriveSample:
    tick: int
    seconds: float
    channels: tuple[tuple[float, float], ...]


@dataclass(frozen=True, slots=True)
class DriveTrace:
    samples: tuple[DriveSample, ...]
    csv: bytes


def _parse_trace(reply, species, movement, acting, point, cycles, capacity, condition, *, design=None):
    _check_cycles(cycles)
    expected = STEPS * cycles
    if len(reply) > MAX_TRACE or reply.count(b"\n") != expected + 1:
        raise ValueError("Incomplete or excessive drive trace")
    lines = reply.decode("ascii").replace("\r\n", "\n").split("\n")
    if lines[-1] or lines[0] != TRACE_HEADER:
        raise ValueError("Invalid drive trace header or terminator")
    identity = [str(tuple(PHYSICS_RIGS).index(species)), str(MOVEMENTS.index(movement)), str(int(acting)), str(point)]
    # Each generated channel has its own installed force. See locomotion.cpp.
    mass = PHYSICS_RIGS[species][1] if design is None else math.fsum(b["mass"] for b in design["bones"])
    ceiling = 8 * 9.81 * mass * capacity
    limits = [ceiling] * len(TRACE_CHANNELS)
    if condition and condition[0] == point:
        for k in range(len(limits)):
            if condition[1] in (-1, k):
                limits[k] *= condition[2]
    samples = []
    for step, row in enumerate(lines[1:-1], 1):
        if len(row) > MAX_PHYSICS_ROW or row.count(",") != 18:
            raise ValueError("Malformed drive trace row")
        cells = row.split(",")
        if cells[:4] != identity or cells[4] != str(step):
            raise ValueError("Unexpected drive trace point, trial or step")
        # Re-export only the validated numeric subset. Never allow text or
        # spreadsheet formulas to pass through from the worker.
        if not cells[5].isdigit() or not all(_DECIMAL.fullmatch(v) for v in cells[6:]):
            raise ValueError("Invalid drive trace number")
        tick = int(cells[5])
        seconds, *values = map(float, cells[6:])
        if (not 0 < tick <= 240000 or not 0 < seconds <= 120 or
                not 1 / 2000 - 1e-12 <= seconds / tick <= 1 / 240 + 1e-12 or
                (samples and (tick != samples[0].tick * step or
                              not math.isclose(seconds, samples[0].seconds * step, rel_tol=1e-10)))):
            raise ValueError("Invalid drive trace timing")
        channels = tuple(zip(values[::2], values[1::2]))
        for (activation, tension), limit in zip(channels, limits):
            if not 0 <= activation <= 1 or not 0 <= tension <= limit * (1 + 1e-10):
                raise ValueError("Invalid drive trace activation or tension")
        samples.append(DriveSample(tick, seconds, channels))
    return DriveTrace(tuple(samples), "\r\n".join(lines).encode("ascii"))


def project(path, payload, species, acting, physics, trace_point=None, *, glb=False, design=None,
            reference=False, floor_peak=False):
    """Send a validated, bounded copy of the editor's complete take to the native preview."""
    if (not isinstance(payload, bytes) or not 0 < len(payload) <= MAX_PROFILE or
            type(acting) is not bool or species not in PHYSICS_RIGS):
        raise ValueError("Invalid physics project")
    cycles = physics.get("cycles", 1)
    _check_cycles(cycles)
    count = PHYSICS_RIGS[species][0] if design is None else len(design["bones"])
    if sum((glb, trace_point is not None, reference, floor_peak)) > 1:
        raise ValueError("Choose one project output")
    if trace_point is not None and (not physics["muscleOnly"] or type(trace_point) is not int or
                                    not 1 <= trace_point < count + int(acting)):
        raise ValueError("Select an active joint or grip in Muscles only mode")
    with TemporaryDirectory(prefix="actionfigure-") as directory:
        snapshot = Path(directory).resolve() / "project.af.json"
        snapshot.write_bytes(payload)
        arguments = ["--project", str(snapshot)]
        if floor_peak:
            return _run(path, "actionfigure-physics", [*arguments, "--floor-peak"])
        if glb:
            # Give the executable only a fresh private path. The adapter will
            # publish the bytes after checking the clip against the request.
            output = snapshot.with_name("take.glb")
            reply = _run(path, "actionfigure-physics", [*arguments, "--glb", str(output)])
            if reply or output.is_symlink() or not output.is_file():
                raise ValueError("Expected one physical GLB")
            with output.open("rb") as stream:
                result = stream.read(MAX_BYTES + 1)
            if len(result) > MAX_BYTES:
                raise ValueError("GLB exceeds 8 MiB")
            return result
        if trace_point is not None:
            reply = _run(path, "actionfigure-physics", [*arguments, "--trace", str(trace_point)])
            c = physics.get("condition")
            condition = (c["point"], c["channel"], c["scale"], c["responseMs"]) if c else None
            return _parse_trace(reply, species, MOVEMENTS[physics["movement"]], acting, trace_point,
                                cycles, physics["capacity"], condition, design=design)
        budget = (species, acting, cycles, count) if design else (species, acting, cycles)
        reply = _run(path, "actionfigure-physics", [*arguments, "--bake"], bake=budget)
    bones, times, points = _parse_physics(reply, species, acting, physics["load"], physics["assisted"], cycles,
                                          design=design)
    if reference:
        return bones, points[0]
    return bones, times, *_transforms(bones, points)


def simulate(path, species, movement, acting=False, stride=1, lift=1, action=1, load=1,
             strength=1, friction=.8, assisted=True, push=(0, 0, 0), muscle_only=False, capacity=1,
             *, profile=None, condition=None, kick=0, cycles=1, trace_point=None):
    """Return either an editable pose sequence or the requested point's drive samples."""
    if (species not in PHYSICS_RIGS or movement not in MOVEMENTS or
            type(acting) is not bool or type(assisted) is not bool or type(muscle_only) is not bool or
            (assisted and muscle_only) or not 0 <= capacity <= 2 or (not muscle_only and capacity != 1) or
            not .5 <= stride <= 1.2 or not .5 <= lift <= 1.5 or not 0 <= action <= 1 or
            not .1 <= load <= 5 or not 0 <= strength <= 2 or not 0 <= friction <= 2 or
            len(push) != 3 or not all(abs(v) <= 100 for v in push) or
            not -.3 <= kick <= .3 or (kick and any(push))):
        raise ValueError("Invalid physics controls")
    _check_cycles(cycles)
    if cycles > 1 and (movement != "walk" or not muscle_only):
        raise ValueError("Continuous walks require muscle-only drive")
    arguments = [species, movement, "--stride", str(stride), "--lift", str(lift),
                 "--strength", str(strength), "--friction", str(friction)]
    if acting:
        arguments.extend(["--prop", "--load", str(load), "--action", str(action)])
    if muscle_only:
        arguments.extend(["--muscles", "--capacity", str(capacity)])
        if cycles > 1:
            arguments.extend(["--cycles", str(cycles)])
    elif not assisted:
        arguments.append("--unassisted")
    if trace_point is not None:
        if (not muscle_only or type(trace_point) is not int or
                not 1 <= trace_point < PHYSICS_RIGS[species][0] + int(acting)):
            raise ValueError("Select an active joint or grip in Muscles only mode")
        arguments.extend(["--trace", str(trace_point)])
    if condition is not None:
        point, channel, scale, response = condition
        if (not muscle_only or type(point) is not int or type(channel) is not int or
                not 0 <= point < PHYSICS_RIGS[species][0] + int(acting) or not -1 <= channel <= 5 or
                not 0 <= scale <= 1 or not 1 <= response <= 50 or
                (point == 0 and (channel != -1 or scale != 1))):
            raise ValueError("Invalid muscle drive condition")
        arguments.extend(["--condition", *map(str, condition)])
    if kick:
        # Studio's side impulse is expressed per kilogram, including the load.
        _, mass, prop_mass = PHYSICS_RIGS[species]
        push = (0, (mass + (prop_mass * load if acting else 0)) * kick, 0)
    if any(push):
        arguments.extend(["--push", *map(str, push)])
    if profile is None:
        reply = _run(path, "actionfigure-physics", arguments)
    else:
        if not isinstance(profile, bytes) or not 0 < len(profile) <= MAX_PROFILE:
            raise ValueError("Invalid muscle profile")
        # Snapshot the validated editor state. Never let a concurrently edited
        # file or a path embedded in a scene select the profile for this bake.
        with TemporaryDirectory(prefix="actionfigure-") as directory:
            snapshot = Path(directory).resolve() / "muscles.af.json"
            snapshot.write_bytes(profile)
            reply = _run(path, "actionfigure-physics", [*arguments, "--profile", str(snapshot)])
    if trace_point is not None:
        return _parse_trace(reply, species, movement, acting, trace_point, cycles, capacity, condition)
    bones, times, points = _parse_physics(reply, species, acting, load, assisted, cycles)
    return bones, times, *_transforms(bones, points)
