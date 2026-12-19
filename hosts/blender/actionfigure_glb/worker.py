"""Bounded, single-request AF1 client. No Blender data is mutated here."""

from itertools import count
import math
from pathlib import Path
import subprocess
from threading import Timer

from mathutils import Matrix, Vector

from .reader import Bone, MAX_NODES


RIGS = {
    "human": ("sword", "Right hand"),
    "dinosaur": ("stone", "Right hand"),
    "crocodile": ("fish", "Jaw"),
    "cheetah": ("fish", "Jaw"),
    "giraffe": ("grass", "Jaw"),
    "elephant": ("tree", "Trunk tip"),
}
STEPS = 120
MAX_REPLY = 4 * 1024 * 1024
HEADER = ("frame,seconds,phase,joint,parent,name,x_m,y_m,z_m,radius_m,foot,planted,"
          "prop,axis_x,axis_y,axis_z,length_m")
_revisions = count(1)


def _request(path, text):
    executable = Path(path)
    if not executable.is_absolute() or executable.as_posix().startswith("//"):
        raise ValueError("Choose an absolute path to your local ActionFigure worker")
    executable = executable.resolve(strict=True)
    if (executable.as_posix().startswith("//") or
            executable.name.lower() not in ("actionfigure-worker.exe", "actionfigure-worker") or
            not executable.is_file()):
        raise ValueError("Choose the ActionFigure worker executable")
    with subprocess.Popen([str(executable)], shell=False, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as child:
        # The watchdog never touches Blender. Join it before returning to the host.
        deadline = Timer(8, child.kill)
        deadline.start()
        try:
            child.stdin.write(text.encode("ascii"))
            child.stdin.close()
            reply = child.stdout.read(MAX_REPLY + 1)
            if len(reply) > MAX_REPLY:
                raise ValueError("Worker output exceeds 4 MiB")
            if child.wait() != 0:
                raise RuntimeError("Worker failed or timed out")
            return reply
        finally:
            deadline.cancel()
            deadline.join()
            if child.poll() is None:
                child.kill()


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
            bone = Bone(name, int(parent))
            if frame == 0:
                valid_parent = bone.parent == -1 if i == 0 else 0 <= bone.parent < i
                if (not valid_parent or not name.strip() or len(name) > 63 or not name.isprintable() or
                        name.startswith("Prop ") or (i == 0 and name != "Pelvis") or
                        any(b.name == name for b in bones)):
                    raise ValueError("Invalid worker skeleton")
                bones.append(bone)
            if bones[i] != bone or seconds != times[-1]:
                raise ValueError("Worker hierarchy or timing changed within a frame")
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
