import { Vector3 } from 'three';
import { holdRadius } from './video-contacts.js';
import { massCenter } from './video-flight-fit.js';
import { movePaw } from './video-transfer.js';

const ground = 0.0005;

// Project a desired Z displacement onto reach and per-edge speed bounds.
// Each feasible set is an interval. Propagate both directions so the
// trajectory always has a way back to its fixed endpoint. The average of
// the two feasible walks is feasible too, without favouring either end.
function profile({ bank, stride, sign }, leg, fixed, desired, amount, root) {
  const { pad, span } = leg;
  const n = fixed.length;
  const lo = new Float64Array(n),
    hi = new Float64Array(n).fill(amount);
  const down = new Float64Array(n),
    up = new Float64Array(n);
  hi[0] = hi[1] = hi[n - 2] = hi[n - 1] = 0;
  for (let i = 0; i < n; i++) {
    const row = i * stride,
      ankle = row + (pad - 1) * 3;
    const x = bank[ankle] - bank[ankle - 6],
      y = bank[ankle + 1] - bank[ankle - 5],
      z = sign * (bank[ankle + 2] - bank[ankle - 4]);
    // For the primary foot the ankle path is fixed; solve for the root.
    // For other feet the root is fixed; solve for the ankle.
    const centre = fixed[i] + (root ? z : -z);
    const reach = Math.sqrt(Math.max(z * z, (span * 0.998) ** 2 - x * x - y * y));
    lo[i] = Math.max(0, centre - reach);
    hi[i] = Math.min(hi[i], centre + reach);
    if (!i) continue;
    if (root) {
      const v = sign * (bank[row + 2] - bank[row + 2 - stride]);
      down[i] = Math.max(0, 0.8 * v);
      up[i] = Math.max(0, -0.8 * v);
    } else {
      up[i] = down[i] = Math.max(Math.abs(fixed[i] - fixed[i - 1]), 0.04 * span);
      for (const k of [ankle + 5, ankle + 8]) {
        if (Math.max(bank[k - 1], bank[k - 1 - stride]) > ground) continue;
        const v = sign * (bank[k] - bank[k - stride]);
        up[i] = Math.max(0, Math.min(up[i], -0.92 * v));
        down[i] = Math.max(0, Math.min(down[i], 0.92 * v));
      }
    }
    lo[i] = Math.max(lo[i], lo[i - 1] - down[i]);
    hi[i] = Math.min(hi[i], hi[i - 1] + up[i]);
    if (lo[i] > hi[i] + 1e-8) return;
  }
  for (let i = n - 2; i >= 0; i--) {
    lo[i] = Math.max(lo[i], lo[i + 1] - up[i + 1]);
    hi[i] = Math.min(hi[i], hi[i + 1] + down[i + 1]);
  }
  const left = new Float64Array(n),
    right = new Float64Array(n);
  const next = (i, v, a, b) => Math.max(lo[i], v - a, Math.min(hi[i], v + b, desired[i]));
  for (let i = 1; i < n - 1; i++) {
    const j = n - 1 - i;
    left[i] = next(i, left[i - 1], down[i], up[i]);
    right[j] = next(j, right[j + 1], up[j + 1], down[j + 1]);
  }
  const goal = left.map((v, i) => (v + right[i]) / 2);
  // Local coordinate descent on squared deviation plus squared second
  // differences. Penalize acceleration of the actual torso and of each
  // ankle offset. Keep two fixed boundary samples for the 5-point stencil.
  const bias = (i) => (root ? sign * bank[i * stride + 2] : -fixed[i]);
  const at = (i) => goal[i] + bias(i);
  const weight = root ? 64 : 1;
  for (let sweep = 0; sweep < (root ? 96 : 8); sweep++)
    for (let a = 2; a < n - 2; a++) {
      const i = sweep % 2 ? a : n - 1 - a;
      const bend = 4 * (at(i - 1) + at(i + 1)) - at(i - 2) - at(i + 2) - 6 * bias(i);
      const value = (desired[i] + weight * bend) / (1 + 6 * weight);
      goal[i] = Math.max(
        lo[i],
        goal[i - 1] - down[i],
        goal[i + 1] - up[i + 1],
        Math.min(value, hi[i], goal[i - 1] + up[i], goal[i + 1] + down[i + 1]),
      );
    }
  return goal;
}

// Evaluate the stored floats, including the two stationary boundary
// samples on each side. Mass centre includes the end effector's load.
function energy(input, positions) {
  const { stride } = input,
    trial = { ...input, positions };
  let root = 0,
    com = 0;
  const centres = Array.from({ length: 3 }, () => new Float64Array(3));
  for (let i = 0; i < positions.length / stride; i++) {
    const current = massCenter(trial, i, centres[i % 3]);
    if (i < 2) continue;
    const j = i * stride + 2;
    root += (positions[j] - 2 * positions[j - stride] + positions[j - 2 * stride]) ** 2;
    for (let k = 0; k < 3; k++)
      com += (current[k] - 2 * centres[(i + 2) % 3][k] + centres[(i + 1) % 3][k]) ** 2;
  }
  return { root, com };
}

// A smaller foot jump should not become a knee snap. Check angular
// increments of both segments in world space, including the boundary.
function smoothLegs({ bank, stride, legs, rate }, trial) {
  let old = 0,
    next = 0,
    oldPeak = 0,
    nextPeak = 0;
  const a = new Vector3(),
    b = new Vector3();
  const axis = (z, j, out) => out.set(z[j] - z[j - 3], z[j + 1] - z[j - 2], z[j + 2] - z[j - 1]);
  const turn = (z, k) => axis(z, k, a).angleTo(axis(z, k - stride, b));
  for (const { pad } of legs)
    for (const joint of [pad - 2, pad - 1]) {
      for (let k = stride + 3 * joint; k < bank.length; k += stride) {
        const v = turn(bank, k),
          u = turn(trial, k);
        if (u > v + 4 / rate) return false;
        old += v * v;
        next += u * u;
        oldPeak = Math.max(oldPeak, v);
        nextPeak = Math.max(nextPeak, u);
      }
    }
  return next < old && nextPeak <= oldPeak + 1e-5;
}

function attempt(window, lead, amount, torso) {
  const { bank, stride, rig, sign, legs, capacity, area, edge, radius, before } = window;
  const n = bank.length / stride;
  const foot = new Float64Array(n);
  let remaining = area;
  for (let i = edge; i < n; i++) {
    remaining -= capacity[i];
    foot[i] = amount * Math.max(0, remaining / area);
  }
  const smooth = foot.map((_, i) => {
    let sum = 0,
      weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = 1 - (k / (radius + 1)) ** 2;
      sum += w * (foot[i + k] ?? 0);
      weight += w;
    }
    return (torso * sum) / weight;
  });
  const root = profile(window, lead, foot, smooth, amount, true);
  if (!root) return;
  const trial = bank.slice(),
    change = new Vector3();
  for (const leg of legs) {
    const target = leg === lead ? foot : profile(window, leg, root, root, amount, false);
    if (!target) return;
    for (let i = 1; i < n - 1; i++) {
      const dz = sign * (target[i] - root[i]);
      if (Math.abs(dz) < 1e-8) continue;
      const row = i * stride + leg.pad * 3;
      if (
        !movePaw(trial, row, leg.upper, leg.lower, change.set(0, 0, dz), 0.42) ||
        trial[row] !== bank[row] ||
        Math.abs(trial[row + 2] - bank[row + 2] - dz) > 1e-5 ||
        Math.hypot(trial[row - 6] - bank[row - 6], trial[row - 5] - bank[row - 5]) >
          Math.min(0.08 * leg.span, 0.15) ||
        trial[row - 5] < 0
      )
        return;
    }
  }
  for (let i = 1; i < n - 1; i++) {
    const row = i * stride;
    for (let j = row + 2; j < row + 3 * rig.joints.length; j += 3) {
      trial[j] += sign * root[i];
      if (!(Math.abs(trial[j]) < 1000)) return;
    }
  }
  // Reject even a clamped IK result that shifts error to a different
  // sample or to another planted toe, including at the exit.
  for (let i = 1; i < n; i++)
    for (const { pad } of legs)
      for (const j of [pad, pad + 1]) {
        const k = i * stride + 3 * j + 2;
        if (Math.max(bank[k - 1], bank[k - 1 - stride]) > ground) continue;
        const v = bank[k] - bank[k - stride],
          u = trial[k] - trial[k - stride];
        if (u > Math.max(0, v) + 1e-6 || u < Math.min(0, v) - 1e-6) return;
      }
  const after = energy(window, trial);
  if (!(after.root < before.root && after.com < before.com && smoothLegs(window, trial))) return;
  bank.set(trial);
  return true;
}

// A planted foot can snap much farther in depth than the root when
// estimated scale changes. A rigid correction alone cannot remove that
// differential. Pair only isolated jumps with *observed* opposite drift
// during the same hold. Never spread a jump across static neighbours.
export function settleDepthBreaks(input, pads, candidates, ids, distance) {
  const { positions: p, rig, start, end, stride, rate, friction, frames } = input;
  const length = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const legs = pads.map((pad) => {
    const upper = length(pad - 2),
      lower = length(pad - 1);
    return { pad, upper, lower, span: upper + lower };
  });
  for (const { pad } of legs) {
    const moved = (j) => j >= pad - 2 && j <= pad + 1;
    if (moved(rig.prop?.joint) || rig.joints.some((b, j) => moved(b.parent) && !moved(j))) return 0;
  }
  const radius = Math.round(0.2 * rate);
  const at = (i, j = 0) => (start + i) * stride + 3 * j + 2;
  const step = (i, j) => p[at(i, j)] - p[at(i - 1, j)];
  let count = 0,
    free = 0;
  for (const [centre, mask] of candidates.entries()) {
    const first = centre - radius - 2;
    if (!mask || first < free) continue;
    for (const [slot, lead] of legs.entries()) {
      if (!(mask & (1 << slot))) continue;
      const { pad, span } = lead,
        id = ids[slot];
      const sign = -Math.sign(step(centre));
      const jump = Math.min(-sign * step(centre, pad), -sign * step(centre, pad + 1));
      // Ankle agreement rules out a distal pivot about a fixed ankle.
      if (-sign * step(centre, pad - 1) < 0.75 * jump) continue;
      const nearby = Math.max(
        ...[pad, pad + 1].flatMap((j) => [Math.abs(step(centre - 1, j)), Math.abs(step(centre + 1, j))]),
      );
      if (!(jump > Math.max(1.5 * Math.abs(step(centre)), 2 * nearby, 0.2 * span, 3 / rate))) continue;
      const limit = Math.min(end - start - 1, centre + Math.round(1.5 * rate) + radius + 2);
      let tail = first - 1;
      for (let i = first; i <= limit; i++) {
        const frame = frames[start + i],
          row = at(i, pad);
        if (
          !frame?.image ||
          frame.cut ||
          frame.poseEdited ||
          input.travel?.speed?.[i] ||
          Math.min(p[row - 1], p[row + 2]) > ground ||
          !(distance(centre, i, id) <= holdRadius && distance(centre, i, id + 4) <= holdRadius)
        )
          break;
        tail = i;
      }
      const edge = centre - first,
        capacity = new Float64Array(tail - first + 1);
      let area = 0,
        last;
      for (let i = centre + Math.max(2, Math.round(0.1 * rate)); i <= tail - radius - 2; i++) {
        if (sign * step(i) <= 0) continue;
        const w = Math.min(sign * step(i, pad), sign * step(i, pad + 1));
        if (w > 0) {
          capacity[i - first] = w;
          area += w;
          last = i;
        }
      }
      if (!last) continue;
      const stop = last + radius + 2;
      const bank = p.subarray(at(first) - 2, at(stop + 1) - 2);
      const window = {
        ...input,
        bank,
        legs,
        sign,
        radius,
        capacity,
        area,
        edge,
        before: energy(input, bank),
      };
      const max = Math.min(0.5 * span, 0.95 * jump, 0.95 * area) * Math.min(1, friction / 0.8);
      // Allow the primary leg to absorb more if another planted foot
      // limits torso travel. Back off the entire event on any violation.
      for (let amount = max; amount >= Math.max(0.03 * span, 0.25 * max); amount *= 0.9) {
        if (!attempt(window, lead, amount, 1) && !attempt(window, lead, amount, 0.75)) continue;
        count++;
        free = stop + 1;
        break;
      }
      if (free > first) break;
    }
  }
  return count;
}
