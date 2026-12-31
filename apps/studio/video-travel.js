import { landmark } from './retarget.js';

function median(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return 0.5 * (values[n >> 1] + values[(n - 1) >> 1]);
}

// The floor is usually at a different depth from distant scenery.
// Use its motion to corroborate a plant, then derive metres from
// the target's own feet. No camera calibration or absolute scale is
// implied. All windows are bounded and local to one shot.
function panVelocity(frames, start, n, rate) {
  const drift = new Float32Array(n);
  const radius = Math.ceil(0.42 * rate);
  for (let i = 1; i < n; i++) {
    const samples = [];
    const first = Math.max(1, i - radius),
      end = Math.min(n, i + radius + 1);
    for (let k = first; k < end; k++) {
      const v = frames[start + k]?.pan;
      if (Number.isFinite(v) && Math.abs(v) < 0.04) samples.push(v * rate);
    }
    if (samples.length < Math.max(3, 0.24 * (end - first))) continue;
    const v = median(samples);
    if (Math.abs(v) < 0.035) continue;
    if (samples.filter((x) => x * Math.sign(v) > 0.018).length >= 0.65 * samples.length) drift[i] = v;
  }
  return drift;
}

function foot(frame, id) {
  const ankle = landmark(frame?.image, id),
    heel = landmark(frame?.image, id + 2),
    toe = landmark(frame?.image, id + 4);
  const valid = (p) => p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) >= 0.55;
  if (!valid(ankle)) return;
  return valid(heel) && valid(toe) ? (heel.x + toe.x) / 2 : ankle.x;
}

function detectSteps({ frames, positions, stride, start, rate, rig }, pan, pad, id, forced) {
  const n = pan.length;
  const x = Array.from(pan, (_, i) => foot(frames[start + i], id));
  const at = (i) => stride * (start + i) + 3 * pad;
  const link = (i) => rig.joints[i].p.distanceTo(rig.joints[i - 1].p);
  const span = link(pad - 1) + link(pad - 2);
  const low = (i) => Math.min(positions[at(i) + 1], positions[at(i) + 4]);
  const steps = new Float32Array(n);
  const radius = Math.ceil(0.045 * rate);
  for (let i = 1; i < n; i++) {
    const flow = pan[i];
    if (!flow && !forced) continue;
    const a = Math.max(0, i - 1 - radius),
      b = Math.min(n - 1, i + radius);
    if (![x[a], x[b], x[i], x[i - 1]].every(Number.isFinite)) continue;
    if (Math.max(low(i), low(i - 1)) > 0.024 * span) continue;
    const frequency = rate / (b - a);
    const speed = (x[b] - x[a]) * frequency;
    // The visible foot must be travelling with the scenery. Never
    // anchor an advancing foot solely because it happens to be low.
    if (Math.abs(speed) < 0.025 || (!forced && !(speed / flow > 0.28 && speed / flow < 2.7))) continue;
    const shift = (positions[at(a)] - positions[at(b)]) * frequency;
    if (!(shift * speed < 0) || Math.abs(shift) > 3.6 * span) continue;
    steps[i] = shift;
  }
  // Discard isolated low samples and sign changes during a swing.
  for (let first = 1; first < n; ) {
    let last = first + 1;
    while (last < n && steps[first] * steps[last] > 0) last++;
    if (last - first < Math.max(2, 0.09 * rate)) steps.fill(0, first, last);
    first = last;
  }
  return steps;
}

export function cameraTravel(input, mode) {
  const { frames, start, end, stride, positions, rig, rate } = input;
  const n = end - start;
  if (mode === 'fixed' || !Number.isFinite(rate) || rate < 8 || rate > 31 || n < 0.6 * rate) return;
  const forced = mode === 'follow';
  if (!forced) {
    let found = false;
    for (let i = start + 1; i < end; i++) {
      const v = frames[i]?.pan;
      if (Number.isFinite(v) && Math.abs(v) * rate > 0.035) {
        found = true;
        break;
      }
    }
    if (!found) return;
  }
  const pads = rig.joints.flatMap((b, i) => (b.foot ? [i] : []));
  if (![2, 4].includes(pads.length) || pads.some((p) => p < 3 || p + 1 >= rig.joints.length)) return;
  const pan = panVelocity(frames, start, n, rate);
  if (!forced && !pan.some(Boolean)) return;
  const steps = [
    detectSteps(input, pan, pads[0], 27, forced),
    detectSteps(input, pan, pads[pads.length / 2], 28, forced),
  ];
  const speed = new Float64Array(n),
    radius = Math.round(0.35 * rate);
  for (let i = 1; i < n; i++) {
    if (!forced && !pan[i]) continue;
    const window = [];
    for (const v of steps)
      for (let k = Math.max(1, i - radius); k < Math.min(n, i + radius + 1); k++) if (v[k]) window.push(v[k]);
    if (window.length < Math.max(3, 0.18 * rate)) continue;
    const mean = median(window);
    if (window.filter((v) => v * mean > 0).length < 0.75 * window.length) continue;
    if (!forced && mean * pan[i] >= 0) continue;
    speed[i] = mean;
  }
  if (!speed.some(Boolean)) return;
  // Bridge short optical dropouts between agreeing observations. Don't
  // extrapolate through long gaps or a change of direction.
  let prev = 0;
  for (let i = 1; i < n; i++) {
    if (!speed[i]) continue;
    if (prev && i - prev <= Math.ceil(0.18 * rate) && speed[i] * speed[prev] > 0) {
      for (let k = prev + 1; k < i; k++)
        speed[k] = speed[prev] + ((speed[i] - speed[prev]) * (k - prev)) / (i - prev);
    }
    prev = i;
  }
  const travel = new Float64Array(n);
  const blur = Math.ceil(rate * 0.14);
  for (let i = 1; i < n; i++) {
    let sum = 0,
      weight = 0;
    for (let j = Math.max(1, i - blur); j < Math.min(n, i + blur + 1); j++) {
      const w = blur + 1 - Math.abs(j - i);
      sum += w * speed[j];
      weight += w;
    }
    travel[i] = travel[i - 1] + sum / (rate * weight);
    // The shared recording and IK formats use bounded world coordinates.
    if (Math.abs(travel[i]) + Math.abs(positions[(start + i) * stride]) > 900) return { limited: true };
  }
  for (let i = 1; i < n; i++) {
    const base = (start + i) * stride;
    for (let j = 0; j < rig.joints.length; j++) positions[base + 3 * j] += travel[i];
  }
  return { distance: travel[n - 1], steps, speed };
}
