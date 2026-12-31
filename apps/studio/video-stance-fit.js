import { Vector3 } from 'three';
import { massCenter } from './video-flight-fit.js';
import { movePaw } from './video-transfer.js';
import { fitToePivots } from './video-toe-pivot.js';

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
function drift({ source: p, x, z, first, last, span, peaks, plants, slot }, threshold) {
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
    if (
      (!plants || plants[4 * i + slot]) &&
      Number.isFinite(length) &&
      length > Math.max(1e-6, threshold * span)
    ) {
      const dx = p[j] - p[j - width],
        dz = p[j + 2] - p[j + 2 - width];
      const other = a + b - j;
      const dot = dx * (p[other] - p[other - width]) + dz * (p[other + 2] - p[other + 2 - width]);
      const shared = sliding(p, other) ? Math.max(0, Math.min(1, dot / (length * length))) : 1;
      // Reduce only the excess over the speed cap on a second pass.
      // A complete lock would push the ankle outside its reachable disk.
      const w = peaks ? shared * (1 - (threshold * span) / length) : shared;
      x[i] += w * dx;
      z[i] += w * dz;
      peak = Math.max(peak, w * length);
    }
    sumX += x[i];
    sumZ += z[i];
  }
  if (peak < (peaks ? 0.001 : 0.008) * span) return;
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
      delta.length() > (leg.plants ? 0.04 : 0.16) * span ||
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

function normal(p, k, rate) {
  return p[k + 1] - 2 * p[k - 2] + p[k - 5] + 9.81 / (rate * rate);
}

// Discrete reaction per unit mass times the squared frame interval. Use the
// loaded centre, including the held prop, at the stored precision.
function excess(p, k, rate, friction) {
  const d = (i) => p[i] - 2 * p[i - 3] + p[i - 6];
  const up = normal(p, k, rate);
  return Math.max(0, -up, Math.hypot(d(k), d(k + 2)) - friction * up);
}

// Protect separation from the other legs, including both support points
// when a paw rolls. Never reduce an already narrow clearance.
function separated(leg, i, j, k) {
  const { source, trial, span, pads, slot, origin, stride, bank } = leg;
  const moved = Math.hypot(trial[k] - source[k], trial[k + 1] - source[k + 1], trial[k + 2] - source[k + 2]);
  if (moved < 1e-7) return true;
  for (const [index, pad] of pads.entries()) {
    if (index === slot) continue;
    const row = (origin + i) * stride + 3 * pad;
    const start = j >= 3 ? row : row + 3 * (j - 3);
    const end = j >= 3 ? row + 3 : start;
    for (let h = start; h <= end; h += 3) {
      const distance = (p) => Math.hypot(p[k] - bank[h], p[k + 1] - bank[h + 1], p[k + 2] - bank[h + 2]);
      if (distance(trial) + 1e-6 < Math.min(0.14 * span, distance(source))) return false;
    }
  }
  return true;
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
      if (leg.peaks && (!separated(leg, i, j, k) || Math.max(Math.abs(q[k]), Math.abs(q[k + 2])) >= 1000))
        return false;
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
      const budget = Math.min(0.007 * span, 6 / (rate * rate));
      if (b > a + budget || (leg.peaks && b > acceleration(leg.original, k, width) + budget)) return false;
      peak = Math.max(peak, a);
      newPeak = Math.max(newPeak, b);
      effort += a * a;
      newEffort += b * b;
    }
    if (i >= 2 && !leg.provisional) {
      const old = excess(center, i * 3, rate, leg.friction),
        value = excess(next, i * 3, rate, leg.friction);
      if (old <= 1e-6 && value > 1e-6) return false;
      if (leg.peaks && worsened(center, next, i, rate, leg.friction)) return false;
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

// A long planted interval can include one fast, unreachable turn. Cap
// the largest shared displacement first and leave quieter steps alone.
// In moving footage only confirmed plant edges can supply a correction.
function settlePeak(leg, strength) {
  const { source: p, first, last, span, plants, slot } = leg;
  let peak = 0;
  for (let i = first + 1; i <= last; i++) {
    if (plants && !plants[4 * i + slot]) continue;
    const k = padAt(i);
    const v = Math.min(
      sliding(p, k) ? travel(p, k) : Infinity,
      sliding(p, k + 3) ? travel(p, k + 3) : Infinity,
    );
    if (Number.isFinite(v)) peak = Math.max(peak, v);
  }
  const ratio = Math.sqrt(peak) / span;
  // Reserve whole-body compensation on stationary balances for the
  // largest slips. Smaller residuals can try the leg-only fallback.
  if (ratio < (leg.provisional && !plants ? 0.06 : 0.02)) return false;
  for (const fraction of [0.35, 0.5, 0.65, 0.75, 0.85, 0.9, 0.95, 0.975]) {
    const candidates = drift(leg, fraction * ratio);
    if (!candidates) continue;
    for (const anchor of candidates) if (place(leg, strength, anchor) && safe(leg)) return true;
  }
  return false;
}

function settle(leg, strength) {
  if (leg.peaks) return settlePeak(leg, strength);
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
  return fit(input, false);
}

// Omit support only for independently verified stationary-camera balances.
export function fitQuadSupport(input, support) {
  if (
    support !== undefined &&
    (!(support?.plantEdges instanceof Uint8Array) ||
      support.plantEdges.length !== 4 * (input.end - input.start))
  )
    return 0;
  return fit(input, true, support?.plantEdges);
}

function fit(input, peaks, plants) {
  const { rig, positions: p, stride, start, end, rate, friction, forelegs, masses, frames } = input;
  const n = end - start;
  if (
    !Array.isArray(frames) ||
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(end) ||
    end > frames.length ||
    !(p instanceof Float32Array) ||
    end * stride > p.length ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop)) ||
    masses?.length * 3 !== stride ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    !(
      friction > 0 &&
      friction <= 2 &&
      rate >= 12 &&
      rate <= 36 &&
      n >= rate * 0.6 &&
      n <= rate * (plants ? 16 : 6)
    ) ||
    input.loop ||
    input.mode !== 'body'
  )
    return 0;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  if (
    peaks &&
    (pads.length !== 4 || forelegs === 'arms' || pads.some((j) => j < 3 || j + 1 >= rig.joints.length))
  )
    return 0;
  if (
    peaks &&
    pads.some((pad) => [-2, -1, 0, 1].some((offset) => rig.joints[pad + offset].parent !== pad + offset - 1))
  )
    return 0;
  if (plants && !plants.some(Boolean)) return 0;
  if (peaks && !p.subarray(start * stride, end * stride).every(Number.isFinite)) return 0;
  const total = masses.reduce((a, b) => a + b, 0);
  if (!(total > 0 && Number.isFinite(total))) return 0;
  if (peaks) {
    const original = p.subarray(start * stride, end * stride);
    const shot = {
      ...input,
      start: 0,
      end: n,
      frames: frames.slice(start, end),
      positions: original.slice(),
    };
    const changed = solve(shot, pads, total, peaks, plants, true);
    if (!changed && plants) return fitToePivots(input, pads, plants);
    if (changed && rebalance(shot, original, pads)) {
      original.set(shot.positions);
      return changed + fitToePivots(input, pads, plants);
    }
  }
  const changed = solve(input, pads, total, peaks, plants, false);
  return changed + fitToePivots(input, pads, plants);
}

function solve(input, pads, total, peaks, plants, provisional) {
  const { rig, positions: p, stride, start, end, rate, friction, forelegs, masses, frames } = input;
  const n = end - start;
  const center = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const row = (start + i) * stride;
    if (
      !frames[start + i]?.image ||
      frames[start + i].poseEdited ||
      (peaks && Number.isFinite(frames[start + i].weaponAngle)) ||
      (i && frames[start + i].cut) ||
      pads.every((j) => Math.min(p[row + 3 * j + 1], p[row + 3 * j + 4]) >= 1e-5)
    )
      return 0;
    massCenter(input, start + i, center.subarray(i * 3, i * 3 + 3));
  }
  const source = new Float32Array(width * n),
    trial = new Float32Array(width * n);
  const leg = {
    provisional,
    peaks,
    plants,
    pads,
    origin: start,
    stride,
    bank: p,
    original: peaks ? new Float32Array(source.length) : undefined,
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
    if (peaks) leg.original.set(source);
    for (let i = 0; i < n; ) {
      if (!touching(source, i)) {
        i++;
        continue;
      }
      const first = i;
      while (i < n && touching(source, i)) i++;
      if (i - first < (plants ? 3 : 0.3 * rate)) continue;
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
          { ...leg, slot, upper, lower, span, weights, first, last, left, right },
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

function worsened(before, after, i, rate, friction) {
  const k = i * 3;
  return (
    (normal(before, k, rate) >= 0 && normal(after, k, rate) < 0) ||
    excess(after, k, rate, friction) > excess(before, k, rate, friction) + 1e-7
  );
}

// After the paw pass the loaded centre may need compensation. A rigid
// translation alone would move all contacts. Instead translate the body
// relative to all four ankle targets and re-solve each knee. Iterate on
// the mass error because the knee mass itself moves in the second solve.
// All writes are to a private shot. Failure falls back to local IK.
function rebalance(input, bank, pads) {
  const { rig, stride, positions: p, end: n, rate, friction } = input;
  const center = new Float64Array(3 * n),
    next = new Float64Array(3 * n);
  const prev = { ...input, positions: bank };
  let needed = false,
    effort = 0,
    updated = 0;
  for (let i = 0; i < n; i++) {
    massCenter(prev, i, center.subarray(3 * i, 3 * i + 3));
    massCenter(input, i, next.subarray(3 * i, 3 * i + 3));
    if (i < 2) continue;
    needed ||= worsened(center, next, i, rate, friction);
    effort += acceleration(center, i * 3, 3) ** 2;
    updated += acceleration(next, i * 3, 3) ** 2;
  }
  if (!needed && updated <= 1.01 * effort + 1e-12) return true;
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const legs = pads.map((j) => ({ k: j * 3, upper: link(j - 2), lower: link(j - 1) }));
  const span = Math.min(...legs.map((q) => q.upper + q.lower));
  const bound = Math.min(0.008, 0.005 * span);
  const fixed = new Set(legs.flatMap(({ k }) => [k - 3, k, k + 3]));
  for (const pad of pads) {
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (moves(rig.prop?.joint) || rig.joints.some((b, j) => moves(b.parent) && !moves(j))) return false;
  }
  const shift = new Vector3(),
    delta = new Vector3(),
    actual = new Vector3();
  const trial = new Float32Array(stride);
  const sample = { ...input, positions: trial };
  for (let i = 0; i < n; i++) {
    const row = i * stride,
      original = p.subarray(row, row + stride);
    shift.set(0, 0, 0);
    for (let step = 0; ; step++) {
      delta.fromArray(center, 3 * i).sub(actual.fromArray(next, 3 * i));
      if (delta.lengthSq() < 1e-14) break;
      shift.addScaledVector(delta, 1.15);
      if (step >= 8 || !(shift.length() <= bound)) return false;
      trial.set(original);
      for (const { k, upper, lower } of legs) {
        if (!movePaw(trial, k, upper, lower, delta.copy(shift).negate(), 0.08)) return false;
        const error = Math.hypot(
          trial[k] - original[k] + shift.x,
          trial[k + 1] - original[k + 1] + shift.y,
          trial[k + 2] - original[k + 2] + shift.z,
        );
        if (!(error < 1e-6)) return false;
      }
      for (let k = 0; k < rig.joints.length * 3; k += 3) {
        if (fixed.has(k)) trial.set(original.subarray(k, k + 3), k);
        else {
          trial[k] += shift.x;
          trial[k + 1] += shift.y;
          trial[k + 2] += shift.z;
        }
        if (!(trial[k + 1] >= -1e-6)) return false;
      }
      if (rig.prop && !(trial[rig.prop.joint * 3 + 1] + trial[stride - 2] * rig.prop.length >= 0))
        return false;
      // The translation must not introduce a knee collision.
      for (const { k } of legs)
        for (const { k: h } of legs) {
          if (k >= h) continue;
          const gap = (a) => Math.hypot(a[k - 6] - a[h - 6], a[k - 5] - a[h - 5], a[k - 4] - a[h - 4]);
          if (gap(trial) + 1e-6 < Math.min(0.14 * span, gap(original))) return false;
        }
      massCenter(sample, 0, next.subarray(i * 3, i * 3 + 3));
    }
    if (shift.lengthSq() > 0) p.set(trial, row);
  }
  let sum = 0,
    total = 0,
    peak = 0,
    top = 0;
  const budget = Math.min(0.007 * span, 6 / (rate * rate));
  // The vector change at the root also bounds acceleration changes at a
  // held tool tip, since every upper-body joint shares the same shift.
  const offset = (j) => p[j] - bank[j];
  const change = (j) => offset(j) - 2 * offset(j - stride) + offset(j - 2 * stride);
  for (let i = 2; i < n; i++) {
    if (normal(center, 3 * i, rate) >= 0 && normal(next, 3 * i, rate) < 0) return false;
    if (Math.hypot(change(i * stride), change(i * stride + 1), change(i * stride + 2)) > budget) return false;
    for (let j = 0; j < rig.joints.length; j++) {
      const k = i * stride + 3 * j;
      const a = acceleration(bank, k, stride),
        b = acceleration(p, k, stride);
      if (b > a + budget) return false;
      sum += a * a;
      total += b * b;
      peak = Math.max(peak, a);
      top = Math.max(top, b);
    }
  }
  return total <= sum + 1e-7 && top <= peak + 1e-6;
}
