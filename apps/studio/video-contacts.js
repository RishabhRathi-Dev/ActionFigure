import { Vector3 } from 'three';
import { landmark } from './retarget.js';

// Only an in-frame, nearly stationary ankle is evidence of a plant.
// In particular the detector extrapolates points below a cropped frame.
function observed(frame, id, aspect) {
  const p = landmark(frame?.image, id);
  if (!p || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) >= 0.55)) return;
  return { x: p.x * aspect, y: p.y };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function median(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return 0.5 * (values[(n - 1) >> 1] + values[n >> 1]);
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
