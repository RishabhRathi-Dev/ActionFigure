import { Vector3 } from 'three';

// A sliding support can already be at full extension. Search a short
// interval together, sharing reach between the lead-in and the release.
// Leave the spine, shoulder, sole height and toe direction untouched.
export function settleTurnSupports(core, rig, rate, positions, contacts, weights, stepping, plantEdges) {
  const pads = rig.joints.flatMap((joint, j) => (joint.foot ? [j] : []));
  if (
    pads.length !== 4 ||
    !(rate >= 15 && rate <= 30) ||
    !stepping ||
    stepping.length < 4 ||
    !plantEdges?.some(Boolean)
  )
    return false;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  if (
    positions.length !== stride * stepping.length ||
    weights?.length !== 20 * stepping.length ||
    contacts.length !== weights.length ||
    plantEdges.length !== stepping.length * 4
  )
    return false;
  const guide = core.guideMocap(positions, contacts);
  return fit(rig, pads, rate, positions, contacts, guide, weights, stepping, plantEdges);
}

function fit(rig, pads, rate, positions, contacts, guide, weights, stepping, plantEdges) {
  const n = stepping.length,
    stride = positions.length / n;
  // No active chain is allowed to rewrite a frame of full-body flight.
  const read = (i, j, p = guide) => new Vector3().fromArray(p, i * stride + 3 * j);
  const facing = (i) =>
    read(i, pads[2] - 3)
      .sub(read(i, pads[0] - 3))
      .setY(0);
  const turns = new Uint8Array(n),
    left = new Uint8Array(n);
  let previous = facing(0);
  const margin = Math.ceil(rate * 0.1),
    radius = Math.round(rate / 6);
  for (let i = 1; i < n; i++) {
    const next = facing(i);
    if (Math.min(previous.lengthSq(), next.lengthSq()) > 1e-10 && next.angleTo(previous) * rate > 1.5)
      turns.fill(1, Math.max(0, i - margin), i + margin);
    previous = next;
  }
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  let changed = false;
  for (const slot of [1, 3]) {
    const pad = pads[slot],
      other = pads[4 - slot];
    const upper = link(pad - 2),
      lower = link(pad - 1),
      sole = link(pad),
      span = upper + lower;
    if (!(Math.min(upper, lower, sole) > 1e-6)) continue;
    const edge = new Uint8Array(n),
      active = new Uint8Array(n),
      velocity = [];

    const at = (i) => stride * i + 3 * pad;
    const contact = (i) => 20 * i + slot * 5 + 4;
    for (let i = 1; i < n; i++) {
      const k = at(i);
      const low = (o) => Math.max(guide[k + o + 1], guide[k + o + 1 - stride]) <= 0.0005;
      if (!low(3) && !low(0)) continue;
      edge[i] = low(3) ? 1 : 2;
      const a = k + (edge[i] === 1 ? 3 : 0);
      const x = guide[a] - guide[a - stride],
        z = guide[a + 2] - guide[a + 2 - stride],
        length = Math.hypot(x, z);
      if (length * rate > 1.5 * span) velocity[i] = { x, z, length };
      if (turns[i] && length * rate > 1.6 * span) active.fill(1, Math.max(0, i - radius), i + radius);
    }
    if (!active.some(Boolean)) continue;
    function frame(i) {
      const A = read(i, pad - 3),
        B = read(i, pad - 2),
        C = read(i, pad - 1),
        D = read(i, pad),
        E = read(i, pad + 1);
      const opposite = slot === 3 && left[i] ? positions : guide;
      const gap = [B, C, D, E].map((v, j) => v.clone().sub(read(i, other - 2 + j, opposite)));
      const s = B.clone().sub(A),
        t = C.clone().sub(B),
        o = D.clone().sub(C);
      const base = state(0, 0, s, t, o, 0, s);
      const list = [base];
      const supported =
        edge[i] || edge[i + 1] || plantEdges[i * 4 + slot] || weights[contact(i)] > 0 || stepping[i] === slot;
      const grounded = () =>
        pads.some((j) => Math.min(guide[stride * i + 3 * j + 1], guide[stride * i + 3 * j + 4]) < 0.0005);
      if (active[i] && supported && grounded()) {
        // Add elbow swivel alternatives only during fast direction changes.
        const rapid = [-1, 1].some(
          (d) =>
            i + d >= 0 &&
            i + d < n &&
            (read(i + d, pad - 2)
              .sub(read(i + d, pad - 3))
              .angleTo(s) > 0.28 ||
              read(i + d, pad - 1)
                .sub(read(i + d, pad - 2))
                .angleTo(t) > 0.28),
        );
        const data = { list, A, C, gap, upper, lower, span, sole, base, rapid };
        const add = (x, z) => {
          candidate(data, x, z);
          if (C.distanceTo(A) > 0.9 * span && Math.hypot(x, z) > 0.06 * span) candidate(data, x, z, 0);
        };
        // Sample the steepest recent velocities and reachable points on
        // the same contact interval. All distances scale with leg length.
        const nearby = [];
        for (let j = Math.max(1, i - radius); j <= Math.min(n - 1, i + radius); j++)
          if (velocity[j]) nearby.push(velocity[j]);
        nearby.sort((a, b) => b.length - a.length);
        for (const { x, z, length } of nearby.slice(0, 3)) {
          for (const f of [-1, -0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1]) add(f * x, f * z);
          if (length > 0.14 * span)
            for (const f of [-0.2, -0.16, -0.12, -0.08, -0.04, 0.04, 0.08, 0.12, 0.16, 0.2])
              add((f * span * x) / length, (f * span * z) / length);
        }
        for (const step of [-1, 1]) {
          for (let k = 1; k <= 4; k++) {
            const j = i + k * step,
              e = Math.max(j, j - step);
            if (!edge[e]) break;
            const a = at(i) + (edge[e] === 1 ? 3 : 0),
              d = at(j) - at(i);
            const x = guide[a + d] - guide[a],
              z = guide[a + d + 2] - guide[a + 2],
              m = Math.hypot(x, z);
            if (m < 0.001 * span) continue;
            for (const f of [0.25, 0.5, 0.75, 1]) add(f * x, f * z);
            if (k === 1 || m > 0.25 * span)
              for (const f of [0.025, 0.05, 0.1, 0.15, 0.2, 0.25, 0.275, 0.3])
                add((f * x * span) / m, (f * z * span) / m);
          }
        }
      }
      return list;
    }
    // Two unmodified keys close each section, so the acceleration
    // constraint also applies at both edges. Bound traceback storage.
    for (let start = 0; start < n; ) {
      if (!active[start]) {
        start++;
        continue;
      }
      let end = start + 1;
      while (end < n && end < start + 48 && (active[end] || active[end + 1])) end++;
      active.fill(0, end, end + 2);
      const stop = Math.min(n, end + 2),
        from = Math.max(0, start - 2);
      let path = frame(from);
      for (let i = from + 1; i < stop; i++) {
        const list = frame(i),
          k = at(i);
        function diff(j) {
          return guide[k + j] - guide[k + j - stride];
        }
        const low =
          Math.min(guide[k + 1], guide[k + 4]) < 0.01 * span &&
          Math.min(guide[k + 1 - stride], guide[k + 4 - stride]) < 0.01 * span;
        connect(path, list, {
          upper,
          lower,
          sole,
          span,
          hold: low || edge[i],
          edge: edge[i],
          x: diff(0),
          z: diff(2),
          a: diff(3),
          b: diff(5),
        });
        path = list;
      }
      let best = path.reduce((a, b) => (a.cost < b.cost ? a : b));
      for (let i = stop - 1; i >= from; i--, best = best.prev) {
        if (!best.moved) continue;
        const k = at(i);
        read(i, pad - 3)
          .add(best.s)
          .toArray(positions, k - 6);
        const delta = new Vector3(best.x, 0, best.z);
        read(i, pad + 1)
          .add(delta)
          .toArray(positions, k + 3);
        read(i, pad).add(delta).toArray(positions, k);
        read(i, pad)
          .add(delta)
          .sub(best.o)
          .toArray(positions, k - 3);
        // These links already include contact IK. Never apply it twice.
        contacts[contact(i)] = 0;
        if (slot === 1) left[i] = 1;
        changed = true;
      }
      start = stop;
    }
  }
  return changed;
}

function state(x, z, s, t, o, prior, upper) {
  return {
    x,
    z,
    s,
    t,
    o,
    prior,
    cost: prior,
    moved: !!(x || z),
    twist: s.clone().cross(t).normalize(),
    elbow: s.clone().sub(upper),
  };
}

// Fit the sole first, then intersect the two spheres of permissible
// elbow positions. Rotate around that circle without changing either link.
function candidate({ list, A, C, gap, upper, lower, span, sole, base, rapid }, mx, mz, flex = 1) {
  const desired = new Vector3(mx, 0, mz),
    reach = 0.998 * span;
  const dest = C.clone().sub(A).add(desired);
  const slide = desired.clone().multiplyScalar(sole / (sole + span));
  if (dest.length() > reach) slide.lerp(dest.clone().sub(dest.clone().setLength(reach)), 0.86);
  const o = base.o.clone().addScaledVector(slide, flex);
  if (o.lengthSq() < 1e-12) return;
  o.setLength(sole);
  if (o.angleTo(base.o) > 0.24) {
    const axis = base.o.clone().cross(o);
    if (axis.lengthSq() < 1e-14) return;
    o.copy(base.o).applyAxisAngle(axis.normalize(), 0.24);
  }
  const adjust = o.clone().sub(base.o);
  if (C.y < adjust.y) return;
  dest.sub(adjust);
  if (Math.abs(dest.y) > reach) return;
  const flat = Math.sqrt(Math.max(0, reach * reach - dest.y ** 2)),
    g = Math.min(1, flat / Math.max(1e-12, Math.hypot(dest.x, dest.z)));
  dest.x *= g;
  dest.z *= g;
  const shift = dest.clone().add(A).sub(C).add(adjust).setY(0),
    { x, z } = shift;
  const d2 = shift.lengthSq();
  if (
    d2 > (0.28 * span) ** 2 ||
    list.some(
      (q) =>
        (q.x - x) ** 2 + (q.z - z) ** 2 < (0.003 * span) ** 2 &&
        q.o.distanceToSquared(o) < (0.025 * sole) ** 2,
    )
  )
    return;
  function crowds(index, offset) {
    const d = gap[index];
    return d.clone().add(offset).lengthSq() < Math.min((0.14 * span) ** 2, d.lengthSq());
  }
  if (crowds(1, shift.clone().sub(adjust)) || crowds(2, shift) || crowds(3, shift)) return;
  const length = dest.length();
  if (length <= Math.abs(upper - lower) + 1e-6) return;
  const axis = dest.clone().normalize();
  const along = (upper ** 2 - lower ** 2 + length ** 2) / (2 * length);
  const pole = shift.clone().sub(adjust).multiplyScalar(0.5).add(base.s).projectOnPlane(axis);
  if (pole.lengthSq() < 1e-12 || pole.dot(base.s) <= 0) return;
  pole.setLength(Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
  const centre = axis.clone().multiplyScalar(along);
  // A nearly straight ankle has no reliable bend plane. Else keep
  // (old shin × sole) · (new shin × sole) non-negative.
  const hasBend = base.t.angleTo(base.o) > 0.06;
  for (const arc of flex === 1 && rapid ? [0, -0.16, 0.16, -0.32, 0.32] : [0]) {
    const offset = pole.clone().applyAxisAngle(axis, arc);
    if (offset.dot(base.s) <= 0) continue;
    const s = offset.add(centre),
      t = dest.clone().sub(s);
    if (
      A.y + s.y < 0 ||
      s.angleTo(base.s) > 0.48 ||
      t.angleTo(base.t) > 0.48 ||
      (hasBend && base.t.dot(t) * base.o.dot(o) < base.t.dot(o) * base.o.dot(t)) ||
      crowds(0, s.clone().sub(base.s))
    )
      continue;
    const cost =
      0.04 * o.distanceToSquared(base.o) +
      0.015 * (d2 + s.distanceToSquared(base.s) + t.distanceToSquared(base.t));
    list.push(state(x, z, s, t, o, cost, base.s));
  }
}

function acceleration(a, b, c) {
  return (a.x - 2 * b.x + c.x) ** 2 + (a.y - 2 * b.y + c.y) ** 2 + (a.z - 2 * b.z + c.z) ** 2;
}

// Retain the best incoming path per pose and one stationary alternative.
// This is a bounded search, not a claim of a global acceleration optimum.
function connect(path, list, { span, sole, upper, lower, x, z, a, b, hold, edge }) {
  const p = path[0],
    q = list[0];
  const budget = (a, b, len, max) =>
    Math.max(a.distanceToSquared(b) + 1e-12, (2 * len * Math.sin(max * 0.5)) ** 2);
  const hi = budget(p.s, q.s, upper, 0.6),
    lo = budget(p.t, q.t, lower, 0.6),
    distal = budget(p.o, q.o, sole, 0.24);
  const twist = Math.cos(Math.min(Math.PI, p.twist.angleTo(q.twist) + 0.16));
  const maxTravel = (span * (edge ? 0.18 : 0.08)) ** 2;
  const cost = (x) => x + 0.04 * span * Math.sqrt(x);
  const originalToe = a * a + b * b + (0.003 * span) ** 2,
    originalPad = x * x + z * z + (0.004 * span) ** 2;
  list.push({ ...q, still: true });
  for (const node of list) {
    node.cost = Infinity;
    for (const prev of path) {
      if (!Number.isFinite(prev.cost) || (node.still && prev.moved)) continue;
      const dx = node.x - prev.x,
        dz = node.z - prev.z,
        r = dx * dx + dz * dz;
      if (
        r > maxTravel ||
        node.s.distanceToSquared(prev.s) > hi ||
        node.t.distanceToSquared(prev.t) > lo ||
        node.o.distanceToSquared(prev.o) > distal
      )
        continue;
      if ((node.moved || prev.moved) && node.twist.dot(prev.twist) < twist) continue;
      const toe = (a + dx) ** 2 + (b + dz) ** 2,
        pad = (x + dx) ** 2 + (z + dz) ** 2;
      if (hold && (toe > originalToe || pad > originalPad)) continue;
      const accel = prev.prev ? (dx - prev.x + prev.prev.x) ** 2 + (dz - prev.z + prev.prev.z) ** 2 : 0;
      if (accel > (0.1 * span) ** 2) continue;
      const elbow = prev.prev ? acceleration(node.elbow, prev.elbow, prev.prev.elbow) : 0;
      if (elbow > (0.17 * span) ** 2) continue;
      const score =
        prev.cost +
        node.prior +
        0.05 * elbow +
        0.3 * accel +
        (edge ? 0.75 * cost(toe) + 0.25 * cost(pad) : 0.25 * r);
      if (score < node.cost) {
        node.cost = score;
        node.prev = prev;
      }
    }
  }
}
