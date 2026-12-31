import { Vector3 } from 'three';
import { massCenter } from './video-flight-fit.js';
import { movePaw } from './video-transfer.js';

// Five packed joints from hip to toe. Only the last four may move.
const width = 15;
const near = 0.005;
const padAt = (i) => i * width + 9;
const touching = (p, i) => Math.min(p[padAt(i) + 1], p[padAt(i) + 4]) <= near;
const sliding = (p, k) => Math.max(p[k + 1], p[k + 1 - width]) <= near;
const travel = (p, k) => (p[k] - p[k - width]) ** 2 + (p[k + 2] - p[k + 2 - width]) ** 2;

// Integrate only the shared slip. The quieter end may change across a roll.
// Subtracting w*s from a second displacement d cannot make it longer if
// 0 <= w <= dot(d,s)/|s|². Opposing velocities therefore keep their pivot.
function drift({ source: p, x, z, first, last, span }, threshold) {
  x[first] = z[first] = 0;
  let peak = 0,
    sumX = 0,
    sumZ = 0;
  for (let i = first + 1; i <= last; i++) {
    const a = padAt(i),
      b = a + 3;
    const da = sliding(p, a) ? travel(p, a) : Infinity;
    const db = sliding(p, b) ? travel(p, b) : Infinity;
    const j = da < db ? a : b;
    const length = Math.sqrt(Math.min(da, db));
    x[i] = x[i - 1];
    z[i] = z[i - 1];
    if (Number.isFinite(length) && length > Math.max(1e-6, threshold * span)) {
      const dx = p[j] - p[j - width],
        dz = p[j + 2] - p[j + 2 - width];
      const other = a + b - j;
      const dot = dx * (p[other] - p[other - width]) + dz * (p[other + 2] - p[other + 2 - width]);
      const w = sliding(p, other) ? Math.max(0, Math.min(1, dot / (length * length))) : 1;
      x[i] += w * dx;
      z[i] += w * dz;
      peak = Math.max(peak, w * length);
    }
    sumX += x[i];
    sumZ += z[i];
  }
  if (peak < 0.008 * span) return;
  const n = last - first + 1;
  return [
    [sumX / n, sumZ / n],
    [0, 0],
    [x[last], z[last]],
  ];
}

// At a fixed ankle height each pose allows a disk of horizontal shifts.
// Alternating projection supplies a candidate only. Reject any subsequent
// reach clamp instead of snapping one frame back to its starting pose.
function place(leg, gain, [cx, cz]) {
  const { source: p, trial, delta, first, last, left, right, upper, lower, span, x, z } = leg;
  cx *= gain;
  cz *= gain;
  for (let pass = 0; pass < 5; pass++) {
    let inside = true;
    for (let i = first; i <= last; i++) {
      const k = width * i;
      const u = p[k + 6] - p[k],
        v = p[k + 8] - p[k + 2],
        h = p[k + 7] - p[k + 1];
      const dx = u + cx - gain * x[i],
        dz = v + cz - gain * z[i];
      const length = Math.hypot(dx, dz);
      const limit = Math.sqrt(Math.max(u * u + v * v, (0.998 * span) ** 2 - h * h));
      if (length <= limit) continue;
      cx += dx * (limit / length - 1);
      cz += dz * (limit / length - 1);
      inside = false;
    }
    if (inside) break;
  }
  trial.set(p);
  for (let i = left; i <= right; i++) {
    const j = Math.min(last, Math.max(first, i));
    const t = i < first ? (i - left) / (first - left) : i > last ? (right - i) / (right - last) : 1;
    const fade = t * t * (3 - 2 * t);
    delta.set((cx - gain * x[j]) * fade, 0, (cz - gain * z[j]) * fade);
    if (delta.lengthSq() < 1e-12) continue;
    const k = padAt(i);
    if (
      delta.length() > 0.16 * span ||
      !movePaw(trial, k, upper, lower, delta, 0.35) ||
      trial[k - 5] < 0 ||
      !(Math.hypot(trial[k] - p[k] - delta.x, trial[k + 2] - p[k + 2] - delta.z) <= 2e-6)
    )
      return false;
  }
  return true;
}

function acceleration(p, k, step) {
  let sum = 0;
  for (let c = k; c < k + 3; c++) sum += (p[c] - 2 * p[c - step] + p[c - 2 * step]) ** 2;
  return Math.sqrt(sum);
}

// Discrete reaction per unit mass times the frame interval. Use the
// loaded centre, including the held prop, at the stored precision.
function excess(p, k, rate, friction) {
  const d = (i) => p[i] - 2 * p[i - 3] + p[i - 6];
  const up = d(k + 1) + 9.81 / (rate * rate);
  return Math.max(0, -up, Math.hypot(d(k), d(k + 2)) - friction * up);
}

function safe(leg) {
  let deficit = 0,
    newDeficit = 0,
    worst = 0,
    newWorst = 0;
  const { source: p, trial: q, left, right, n, span, rate, center, next, weights } = leg;
  let speed = 0,
    newSpeed = 0,
    peak = 0,
    newPeak = 0,
    effort = 0,
    newEffort = 0,
    body = 0,
    newBody = 0,
    reduced = 0;
  next.set(center);
  // Include both neighbours in the acceleration stencil on release.
  for (let i = left; i < Math.min(n, right + 3); i++) {
    for (let j = 1; j <= 4; j++) {
      const k = i * width + j * 3;
      if (Math.hypot(q[k] - p[k], q[k + 1] - p[k + 1]) > 0.06 * span) return false;
      for (let c = 0; c < 3; c++) next[i * 3 + c] += weights[j - 1] * (q[k + c] - p[k + c]);
      if (i === 0) continue;
      const v = travel(p, k),
        u = travel(q, k);
      if (j >= 3 && sliding(p, k)) {
        const improvement = Math.sqrt(v) - Math.sqrt(u);
        if (improvement < -1e-6) return false;
        reduced += improvement;
      }
      speed = Math.max(speed, v + (p[k + 1] - p[k + 1 - width]) ** 2);
      newSpeed = Math.max(newSpeed, u + (q[k + 1] - q[k + 1 - width]) ** 2);
      if (i < 2) continue;
      const a = acceleration(p, k, width),
        b = acceleration(q, k, width);
      if (b > a + Math.min(0.007 * span, 6 / (rate * rate))) return false;
      peak = Math.max(peak, a);
      newPeak = Math.max(newPeak, b);
      effort += a * a;
      newEffort += b * b;
    }
    if (i >= 2) {
      const old = excess(center, i * 3, rate, leg.friction),
        value = excess(next, i * 3, rate, leg.friction);
      if (old <= 1e-6 && value > 1e-6) return false;
      worst = Math.max(worst, old);
      newWorst = Math.max(newWorst, value);
      deficit += old;
      newDeficit += value;
      body += acceleration(center, i * 3, 3) ** 2;
      newBody += acceleration(next, i * 3, 3) ** 2;
    }
  }
  return (
    reduced > 1e-5 &&
    newWorst <= worst + 1e-6 &&
    newDeficit <= deficit * 1.01 + 1e-6 &&
    newSpeed <= speed + 1e-8 &&
    newPeak <= peak + 1e-6 &&
    newEffort <= effort + 1e-10 &&
    newBody <= body * 1.01 + 1e-12
  );
}

function settle(leg, strength) {
  for (const threshold of [0, 0.005, 0.015, 0.03]) {
    const candidates = drift(leg, threshold);
    if (!candidates) continue;
    for (const fraction of [1, 0.85, 0.65, 0.5, 0.35, 0.2, 0.1])
      for (const anchor of candidates) if (place(leg, fraction * strength, anchor) && safe(leg)) return true;
  }
  return false;
}

// Only called for a short, visually confirmed balance without a camera
// move. Do not borrow any takeoff, airborne or landing samples.
export function fitStance(input) {
  const { rig, positions: p, stride, start, end, rate, friction, forelegs, masses, frames } = input;
  const n = end - start;
  if (
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(end) ||
    end > frames.length ||
    end * stride > p.length ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop)) ||
    !(p instanceof Float32Array) ||
    masses?.length * 3 !== stride ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    !(friction > 0 && friction <= 2 && rate >= 12 && rate <= 36 && n >= rate * 0.6 && n <= rate * 6) ||
    input.loop ||
    input.mode !== 'body'
  )
    return 0;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const total = masses.reduce((a, b) => a + b, 0);
  if (!(total > 0 && Number.isFinite(total))) return 0;
  const center = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const row = (start + i) * stride;
    if (
      !frames[start + i]?.image ||
      frames[start + i].poseEdited ||
      (i && frames[start + i].cut) ||
      pads.every((j) => Math.min(p[row + 3 * j + 1], p[row + 3 * j + 4]) >= 1e-5)
    )
      return 0;
    massCenter(input, start + i, center.subarray(i * 3, i * 3 + 3));
  }
  const source = new Float32Array(width * n),
    trial = new Float32Array(width * n);
  const leg = {
    source,
    trial,
    center,
    friction,
    n,
    rate,
    next: center.slice(),
    delta: new Vector3(),
    x: new Float64Array(n),
    z: new Float64Array(n),
  };
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const ramp = Math.ceil(0.16 * rate);
  let changed = 0;
  for (const [slot, pad] of pads.entries()) {
    if (pads.length === 4 && slot % 2 && forelegs === 'arms') continue;
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (moves(rig.prop?.joint) || rig.joints.some((b, j) => moves(b.parent) && !moves(j))) continue;
    const upper = link(pad - 2),
      lower = link(pad - 1),
      span = upper + lower;
    if (!(Math.min(upper, lower) > 1e-5 && Number.isFinite(span))) continue;
    const weights = Array.from({ length: 4 }, (_, j) => masses[pad - 2 + j] / total);
    const row = (i) => (start + i) * stride + 3 * pad - 9;
    for (let i = 0; i < n; i++) source.set(p.subarray(row(i), row(i) + width), width * i);
    for (let i = 0; i < n; ) {
      if (!touching(source, i)) {
        i++;
        continue;
      }
      const first = i;
      while (i < n && touching(source, i)) i++;
      if (i - first < 0.3 * rate) continue;
      const last = i - 1;
      // Split short gaps between neighbouring holds. Each free sample
      // belongs to at most one ramp and the shared midpoint is untouched.
      let left = first,
        right = last;
      while (left > 0 && first - left < 2 * ramp && !touching(source, left - 1)) left--;
      while (right < n - 1 && right - last < 2 * ramp && !touching(source, right + 1)) right++;
      left = left === 0 ? Math.max(0, first - ramp) : Math.floor((left + first) / 2);
      right = right === n - 1 ? Math.min(n - 1, last + ramp) : Math.ceil((right + last) / 2);
      if (
        !settle(
          { ...leg, upper, lower, span, weights, first, last, left, right },
          Math.min(1, friction / 0.8),
        )
      )
        continue;
      for (let j = left; j <= right; j++) p.set(trial.subarray(width * j + 3, width * (j + 1)), row(j) + 3);
      source.set(trial);
      center.set(leg.next);
      changed += i - first;
    }
  }
  return changed;
}
