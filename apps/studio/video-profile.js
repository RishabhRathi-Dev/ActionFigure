import { MathUtils, Vector3 } from 'three';
import { landmark } from './retarget.js';

// Statistics use offsets from the matching shoulder or hip, in units of
// torso height. Panning the camera should not change the estimated cadence.
function correlation(x, y, start, end, lag = 0) {
  let sx = 0,
    sy = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  let n = 0;
  for (let i = start; i < end - lag; i++) {
    const a = x[i],
      b = y[i + lag];
    if (!Number.isFinite(a + b)) continue;
    n++;
    sx += a;
    sy += b;
    xx += a * a;
    yy += b * b;
    xy += a * b;
  }
  if (n < 0.7 * (end - start - lag)) return 0;
  const u = n * xx - sx * sx,
    v = n * yy - sy * sy;
  // Ignore barely moving wrists and feet. A high correlation alone
  // cannot distinguish a walk from detector jitter.
  if (Math.min(u, v) < (0.09 * n) ** 2) return 0;
  return (n * xy - sx * sy) / Math.sqrt(u * v);
}

function halfStride({ near, far, wrist, separation }, first, last, rate, loop) {
  if (correlation(near, far, first, last) > -0.72 || correlation(wrist, far, first, last) < 0.62) return 0;
  let best = -0.78,
    lag = 0;
  // Require repeated alternating steps in the same view. Use the
  // strongest inversion of ankle separation, independent of handedness.
  const limit = Math.min(0.85 * rate, (last - first) / (loop ? 2 : 2.5));
  for (let h = Math.ceil(0.31 * rate); h <= limit; ++h) {
    const r = correlation(separation, separation, first, last, h);
    if (r < best) {
      best = r;
      lag = h;
    }
  }
  // A single forward step and return can also produce a strong
  // inversion. When there is room, check the next full stride.
  if (lag && last - first >= 3 * lag && correlation(separation, separation, first, last, 2 * lag) < 0.5)
    return 0;
  // A very fast oscillation can also invert at an odd multiple of
  // its half-period. Reject an earlier reversal inside this step.
  for (let h = 1; h <= 0.4 * lag; h++)
    if (correlation(separation, separation, first, last, h) < -0.35) return 0;
  return lag;
}

function confidence(p) {
  if (!p || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) return 0;
  const score = p.visibility ?? 1;
  return Number.isFinite(score) ? score : 0;
}

function visible(frame, id) {
  const p = landmark(frame?.image, id);
  if (confidence(p) >= 0.55) return p;
}

// A missing detection can interrupt the timing signal for a few frames.
// Exclude it from cadence estimates and never bridge a change of view.
function profileRuns(input, signals, minSamples, fit) {
  const { frames, start, end, axisData, stride, aspect, valid, jumps, rate, sigma } = input;
  const n = end - start;
  const blocked = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const frame = frames[start + i];
    const jump = jumps.has(start + i);
    if (
      !jump &&
      !frame?.poseEdited &&
      !(input.grip.startsWith('track') && Number.isFinite(frame?.weaponAngle))
    )
      continue;
    // The centred smoothing kernel samples both sides of an edited key.
    const margin = jump ? Math.ceil(rate * 0.52) : Math.ceil(2.5 * sigma) + 2;
    blocked.fill(1, Math.max(0, i - margin), i + margin + 1);
  }

  function sample(i) {
    if (blocked[i]) return 0;
    const k = i + start,
      frame = frames[k];
    if (!valid[k]) return null;
    // Left minus right hip and shoulder directions must point towards
    // the same side of the camera plane. The larger Z side is nearer.
    const hip = axisData[k * stride + 3 * 3 + 2],
      chest = axisData[k * stride + 3 * 8 + 2];
    if (Math.abs(hip) < 0.85 || hip * chest < 0.75) return 0;
    const side = hip > 0 ? 0 : 1;
    const shoulder = visible(frame, 11 + side),
      root = visible(frame, 23 + side);
    const opposite = visible(frame, 24 - side);
    const hand = visible(frame, 15 + side),
      a = visible(frame, 27 + side),
      b = visible(frame, 28 - side);
    if (!shoulder || !root || !opposite || !a || !b || !hand || !visible(frame, 13 + side)) return null;
    const height = Math.hypot((shoulder.x - root.x) * aspect, shoulder.y - root.y);
    if (height < 0.05) return 0;
    const scale = aspect / height;
    signals.near[i] = (a.x - root.x) * scale;
    signals.far[i] = (b.x - opposite.x) * scale;
    signals.separation[i] = signals.near[i] - signals.far[i];
    signals.wrist[i] = (hand.x - shoulder.x) * scale;
    return side ? -1 : 1;
  }

  let first = 0,
    last = 0,
    facing = 0;
  for (let i = 0; i <= n; i++) {
    const current = i < n ? sample(i) : 0;
    if (current === null && i - last < 0.12 * rate) continue;
    if (current !== facing) {
      if (facing && last - first >= minSamples) fit(first, last, facing);
      first = i;
      facing = current;
    }
    if (current) last = i + 1;
  }
}

// Interpolate the lag as the cadence changes. Prefer the mean of the
// two visible swings. Use just one at the beginning or end of a shot.
function oppositeSwing(input, first, last, facing) {
  const { axisData, stride, start } = input;
  const near = facing > 0 ? 9 : 18,
    far = facing > 0 ? 18 : 9;
  const donor = new Vector3(),
    axis = new Vector3(),
    tmp = new Vector3();
  const at = (i, j) => (start + i) * stride + 3 * j;
  return (i, lag, weight) => {
    for (let j = 0; j < 3; j++) {
      donor.set(0, 0, 0);
      for (const t of [i - lag, i + lag]) {
        if (t < first || t > last - 1) continue;
        const k = Math.floor(t);
        donor.addScaledVector(tmp.fromArray(axisData, at(k, near + j)), 1 - (t - k));
        if (t > k) donor.addScaledVector(tmp.fromArray(axisData, at(k + 1, near + j)), t - k);
      }
      if (donor.lengthSq() < 1e-8) continue;
      donor.z *= -1;
      const offset = at(i, far + j);
      axis.fromArray(axisData, offset).lerp(donor.normalize(), weight);
      if (axis.lengthSq() > 1e-8) axis.normalize().toArray(axisData, offset);
    }
  };
}

// Operate on a canonical performer before transfer to a user skeleton.
// Keep the measured arm, root path and original observation bank intact.
export function recoverProfileWalk(input, assisted) {
  const { frames, axisData, stride, start, end, rate, loop, grip } = input;
  const n = end - start;
  // A loop can be trimmed to just one fast stride.
  const minSamples = loop ? 2 * Math.ceil(0.31 * rate) : rate;
  if (rate < 8 || n < minSamples) return;
  const channel = () => new Float32Array(n).fill(NaN);
  const signals = { near: channel(), far: channel(), wrist: channel(), separation: channel() };
  const fade = Math.max(1, Math.round(rate * 0.16));
  const axis = new Vector3();
  const armWeight = new Float32Array(n);

  function fit(first, last, facing) {
    const legs = profileLegs(input, signals, first, last);
    const swing = oppositeSwing(input, first, last, facing);
    const step = Math.max(1, Math.round(rate * 0.5));
    // Use the entire stride on a short loop so the fit cannot
    // switch off halfway through a slow step.
    const radius = loop && n <= 2 * rate + 1 ? n : Math.ceil(rate * 1.6);
    const estimate = (i) =>
      halfStride(signals, Math.max(first, i - radius), Math.min(last, i + radius), rate, loop);
    const side = facing > 0 ? 1 : 0;
    const tracking = side && grip.startsWith('track');
    // One reliable glimpse should not switch a hidden arm between
    // two poses in a single frame, even when smoothing is disabled.
    for (let i = first; i < last; i++) {
      const frame = frames[start + i];
      const trust = Math.max(
        confidence(landmark(frame?.image, 13 + side)),
        confidence(landmark(frame?.image, 15 + side)),
      );
      armWeight[i] =
        grip === 'both' || (tracking && frame?.weapon) ? 0 : 1 - MathUtils.smoothstep(trust, 0.36, 0.55);
    }
    for (let i = first + 1; i < last; i++) armWeight[i] = Math.min(armWeight[i], armWeight[i - 1] + 1 / fade);
    for (let i = last - 2; i >= first; i--)
      armWeight[i] = Math.min(armWeight[i], armWeight[i + 1] + 1 / fade);
    let prev = estimate(first);
    for (let left = first; left < last; left += step) {
      const right = Math.min(left + step, last),
        next = estimate(right);
      if (prev || next)
        for (let i = left; i < right; i++) {
          const t = (i - left) / (right - left);
          const blend = (prev ? 1 - t : 0) + (next ? t : 0);
          const weight =
            blend * Math.min(1, first ? (i - first) / fade : 1, last < n ? (last - 1 - i) / fade : 1);
          if (weight <= 0) continue;
          const lag = MathUtils.lerp(prev || next, next || prev, t);
          legs(i, lag, weight);
          const arm = 0.85 * weight * armWeight[i];
          if (arm > 0) {
            swing(i, lag, arm);
            if (side) assisted.right++;
            else assisted.left++;
          }

          // Biased depth shortens one leg in projection and lifts it
          // through stance. Retain each observed screen direction.
          for (const joint of [4, 5, 7, 13, 14, 16]) {
            const at = (start + i) * stride + 3 * joint;
            axis.fromArray(axisData, at);
            axis.z *= 1 - 0.8 * weight;
            axis.normalize().toArray(axisData, at);
          }
          assisted.count++;
        }
      prev = next;
    }
  }
  profileRuns(input, signals, minSamples, fit);
}

// Recovery requires adjacent strides to agree on the signed ankle spread.
// A true pass-through (the feet close together every half-step) is left alone.
function profileLegs(input, signals, first, last) {
  const { axisData, stride, start, rate, valid } = input;
  if (rate < 16) return () => {};
  const { separation } = signals;
  // The forward pass attenuates depth in-place. Save pristine directions
  // for at most three half-strides each way, independent of clip length.
  const radius = Math.ceil(0.85 * rate * 3),
    size = 2 * radius + 1;
  const snapshot = new Float32Array(size * stride);
  let next = first;
  const direction = new Vector3(),
    donor = new Vector3(),
    tmp = new Vector3();
  return (i, lag, weight) => {
    const until = Math.min(last, i + radius + 1);
    for (; next < until; next++) {
      const index = (start + next) * stride;
      snapshot.set(axisData.subarray(index, index + stride), (next % size) * stride);
    }
    const actual = separation[i];
    if (!Number.isFinite(actual) || Math.abs(actual) > 1.5) return;
    const evidence = [];
    for (let k = -3; k <= 3; k++) {
      if (!k) continue;
      const t = Math.round(i + k * lag),
        odd = k % 2 !== 0;
      if (t < first || t >= last || !Number.isFinite(separation[t]) || !valid[start + t]) continue;
      evidence.push({ t, odd, value: odd ? -separation[t] : separation[t] });
    }
    if (evidence.length < 3) return;
    evidence.sort((a, b) => a.value - b.value);
    const expected =
      (evidence[evidence.length >> 1].value + evidence[(evidence.length - 1) >> 1].value) * 0.5;
    if (Math.abs(expected) < 0.2 || actual / expected > 0.68) return;
    const reliable = evidence.filter((d) => Math.abs(expected - d.value) < 0.24 && d.value * expected > 0);
    if (reliable.length < 3 || !reliable.some((d) => d.t < i) || !reliable.some((d) => d.t > i)) return;
    const alpha = MathUtils.smoothstep(Math.abs(expected - actual), 0.22, 0.43) * weight;
    if (alpha <= 0) return;

    for (const j of [4, 5, 7, 13, 14, 16]) {
      donor.set(0, 0, 0);
      for (const { t, odd } of reliable) {
        const ix = odd ? j + (j < 9 ? 9 : -9) : j;
        tmp.fromArray(snapshot, (t % size) * stride + 3 * ix);
        if (odd) tmp.z *= -1;
        donor.add(tmp);
      }
      if (donor.lengthSq() < 1e-8) continue;
      const offset = (i + start) * stride + 3 * j;
      direction.fromArray(axisData, offset).lerp(donor.normalize(), alpha);
      if (direction.lengthSq() > 1e-8) direction.normalize().toArray(axisData, offset);
    }
  };
}
