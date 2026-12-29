import { landmark, landmarkIds, setLandmark } from './retarget.js';
import { maxRecordingSamples } from './recording-limits.js';

// Use the dimensions of the reference performer. Target proportions are
// applied later, by the same transfer used for whole-body captures.
const torso = 0.46;
const pelvis = 0.212;
const kneeForward = 0.075;
const kneeDown = Math.sqrt(0.466 ** 2 - kneeForward ** 2);
const ankleDown = kneeDown + Math.sqrt(0.461 ** 2 - kneeForward ** 2);
// orientFoot compensates a normalized vertical component of 0.22 on
// heel-to-toe observations. Undo that bias to seed a level sole.
const heelDown = ankleDown + 0.045;
const toeDown = heelDown + (0.2 * 0.22) / Math.sqrt(1 - 0.22 ** 2);
const upper = landmarkIds.filter((id) => id < 25);
const spans = [
  [11, 12],
  [11, 13],
  [12, 14],
  [13, 15],
  [14, 16],
  [7, 8],
];

function copyUpper(points) {
  if (!points) return;
  const packed = new Float32Array(4 * landmarkIds.length);
  for (const id of upper) {
    const p = landmark(points, id);
    if (p) setLandmark(packed, id, p);
  }
  return packed;
}

const valid = (p) =>
  p &&
  Number.isFinite(p.visibility) &&
  p.visibility > 0 &&
  Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 10;
function observed(image, world, id) {
  const p = landmark(image, id),
    w = landmark(world, id);
  return (
    valid(p) &&
    valid(w) &&
    p.x >= 0 &&
    p.x <= 1 &&
    p.y >= 0 &&
    p.y <= 1 &&
    Math.min(p.visibility, w.visibility) >= 0.55
  );
}

// Estimate image heights per metre from the *projected* span of visible
// upper-body links. A profile view can foreshorten the shoulders almost
// completely. Prefer other links then, and ignore extrapolated wrists.
function imageScale(image, world, aspect) {
  const distance = (p, q, factor) => Math.hypot((p.x - q.x) * factor, p.y - q.y);
  const scales = [];
  for (const [a, b] of spans) {
    if (!observed(image, world, a) || !observed(image, world, b)) continue;
    const projected = distance(landmark(world, a), landmark(world, b), 1);
    if (projected < 0.05) continue;
    const scale = distance(landmark(image, a), landmark(image, b), aspect) / projected;
    if (scale > 0.05 && scale < 6) scales.push(scale);
  }
  if (!scales.length) return 0.5;
  scales.sort((a, b) => a - b);
  const mid = scales.length >> 1;
  return scales.length % 2 ? scales[mid] : (scales[mid - 1] + scales[mid]) / 2;
}

function across(points, id) {
  const left = landmark(points, id),
    right = landmark(points, id + 1);
  if (!valid(left) || !valid(right)) return;
  const x = left.x - right.x,
    z = left.z - right.z;
  const length = Math.hypot(x, z);
  if (length > 1e-5) return { x: x / length, z: z / length };
}

function completeHips(points, seen, axis, scale, aspect) {
  const a = landmark(points, 11),
    b = landmark(points, 12);
  if (!valid(a) || !valid(b)) return;
  const single = seen[0] || seen[1];
  const origin = single
    ? landmark(points, seen[0] ? 23 : 24)
    : {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2 + torso * scale,
        z: (a.z + b.z) / 2,
      };
  for (const side of [0, 1]) {
    if (seen[side]) continue;
    const delta = ((side ? -1 : 1) * (single ? pelvis : pelvis / 2) * scale) / aspect;
    setLandmark(points, 23 + side, {
      x: origin.x + delta * axis.x,
      y: origin.y,
      z: origin.z + delta * axis.z,
      visibility: 0.1,
    });
  }
}

function stance(frame, aspect) {
  const image = copyUpper(frame?.image),
    world = copyUpper(frame?.world);
  const result = { ...frame, image, world };
  if (!image || !world) return result;
  const seen = [23, 24].map((id) => observed(image, world, id));
  const hips = seen[0] && seen[1] && across(world, 23);
  const axis = hips || across(world, 11);
  if (!axis) return result;
  if (!hips) {
    if (seen[0] && seen[1]) seen.fill(false); // Coincident hips cannot define a facing direction.
    completeHips(world, seen, axis, 1, 1);
    completeHips(image, seen, axis, imageScale(image, world, aspect), aspect);
  }
  // Positive world confidence seeds a relaxed knee and a level sole.
  // Image confidence stays zero for every synthetic leg landmark. They
  // cannot pull the screen fit, trigger a jump or lock a moving pad.
  for (const side of [0, 1]) {
    const hip = landmark(world, 23 + side);
    if (!valid(hip)) continue;
    const place = (id, forward, down) =>
      setLandmark(world, id + side, {
        x: hip.x + axis.z * forward,
        y: hip.y + down,
        z: hip.z - axis.x * forward,
        visibility: 0.1,
      });
    place(25, kneeForward, kneeDown);
    place(27, 0, ankleDown);
    place(29, -0.05, heelDown);
    place(31, 0.15, toeDown);
  }
  return result;
}

// Never edit retained evidence. Switching back to full-body mode must
// restore the exact detector output, including manually adjusted joints.
export function upperFrames(frames, aspect) {
  if (
    !Array.isArray(frames) ||
    frames.length > maxRecordingSamples ||
    !Number.isFinite(aspect) ||
    aspect < 0.05 ||
    aspect > 20
  )
    throw new Error('Invalid upper-body recording.');
  return Array.from(frames, (frame) => stance(frame, aspect));
}
