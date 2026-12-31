import { Vector3 } from 'three';
import { landmark } from './retarget.js';
import { massCenter } from './video-flight-fit.js';
import { measureMomentum } from './video-momentum.js';
import { publishFlight } from './video-air-spin.js';

const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const clamp = (a, limit) => Math.max(-limit, Math.min(limit, a));
function bend(a, b, c) {
  const x = a[0] - b[0],
    y = a[1] - b[1],
    u = c[0] - b[0],
    v = c[1] - b[1];
  return Math.atan2(y * u - x * v, x * u + y * v);
}

// Match the visible gap across a folded joint, preserving the target
// skeleton's own two segment lengths and bend direction. A near-end-on
// segment makes inferred angles unreliable, so leave it alone.
function fold(a, b, c, u, v, w, scale) {
  const x = length(a, b),
    y = length(b, c),
    gap = scale * length(u, w);
  if (!(Math.min(x, y, scale * length(u, v), scale * length(v, w)) > 0.04)) return 0;
  const current = bend(a, b, c),
    seen = bend(u, v, w);
  const goal = Math.sign(current) * Math.acos(clamp((x * x + y * y - gap * gap) / (2 * x * y), 1));
  if (Math.abs(current - seen) > 0.65 || Math.abs(goal - current) > 0.7 || current * seen <= 0) return 0;
  return clamp(0.7 * (goal - current) + 0.3 * (seen - current), 0.23);
}

function observation(p, row, pad, image, side, aspect) {
  const marks = [11, 23, 25, 27].map((id) => landmark(image, id + side));
  if (!marks.every((m) => m && m.x > 0 && m.x < 1 && m.y > 0 && m.y < 1 && (m.visibility ?? 1) > 0.1)) return;
  const [u, v, w, t] = marks.map((m) => [m.x * aspect, -m.y]);
  const [a, b, c, d] = [pad + 2, pad - 3, pad - 2, pad - 1].map((j) =>
    p.subarray(row + 3 * j, row + 3 * j + 2),
  );
  const observed = length(u, v) + length(v, w) + length(w, t);
  if (!(observed > 0.12)) return;
  // Estimate one screen scale across the inversion. A shortened
  // projected limb in the tuck must not shrink the whole performer.
  const span = length(a, b) + length(b, c) + length(c, d);
  const weight = Math.max(
    0,
    Math.min(1, (1.9 - Math.abs(bend(a, b, c))) / 0.6, (2.1 - Math.abs(bend(b, c, d))) / 0.7),
  );
  return {
    visible: marks.every((m) => (m.visibility ?? 1) > 0.45),
    weight,
    observed,
    span,
    knee: (scale) => fold(b, c, d, v, w, t, scale),
  };
}

function rotate(p, pivot, end, angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let j = pivot + 3; j < end; j += 3) {
    const x = p[j] - p[pivot],
      y = p[j + 1] - p[pivot + 1];
    p[j] = p[pivot] + c * x + s * y;
    p[j + 1] = p[pivot + 1] + c * y - s * x;
  }
}

// Do not use a view-plane rotation to straighten through a pole
// or force a knee that is already closed into a tighter fold.
function healthy(before, after, knee) {
  function joint(p) {
    const centre = new Vector3().fromArray(p, knee);
    const a = new Vector3()
      .fromArray(p, knee - 3)
      .sub(centre)
      .normalize();
    const b = new Vector3()
      .fromArray(p, knee + 3)
      .sub(centre)
      .normalize();
    return { dot: a.dot(b), normal: a.cross(b) };
  }
  const a = joint(before),
    b = joint(after);
  return (
    a.normal.dot(b.normal) > 0 &&
    b.dot <= Math.max(a.dot, Math.cos((25 * Math.PI) / 180)) + 1e-6 &&
    b.dot >= Math.min(a.dot, Math.cos((175 * Math.PI) / 180)) - 1e-6
  );
}

// Called only on a confirmed inversion. Use the two hind limbs on a
// quadruped. Front supports and the prop remain rigid with the torso.
export function fitAirTuck(input, arc) {
  const { rig, positions, stride, masses, frames, aspect, rate } = input;
  const { first, last } = arc,
    n = last - first;
  if (
    !(
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      n >= 5 &&
      n <= 60 &&
      rate >= 15 &&
      rate <= 36 &&
      first >= 1 &&
      last + 1 < frames?.length &&
      aspect >= 0.05 &&
      aspect <= 20 &&
      positions instanceof Float32Array &&
      (last + 2) * stride <= positions.length &&
      stride === 3 * (rig.joints.length + Number(!!rig.prop)) &&
      masses?.length * 3 === stride &&
      masses.every((m) => m > 0 && Number.isFinite(m))
    )
  )
    return false;
  const pads = rig.joints.flatMap((b, j) => (b.foot && rig.joints[j - 3]?.parent === 0 ? [j] : []));
  if (pads.length !== 2) return false;
  for (const pad of pads) {
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (
      pad < 3 ||
      rig.joints[pad + 2]?.parent !== 2 ||
      moves(rig.prop?.joint) ||
      rig.joints.some((b, j) => (moves(b.parent) && !moves(j)) || (moves(j) && b.parent !== j - 1))
    )
      return false;
  }
  const source = positions.subarray((first - 1) * stride, (last + 2) * stride);
  if (!source.every(Number.isFinite)) return false;
  const rows = [],
    sizes = [];
  for (let i = 0; i <= n; i++) {
    const f = frames[i + first];
    if (!f?.image || f.cut || f.poseEdited || Number.isFinite(f.weaponAngle)) return false;
    const sides = pads.map((pad, j) => observation(source, (i + 1) * stride, pad, f.image, j, aspect));
    rows.push(sides);
    for (const s of sides) if (s?.visible) sizes.push(s.span / s.observed);
  }
  if (sizes.length < n / 2) return false;
  sizes.sort((a, b) => a - b);
  const scale = 0.5 * (sizes[(sizes.length - 1) >> 1] + sizes[sizes.length >> 1]);
  const cues = rows.map((sides) => {
    if (!sides.every(Boolean) || !sides.some((s) => s.visible)) return [0, 0];
    const w = 0.5 * (sides[0].weight + sides[1].weight);
    return sides.map((s) => w * (s.visible ? 1 : 0.5) * s.knee(scale));
  });
  if (!cues.some((c) => c.some((x) => Math.abs(x) > 0.03))) return false;
  const local = { ...input, positions: source };
  const initial = measureMomentum(local, 1, n + 1);
  const trial = source.slice(),
    candidate = { ...local, positions: trial };
  // Keep both contact impulses and their adjacent poses unchanged.
  for (let i = 2; i < n - 1; i++) {
    const row = (i + 1) * stride;
    const correction = (j) => 0.25 * (cues[i - 1][j] + 2 * cues[i][j] + cues[i + 1][j]);
    for (const [side, pad] of pads.entries()) {
      const hip = row + 3 * (pad - 3);
      if (Math.abs(cues[i][side]) < 1e-5) continue;
      const angle = correction(side);
      if (angle * cues[i][side] <= 0) continue;
      rotate(trial, hip + 3, hip + 15, angle);
      if (!healthy(source, trial, hip + 3)) return false;
    }
    const anchor = initial.centres[i],
      c = massCenter(candidate, i + 1);
    for (let j = row; j < row + 3 * rig.joints.length; j += 3) {
      trial[j] += anchor.x - c[0];
      trial[j + 1] += anchor.y - c[1];
      if (!(trial[j + 1] > 0.005 && Math.hypot(trial[j] - source[j], trial[j + 1] - source[j + 1]) <= 0.2))
        return false;
    }
    if (
      rig.prop &&
      !(trial[row + 3 * rig.prop.joint + 1] + rig.prop.length * trial[row + stride - 2] > 0.005)
    )
      return false;
  }
  return publishFlight(local, trial, initial);
}
