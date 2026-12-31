import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { defaults, steps } from './core.js';
import { maxRecordingSeconds, maxRecordingSamples, maxRecordingJumps } from './recording-limits.js';

// Inputs use MediaPipe landmark numbers. Each row is a segment whose end
// maps to a driver, never a display name from the user-editable skeleton.
const segments = [
  ['Spine', [23, 24], [11, 12]],
  ['Head', [11, 12], [7, 8]],
  ['Left elbow', [11], [13]],
  ['Left wrist', [13], [15]],
  ['Right elbow', [12], [14]],
  ['Right wrist', [14], [16]],
  ['Left knee', [23], [25]],
  ['Left ankle', [25], [27]],
  ['Right knee', [24], [26]],
  ['Right ankle', [26], [28]],
];
export const links = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [7, 8],
];
export const captureStep = (i, count) => Math.round((i * steps) / count);

// Keep only the detector landmarks used by tracking, manual corrections
// and jump detection. The detector already emits single-precision values.
export const landmarkIds = [
  7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 0, 17, 18, 19, 20, 21, 22, 29, 30, 31, 32,
];
const offsets = new Map(landmarkIds.map((id, slot) => [id, 4 * slot]));
export function landmark(points, id) {
  if (!(points instanceof Float32Array)) return points?.[id];
  const offset = offsets.get(id);
  if (offset === undefined || offset + 3 >= points.length) return undefined;
  return { x: points[offset], y: points[offset + 1], z: points[offset + 2], visibility: points[offset + 3] };
}
export function setLandmark(points, id, p) {
  if (!(points instanceof Float32Array)) {
    Object.assign(points[id], p);
    return;
  }
  const offset = offsets.get(id);
  points[offset] = p.x;
  points[offset + 1] = p.y;
  points[offset + 2] = p.z;
  points[offset + 3] = p.visibility ?? 1;
}
export function packLandmarks(points) {
  if (!points) return undefined;
  const packed = new Float32Array(4 * landmarkIds.length);
  for (const i of landmarkIds) setLandmark(packed, i, points[i] ?? { x: 0, y: 0, z: 0, visibility: 0 });
  return packed;
}
const unit = (v) => (v.lengthSq() > 1e-10 ? v.normalize() : null);
const model = (p) => new Vector3(p.x, -p.z, p.y);
const rotation = (degrees) =>
  new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX'));
const good = (p) => p && [p.x, p.y, p.z].every(Number.isFinite) && (p.visibility ?? 1) >= 0.45;
function centre(points, ids) {
  const v = new Vector3();
  for (const i of ids) {
    const p = landmark(points, i);
    if (!good(p)) return null;
    v.add(new Vector3(p.x, p.y, p.z));
  }
  return v.divideScalar(ids.length);
}
function basis(frames) {
  // Calibrate once. Rebuilding the basis each frame would erase turns.
  const up = new Vector3(0, -1, 0);
  for (const { world } of frames) {
    const l = centre(world, [11]),
      r = centre(world, [12]);
    if (!l || !r) continue;
    const left = unit(l.sub(r).setY(0));
    if (left) return [new Vector3().crossVectors(left, up), left, up];
  }
  throw new Error('No clear shoulders. Show the whole person or track a bone.');
}

function directions(frames, ids, axes) {
  return frames.map(({ world }) => {
    const a = centre(world, ids[0]),
      b = centre(world, ids[1]);
    if (!a || !b) return null;
    const line = b.sub(a);
    return unit(new Vector3(...axes.map((axis) => line.dot(axis))));
  });
}

// Interpolate short gaps. Longer spans use the original local pose.
// Reject sparse channels before touching the user's take.
function filter(raw, smoothing) {
  let valid = 0,
    prior = -1;
  const samples = raw.slice();
  // Scan each occluded span once. A per-sample search for the next
  // visible joint is quadratic when a subject leaves the frame.
  for (let i = 0; i < raw.length; i++) {
    if (!raw[i]) continue;
    ++valid;
    if (prior >= 0 && i - prior <= 4) {
      for (let k = prior + 1; k < i; k++)
        samples[k] = unit(raw[prior].clone().lerp(raw[i], (k - prior) / (i - prior)));
    }
    prior = i;
  }
  if (valid < Math.ceil(raw.length * 0.5)) return null;
  return samples.map((v, i) => {
    if (!v || !smoothing || !samples[i - 1] || !samples[i + 1]) return v;
    return (
      unit(
        v
          .clone()
          .multiplyScalar(1 - smoothing * 0.5)
          .addScaledVector(samples[i - 1], smoothing * 0.25)
          .addScaledVector(samples[i + 1], smoothing * 0.25),
      ) ?? v
    );
  });
}

// Prefer the nearest ZYX representation so reaching through a high pitch
// cannot introduce artificial half-turns about two other axes.
function degrees(q, previous) {
  const e = new Euler().setFromQuaternion(q, 'ZYX');
  const a = [e.x, e.y, e.z].map(MathUtils.radToDeg);
  const b = [a[0] + 180, 180 - a[1], a[2] + 180];
  const wrap = (x, i) => {
    const v = ((x + 540) % 360) - 180;
    return v === -180 && previous[i] > 0 ? 180 : v;
  };
  const cost = (v) => v.reduce((n, x, i) => n + (x - previous[i]) ** 2, 0);
  const primary = a.map(wrap),
    alternate = b.map(wrap);
  return cost(primary) <= cost(alternate) ? primary : alternate;
}

function trackedChannels(core, take, frames, mode, joint, smoothing) {
  const channels = new Map();
  if (mode === 'side' || mode === 'front') {
    const count = take.design?.bones.length ?? core.rigTemplate(take.species).bones.length;
    if (!Number.isInteger(joint) || joint < 1 || joint >= count)
      throw new Error('Select a bone with a parent.');
    const v = filter(
      frames.map(({ pair }) => {
        if (!pair || pair.length !== 2 || !pair.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
          return null;
        const dx = pair[1].x - pair[0].x,
          dz = pair[0].y - pair[1].y;
        return unit(new Vector3(mode === 'side' ? dx : 0, mode === 'front' ? dx : 0, dz));
      }),
      smoothing,
    );
    if (v) channels.set(joint, v);
    return channels;
  }
  if (!['body', 'upper'].includes(mode)) throw new Error('Unknown capture mode.');
  const axes = basis(frames),
    source = core.rigTemplate(take.species).bones;
  const map = new Map((take.design?.bones ?? source).map((b, i) => [source[b.source]?.name, i]));
  for (const [role, from, to] of segments.slice(0, mode === 'body' ? 10 : 6)) {
    const index = map.get(role);
    if (index === undefined) continue;
    const v = filter(directions(frames, [from, to], axes), smoothing);
    if (v) channels.set(index, v);
  }
  return channels;
}

// The physics planner must keep its pad trajectories. An explicit lower
// limb key would override that contract. With foot preservation enabled,
// use the observed rotations to steer the hip or shoulder instead. Average
// in rotation-vector space and smoothly limit the mount swing to six degrees.
// The shared two-link solver then refits the leg to the original footprint.
function drivers(joints, channels, preserveFeet, keys) {
  const mount = new Map();
  if (preserveFeet)
    for (const [pad, joint] of joints.entries()) {
      if (!joint.foot) continue;
      const ankle = joint.parent,
        bend = joints[ankle].parent,
        root = joints[bend].parent;
      const support = [bend, ankle, pad];
      const conflict = keys.find((k) => support.includes(k.joint));
      if (conflict)
        throw new Error(
          'Clear existing ' +
            joints[conflict.joint].name +
            ' keys to keep foot contacts, or turn that option off for direct keys.',
        );
      for (const j of [...support, pad + 1]) mount.set(j, root);
    }
  const groups = new Map();
  for (const [j, track] of channels) {
    const key = mount.get(j) ?? j;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ joint: j, track, first: track.find(Boolean) });
  }
  return groups;
}

function measuredSwing(group, index, joints, relative, blend, refit) {
  const rotationSum = new Vector3();
  let count = 0;
  for (const { joint, track, first } of group) {
    if (!track[index]) continue;
    const bone = joints[joint];
    const dir = unit(model(bone.p).sub(model(joints[bone.parent].p)));
    if (!dir) throw new Error('Zero length source bone.');
    const measured = new Quaternion().setFromUnitVectors(relative ? first : dir, track[index]);
    const desired = relative ? dir.clone().applyQuaternion(measured) : track[index];
    const swing = new Quaternion().setFromUnitVectors(dir, desired);
    const v = new Vector3(swing.x, swing.y, swing.z);
    if (v.lengthSq() > 1e-16) rotationSum.add(v.setLength(2 * Math.atan2(v.length(), swing.w)));
    count++;
  }
  if (!count) return null;
  const angle = (rotationSum.length() * blend) / count;
  const limit = MathUtils.degToRad(6);
  const amount = refit ? limit * Math.tanh(angle / limit) : angle;
  return new Quaternion().setFromAxisAngle(rotationSum.normalize(), amount);
}

function checkInterpolation(core, joint, keys) {
  for (let i = 0; i < keys.length; ++i) {
    const a = keys[i],
      b = keys[(i + 1) % keys.length];
    const expected = rotation(a).slerp(rotation(b), 0.5);
    // Neighboring keys set the endpoint tangents, so the midpoint no
    // longer has to be the arithmetic mean of these two Euler offsets.
    const mid = (captureStep(i, keys.length) + captureStep(i + 1, keys.length)) / (2 * steps);
    const actual = rotation(core.angles(joint, mid));
    if (actual.angleTo(expected) > Math.PI / 4)
      throw new Error('Rotation flips between samples. Trim the loop or reduce video influence.');
  }
}

// Unwrap the logarithm of the swing from a fixed reference *before*
// scaling the angle. Scaling successive deltas accumulates drift around
// closed 3D paths. Scaling each principal angle instead reverses at π.
function continuousSwing({ joint, track, first }, joints, relative) {
  const bone = joints[joint];
  const reference = relative ? first : unit(model(bone.p).sub(model(joints[bone.parent].p)));
  if (!reference) throw new Error('Zero length source bone.');
  const result = new Float64Array(3 * track.length);
  let prior = new Vector3(),
    last = -1;
  for (const [i, direction] of track.entries()) {
    if (!direction) continue;
    const axis = new Vector3().crossVectors(reference, direction);
    const sine = axis.length(),
      cosine = reference.dot(direction);
    let angle = Math.atan2(sine, cosine);
    if (cosine < 0 && sine < 0.2 && prior.lengthSq() > 1e-12) {
      // Near antipodal measurements the swing plane is ill-conditioned.
      // Project onto the last reliable plane, then ease back to the
      // observed axis as its transverse component becomes reliable.
      const cross = axis.clone();
      const previous = prior.clone().normalize();
      if (axis.dot(previous) < 0) axis.negate();
      const weight = MathUtils.smoothstep(sine, 0.06, 0.2);
      axis
        .normalize()
        .lerp(previous, 1 - weight)
        .normalize();
      angle = Math.atan2(cross.dot(axis), cosine);
    } else if (sine > 1e-7) axis.divideScalar(sine);
    else if (prior.lengthSq() > 1e-12) axis.copy(prior).normalize();
    else
      axis
        .crossVectors(reference, Math.abs(reference.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0))
        .normalize();
    const turn = 2 * Math.PI;
    angle += turn * Math.round((prior.dot(axis) - angle) / turn);
    const next = axis.multiplyScalar(angle);
    // Interior gaps interpolate between observations. For missing ends
    // retain the nearest reliable measurement without extrapolating.
    for (let k = last + 1; k < i; k++)
      (last < 0 ? next : prior.clone().lerp(next, (k - last) / (i - last))).toArray(result, 3 * k);
    next.toArray(result, 3 * i);
    prior = next;
    last = i;
  }
  for (let i = last + 1; i < track.length; i++) prior.toArray(result, 3 * i);
  return result;
}

// Smoothing direction vectors alone misses abrupt changes of the swing
// plane. Filter the blended world rotations before removing parent motion.
// A symmetric [1,2,1] pass has variance 1/2 sample². Scale the pass count
// with rate² for a consistent time window (about 118 ms at 60% and 12 Hz).
function smoothSwings(rotations, channels, seconds, smoothing) {
  const stride = 4 * channels;
  const count = rotations.length / stride;
  if (!smoothing || count < 3) return;
  const rate = Math.min(30, (count - 1) / seconds);
  const passes = (4 * smoothing * (rate / 12) ** 2) / 0.6;
  // Leave gentle accelerations (10 rad/s²) alone. The midpoint correction
  // is one quarter of the angular second difference, hence dt² / 4.
  const tolerance = 10 / (4 * rate * rate);
  if (tolerance >= Math.PI) return;
  const threshold = Math.cos(tolerance / 2);
  const prev = new Quaternion(),
    q = new Quaternion(),
    next = new Quaternion(),
    mid = new Quaternion();
  for (let pass = 0; pass < passes; pass++) {
    const weight = Math.min(1, passes - pass);
    for (let c = 0; c < stride; c += 4) {
      prev.fromArray(rotations, c);
      for (let i = c + stride; i < rotations.length - stride; i += stride) {
        q.fromArray(rotations, i);
        next.fromArray(rotations, i + stride);
        // q and -q describe the same pose. Align both to the centre sample.
        const a = prev.dot(q) < 0 ? -1 : 1;
        const b = next.dot(q) < 0 ? -1 : 1;
        mid
          .set(
            a * prev.x + 2 * q.x + b * next.x,
            a * prev.y + 2 * q.y + b * next.y,
            a * prev.z + 2 * q.z + b * next.z,
            a * prev.w + 2 * q.w + b * next.w,
          )
          .normalize();
        // Save the unmodified centre before overwriting it in place.
        prev.copy(q);
        if (q.dot(mid) < threshold) {
          const amount = weight * (1 - tolerance / q.angleTo(mid));
          q.slerp(mid, amount).normalize().toArray(rotations, i);
        }
      }
    }
  }
}

// A quadruped's spine also moves both forelegs. Limit each measured
// ancestor of a support mount including the hip or shoulder. Rotating a
// chain of total length L by at most a moves its tip by <= 2L sin(a/2).
// Allocate a third of the reach margin to retargeting and reserve the
// rest for support planning and interpolation between samples.
function supportLimits(bones, groups) {
  const limits = new Map();
  const distance = (i, j) => bones[i].p.distanceTo(bones[j].p);
  for (const pad of bones) {
    if (!pad.foot) continue;
    const ankle = pad.parent,
      bend = bones[ankle].parent,
      mount = bones[bend].parent;
    const span = distance(mount, ankle);
    const upper = distance(mount, bend),
      lower = distance(bend, ankle);
    const margin = Math.max(0, Math.min(upper + lower - span, span - Math.abs(upper - lower)));
    const chain = [];
    let length = 0;
    for (let i = mount; i > 0; i = bones[i].parent) {
      chain.push(i);
      length += distance(i, bones[i].parent);
    }
    const limit = length > 0 ? 2 * Math.asin(Math.min(1, margin / (6 * length))) : 0;
    for (const i of chain)
      if (groups.has(i)) limits.set(i, Math.min(limits.get(i) ?? MathUtils.degToRad(6), limit));
  }
  return limits;
}

// A low head and a long jaw can put the tip through the ground during a
// human nod. Only restrict swings that actually lower a free branch too
// far. Work in model coordinates where +Z is up. The solver still checks
// the final position after the parent moves and the stance is refitted.
function groundClearance(bones, groups, limits) {
  const checks = new Map();
  for (const [i, bone] of bones.entries()) {
    let j = i;
    while (j > 0 && !groups.has(j)) j = bones[j].parent;
    if (j <= 0 || limits.has(j)) continue;
    const pivot = bones[bones[j].parent].p;
    const offset = model(bone.p).sub(model(pivot));
    if (pivot.y - offset.length() >= bone.radius) continue;
    if (!checks.has(j)) checks.set(j, []);
    const clearance = Math.max(0, bone.p.y - bone.radius);
    checks.get(j).push({ offset, min: offset.z - 0.6 * clearance });
  }
  return (j, axis, angle) => {
    const tips = checks.get(j);
    if (!tips || !angle) return angle;
    // Rodrigues' formula gives z(t) = c + a cos(t) + b sin(t).
    // Stop at the first downward crossing, even if the end of a large
    // swing would come back above the ground on the other side.
    for (const { offset, min } of tips) {
      const c = axis.z * axis.dot(offset);
      const a = offset.z - c,
        b = axis.x * offset.y - axis.y * offset.x;
      const radius = Math.hypot(a, b);
      if (radius > 0 && c - radius < min) {
        const crossing = Math.atan2(b, a) + Math.acos(MathUtils.clamp((min - c) / radius, -1, 1));
        angle = Math.min(angle, Math.max(0, crossing));
      }
    }
    return angle;
  };
}

// A play-once recording has its own inclusive time axis. Keep local
// quaternions rather than quantizing the clip onto the walk key grid.
export function recordMotion(
  core,
  source,
  frames,
  { mode, joint, seconds, blend = 0.65, smoothing = 0.6, relative = true, jumps = [] },
) {
  if (
    !Array.isArray(frames) ||
    frames.length < 2 ||
    frames.length > maxRecordingSamples ||
    !Array.isArray(jumps) ||
    jumps.length > maxRecordingJumps ||
    ![blend, smoothing, seconds].every(Number.isFinite) ||
    typeof relative !== 'boolean' ||
    !(blend > 0 && blend <= 1) ||
    !(smoothing >= 0 && smoothing <= 1) ||
    !(seconds >= 0.2 && seconds <= maxRecordingSeconds)
  )
    throw new Error('Invalid recording settings.');
  const physics = {
    ...defaults,
    assisted: false,
    muscleOnly: true,
    ...source.physics,
    movement: 1,
    gravity: 9.81,
  };
  delete physics.cycles;
  const take = core.load({ ...source, keys: [], speed: 1, travel: false, physics });
  const base = core.stance(physics.load);
  const channels = trackedChannels(core, take, frames, mode, joint, smoothing);
  if (!channels.size) throw new Error('Too few reliable samples. Adjust the trim or mark a bone.');
  const groups = drivers(base.joints, channels, true, []);
  const joints = [...groups.keys()].sort((a, b) => a - b);
  const limits = supportLimits(base.joints, groups);
  const clearGround = groundClearance(base.joints, groups, limits);
  const refits = joints.filter((j) => limits.has(j));
  const rotations = new Array(4 * frames.length * joints.length).fill(0);
  let cursor = 0;
  const continuous = new Map();
  for (const [j, group] of groups)
    continuous.set(
      j,
      group.map((channel) => continuousSwing(channel, base.joints, relative)),
    );
  const v = new Vector3(),
    item = new Vector3(),
    swing = new Quaternion();
  for (let i = 0; i < frames.length; ++i) {
    for (const j of joints) {
      const tracks = continuous.get(j);
      v.set(0, 0, 0);
      for (const track of tracks) v.add(item.fromArray(track, i * 3));
      const angle = (v.length() * blend) / tracks.length;
      const limit = limits.get(j);
      const amount = limit === undefined ? angle : limit > 0 ? limit * Math.tanh(angle / limit) : 0;
      v.normalize();
      swing.setFromAxisAngle(v, clearGround(j, v, amount));
      swing.toArray(rotations, cursor);
      cursor += 4;
    }
  }
  smoothSwings(rotations, joints.length, seconds, smoothing);
  const parents = base.joints.map(() => new Quaternion());
  cursor = 0;
  for (let i = 0; i < frames.length; ++i) {
    for (let j = 1; j < base.joints.length; ++j) {
      const parent = parents[base.joints[j].parent];
      if (!continuous.has(j)) {
        parents[j].copy(parent);
        continue;
      }
      parents[j].fromArray(rotations, cursor);
      swing.copy(parent).invert().multiply(parents[j]).normalize().toArray(rotations, cursor);
      cursor += 4;
    }
  }
  return {
    take,
    base,
    track: { seconds, joints, rotations, jumps },
    duration: seconds,
    channels: joints,
    refits: refits.map((i) => base.joints[i].name),
  };
}

// Reconstruct the true cumulative orientation at each sample, including
// existing upstream keys. Convert measured world swings to local rotations
// with the inverse parent orientation, exactly matching Take::evaluate.
export function retarget(
  core,
  source,
  frames,
  { mode, joint, blend = 0.7, smoothing = 0.7, relative = true, preserveFeet = true, seconds },
) {
  if (
    !Array.isArray(frames) ||
    frames.length < 2 ||
    frames.length > steps ||
    !(blend > 0 && blend <= 1) ||
    !(smoothing >= 0 && smoothing <= 1) ||
    !Number.isFinite(seconds) ||
    seconds <= 0
  )
    throw new Error('Invalid capture settings.');
  if (source.review?.lock) throw new Error('Unlock protected poses before importing a video.');
  const take = core.load(source);
  const channels = trackedChannels(core, take, frames, mode, joint, smoothing);
  if (!channels.size)
    throw new Error('Too few reliable measurements. Trim the clip or mark a bone manually.');
  const base = core.sample(0);
  const groups = drivers(base.joints, channels, preserveFeet, take.keys);
  const refits = [...groups.keys()].filter((i) => !channels.has(i));
  const retained = take.keys.filter((k) => !groups.has(k.joint));
  const keys = [...retained],
    tracks = new Map([...groups.keys()].map((j) => [j, []]));
  const baseSeconds = base.duration;
  const speed = MathUtils.clamp(baseSeconds / seconds, 0.25, 2);
  for (let i = 0; i < frames.length; ++i) {
    const step = captureStep(i, frames.length),
      phase = step / steps;
    const { joints } = core.sample(phase);
    const parents = [],
      original = [];
    for (const [j, bone] of joints.entries()) {
      const oldAngles = core.angles(j, phase);
      const local = rotation(oldAngles);
      const parent = bone.parent < 0 ? new Quaternion() : parents[bone.parent];
      const prior = bone.parent < 0 ? new Quaternion() : original[bone.parent];
      original.push(prior.clone().multiply(local));
      const group = groups.get(j);
      if (group) {
        const swing = measuredSwing(group, i, joints, relative, blend, refits.includes(j));
        const track = tracks.get(j);
        // Key the original local orientation for an unmeasured sample.
        // Otherwise the interpolated parent could invalidate a child solve.
        const q = swing ? parent.clone().invert().multiply(swing).multiply(original[j]).normalize() : local;
        const d = swing ? degrees(q, track.at(-1) ?? oldAngles) : oldAngles;
        keys.push({ joint: j, step, degrees: d });
        track.push(d);
        local.copy(q);
      }
      parents.push(parent.clone().multiply(local));
    }
  }
  if (keys.length > 256) throw new Error('This take would exceed 256 keys. Reduce the number of samples.');
  const physics = { ...defaults, ...take.physics, movement: 0 };
  delete physics.cycles;
  // Keep the user's drive and load. New takes start with the unassisted
  // muscle solver and the underlying gait's continuous foot placement.
  if (!take.physics) {
    physics.assisted = false;
    physics.muscleOnly = true;
  }
  const result = core.load({ ...take, keys, speed, physics });
  try {
    for (const [j, track] of tracks) checkInterpolation(core, j, track);
  } catch (error) {
    core.load(take);
    throw error;
  }
  return {
    take: result,
    channels: [...groups.keys()],
    refits: refits.map((i) => base.joints[i].name),
    added: keys.length - retained.length,
    replaced: take.keys.length - retained.length,
    duration: baseSeconds / speed,
  };
}
