import { Vector3 } from 'three';

// Each row contains shoulder, elbow, wrist, pad and toe in world space.
const step = 15;
const point = (p, k) => new Vector3().fromArray(p, k);
const axis = (p, k) => point(p, k).sub(point(p, k - 3));
const slide = (p, k) => Math.hypot(p[k] - p[k - step], p[k + 2] - p[k + 2 - step]);
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const near = 0.005;

function rotateToe({ source: p, trial: q }, k, angle) {
  const u = p[k] - p[k - 3],
    v = p[k + 2] - p[k - 1],
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  q[k] = p[k - 3] + u * cos + v * sin;
  q[k + 2] = p[k - 1] + v * cos - u * sin;
}

// Rotating a digit around a fixed pad changes the loaded centre. To
// cancel that change, the elbow displacement d determines the wrist
// displacement -a*d-load, where a is the elbow/wrist mass ratio. The
// three rigid links then give three spheres in d. Choose the solution
// nearest zero and reject singular or unreachable configurations.
function compensate({ source: p, trial: q, a, b, bound, share }, k) {
  const load = point(q, k).sub(point(p, k)).multiplyScalar(b);
  const upper = axis(p, k - 9),
    lower = axis(p, k - 6),
    distal = axis(p, k - 3);
  const A = upper.clone().negate(),
    R = A.length();
  const B = lower
      .clone()
      .sub(load)
      .multiplyScalar(1 / (1 + a)),
    S = lower.length() / (1 + a);
  const C = distal
      .clone()
      .add(load)
      .multiplyScalar(-1 / a),
    T = distal.length() / a;
  const ex = B.sub(A),
    L = ex.length();
  ex.normalize();
  const ey = C.sub(A),
    P = ey.dot(ex);
  ey.addScaledVector(ex, -P);
  const J = ey.length();
  ey.normalize();
  if (!(Math.min(L, J) > 1e-6)) return false;
  const x = (R * R - S * S + L * L) / (2 * L),
    y = (R * R - T * T + P * P + J * J - 2 * P * x) / (2 * J);
  const z = Math.sqrt(R * R - x * x - y * y);
  if (!Number.isFinite(z)) return false;
  const d = A.addScaledVector(ex, x).addScaledVector(ey, y),
    ez = ex.cross(ey);
  const plane = d.dot(ez);
  if (Math.abs(plane) < 1e-6 && z > 1e-6) return false;
  d.addScaledVector(ez, plane > 0 ? -z : z);
  const wrist = d.clone().multiplyScalar(-a).sub(load);
  if (d.length() > bound || wrist.length() > bound) return false;
  point(p, k - 9)
    .add(d)
    .toArray(q, k - 9);
  point(p, k - 6)
    .add(wrist)
    .toArray(q, k - 6);
  if (!(q[k - 8] > 0 && q[k - 5] > 0)) return false;
  // Preserve the side of each bend. Recheck the actual stored lengths.
  const links = [k - 9, k - 6, k - 3, k];
  for (const h of links) if (!(Math.abs(axis(p, h).length() - axis(q, h).length()) < 1e-6)) return false;
  for (const h of [k - 6, k - 3, k]) {
    const normal = (t) => axis(t, h - 3).cross(axis(t, h));
    if (normal(p).dot(normal(q)) < 0) return false;
  }
  const offset = (h) => point(q, h).sub(point(p, h));
  return (
    load
      .addScaledVector(offset(k - 9), a)
      .add(offset(k - 6))
      .length() *
      share <
    1e-7
  );
}

function separated(leg, i) {
  const { source: p, trial: q, positions, stride, pads, pad, origin, span } = leg;
  const row = (origin + i) * stride;
  for (const other of pads) {
    if (other === pad) continue;
    for (const j of [-2, -1, 1]) {
      const k = i * step + 9 + 3 * j;
      for (const offset of j === 1 ? [0, 1] : [j]) {
        const v = point(positions, row + 3 * (other + offset));
        if (point(q, k).distanceTo(v) + 1e-6 < Math.min(0.14 * span, point(p, k).distanceTo(v))) return false;
      }
    }
  }
  return true;
}

// Compare the rounded trajectories, including both boundary stencils.
// A yaw must not move slip to an earlier quiet edge or to another paw.
function improvement(leg, left, right) {
  const { source: p, trial: q, rate, span, u, v } = leg;
  const travel = (t, k) => point(t, k).distanceTo(point(t, k - step));
  const acceleration = (t, k) =>
    point(t, k + step)
      .add(point(t, k - step))
      .addScaledVector(point(t, k), -2)
      .length();
  let gain = 0,
    total = 0,
    old = 0,
    high = 0,
    low = 0,
    speed = 0,
    prior = 0;
  for (let i = left; i <= right; i++) {
    const k = i * step + 12;
    if (Math.max(p[k + 1], p[k - step + 1]) <= near) {
      const saved = slide(p, k) - slide(q, k);
      if (saved < -1e-6) return 0;
      if (i >= u && i <= v) gain += saved;
    }
    for (const offset of [0, -3, -6, -9]) {
      const h = k + offset;
      const ang = (t) => axis(t, h).angleTo(axis(t, h - step));
      const max = offset === 0 ? 0.5 : offset === -3 ? 0.24 : 0.6;
      if (ang(q) > Math.max(ang(p), max) + 1e-6) return 0;
      const a = acceleration(p, h),
        d = acceleration(q, h);
      if (d > a + Math.min(0.007 * span, 6 / rate ** 2)) return 0;
      total += d * d;
      old += a * a;
      high = Math.max(high, d);
      low = Math.max(low, a);
      prior = Math.max(prior, travel(p, h));
      speed = Math.max(speed, travel(q, h));
    }
  }
  return total <= old + 1e-9 && high <= low + 1e-6 && speed <= prior + 1e-6 ? gain : 0;
}

function pivot(input, pads, slot, plants, first, last) {
  const { positions: p, stride: s, masses, rate, start, end, rig, frames } = input,
    pad = pads[slot];
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const span = link(pad - 1) + link(pad - 2);
  if (!(span > 1e-5 && Number.isFinite(span))) return 0;
  const at = (i) => i * s + pad * 3 + 3;
  let peak = 0,
    sign = 1,
    u,
    v;
  for (let i = first + 1; i <= last; i++) {
    if (!plants[4 * (i - start) + slot]) continue;
    const k = at(i);
    const digit = axis(p, k),
      dx = p[k] - p[k - s],
      dz = p[k + 2] - p[k - s + 2],
      speed = Math.hypot(dx, dz);
    const lateral = dx * digit.z - dz * digit.x;
    if (Math.abs(lateral) < 0.6 * digit.length() * speed || speed * rate < 1.5 * span) continue;
    if (!u) u = i;
    v = i;
    if (speed > peak) {
      peak = speed;
      sign = Math.sign(lateral);
    }
  }
  if (!u || v - u > 4) return 0;
  const origin = Math.max(start, first - 6),
    limit = Math.min(end, last + 9);
  const source = new Float32Array((limit - origin) * step),
    trial = source.slice();
  for (let i = origin; i < limit; i++) source.set(p.subarray(at(i) - 12, at(i) + 3), (i - origin) * step);
  const leg = {
    source,
    trial,
    a: masses[pad - 2] / masses[pad - 1],
    b: masses[pad + 1] / masses[pad - 1],
    share: masses[pad - 1] / masses.reduce((sum, m) => sum + m, 0),
    bound: 0.015 * span,
    stride: s,
    positions: p,
    pads,
    pad,
    origin,
    span,
    rate,
    u: u - origin,
    v: v - origin,
  };
  let best = 0.0005 * span,
    result;
  // Split the change in heading between approach and release. Keep
  // the maximum correction speed independent of the sample frequency.
  for (const ramp of [5, 4])
    for (const width of [1, 2, 3]) {
      const left = first - ramp,
        right = last + width + 4;
      if (left <= start || right >= end - 1 || frames.slice(left - 1, right + 2).some((f) => !f?.image))
        continue;
      for (const [a, b] of [
        [1, 0],
        [1, 0.5],
        [0, 1],
      ])
        for (const size of [0.2, 0.18, 0.14, 0.1, 0.06, 0.04, 0.02]) {
          const yaw = (i) =>
            sign *
            size *
            Math.min(1, input.friction / 0.8) *
            (i < first
              ? a * ease((i - left) / ramp)
              : a * (1 - 0.05 * Math.min(1, (i - first) / Math.max(1, u - first - 1))) -
                (0.95 * a + b) * ease((i - u + 1 + width) / (v - u + 1 + 2 * width)) +
                b * ease((i - v - width) / 4));
          trial.set(source);
          let valid = true;
          for (let i = left + 1; i <= right; i++) {
            const turn = yaw(i);
            if (Math.abs(turn - yaw(i - 1)) * rate > 2.4) {
              valid = false;
              break;
            }
            if (i < right && Math.abs(turn) > 1e-8) rotateToe(leg, (i - origin) * step + 12, turn);
          }
          if (!valid) continue;
          // Skip the full IK and effort checks for candidates that cannot improve
          // on a previously accepted turn.
          let estimate = 0;
          for (let i = leg.u; i <= leg.v; i++) {
            const k = i * step + 12;
            estimate += slide(source, k) - slide(trial, k);
          }
          if (!(estimate > best)) continue;
          for (let i = left + 1; i < right && valid; i++) {
            const k = (i - origin) * step + 12;
            if (trial[k] !== source[k] || trial[k + 2] !== source[k + 2]) valid = compensate(leg, k);
          }
          if (!valid) continue;
          const gain = improvement(leg, left - origin, right - origin);
          if (!(gain > best)) continue;
          for (let i = left + 1; i < right && valid; i++) valid = separated(leg, i - origin);
          if (!valid) continue;
          best = gain;
          result = trial.slice();
        }
    }
  if (!result) return 0;
  for (let i = origin; i < limit; i++)
    p.set(result.subarray((i - origin) * step, (i + 1 - origin) * step), at(i) - 12);
  return last - first + 1;
}

// Called only for validated four-leg body shots with detector support.
// Work on forepaws. A hand, tool or custom branch cannot be a pivot.
export function fitToePivots(input, pads, plants) {
  const { positions: p, stride: s, rig, start, end, frames } = input;
  if (
    !plants ||
    pads.length !== 4 ||
    plants.length !== 4 * (end - start) ||
    input.mode !== 'body' ||
    input.loop ||
    input.forelegs === 'arms'
  )
    return 0;
  for (let i = start; i < end; i++) {
    const f = frames[i];
    if (
      !f ||
      (i > start && f.cut) ||
      f.poseEdited ||
      Number.isFinite(f.weaponAngle) ||
      pads.every((j) => Math.min(p[i * s + j * 3 + 1], p[i * s + j * 3 + 4]) >= 1e-5)
    )
      return 0;
  }
  let changed = 0;
  for (const slot of [1, 3]) {
    const pad = pads[slot],
      k = pad * 3 + 4;
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (moves(rig.prop?.joint) || rig.joints.some((b, j) => moves(b.parent) && !moves(j))) continue;
    let previous = start;
    for (let i = start; i < end; ) {
      if (!(p[i * s + k] <= near)) {
        i++;
        continue;
      }
      const first = i;
      while (i < end && p[i * s + k] <= near) i++;
      if (i - first < 5 || i - first > input.rate + 1 || first - 5 <= previous) continue;
      const fitted = pivot(input, pads, slot, plants, first, i - 1);
      if (fitted) previous = i + 7;
      changed += fitted;
    }
  }
  return changed;
}
