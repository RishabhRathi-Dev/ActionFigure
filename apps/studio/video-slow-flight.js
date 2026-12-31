import { landmark } from './retarget.js';
import { massCenter } from './video-flight-fit.js';

// A slow replay can spend longer above the floor than the ordinary
// jump detector's entire search window. Require complete, uninterrupted
// observations of the performer, including both ends of *both* feet.
function observe(frame, aspect) {
  if (!frame?.image || frame.cut || frame.poseEdited) return;
  const points = [11, 12, 23, 24, 27, 28, 29, 30, 31, 32].map((id) => landmark(frame.image, id));
  if (
    !points.every(
      (v) => v && v.x > 0.01 && v.x < 0.99 && v.y > 0.01 && v.y < 0.99 && (v.visibility ?? 1) >= 0.65,
    )
  )
    return;
  const [s, t, h, k, a, b, leftHeel, rightHeel, leftToe, rightToe] = points;
  const hip = (h.y + k.y) / 2,
    shoulder = (s.y + t.y) / 2,
    size = hip - shoulder;
  if (size < 0.035) return;
  const ankle = Math.max(a.y, b.y);
  return {
    hip,
    shoulder,
    size,
    ankle,
    x: (aspect * (h.x + k.x)) / 2,
    floor: Math.max(ankle, leftToe.y, rightToe.y, leftHeel.y, rightHeel.y),
    leftToe,
    rightToe,
  };
}

// Permit a one-foot landing. The same toe must be stationary over the
// entire stance window outside the event, even if its heel is rolling.
function supported(row, i, w, dir, aspect) {
  const v = row(i),
    air = row(i - dir * (w - 1));
  if (!v || !air || v.floor - air.floor < 0.08 * v.size) return false;
  // Keep the last planted sample at launch and the first at landing.
  // A window alone would release a stationary foot a few samples early.
  const inward = row(i - dir),
    outward = row(i + dir);
  if (
    !inward ||
    !outward ||
    v.floor - inward.floor <= Math.max(0.01 * v.size, Math.abs(outward.floor - v.floor))
  )
    return false;
  for (const side of ['leftToe', 'rightToe']) {
    const toe = v[side];
    if (v.floor - toe.y > 0.08 * v.size) continue;
    let stable = true;
    for (let k = 1; k <= w; ++k) {
      const z = row(i + k * dir);
      if (
        !z ||
        Math.abs(z.floor - v.floor) > 0.08 * v.size ||
        Math.abs(z[side].y - toe.y) > 0.08 * v.size ||
        aspect * Math.abs(z[side].x - toe.x) > 0.2 * v.size
      ) {
        stable = false;
        break;
      }
    }
    if (stable) return true;
  }
  return false;
}

function rise(row, a, b, w, rate) {
  const from = row(a),
    to = row(b),
    n = b - a;
  const size = Math.max(from.size, to.size);
  // Reject panning a rigid figure and walking off a step. Both toes start
  // low and the legs must extend relative to the planted foot before launch.
  const extension = (v) => v.floor - v.hip;
  if (
    Math.abs(from.floor - to.floor) > 0.45 * size ||
    Math.abs(from.leftToe.y - from.rightToe.y) > 0.2 * size ||
    extension(from) - extension(row(a - w)) < 0.075 * size
  )
    return;
  let high = 0,
    clear = 0,
    dot = 0,
    square = 0;
  let min = Math.min(from.size, to.size),
    max = size;
  for (let i = a + 1; i <= b; ++i) {
    const v = row(i),
      prev = row(i - 1);
    if (!v) return;
    min = Math.min(min, v.size);
    max = Math.max(max, v.size);
    if (max > 1.65 * min || Math.hypot(v.x - prev.x, v.hip - prev.hip) > 0.35 * size) return;
    const t = (i - a) / n,
      curve = 4 * t * (1 - t);
    const above = (key) => ((1 - t) * from[key] + t * to[key] - v[key]) / size;
    const foot = Math.min(above('floor'), above('ankle'));
    const hip = above('hip'),
      shoulder = above('shoulder');
    if (Math.min(foot, hip, shoulder) < -0.055 || (curve > 0.55 && Math.min(foot, hip) < 0.065)) return;
    if (foot > 0.14 && hip > 0.15 && shoulder > 0.1) ++high;
    // Also clear both absolute supports. A sloped baseline alone can
    // make a shuffle or a change of camera distance look airborne.
    if (
      Math.min(from.floor, to.floor) - v.floor > 0.13 * size &&
      Math.min(from.hip, to.hip) - v.hip > 0.1 * size
    )
      ++clear;
    square += curve * curve;
    dot += curve * (0.7 * hip + 0.3 * shoulder);
  }
  if (high < 0.4 * n || clear < 0.2 * n) return;
  // Least-squares parabola in units of the reference performer's 0.46 m
  // torso. Gravity in playback time scales with the square of time dilation.
  const height = (0.46 * dot) / square;
  const gravity = 8 * height * (rate / n) ** 2;
  if (height >= 0.095 && height <= 0.55 && gravity >= 0.45 && gravity <= 5.5) return height;
}

function fitArc(input, pads, first, last, height) {
  const { rig, positions, stride, rate, friction = 0.8, depth } = input;
  const n = last - first,
    size = 3 * rig.joints.length;
  // Never extend, shorten or replace an existing airborne interval.
  for (let i = first; i <= last; ++i)
    if (!pads.some((k) => Math.min(positions[i * stride + k], positions[i * stride + k + 3]) <= 0.0005))
      return false;
  const points = Array.from({ length: n + 1 }, (_, i) => massCenter(input, first + i));
  const a = points[0],
    b = points[n];
  const g = (8 * height) / (n * n);
  const dy = (b[1] - a[1]) / n,
    dz = (b[2] - a[2]) / n;
  if (Math.abs(dy) >= 0.5 * g * (n - 1)) return false;
  // Launch and touchdown impulses per kg times dt. Keep filmed X unless
  // friction would be exceeded. Spend the remaining budget on depth.
  function edge(i, dir) {
    const p = points[i],
      outside = massCenter(input, first + i - dir);
    const up = outside[1] - p[1] + dir * dy + 0.5 * g * (n + 1);
    if (!(up >= 0 && up * rate <= 4)) return;
    const limit = up * friction;
    const x = outside[0] + points[i + dir][0] - 2 * p[0];
    const bounded = Math.max(-limit, Math.min(limit, x));
    const room = Math.sqrt(Math.max(0, limit ** 2 - bounded ** 2));
    const z = outside[2] - p[2] + dir * dz;
    return { x: bounded - x, z: Math.max(-room, Math.min(room, z)) - z };
  }
  const take = edge(0, 1),
    land = edge(n, -1);
  if (!take || !land) return false;
  const span = Math.max(...rig.joints.map((j) => j.p.y));
  const hind = (pads[0] - 1) / 3;
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const reach = link(hind - 1) + link(hind - 2);
  const trial = positions.slice(first * stride, (last + 1) * stride);
  for (let i = 1; i < n; ++i) {
    const row = i * stride,
      p = points[i];
    // Interpolate the minimal screen correction. For inferred depth use
    // the minimum-acceleration cubic with both edge velocities fixed.
    const blend = (key) => ((n - 1 - i) * take[key] + (i - 1) * land[key]) / (n - 2);
    const x = blend('x');
    const y = a[1] + i * dy + 0.5 * g * i * (n - i) - p[1];
    const z = depth ? a[2] + i * dz + (i * (n - i) * blend('z')) / (n - 1) - p[2] : 0;
    if (!(y > 0.00051 && y < 0.65 && Math.abs(x) <= 0.01 * span && Math.abs(z) <= reach)) return false;
    for (let j = row; j < row + size; j += 3) {
      trial[j] += x;
      trial[j + 1] += y;
      trial[j + 2] += z;
      if (
        !(
          trial[j + 1] > 0.00051 &&
          Math.max(Math.abs(trial[j]), trial[j + 1], Math.abs(trial[j + 2])) < 999.99995
        )
      )
        return false;
    }
    if (
      rig.prop &&
      !(trial[row + 3 * rig.prop.joint + 1] + rig.prop.length * trial[row + size + 1] > 0.00051)
    )
      return false;
  }
  // Verify the actual quantized bank. Both contacts and the prop axis
  // stay untouched. Do not trade a smoother apex for an acceleration spike.
  const candidate = { ...input, positions: trial };
  const after = points.map((_, i) => massCenter(candidate, i));
  for (const i of [0, n]) {
    const dir = i ? -1 : 1;
    const outside = massCenter(input, first + i - dir);
    const d = (j) => outside[j] + after[i + dir][j] - 2 * after[i][j];
    if (Math.hypot(d(0), d(2)) > friction * (d(1) + g) + 2e-6) return false;
  }
  function residual(path, i) {
    const d = (j) => path[i - 1][j] + path[i + 1][j] - 2 * path[i][j];
    return d(0) ** 2 + (d(1) + g) ** 2 + d(2) ** 2;
  }
  let beforeEnergy = 0,
    afterEnergy = 0,
    oldPeak = 0,
    newPeak = 0;
  for (let i = 1; i < n; ++i) {
    const old = residual(points, i),
      next = residual(after, i);
    beforeEnergy += old;
    afterEnergy += next;
    oldPeak = Math.max(oldPeak, old);
    newPeak = Math.max(newPeak, next);
  }
  if (!(afterEnergy < beforeEnergy && newPeak <= oldPeak + 1e-10)) return false;
  positions.set(trial, first * stride);
  return true;
}

// Run once per shot after ordinary flight fitting, in automatic mode only.
export function fitSlowFlight(input) {
  const { frames, aspect, start, end, rate, mode, rig, travel } = input;
  if (mode !== 'body' || !(rate >= 12 && rate <= 36) || end - start < 0.8 * rate) return 0;
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [3 * i + 1] : []));
  if (!pads.length || pads[0] < 10 || pads.at(-1) + 3 >= 3 * rig.joints.length) return 0;
  const w = Math.max(3, Math.round(rate * 0.14));
  const horizon = Math.floor(1.65 * rate);
  // A search reads [launch - w, launch + horizon + w]. Bound the
  // observation cache to that span even for a full-length recording.
  const cache = new Array(horizon + 2 * w + 1);
  let next = 0;
  function row(i) {
    while (next <= i) {
      cache[next % cache.length] = travel?.speed?.[next] ? undefined : observe(frames[start + next], aspect);
      ++next;
    }
    return cache[i % cache.length];
  }
  let count = 0;
  for (let i = w; i < end - start - w; ++i) {
    if (!supported(row, i, w, -1, aspect)) continue;
    for (let j = i + Math.ceil(0.58 * rate); j < end - start - w && j <= i + horizon; ++j) {
      if (!supported(row, j, w, 1, aspect)) continue;
      const height = rise(row, i, j, w, rate);
      if (!height) continue;
      if (fitArc(input, pads, start + i, start + j, height)) ++count;
      i = j;
      break;
    }
  }
  return count;
}
