import { measureMomentum } from './video-momentum.js';
import { massCenter } from './video-flight-fit.js';

const clearance = 0.005;
const speed = 0.65;
const angleLimit = 0.035;

function statistics({ intervals }) {
  const mean = intervals.reduce((s, x) => s + x.z, 0) / intervals.length;
  let variance = 0,
    torque = 0,
    peak = 0;
  for (const [i, x] of intervals.entries()) {
    variance += (x.z - mean) ** 2;
    if (!i) continue;
    const squared = x.distanceToSquared(intervals[i - 1]);
    torque += squared;
    peak = Math.max(peak, squared);
  }
  return { mean, variance, torque, peak };
}

// With an extra XY rotation theta[i] about each loaded centre, interval
// angular momentum Lz*dt becomes cross*cos(d) + dot*sin(d), where
// d = theta[i+1] - theta[i]. Fit a nearly constant value without changing
// contact times or accumulating spin on either supported pose.
function redistribute(input, initial, dots, mean, budget, lockedShare) {
  const { stride, positions, rig, rate } = input;
  const { intervals, centres } = initial;
  const n = intervals.length,
    step = speed / rate;
  const angles = new Float64Array(n + 1);
  const limit = centres.map(({ x, y }, i) => {
    const row = (i + 1) * stride;
    let radius = 0;
    for (let j = 0; j < rig.joints.length; ++j) {
      const k = row + j * 3;
      radius = Math.max(radius, Math.hypot(positions[k] - x, positions[k + 1] - y));
    }
    if (rig.prop) {
      const k = row + rig.prop.joint * 3,
        h = row + stride - 3;
      radius = Math.max(
        radius,
        Math.hypot(
          positions[k] + positions[h] * rig.prop.length - x,
          positions[k + 1] + positions[h + 1] * rig.prop.length - y,
        ),
      );
    }
    return Math.min(angleLimit, budget / (radius + lockedShare));
  });
  // Coordinate descent touches two adjacent intervals. The small penalty
  // on the absolute angle keeps the result close to the recorded pose.
  const edge = (i) => {
    const d = angles[i + 1] - angles[i],
      c = Math.cos(d),
      s = Math.sin(d);
    const z = intervals[i].z;
    return [c * z + s * dots[i], c * dots[i] - s * z];
  };
  for (let pass = 0; pass < 30; ++pass) {
    let largest = 0;
    for (let j = 1; j < n; ++j) {
      const i = pass % 2 ? j : n - j;
      const [u, du] = edge(i - 1),
        [v, dv] = edge(i);
      const scale = du * du + dv * dv;
      const change = (dv * (v - mean) - du * (u - mean) - 0.1 * scale * angles[i]) / (1.1 * scale);
      const min = Math.max(-limit[i], angles[i - 1] - step, angles[i + 1] - step);
      const max = Math.min(limit[i], angles[i - 1] + step, angles[i + 1] + step);
      const result = Math.max(min, Math.min(max, angles[i] + change));
      if (!Number.isFinite(result)) return;
      largest = Math.max(largest, Math.abs(result - angles[i]));
      angles[i] = result;
    }
    if (largest < 1e-8) break;
  }
  return angles;
}

// Include both end contacts in the stencil. Test actual world-space
// accelerations of the points and prop tip, never a unit direction.
function effort({ positions: p, rig, stride: s }) {
  let sum = 0,
    peak = 0;
  const second = (k) => p[k - s] + p[k + s] - 2 * p[k];
  for (let row = s; row < p.length - s; row += s) {
    for (let j = 0; j < s; j += 3) {
      const tip = !!rig.prop && j === s - 3;
      let squared = 0;
      for (let k = 0; k < 3; k++) {
        const d = second(row + j + k);
        squared += (tip ? second(row + 3 * rig.prop.joint + k) + rig.prop.length * d : d) ** 2;
      }
      sum += squared;
      peak = Math.max(peak, squared);
    }
  }
  return { sum, peak };
}

function rotate(input, q, centres, angles, budget, lockedShare) {
  const { positions: p, rig, stride: s } = input;
  const { prop, joints } = rig;
  for (let i = 1; i < angles.length - 1; ++i) {
    const { x, y } = centres[i],
      c = Math.cos(angles[i]),
      t = Math.sin(angles[i]);
    const row = (i + 1) * s,
      axis = row + 3 * joints.length;
    let u = 0,
      v = 0;
    if (prop) {
      const a = c * p[axis] - t * p[axis + 1],
        b = t * p[axis] + c * p[axis + 1];
      if (lockedShare) {
        // The loaded centre would move when restoring a tracked shaft.
        // Cancel that motion with an equal translation of all particles.
        u = lockedShare * (a - p[axis]);
        v = lockedShare * (b - p[axis + 1]);
      } else {
        q[axis] = a;
        q[axis + 1] = b;
      }
    }
    for (let k = row; k < axis; k += 3) {
      const dx = p[k] - x,
        dy = p[k + 1] - y;
      q[k] = x + c * dx - t * dy + u;
      q[k + 1] = y + t * dx + c * dy + v;
      if (
        !(
          p[k + 1] > clearance &&
          q[k + 1] > clearance &&
          Math.hypot(q[k] - p[k], q[k + 1] - p[k + 1]) <= budget + 1e-6
        )
      )
        return false;
    }
    if (prop) {
      const grip = row + 3 * prop.joint;
      const shift = (k) => q[grip + k] - p[grip + k] + prop.length * (q[axis + k] - p[axis + k]);
      if (
        !(
          q[grip + 1] + prop.length * q[axis + 1] > clearance &&
          Math.hypot(shift(0), shift(1)) <= budget + 1e-6
        )
      )
        return false;
    }
  }
  return true;
}

// Called after a validated complete inversion on the local flat floor.
// All writes stay private until the quantized trial passes the checks.
export function settleFlightAngle(input, arc) {
  const { positions, rig, stride, rate, masses, frames, grip, friction = 0.8 } = input;
  const { first, last } = arc,
    n = last - first;
  if (
    !(positions instanceof Float32Array) ||
    !Array.isArray(frames) ||
    !rig?.joints?.length ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    !(n >= 4 && n <= 60 && rate >= 15 && rate <= 36 && friction >= 0 && friction <= 2) ||
    first <= Math.max(0, input.start ?? 0) ||
    last + 1 >= Math.min(input.end ?? frames.length, frames.length) ||
    (last + 2) * stride > positions.length ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop)) ||
    masses?.length * 3 !== stride ||
    !masses.every((m) => m > 0 && Number.isFinite(m))
  )
    return false;
  for (let i = first; i <= last; i++) {
    const f = frames[i];
    if (!f?.image || f.cut || f.poseEdited || Number.isFinite(f.weaponAngle)) return false;
  }
  const source = positions.subarray((first - 1) * stride, (last + 2) * stride);
  if (!source.every(Number.isFinite)) return false;
  for (const i of [first, last]) {
    const row = i * stride;
    if (
      !rig.joints.some((b, j) => {
        const k = row + 3 * j;
        return b.foot && Math.min(Math.abs(positions[k + 1]), Math.abs(positions[k + 4])) <= 0.0005;
      })
    )
      return false;
  }
  const local = { ...input, positions: source },
    dots = [];
  const initial = measureMomentum(local, 1, n + 1, undefined, dots);
  const before = statistics(initial);
  if (!(before.variance > 1e-14) || dots.some((x) => !(x > 0))) return false;
  const lock = rig.prop && (grip?.startsWith('track') || grip === 'marker');
  const lockedShare = lock ? (rig.prop.length * 0.5 * masses.at(-1)) / masses.reduce((a, b) => a + b, 0) : 0;
  const budget = 0.02 * Math.max(...rig.joints.map((j) => j.p.y));
  const angles = redistribute(local, initial, dots, before.mean, budget, lockedShare);
  const trial = source.slice();
  if (!angles || !rotate(local, trial, initial.centres, angles, budget, lockedShare)) return false;
  return publishFlight(local, trial, initial);
}

// The first and last rows supply the grounded neighbours. Reuse the
// same force and momentum checks for rigid and articulated edits.
export function publishFlight(local, trial, initial) {
  const { rate, stride, positions: source, friction = 0.8 } = local;
  const n = initial.intervals.length;
  const before = statistics(initial);
  // The planar formula is approximate when a tracked shaft stays fixed.
  // Remeasure all three momentum components including the prop mass.
  const candidate = { ...local, positions: trial };
  const fitted = measureMomentum(candidate, 1, n + 1);
  const after = statistics(fitted);
  if (
    !(
      after.variance < 0.995 * before.variance &&
      fitted.variance < 0.995 * initial.variance &&
      after.torque <= before.torque &&
      after.peak <= before.peak
    )
  )
    return false;
  const prev = effort(local),
    next = effort(candidate);
  if (!(next.sum <= prev.sum && next.peak <= prev.peak + 1e-9)) return false;
  for (let i = 1; i < n; i++) {
    if (!(fitted.centres[i].distanceTo(initial.centres[i]) < 5e-7)) return false;
  }
  const centres = fitted.centres;
  for (let i = 0; i <= n; i++) {
    const current = centres[i];
    const previous = i === 0 ? current.clone().fromArray(massCenter(candidate, 0)) : centres[i - 1];
    const following = i === n ? current.clone().fromArray(massCenter(candidate, n + 2)) : centres[i + 1];
    const d = previous.clone().add(following).addScaledVector(current, -2);
    d.y += 9.81 / (rate * rate);
    if (i === 0 || i === n) {
      if (!(d.y >= 0 && d.y * rate <= 8 && Math.hypot(d.x, d.z) <= friction * d.y + 1e-6)) return false;
    } else if (!(d.length() < 1e-6)) return false;
  }
  source.set(trial.subarray(2 * stride, (n + 1) * stride), 2 * stride);
  return true;
}
