import { MathUtils, Quaternion, Vector3 } from 'three';
import { landmark, setLandmark } from './retarget.js';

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

function ankles(frame) {
  if (confidence(frame, 27) < visible || confidence(frame, 28) < visible) return;
  return [landmark(frame.image, 27), landmark(frame.image, 28)];
}

function copyPoints(points) {
  return points instanceof Float32Array ? points.slice() : points.map((p) => p && { ...p });
}

function exchangeArms(frame) {
  const result = { ...frame };
  // Automatic line evidence was sampled around the wrong wrist. Preserve
  // explicit tip marks and let nearby rays bridge this short interval.
  delete result.weapon;
  delete result.otherPalm;
  delete result.swing;
  delete result.accent;
  delete result.weaponProfile;
  for (const key of ['image', 'world']) {
    const points = frame[key];
    result[key] = copyPoints(points);
    for (let id = 13; id <= 22; ++id) {
      const side = id % 2 ? 1 : -1;
      const p = landmark(points, id + side);
      if (!p || !landmark(points, id)) continue;
      // The detector can retain the depth ordering of the shoulders
      // despite exchanging the visible elbow and hand coordinates.
      const z = landmark(points, id).z;
      setLandmark(result[key], id, { ...p, z });
    }
  }
  return result;
}

// From a side view one hand may hide the other. Require an overlap,
// an implausibly fast separation, then a simultaneous exchange of both
// elbows and both wrists while the shoulders remain in place.
export function repairArmCrossings(frames, edges, rate, aspect) {
  if (!(rate >= 20 && rate <= 30)) return frames;
  let result = frames;
  const dist = (i, j, k, l) => {
    const a = landmark(frames[i]?.image, j),
      b = landmark(frames[k]?.image, l);
    return a && b ? Math.hypot((a.x - b.x) * aspect, a.y - b.y) : Infinity;
  };
  for (let shot = 1; shot < edges.length; shot++) {
    const start = edges[shot - 1],
      end = edges[shot];
    for (let i = start + 2; i < end; i++) {
      const size = dist(i, 11, i, 23);
      if (!(size > 0.025 && Number.isFinite(size)) || frames[i].cut) continue;
      if (!(dist(i - 1, 15, i, 15) > 0.7 * size && dist(i - 1, 16, i, 16) > 0.7 * size)) continue;
      if (![11, 12, 13, 14, 15, 16, 23].every((j) => confidence(frames[i], j) > 0.3)) continue;
      if (![11, 12].every((j) => dist(i - 1, j, i, j) < 0.2 * size)) continue;
      if (
        ![13, 14, 15, 16].every(
          (j) => dist(i - 1, j, i, j + (j % 2 ? 1 : -1)) < 0.3 * size && dist(i - 1, j, i, j) > 0.45 * size,
        )
      )
        continue;
      for (let a = i - 1; a > start && i - a <= 0.16 * rate; --a) {
        if (frames[a]?.cut || ![11, 12, 13, 14, 15, 16].every((j) => confidence(frames[a], j) > 0.3)) break;
        let edited = false;
        for (let j = 13; j <= 22; ++j) if (landmark(frames[a].image, j)?.visibility === 1) edited = true;
        if (edited) break;
        if (![15, 16].every((j) => confidence(frames[a - 1], j) > 0.3)) break;
        if (!(dist(a - 1, 15, a - 1, 16) < 0.35 * size)) continue;
        if (!(Math.max(dist(a - 1, 15, a, 15), dist(a - 1, 16, a, 16)) > size)) break;
        if (result === frames) result = frames.slice();
        for (let k = a; k < i; ++k) result[k] = exchangeArms(frames[k]);
        break;
      }
    }
  }
  return result;
}

function bridgeLegs(a, frame, b, t) {
  const result = { ...frame };
  for (const key of ['image', 'world']) {
    const points = frame[key];
    result[key] = copyPoints(points);
    for (let id = 25; id <= 32; ++id) {
      const p = landmark(a[key], id),
        q = landmark(b[key], id),
        current = landmark(points, id);
      if (!current || !p || !q || !confidence(a, id) || !confidence(b, id)) continue;
      setLandmark(result[key], id, {
        x: MathUtils.lerp(p.x, q.x, t),
        y: MathUtils.lerp(p.y, q.y, t),
        z: MathUtils.lerp(p.z, q.z, t),
        visibility: Math.min(p.visibility ?? 1, q.visibility ?? 1, current.visibility ?? 1),
      });
    }
  }
  return result;
}

// The detector can exchange the entire lower legs for a few samples
// during a turn, even with high visibility. Require two widely separated,
// stationary ankles to jump to each other's locations and immediately back.
// Bridge the transition too, where both ankle estimates collapse together.
export function repairCrossings(frames, edges, rate, aspect) {
  if (!(rate >= 12 && rate <= 30)) return frames;
  const distance = (p, q) => Math.hypot((p.x - q.x) * aspect, p.y - q.y);
  const near = (a, b, span) => b && distance(a[0], b[0]) < 0.2 * span && distance(a[1], b[1]) < 0.2 * span;
  const jumped = (a, b, span) => b && distance(a[0], b[0]) > 0.4 * span && distance(a[1], b[1]) > 0.4 * span;
  let result = frames;
  for (let shot = 1; shot < edges.length; ++shot) {
    const end = edges[shot];
    for (let i = edges[shot - 1] + 1; i + 3 < end; ++i) {
      const a = ankles(frames[i]);
      if (!a || frames[i].cut || frames[i + 1]?.cut) continue;
      const span = distance(...a);
      if (span < 0.04 || !jumped(a, ankles(frames[i + 1]), span)) continue;
      if (!near(a, ankles(frames[i - 1]), span)) continue;
      if (confidence(frames[i], 11) < visible || confidence(frames[i], 23) < visible) continue;
      const torso = distance(landmark(frames[i].image, 11), landmark(frames[i].image, 23));
      if (span < 0.8 * torso || torso < 0.025) continue;
      let reversed = false;
      for (let j = i + 1; j + 1 < end && j - i <= 0.2 * rate; ++j) {
        const b = ankles(frames[j]);
        if (!b || frames[j].cut) break;
        if (near(a, b, span)) {
          if (!reversed || !jumped(b, ankles(frames[j - 1]), span)) break;
          if (frames[j + 1]?.cut || !near(b, ankles(frames[j + 1]), span)) break;
          if (result === frames) result = frames.slice();
          for (let k = i + 1; k < j; ++k)
            result[k] = bridgeLegs(frames[i], frames[k], frames[j], (k - i) / (j - i));
          i = j;
          break;
        }
        // A dragged landmark carries exact unit visibility. Never overwrite it.
        let edited = false;
        for (let id = 25; id <= 32; ++id) if (landmark(frames[j].image, id)?.visibility === 1) edited = true;
        if (edited) break;
        reversed ||= near(a, [b[1], b[0]], span);
      }
    }
  }
  return result;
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

// During a long, complete dropout the local history can contain only
// fallback directions. Bridge it in the performer's turning frame. A
// vertical or collapsed transverse axis leaves yaw undefined, so use
// camera space for that whole interval. Keep short, bounded fits intact.
function bridgeDropouts(channel, score, rate, yaw) {
  const up = new Vector3(0, 1, 0);
  const a = new Vector3(),
    b = new Vector3(),
    pose = new Vector3();
  const rotation = new Quaternion(),
    identity = new Quaternion();
  const count = score.length;
  for (let first = 0; first < count; ) {
    if (score[first] > 0.08) {
      ++first;
      continue;
    }
    let end = first + 1;
    while (end < count && score[end] <= 0.08) ++end;
    if (first === 0 && end === count) return;
    if (first === 0 || end === count || end - first > 0.3 * rate) {
      const left = first ? first - 1 : end;
      const right = end < count ? end : left;
      let local = true;
      for (let i = Math.max(0, first - 1); i <= Math.min(count - 1, end); ++i) {
        if (!Number.isFinite(yaw(i))) {
          local = false;
          break;
        }
      }
      a.fromArray(channel, 3 * left);
      b.fromArray(channel, 3 * right);
      if (local) {
        a.applyAxisAngle(up, yaw(left));
        b.applyAxisAngle(up, yaw(right));
      }
      for (let i = first; i < end; ++i) {
        const t = (i - first + 1) / (end - first + 1);
        rotation.setFromUnitVectors(a, b).slerp(identity, 1 - t);
        pose.copy(a).applyQuaternion(rotation);
        if (local) pose.applyAxisAngle(up, -yaw(i));
        pose.normalize().toArray(channel, 3 * i);
      }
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
    const across = root === 11 || root === 12 ? 8 : 3;
    const yaw = (i) => {
      const at = (start + i) * stride + 3 * across;
      const x = axisData[at],
        z = axisData[at + 2];
      return Math.hypot(x, z) > 0.25 ? Math.atan2(z, x) : NaN;
    };
    for (let j = 0; j < 3; ++j) {
      repair(channels[j], scores[j], back, scratch, rate);
      bridgeDropouts(channels[j], scores[j], rate, yaw);
    }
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
