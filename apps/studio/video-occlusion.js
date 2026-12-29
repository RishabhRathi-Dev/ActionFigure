import { MathUtils, Quaternion, Vector3 } from 'three';
import { landmark } from './retarget.js';

// Each chain lists two stock Human links, their three detector landmarks,
// and a terminal hand/toe link with its two orientation landmarks.
const chains = [
  [4, 5, 23, 25, 27, 7, 29, 31],
  [13, 14, 24, 26, 28, 16, 30, 32],
  [9, 10, 11, 13, 15, 11, 17, 19],
  [18, 19, 12, 14, 16, 20, 18, 20],
];
const visible = 0.55;

// A missing arm or leg segment must not discard the other eleven
// landmarks. Seed the fit with the available image direction, or a
// straight link. Only the subsequent reconstruction trusts nearby samples.
export function fallbackLimb(dir, joint, screen) {
  const chain = chains.find(([a, b]) => joint === a || joint === b);
  if (!chain) return false;
  const seed = dir[joint];
  if (screen && Number.isFinite(screen.x + screen.y) && Math.hypot(screen.x, screen.y) > 1e-6)
    seed.set(screen.x, screen.y, 0).normalize();
  else if (joint === chain[1]) seed.copy(dir[chain[0]]);
  else seed.set(0, -1, 0);
  return true;
}

function confidence(frame, id) {
  const p = landmark(frame?.image, id),
    w = landmark(frame?.world, id);
  if (
    !p ||
    !w ||
    !Number.isFinite(p.x + p.y + p.z + w.x + w.y + w.z) ||
    Math.max(Math.abs(w.x), Math.abs(w.y), Math.abs(w.z)) > 10
  )
    return 0;
  const score = Math.min(p.visibility ?? 1, w.visibility ?? 1, 1);
  if (!(score > 0)) return 0;
  return score * (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? 1 : 0.18);
}

// Reflecting Z leaves the screen projection and link length unchanged.
// Minimize squared changes of direction plus the cost of disagreeing
// with estimated depth. Reliable observations keep their original sign.
function resolveDepth(data, confidence, back, rate) {
  if (rate < 12) return;
  const cost = (i) =>
    confidence[i] >= visible ? Infinity : (0.7 + 1.3 * confidence[i]) * Math.abs(data[3 * i + 2]);
  let same = 0,
    flipped = cost(0);
  for (let i = 1; i < confidence.length; ++i) {
    // Subtract the same-sign transition cost from both paths. The only
    // variable term in half the squared displacement is 2 * z0 * z1.
    const change = 2 * data[i * 3 - 1] * data[i * 3 + 2];
    back[2 * i] = flipped + change < same;
    back[2 * i + 1] = flipped < same + change;
    const keep = Math.min(same, flipped + change);
    flipped = Math.min(flipped, same + change) + cost(i);
    same = keep;
  }
  let flip = Number(flipped < same);
  for (let i = confidence.length - 1; i >= 0; --i) {
    if (flip) data[3 * i + 2] *= -1;
    flip = back[2 * i + flip];
  }
}

function repair(channel, score, back, original, rate) {
  if (score.every((x) => x >= visible) || !score.some((x) => x > 0)) return;
  const count = score.length;
  resolveDepth(channel, score, back, rate);
  const a = new Vector3(),
    b = new Vector3(),
    pose = new Vector3(),
    prior = new Vector3();
  const rot = new Quaternion(),
    identity = new Quaternion();
  original.set(channel);
  const radius = Math.ceil(0.16 * rate);
  for (let first = 0; first < count; ) {
    if (score[first] >= visible) {
      ++first;
      continue;
    }
    let end = first + 1;
    while (end < count && score[end] < visible) ++end;
    const bounded = first > 0 && end < count && end - first <= 0.3 * rate;
    for (let i = first; i < end; i++) {
      pose.fromArray(original, i * 3);
      if (bounded) {
        // Follow the short arc between reliable samples. Never interpolate
        // lengths directly, especially when the limb reversed in the gap.
        a.fromArray(original, (first - 1) * 3);
        b.fromArray(original, end * 3);
        const t = (i - first + 1) / (end - first + 1);
        rot.setFromUnitVectors(a, b).slerp(identity, 1 - t);
        prior.copy(a).applyQuaternion(rot);
      } else {
        // Beyond a brief gap use a bounded, centred history. A cropped
        // foot continues to move instead of freezing at the last sighting.
        prior.set(0, 0, 0);
        for (let k = Math.max(0, i - radius); k <= Math.min(count - 1, i + radius); ++k) {
          if (!score[k]) continue;
          const w = Math.exp(-0.5 * ((k - i) / (0.075 * rate)) ** 2) * (0.12 + score[k]);
          prior.addScaledVector(a.fromArray(original, 3 * k), w);
        }
        if (prior.lengthSq() < 1e-8) continue;
        prior.normalize();
      }
      const trust = MathUtils.smoothstep(score[i], 0.08, 0.62);
      prior.lerp(pose, trust);
      if (prior.lengthSq() > 1e-8) prior.normalize().toArray(channel, 3 * i);
    }
    first = end;
  }
}

// In a complete dropout the fitted elbow or knee was seeded, so it cannot
// provide a trustworthy distance to the tip. The observed shoulder→wrist
// or hip→ankle line still gives its direction. Rotate both links together,
// keeping the bend angle and some of the temporal estimate for depth.
function aimChain(upper, lower, offset, thigh, shin, from, to) {
  const aim = new Vector3(to.x - from.x, from.y - to.y, from.z - to.z);
  const a = new Vector3().fromArray(upper, offset);
  const b = new Vector3().fromArray(lower, offset);
  const prior = a.clone().multiplyScalar(thigh).addScaledVector(b, shin);
  if (prior.lengthSq() < 0.01 || aim.lengthSq() < 0.01) return;
  const rotation = new Quaternion()
    .setFromUnitVectors(prior.normalize(), aim.normalize())
    .slerp(new Quaternion(), 0.25);
  a.applyQuaternion(rotation).toArray(upper, offset);
  b.applyQuaternion(rotation).toArray(lower, offset);
}

// With a partial middle observation, project the reconstructed bend onto
// the circle of elbows/knees reaching the original fitted endpoint.
function preserveTip(upper, lower, offset, original, at, thigh, shin) {
  const axis = new Vector3()
    .fromArray(original, at)
    .multiplyScalar(thigh)
    .addScaledVector(new Vector3().fromArray(original, at + 3), shin);
  const d = axis.length();
  if (!(d > Math.abs(thigh - shin) + 1e-6)) return;
  axis.divideScalar(d);
  if (d >= thigh + shin - 1e-6) {
    axis.toArray(upper, offset);
    axis.toArray(lower, offset);
    return;
  }
  const along = (thigh * thigh - shin * shin + d * d) / (2 * d);
  const bend = new Vector3()
    .fromArray(upper, offset)
    .multiplyScalar(thigh)
    .addScaledVector(new Vector3().fromArray(lower, offset), -shin)
    .projectOnPlane(axis);
  if (bend.lengthSq() < 1e-8) return;
  bend.setLength(Math.sqrt(Math.max(0, thigh * thigh - along * along))).addScaledVector(axis, along);
  axis.multiplyScalar(d).sub(bend).normalize().toArray(lower, offset);
  bend.normalize().toArray(upper, offset);
}

function repairShot({ frames, axisData, stride, rate, valid, length }, start, end) {
  const n = end - start;
  if (n < 2 || !(rate > 0 && rate <= 30)) return 0;
  const channels = Array.from({ length: 3 }, () => new Float32Array(n * 3));
  const scores = Array.from({ length: 3 }, () => new Float32Array(n));
  const back = new Uint8Array(2 * n);
  const scratch = new Float32Array(n * 3);
  const repaired = new Uint8Array(n);
  const v = new Vector3();
  for (const [upper, lower, root, mid, tip, last, sideA, sideB] of chains) {
    const joints = [upper, lower, last];
    for (let i = 0; i < n; ++i) {
      const frame = valid[start + i] ? frames[start + i] : undefined;
      const middle = confidence(frame, mid),
        distal = confidence(frame, tip);
      scores[0][i] = Math.min(middle, confidence(frame, root));
      scores[1][i] = Math.min(middle, distal);
      scores[2][i] = Math.min(distal, confidence(frame, sideA), confidence(frame, sideB));
      if (middle < visible || distal < visible) repaired[i] = 1;
      for (let j = 0; j < 3; ++j) {
        const at = (start + i) * stride + 3 * joints[j];
        v.fromArray(axisData, at);
        if (v.lengthSq() < 1e-10) v.fromArray(axisData, at + (i === 0 ? stride : -stride));
        v.normalize().toArray(channels[j], 3 * i);
      }
    }
    for (let j = 0; j < 3; ++j) repair(channels[j], scores[j], back, scratch, rate);
    for (let i = 0; i < n; ++i) {
      const at = (start + i) * stride;
      const frame = frames[start + i];
      if (
        length &&
        valid[start + i] &&
        scores[0][i] < visible &&
        confidence(frame, tip) >= visible &&
        confidence(frame, root) >= visible
      ) {
        if (scores[0][i] < 0.2)
          aimChain(
            channels[0],
            channels[1],
            3 * i,
            length[upper],
            length[lower],
            landmark(frame.world, root),
            landmark(frame.world, tip),
          );
        else
          preserveTip(
            channels[0],
            channels[1],
            3 * i,
            axisData,
            at + 3 * upper,
            length[upper],
            length[lower],
          );
      }
      for (let j = 0; j < 3; ++j) v.fromArray(channels[j], 3 * i).toArray(axisData, at + 3 * joints[j]);
    }
  }
  return repaired.reduce((sum, x) => sum + x, 0);
}

// Input directions are already fitted to the available image evidence.
// Never edit the shared observation bank, or use evidence across a cut.
export function recoverOcclusion(input) {
  let first = input.start,
    uncertain = 0;
  for (let i = first + 1; i < input.end; i++) {
    if (input.frames[i]?.cut) {
      uncertain += repairShot(input, first, i);
      first = i;
    }
  }
  return uncertain + repairShot(input, first, input.end);
}
