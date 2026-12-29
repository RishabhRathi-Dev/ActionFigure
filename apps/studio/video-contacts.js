import { Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';
import { landmark } from './retarget.js';

// Reject extrapolated landmarks outside the camera frame.
// Distances in both tracking modes are measured in image heights.
function observed(frame, id, aspect) {
  const p = landmark(frame?.image, id);
  if (!p || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) >= 0.55)) return;
  return { x: p.x * aspect, y: p.y };
}

function markerPoint(frame, aspect, height) {
  const p = frame?.pair?.[1];
  if (!p || !(p.x >= 0 && p.x < height * aspect && p.y >= 0 && p.y < height && (p.confidence ?? 1) >= 0.55))
    return;
  return { x: p.x / height, y: p.y / height };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function median(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return 0.5 * (values[(n - 1) >> 1] + values[n >> 1]);
}

// Solve for offsets from the measured path. A stationary pair wants
// identical world positions. Other pairs penalize a change in correction,
// so releasing a foot cannot move the entire accumulated offset in a tick.
// The normal matrix is tridiagonal with a positive identity term.
function smoothPath(series, locked, rate, orientation = false) {
  const n = locked.length,
    upper = new Float64Array(n),
    delta = new Float64Array(n);
  const soft = (0.1 * rate) ** 2;
  const adjacent = (i) => 1 + (locked[i - 1] ?? 0) + (locked[i + 1] ?? 0);
  const weight = (i) =>
    i === 0 || i === n
      ? 0
      : locked[i]
        ? Math.max(soft, rate * rate * (orientation ? 0.4 : 3.5))
        : soft * adjacent(i);
  const rhs = (i) =>
    i === 0 || i === n ? 0 : weight(i) * (locked[i] ? 1 : 0.25 * adjacent(i)) * (series[i] - series[i - 1]);
  for (let i = 0; i < n; ++i) {
    const left = weight(i),
      right = weight(i + 1);
    const pivot = 1 + left + right - (i ? left * upper[i - 1] : 0);
    upper[i] = right / pivot;
    delta[i] = (rhs(i + 1) - rhs(i) + (i ? left * delta[i - 1] : 0)) / pivot;
  }
  for (let i = n - 2; i >= 0; --i) delta[i] += upper[i] * delta[i + 1];
  return delta;
}

// The detector is always fitted on this canonical Human skeleton first.
export function planContacts(input) {
  return planRanges(input, [
    { pad: 6, id: 27, scale: 1 },
    { pad: 15, id: 28, scale: 1 },
  ]);
}

// The compiler preserves the order and ancestry of all five drivers per
// leg, even when other branches are omitted or the user renames them.
// The point sample is the actual pad, which can be well ahead of the ankle.
export function planTargetContacts(input) {
  const { rig, frames, positions, stride, start, end, aspect, marker, markerHeight } = input;
  const bones = rig?.joints;
  if (
    !Array.isArray(bones) ||
    bones.length > 80 ||
    !Array.isArray(frames) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > Math.min(frames.length, maxRecordingSamples) ||
    stride !== (bones.length + Number(!!rig.prop)) * 3 ||
    !(positions?.length >= end * stride) ||
    !Number.isFinite(aspect) ||
    aspect < 0.05 ||
    aspect > 20 ||
    (marker != null &&
      !(
        Number.isInteger(marker) &&
        marker > 0 &&
        marker < bones.length &&
        Number.isFinite(markerHeight) &&
        markerHeight > 0
      ))
  )
    throw new Error('Invalid target contact data.');
  const pads = [];
  for (const [i, bone] of bones.entries()) if (bone?.foot) pads.push(i);
  const landmarks = input.landmarks ?? (pads.length === 2 ? [27, 28] : [27, 15, 28, 16]);
  if ((pads.length !== 2 && pads.length !== 4) || landmarks.length !== pads.length)
    throw new Error('Invalid target support mapping.');
  const link = (i) => {
    const a = bones[i].p,
      b = bones[i - 1].p;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  };
  const supports = pads.map((pad, index) => {
    const id = landmarks[index];
    if (pad < 3 || ![27, 28, 15, 16].includes(id)) throw new Error('Invalid target support mapping.');
    for (let j = pad - 2; j <= pad + 1; j++)
      if (bones[j]?.parent !== j - 1) throw new Error('Invalid target leg chain.');
    const reach = link(pad - 2) + link(pad - 1);
    if (!(reach > 0 && Number.isFinite(reach))) throw new Error('Invalid target leg reach.');
    // Match the native reach limits in units of the Human leg span.
    return { pad, id, scale: Math.max(0.25, reach / 0.927) };
  });
  return planRanges(input, supports);
}

// A cut must split the entire solve, including the soft offsets and
// support fades on either side. A short shot can still carry a cut mark.
function planRanges(input, supports) {
  const { frames, start, end, rate } = input;
  const width = 5 * supports.length;
  const anchors = new Float64Array(width * (end - start));
  if (!(rate >= 5 && rate <= 30)) return anchors;
  let first = start;
  for (let i = first + 1; i <= end; ++i) {
    if (i !== end && !frames[i]?.cut) continue;
    if (i - first >= 2)
      planShot(input, supports, first, i, anchors.subarray(width * (first - start), width * (i - start)));
    first = i;
  }
  return anchors;
}

// Evidence lives on edges, so a two-sample pause constrains exactly
// one interval. Never carry a lock across occlusion or actual flight.
function planShot(input, supports, start, end, anchors) {
  const { frames, aspect, positions, stride, rate, marker, markerHeight } = input;
  const n = end - start;
  const low = (i, j) => Math.min(positions[i * stride + 3 * j + 1], positions[i * stride + 3 * j + 4]);
  const grounded = new Uint8Array(n);
  for (const { pad } of supports)
    for (let i = start; i < end; ++i) if (low(i, pad) < 1e-5) grounded[i - start] = 1;
  for (const [slot, { pad, id, scale }] of supports.entries()) {
    // A marked ankle, pad or toe only provides evidence for its own leg.
    if (marker != null && Math.abs(marker - pad) > 1) continue;
    const locked = new Uint8Array(n);
    const at = (i) => i * stride + 3 * pad;
    const hasHeading = (k) =>
      Math.hypot(positions[k + 3] - positions[k], positions[k + 5] - positions[k + 2]) >= 1e-5;
    const visible = (i) => {
      if (!grounded[i - start] || low(i, pad) >= 0.02 * scale || !hasHeading(at(i))) return;
      return marker == null ? observed(frames[i], id, aspect) : markerPoint(frames[i], aspect, markerHeight);
    };
    let prev,
      first,
      begin = start,
      path = 0;
    function hold(until) {
      const span = until - begin - 1;
      if (span < 1) return;
      const drift = distance(first, prev);
      // Allow a slight sustained crawl of the detector on a planted foot.
      // Reject directed travel above 5.5% of the image height per second.
      if (drift > 0.004 && drift * rate > 0.055 * span && drift > 0.8 * path) return;
      locked.fill(1, begin + 1 - start, until - start);
    }
    for (let i = start; i < end; ++i) {
      const curr = visible(i);
      const step = prev && curr ? distance(prev, curr) : Infinity;
      if (step * rate > 0.135 || distance(first, curr) > 0.023) {
        hold(i);
        begin = i;
        first = curr;
        path = 0;
      } else path += step;
      prev = curr;
    }
    hold(end);
    if (!locked.some(Boolean)) continue;
    const x = new Float64Array(n),
      z = new Float64Array(n),
      heading = new Float64Array(n);
    const strength = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = at(i + start);
      x[i] = positions[k];
      z[i] = positions[k + 2];
      // Unwrap successive shortest arcs. Filtering the Cartesian toe
      // components can pass through zero and flip a turning foot.
      const dx = positions[k + 3] - x[i],
        dz = positions[k + 5] - z[i];
      heading[i] = i ? heading[i - 1] : 0;
      if (hasHeading(k)) {
        const change = Math.atan2(dz, dx) - heading[i];
        heading[i] += Math.atan2(Math.sin(change), Math.cos(change));
      }
      if (locked[i]) strength[i] = strength[i - 1] = 1;
    }
    const fade = Math.exp(-1 / (rate * 0.075));
    for (let i = 1; i < n; ++i) strength[i] = Math.max(strength[i], strength[i - 1] * fade);
    for (let i = n - 2; i >= 0; --i) strength[i] = Math.max(strength[i], strength[i + 1] * fade);
    const sx = smoothPath(x, locked, rate),
      sz = smoothPath(z, locked, rate),
      rotation = smoothPath(heading, locked, rate, true);
    for (let i = 0; i < n; ++i) {
      if (strength[i] < 0.03) continue;
      const sample = i + start;
      if (!grounded[i] || !hasHeading(at(sample))) continue;
      const clearance = low(sample, pad) / scale;
      const w = strength[i] * Math.max(0, Math.min(1, (0.115 - clearance) / 0.05));
      if (!w) continue;
      // Stay in the measured hemisphere so fading the anchor can
      // never interpolate between opposite directions.
      const angle = heading[i] + Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rotation[i]));
      anchors.set(
        [x[i] + sx[i], z[i] + sz[i], Math.cos(angle), Math.sin(angle), w],
        5 * (i * supports.length + slot),
      );
    }
  }
}

// The hip stays where the capture put it. Intersect the two link spheres
// at the new ankle, picking the closest knee on their circle. Back off if
// the requested correction would overextend or flip a nearly straight leg.
function place(data, index, x, z, thigh, shin) {
  const hip = new Vector3().fromArray(data, index - 6);
  const knee = new Vector3().fromArray(data, index - 3);
  const ankle = new Vector3().fromArray(data, index);
  const change = new Vector3(x - ankle.x, 0, z - ankle.z).clampLength(0, 0.14);
  if (change.lengthSq() < 1e-12) return;
  const axis = new Vector3(),
    bend = new Vector3();
  // The nearest knee can still switch sides if the old leg was almost
  // straight and the new hip-to-ankle axis crosses the old knee.
  const originalBend = knee.clone().sub(hip).projectOnPlane(axis.subVectors(ankle, hip));
  if (originalBend.lengthSq() < 1e-8) return;
  for (let trial = 0; trial < 5; ++trial, change.multiplyScalar(0.5)) {
    axis.subVectors(ankle, hip).add(change);
    const d = axis.length();
    if (!(d > Math.abs(thigh - shin) + 1e-6 && d < thigh + shin - 1e-6)) continue;
    axis.divideScalar(d);
    bend.subVectors(knee, hip);
    bend.addScaledVector(axis, -bend.dot(axis));
    if (bend.lengthSq() < 1e-8 || bend.dot(originalBend) <= 0) continue;
    const along = (thigh * thigh - shin * shin + d * d) / (2 * d);
    const radius = Math.sqrt(Math.max(0, thigh * thigh - along * along));
    bend.setLength(radius).addScaledVector(axis, along).add(hip);
    if (bend.distanceTo(knee) > 0.12) continue;
    bend.toArray(data, index - 3);
    // Shift the sole and toe with the ankle, preserving their orientation
    // and the measured vertical trajectory throughout the contact.
    for (let j = index; j <= index + 6; j += 3) {
      data[j] += change.x;
      data[j + 2] += change.z;
    }
    break;
  }
}

// The caller provides one validated stock-human shot. Never filter across
// a cut, an occlusion or a flight, even if the ankle reappears in place.
export function stabilizeContacts({ frames, aspect, positions, stride, start, end, rate, length }) {
  if (!(rate >= 5 && rate <= 30)) return;
  const minHold = Math.max(2, Math.ceil(0.08 * rate));
  for (const [ankle, id] of [
    [5, 27],
    [14, 28],
  ]) {
    const index = (i) => i * stride + 3 * ankle;
    let from = start,
      first,
      previous,
      path = 0;
    function anchor(until) {
      if (until - from < minHold) return;
      const span = until - from - 1;
      const drift = distance(first, previous);
      // A slow continuous step can stay below the per-frame threshold.
      // Reject directed travel, allowing a few pixels of detector noise.
      if (drift > 0.004 && drift * rate > 0.035 * span && drift > 0.8 * path) return;
      // A hold may last minutes. Bound the sample count, not its duration.
      const intervals = Math.min(30, span);
      const xs = [],
        zs = [];
      for (let j = 0; j <= intervals; ++j) {
        const offset = index(from + Math.round((j * span) / intervals));
        xs.push(positions[offset]);
        zs.push(positions[offset + 2]);
      }
      const x1 = xs[0],
        x2 = xs[intervals],
        z1 = zs[0],
        z2 = zs[intervals];
      const x = median(xs),
        z = median(zs);
      // Keep the moving boundaries intact. Blend their measured positions
      // into the anchor over 200 ms. On shorter holds the ramps overlap.
      const fade = Math.min(0.2 * rate, span);
      for (let i = from; i < until; ++i) {
        const a = from === start ? 0 : Math.max(0, 1 - (i - from) / fade);
        const b = until === end ? 0 : Math.max(0, 1 - (until - 1 - i) / fade);
        const targetX = x + a * (x1 - x) + b * (x2 - x);
        const targetZ = z + a * (z1 - z) + b * (z2 - z);
        place(positions, index(i), targetX, targetZ, length[ankle - 1], length[ankle]);
      }
    }
    for (let i = start; i < end; ++i) {
      const offset = index(i);
      const floor = Math.min(positions[offset + 4], positions[offset + 7]);
      const current = floor <= 1e-4 ? observed(frames[i], id, aspect) : undefined;
      const step = previous && current ? distance(previous, current) : Infinity;
      // All image distances are in fractions of frame height.
      if (step * rate > 0.13 || frames[i].cut || distance(first, current) > 0.025) {
        anchor(i);
        from = i;
        first = current;
        path = 0;
      } else path += step;
      previous = current;
    }
    anchor(end);
  }
}
