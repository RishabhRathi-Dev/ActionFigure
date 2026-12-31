import { Vector3 } from 'three';
import { landmark } from './retarget.js';
import { massCenter } from './video-flight-fit.js';
import { movePaw } from './video-transfer.js';

// A validated step supplies scale and a stable opening stance. Hip centres
// survive the camera-plane unwinding. Use their displacement as a soft
// target for the two ends, never as an extra force during flight.
function guide({ positions, stride, frames }, { first, last }, scale) {
  const hip = (i) => {
    const a = landmark(frames[i].image, 23),
      b = landmark(frames[i].image, 24);
    if (![a, b].every((v) => v && v.x > 0 && v.x < 1 && v.y > 0 && v.y < 1 && (v.visibility ?? 1) > 0.45))
      return NaN;
    return (a.y + b.y) / 2;
  };
  const rows = [];
  for (let i = first + 1; i < last; i++)
    rows.push(positions[1] + (hip(0) - hip(i)) * scale - positions[i * stride + 1]);
  if (!rows.every(Number.isFinite)) return NaN;
  rows.sort((a, b) => a - b);
  return rows[rows.length >> 1];
}

// A supported toe may pivot while the heel rises. Keep the same yaw and
// toe position and preserve the length of the pad-to-toe segment.
function roll(frame, id, p, k, scale, rise) {
  const target = new Vector3(0, -rise, 0);
  if (rise <= 0 || !id || p[k + 1] - p[k + 4] < 0.005) return target;
  const a = landmark(frame.image, id),
    t = landmark(frame.image, id + 4);
  if (![a, t].every((b) => b && b.y > 0 && b.y < 1 && b.x > 0 && b.x < 1 && (b.visibility ?? 1) > 0.5))
    return target;
  const u = p[k] - p[k + 3],
    v = p[k + 2] - p[k + 5],
    h = p[k + 1] - p[k + 4];
  const length = Math.hypot(u, v, h);
  const lift = Math.min(rise, (t.y - a.y) * scale - (p[k - 2] - p[k + 4]), 0.65 * length - h);
  if (!(lift > 0 && u * u + v * v > 1e-8)) return target;
  const ratio = Math.sqrt(1 - (lift * (2 * h + lift)) / (u * u + v * v)) - 1;
  return target.set(u * ratio, lift - rise, v * ratio);
}

function candidate(input, legs, i, level, scale, rise) {
  const { positions: p, stride, frames, rig } = input;
  const row = i * stride,
    q = p.slice(row, row + stride);
  if (rise) {
    for (const { pad, upper, lower, id } of legs) {
      const k = 3 * pad;
      const gap = Math.min(q[k + 1], q[k + 4]) - level;
      if (gap > 0.005) {
        if (gap + rise <= 0.005) return;
        continue;
      }
      const t = roll(frames[i], id, q, k, scale, rise);
      if (
        !movePaw(q, k, upper, lower, t, 0.35) ||
        !(
          Math.hypot(
            q[k] - p[row + k] - t.x,
            q[k + 1] - p[row + k + 1] - t.y,
            q[k + 2] - p[row + k + 2] - t.z,
          ) <= 1e-6
        )
      )
        return;
      // Re-anchor the toe after the horizontal rotation of the sole.
      q[k + 3] = p[row + k + 3];
      q[k + 4] = p[row + k + 4] - rise;
      q[k + 5] = p[row + k + 5];
    }
    for (let k = 1; k < 3 * rig.joints.length; k += 3) q[k] += rise;
  }
  return { q, c: massCenter({ ...input, positions: q }, 0), rise };
}

// Second differences centred one frame inside the arc through three
// frames outside. Subtract the linear airborne contribution analytically.
function knees(legs, poses, delta, n) {
  let peak = 0,
    energy = 0;
  for (const { pad } of legs) {
    const k = (pad - 2) * 3;
    for (let i = 0; i < 5; i++) {
      let sum = 0;
      const weight = i === 0 ? -1 : i === 1 ? 1 - 1 / n : 0;
      for (let j = 0; j < 3; j++) {
        const v = poses[i].q[k + j] + poses[i + 2].q[k + j] - 2 * poses[i + 1].q[k + j] + weight * delta[j];
        sum += v * v;
      }
      peak = Math.max(peak, sum);
      energy += sum;
    }
  }
  return { peak, energy };
}

// Keep a support correction from introducing a new snap at the tip of
// a held object. The axis slot is a direction, so include socket motion.
function tip(poses, prop, delta, n) {
  const at = (i, j) => {
    const p = poses[i].q;
    return p[3 * prop.joint + j] + prop.length * p[p.length - 3 + j];
  };
  return Array.from({ length: 5 }, (_, i) => {
    const w = i === 0 ? -1 : i === 1 ? 1 - 1 / n : 0;
    const d = (j) => at(i, j) + at(i + 2, j) - 2 * at(i + 1, j) + w * delta[j];
    return Math.hypot(d(0), d(1), d(2));
  });
}

function solveSide(input, arc, legs, scale, goal, sign, reference) {
  const { positions, rate, stride, rig, friction } = input;
  const { first, last, height } = arc,
    n = last - first;
  const at = (i) => (sign < 0 ? first - i : last + i);
  const point = (i, y) => candidate(input, legs, at(i), sign < 0 ? 0 : height, scale, y);
  const supported = (a, b, c) => {
    const up = a[1] + c[1] - 2 * b[1] + 9.81 / (rate * rate);
    const tangent = Math.hypot(a[0] + c[0] - 2 * b[0], a[2] + c[2] - 2 * b[2]);
    return up >= 0 && up * rate <= 8 && tangent <= friction * up + 1e-6;
  };
  const src = Array.from({ length: 7 }, (_, i) => point(i - 2, 0));
  const [a, b, c, d, e, f, g] = src;
  if (supported(c.c, d.c, e.c) && supported(d.c, e.c, f.c)) return false;
  const original = src.map((_, j) => ({
    q: reference.subarray(at(j - 2) * stride, (at(j - 2) + 1) * stride),
  }));
  const before = knees(legs, original, [0, 0, 0], n);
  const held = rig.prop && tip(original, rig.prop, [0, 0, 0], n);
  // At most 33 candidate heights per supported pose, regardless of
  // recording length. Check the outer constraints before the inner ones.
  const step = 0.004 * Math.min(1, ...legs.map(({ upper, lower }) => upper + lower));
  const options = [0, 1, 2].map((i) =>
    Array.from({ length: 33 }, (_, k) => point(i, (k - 16) * step)).filter(Boolean),
  );
  let best = Infinity,
    solution;
  for (const z of options[2]) {
    if (!supported(z.c, f.c, g.c)) continue;
    for (const y of options[1]) {
      if (!supported(y.c, z.c, f.c)) continue;
      for (const x of options[0]) {
        if (!supported(x.c, y.c, z.c)) continue;
        const delta = x.c.map((v, i) => v - c.c[i]);
        const air = b.c.map((v, i) => v + delta[i] * (1 - 1 / n));
        if (!supported(air, x.c, y.c)) continue;
        const poses = [a, b, x, y, z, f, g];
        const fit = knees(legs, poses, delta, n);
        if (fit.peak > before.peak + 1e-8 || fit.energy > before.energy) continue;
        if (held && tip(poses, rig.prop, delta, n).some((v, i) => v > held[i] + 0.01)) continue;
        const cost = fit.energy + 8 * ((x.rise - goal) ** 2 + y.rise ** 2 + z.rise ** 2);
        if (cost < best) {
          best = cost;
          solution = { poses: [x, y, z], delta };
        }
      }
    }
  }
  if (!solution) return false;
  for (const [i, pose] of solution.poses.entries()) positions.set(pose.q, at(i) * stride);
  // A linear displacement to the opposite support leaves gravity intact.
  for (let i = 1; i < n; i++) {
    const row = at(-i) * stride;
    for (let j = 0; j < rig.joints.length * 3; j++) positions[row + j] += solution.delta[j % 3] * (1 - i / n);
  }
  return true;
}

// Called on a private, already raised trial. The caller checks both
// contact impulses and every swept joint and tool before publishing it.
export function fitImpacts(input, arc, scale) {
  const { rig, frames, positions, stride, friction, rate, masses } = input;
  const { first, last } = arc;
  if (
    !(
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      positions instanceof Float32Array &&
      frames?.length * stride === positions.length &&
      frames.length <= rate * 4 &&
      stride === 3 * (rig.joints.length + Number(!!rig.prop)) &&
      masses?.length * 3 === stride &&
      masses.every((m) => m > 0 && Number.isFinite(m)) &&
      rate >= 15 &&
      rate <= 36 &&
      friction <= 2 &&
      arc.height > 0 &&
      arc.height <= 0.4 &&
      scale > 0 &&
      scale < 10 &&
      friction > 0 &&
      first >= 4 &&
      last - first >= 5 &&
      last + 4 < positions.length / stride
    ) ||
    !Array.isArray(frames) ||
    frames.some((f) => !f?.image || f.cut || f.poseEdited || Number.isFinite(f.weaponAngle))
  )
    return false;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const legs = [];
  for (const [slot, pad] of pads.entries()) {
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (
      pad < 3 ||
      pad + 1 >= rig.joints.length ||
      moves(rig.prop?.joint) ||
      rig.joints.some((b, j) => moves(b.parent) && !moves(j))
    )
      return false;
    const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
    const upper = link(pad - 2),
      lower = link(pad - 1);
    if (!(Math.min(upper, lower) > 1e-5 && Number.isFinite(upper + lower))) return false;
    legs.push({ pad, upper, lower, id: pads.length === 2 ? 27 + slot : null });
  }
  if (!legs.length) return false;
  // Do not use a second leap as part of the supporting step.
  for (const base of [first, last])
    for (let k = 0; k <= 4; k++) {
      const i = base + (base === first ? -k : k),
        level = base === first ? 0 : arc.height;
      if (
        !pads.some(
          (pad) =>
            Math.abs(
              Math.min(positions[i * stride + 3 * pad + 1], positions[i * stride + 3 * pad + 4]) - level,
            ) < 0.0005,
        )
      )
        return false;
    }
  const target = guide(input, arc, scale);
  if (!Number.isFinite(target)) return false;
  const goal = Math.max(-0.075, Math.min(0.075, target));
  const reference = positions.slice();
  const landing = solveSide(input, arc, legs, scale, goal, 1, reference);
  const launch = solveSide(input, arc, legs, scale, goal, -1, reference);
  if (!launch && !landing) return false;
  // Solving the second end changes the slope at the first one too.
  // Recheck both with stored coordinates before accepting either edit.
  for (const base of [first, last]) {
    const sign = base === first ? -1 : 1;
    const stencil = (bank) =>
      Array.from({ length: 7 }, (_, j) => {
        const k = (base + (j - 2) * sign) * stride;
        return { q: bank.subarray(k, k + stride) };
      });
    const old = stencil(reference),
      trial = stencil(positions),
      zero = [0, 0, 0],
      n = last - first;
    const a = knees(legs, old, zero, n),
      b = knees(legs, trial, zero, n);
    let reject = b.peak > a.peak + 1e-7 || b.energy > a.energy + 1e-7;
    if (rig.prop) {
      const prior = tip(old, rig.prop, zero, n);
      reject ||= tip(trial, rig.prop, zero, n).some((x, j) => x > prior[j] + 0.010001);
    }
    if (reject) {
      positions.set(reference);
      return false;
    }
  }
  return true;
}
