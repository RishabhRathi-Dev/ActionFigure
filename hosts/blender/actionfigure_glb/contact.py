"""Keep Studio video support arcs clear between Blender keys."""

from math import frexp, ldexp, sqrt

from mathutils import Quaternion, Vector


def _pose(tracks, links, active, root, rotations):
    """Forward kinematics in Studio axes. A prop ends at its full tip."""
    p = {0: root}
    q = {0: rotations[0].normalized()}
    for i in active[1:]:
        parent = tracks[i].parent
        q[i] = (q[parent] @ rotations[i]).normalized()
        p[i] = p[parent] + q[i] @ links[i]
    return p, q


def _swing(a, b, q):
    # Use the half-angle formula to retain very small changes of direction.
    turn = Quaternion((a.length * b.length + a.dot(b), *a.cross(b))).normalized()
    return turn @ q


def _lift_leg(p, q, i, height):
    """Translate the whole sole, retaining the knee's bend side and both lengths."""
    hip, knee, ankle = p[i-3], p[i-2], p[i-1]
    target = ankle + Vector((0, height, 0))
    upper, lower = (knee - hip).length, (ankle - knee).length
    axis = target - hip
    span = axis.length
    if span <= max(1e-6, abs(upper - lower)) or span >= upper + lower:
        return None
    axis /= span
    along = (span * span + upper * upper - lower * lower) / (2 * span)
    center = hip + axis * along
    bend = knee - center
    bend -= axis * bend.dot(axis)
    if bend.length_squared < 1e-12:
        return None
    raised = center + bend.normalized() * sqrt(max(0, upper * upper - along * along))
    if raised.y < 0:
        return None
    thigh = _swing(knee - hip, raised - hip, q[i-2])
    shin = _swing(ankle - knee, target - raised, q[i-1])
    return {i-2: q[i-3].conjugated() @ thigh,
            i-1: thigh.conjugated() @ shin,
            i: shin.conjugated() @ q[i]}


def _lift_prop(p, q, i, height, grip, side):
    """Rotate the full prop about its original socket without changing its length."""
    rod = p[i] - p[grip]
    y = rod.y + height
    flat = Vector((rod.x, 0, rod.z))
    if y >= rod.length:
        return None
    if side is not None:
        # A sweep through vertical cannot keep both headings and clear
        # the floor in one plane. Keep the sweep component and deflect
        # consistently to one side at both fit points.
        offset = flat.dot(side)
        remaining = offset * offset + rod.y * rod.y - y * y
        if remaining <= 0:
            return None
        target = flat + side * (sqrt(remaining) - offset)
    elif flat.length_squared > 1e-12:
        target = flat.normalized() * sqrt(max(0, rod.length_squared - y*y))
    else:
        return None
    target.y = y
    return {i: q[grip].conjugated() @ _swing(rod, target, q[i])}


def _fit(curves, key, samples, targets, touched):
    """Fit two inner values by changing only this interval's quaternion handles."""
    if None in targets:
        return
    controls = {}
    for i in targets[0]:
        points = [(c.keyframe_points[key], c.keyframe_points[key+1]) for c in curves[i]]
        a = Quaternion(tuple(start.co.y for start, _ in points))
        b = Quaternion(tuple(end.co.y for _, end in points))
        changes = []
        for (t, local, _, _), target in zip(samples, targets):
            delta = local[i].normalized().conjugated() @ target[i]
            if delta.w < 0:
                delta.negate()
            if delta.w < 0.95:  # Reject flips near singular or ambiguous joints.
                return
            # The rest transform multiplies each quaternion on the left.
            # A local right-hand change therefore also works on Blender's
            # deltas, retaining the interpolated magnitude before normalization.
            raw = a * (1 - t) + b * t
            changes.append((raw @ delta) - raw)
        # Invert the cubic Bernstein weights at 1/4 and 3/4. Equally
        # spaced control times keep the animation clock linear.
        u, v = changes
        controls[i] = (points, (a * 2 + b) * (1/3) + u * (8/3) - v * (8/9),
                       (a + b * 2) * (1/3) + v * (8/3) - u * (8/9))
    for i, (points, right, left) in controls.items():
        touched.add(i)
        for j, (start, end) in enumerate(points):
            width = (end.co.x - start.co.x) / 3
            start.interpolation = "BEZIER"
            # Blender's automatic handles can otherwise overwrite their
            # opposite side when curve.update() processes a local extremum.
            start.handle_left_type = start.handle_right_type = "FREE"
            end.handle_left_type = end.handle_right_type = "FREE"
            start.handle_right = (start.co.x + width, right[j])
            end.handle_left = (end.co.x - width, left[j])


def clear_video_contacts(tracks, lengths, pads, curves):
    """Stream adjacent poses. Leave intentional low keys and other channels alone."""
    prop = len(tracks)-1 if tracks[-1].prop_length is not None else None
    grip = tracks[-1].parent
    supports = (*pads, prop) if prop is not None else pads
    active = set()
    for i in supports:
        node = i if i == prop else i+1
        while node >= 0:
            active.add(node)
            node = tracks[node].parent
    active = sorted(active)
    links = {i: Vector((0, lengths[i], 0)) for i in active}

    def floor(p, i):
        if i == prop:
            # Raising the tip by h raises the midpoint by h / 2.
            return min(p[i].y, p[i].y + p[grip].y)
        return min(p[i-1].y, p[i].y, p[i+1].y)

    touched = set()
    keys = curves[0][0].keyframe_points
    for k, position in enumerate(tracks[0].translations):
        root = Vector(position)
        rotations = {}
        for i in active:
            x, y, z, w = tracks[i].rotations[k]
            q = Quaternion((w, x, y, z)).normalized()
            if k and q.dot(previous[i]) < 0:
                q.negate()
            rotations[i] = q
        p, _ = _pose(tracks, links, active, root, rotations)
        # Skip intervals too short to store separate float32 handle times.
        ulp = ldexp(1.0, frexp(max(abs(keys[k].co.x), 1))[1] - 24)
        if k and keys[k].co.x - keys[k-1].co.x >= 6 * ulp:
            samples = []
            for t in (1/4, 3/4, 1/32, 1/8, 1/2, 7/8, 31/32):
                local = {i: previous[i] * (1 - t) + rotations[i] * t for i in active}
                pose = _pose(tracks, links, active, last_root.lerp(root, t), local)
                samples.append((t, local, *pose))
            for i in supports:
                if min(floor(last_p, i), floor(p, i)) < -1e-5:
                    continue
                # Estimate the parabolic clearance required, allowing for
                # float32 rounding and the final quaternion normalization.
                if min(floor(points, i) for _, _, points, _ in samples) >= -3e-6:
                    continue
                peak = max(-floor(points, i) / (4*t*(1-t)) for t, _, points, _ in samples)
                height = (peak * 1.15 + 5e-5) * 0.75
                side = None
                if i == prop:
                    a, b = last_p[i] - last_p[grip], p[i] - p[grip]
                    a.y = b.y = 0
                    if a.dot(b) < 0:
                        side = (b - a).cross(Vector((0, 1, 0))).normalized()
                        if side.dot(a) < 0:
                            side.negate()
                targets = [_lift_prop(pos, world, i, height, grip, side) if i == prop
                           else _lift_leg(pos, world, i, height)
                           for _, _, pos, world in samples[:2]]
                _fit(curves, k-1, samples[:2], targets, touched)
        last_p, last_root, previous = p, root, rotations
    for i in touched:
        for curve in curves[i]:
            curve.update()
