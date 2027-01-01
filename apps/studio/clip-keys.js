import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';
import { trackedPose } from './tracked-preview.js';
import { compilePlacement } from './clip-placement.js';
import { compileMomentum, momentumWindows } from './clip-momentum.js';
import { pathBlend, pathMomentum } from './path-window.js';
import { pathAnchors } from './path-retime.js';

export const maxClipKeys = 1024;
const inRange = (i, size) => Number.isInteger(i) && i >= 0 && i < size;

// The first foot key owns the drawn centreline. Copy each pair so an
// interactive deformation cannot mutate an earlier Undo state or a file.
function checkedRoute(value, key, count) {
  const { points, stride, end } = value ?? {};
  if (
    key.heading === undefined ||
    !inRange(end, count) ||
    end <= key.step ||
    !Number.isFinite(stride) ||
    stride < 0.7 ||
    stride > 1.3 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > 129
  )
    throw new Error('Invalid footstep path.');
  const path = [];
  for (const pair of points) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      ![0, 1].every((i) => Number.isFinite(pair[i]) && Math.abs(pair[i]) <= 1100)
    )
      throw new Error('Invalid footstep path point.');
    path.push([pair[0], pair[1]]);
  }
  if (!path.some(([x, z]) => x !== path[0][0] || z !== path[0][1]))
    throw new Error('Footstep path has no length.');
  return { points: path, stride, end };
}

// A step is stored relative to the original stance. Only its horizontal
// route can accumulate across footsteps. Vertical and ordinary corrections
// retain their two-metre envelope, and IK still checks each leg's reach.
export function validClipOffset(offset, planned = false) {
  return (
    Array.isArray(offset) &&
    offset.length === 3 &&
    [0, 1, 2].every(
      (i) => Number.isFinite(offset[i]) && Math.abs(offset[i]) <= (planned && i !== 1 ? 100 : 2),
    )
  );
}

export function validateClipKeys(keys, jointCount, count, joints) {
  if (!Array.isArray(keys) || keys.length > maxClipKeys)
    throw new Error('Video motion supports up to ' + maxClipKeys + ' correction keys.');
  if (!inRange(jointCount, 81) || jointCount < 1 || !inRange(count, maxRecordingSamples + 1) || count < 2)
    throw new Error('Invalid video motion dimensions.');
  const seen = new Set();
  const strokes = [];
  const route = keys.some((k) => k?.footstep === true);
  const result = [];
  for (const key of keys) {
    const { joint, step, degrees } = key ?? {};
    if (
      !inRange(joint, jointCount) ||
      !inRange(step, count) ||
      !Array.isArray(degrees) ||
      degrees.length !== 3 ||
      ![0, 1, 2].every((i) => Number.isFinite(degrees[i]) && Math.abs(degrees[i]) <= 180)
    )
      throw new Error('Invalid video motion correction key.');
    const index = step * jointCount + joint;
    if (seen.has(index)) throw new Error('This bone already has a correction key at this sample.');
    seen.add(index);
    const entry = { joint, step, degrees: [...degrees] };
    if (key.falloff !== undefined) {
      if (!['smooth', 'focused', 'broad'].includes(key.falloff))
        throw new Error('Invalid motion path falloff.');
      entry.falloff = key.falloff;
    }
    if (inRange(key.pathCenter, count) && key.pathCenter !== step) entry.pathCenter = key.pathCenter;
    if (key.offset !== undefined) {
      const v = key.offset;
      if (
        !validClipOffset(v, key.footstep === true || (joint === 0 && route)) ||
        (joint !== 0 && ((joints && !joints[joint]?.foot) || degrees.some(Boolean)))
      )
        throw new Error('Invalid motion position key.');
      entry.offset = [...v];
    }
    // A contact correction constrains this foot, leaving the rest of
    // the pose free to transfer weight over the support.
    if (key.contact !== undefined) {
      if (key.contact !== true || !joint || !entry.offset)
        throw new Error('Invalid foot contact correction.');
      entry.contact = true;
    }
    if (key.yaw !== undefined) {
      if (!entry.contact || !Number.isFinite(key.yaw) || Math.abs(key.yaw) > Math.PI)
        throw new Error('Invalid footprint rotation.');
      entry.yaw = key.yaw;
    }
    if (key.footstep !== undefined) {
      if (!entry.contact || key.footstep !== true) throw new Error('Invalid planned footstep.');
      entry.footstep = true;
    }
    // A footprint can turn independently of the body's direction of travel.
    if (key.heading !== undefined) {
      if (!entry.footstep || !Number.isFinite(key.heading) || Math.abs(key.heading) > Math.PI)
        throw new Error('Invalid footstep heading.');
      entry.heading = key.heading;
    }
    if (key.route !== undefined) {
      entry.route = checkedRoute(key.route, entry, count);
      strokes.push(entry);
    }
    // A copied simulation already contains its original jump and tuck.
    // Its apex correction can therefore be zero or even negative.
    if (key.flight !== undefined) {
      if (key.flight !== true || joint !== 0 || !entry.offset) throw new Error('Invalid jump apex.');
      entry.flight = true;
    }
    result.push(entry);
  }
  strokes.sort((a, b) => a.step - b.step);
  if (strokes.some((k, i) => i && k.step < strokes[i - 1].route.end))
    throw new Error('Overlapping footstep paths.');
  for (const { joint, offset } of result)
    if (offset && joint && result.some((k) => !k.offset && k.joint >= joint - 2 && k.joint <= joint))
      throw new Error('Remove leg rotation keys before moving the foot.');
  return result;
}

// Implicit identity keys ease the outermost corrections back to the capture.
// They never wrap across a cut, even if playback is set to repeat.
function channel(keys, time, windows) {
  const points = keys
    .sort((a, b) => a.step - b.step)
    .map(({ step, degrees, offset, falloff, pathCenter }) => ({
      step,
      falloff,
      pathCenter,
      t: time(step),
      placed: !!offset,
      degrees,
      q: new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX')),
    }));
  const path = pathMomentum(points);
  const adjust = compileMomentum(points, windows, path);
  points.unshift({ t: points[0].t - 0.25, q: new Quaternion() });
  points.push({ t: points.at(-1).t + 0.25, q: new Quaternion() });
  return (seconds, rotation, step) => {
    if (seconds <= points[0].t || seconds >= points.at(-1).t) return;
    let lo = 0,
      hi = points.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t > seconds) hi = mid;
      else lo = mid;
    }
    const a = points[lo],
      b = points[hi];
    rotation.copy(a.q).slerp(b.q, pathBlend(a, b, seconds));
    adjust?.(a, b, seconds, rotation, step);
    return a.t === seconds ? a.degrees : null;
  };
}

// Keep authored offsets separate from the full-rate capture. The clip can
// contain over 100,000 poses, so only export materializes a second pose bank.
export function compileClipKeys(sequence, keys, { momentum = false, strength = 1 } = {}) {
  // A saved result belongs to the previous set of edits. It is only
  // restored explicitly by withCorrection, never inherited by a new bake.
  if (sequence.resolved) {
    const { resolved, ...input } = sequence;
    sequence = input;
  }
  const { rig, count, track } = sequence;
  const { joints, prop, duration } = rig;
  const stride = 3 * (joints.length + Number(!!prop));
  if (
    !sequence.sourceMotion ||
    !(track.positions instanceof Float32Array) ||
    track.positions.length !== count * stride ||
    !Number.isFinite(duration) ||
    duration <= 0
  )
    throw new Error('Expected a full video motion.');
  const clean = validateClipKeys(keys, joints.length, count, joints);
  if (!sequence.selfAnimated && clean.some((k) => k.footstep && k.heading === undefined))
    throw new Error('Recorded travel needs a footstep heading.');
  const groups = joints.map(() => []);
  for (const key of clean) groups[key.joint].push(key);
  // A timing edit moves each complete pose, including its corrections.
  // Keep FK, support targets and jump arcs on their original sample clock.
  const clock = sequence.poseTimes ?? sequence.times;
  const time = (step) => clock?.[step] ?? (step * duration) / (count - 1);
  const playback = sequence.poseTimes && sequence.times;
  const windows = momentum
    ? momentumWindows(
        clean.filter((k) => !k.contact),
        time,
        playback ? pathAnchors(sequence) : sequence.pinSteps,
        strength,
        playback,
      )
    : undefined;
  const channels = groups.map((group) => (group.length ? channel(group, time, windows) : null));
  function angles(joint, step) {
    if (!inRange(joint, joints.length) || !inRange(step, count))
      throw new Error('Video correction sample or bone out of range.');
    const q = new Quaternion();
    const exact = channels[joint]?.(time(step), q, step);
    if (exact === undefined) return [0, 0, 0];
    if (exact) return [...exact];
    const { x, y, z } = new Euler().setFromQuaternion(q, 'ZYX');
    return [x, y, z].map(MathUtils.radToDeg);
  }

  const rotations = joints.map(() => new Quaternion());
  const active = new Uint8Array(joints.length);
  const points = joints.map(() => new Vector3());
  const delta = new Vector3();
  function apply(step, pose, output) {
    const base = step * stride;
    const seconds = time(step);
    for (let i = 0; i < joints.length; ++i) {
      const parent = joints[i].parent;
      const p = points[i].fromArray(track.positions, base + 3 * i);
      const q = rotations[i];
      const local = channels[i]?.(seconds, q, step) !== undefined && (q.x !== 0 || q.y !== 0 || q.z !== 0);
      const inherited = parent >= 0 && active[parent];
      active[i] = Number(local || inherited);
      if (!active[i]) continue;
      // The model is X-forward, Y-left, Z-up. Map its rotation axis to
      // Three's (x,z,-y) frame before composing parent * local.
      if (local) q.set(q.x, q.z, -q.y, q.w);
      else q.identity();
      if (inherited) q.premultiply(rotations[parent]);
      if (parent < 0) continue;
      delta.fromArray(track.positions, base + 3 * parent);
      p.sub(delta).applyQuaternion(q).add(points[parent]);
      if (pose) pose.joints[i].p.copy(p);
      else p.toArray(output, base + 3 * i);
    }
    if (prop && active[prop.joint]) {
      const tip = base + stride - 3;
      delta.fromArray(track.positions, tip).applyQuaternion(rotations[prop.joint]).normalize();
      if (pose) pose.prop.axis.copy(delta);
      else delta.toArray(output, tip);
    }
  }
  const rotationsOnly = {
    angles,
    pose(step) {
      const pose = trackedPose(sequence, step);
      if (clean.length) apply(step, pose);
      return pose;
    },
    bake() {
      // Removing every key on a reopened clip must also drop the saved
      // metadata. The original position bank is already the desired result.
      if (!clean.length && !sequence.editorKeys) return sequence;
      const { editorKeys, ...base } = sequence;
      if (!clean.length) return base;
      const positions = track.positions.slice();
      for (let step = 0; step < count; ++step) apply(step, null, positions);
      return { ...base, track: { ...track, positions } };
    },
  };
  return clean.some((k) => k.offset)
    ? compilePlacement(sequence, groups, rotationsOnly, time, windows)
    : rotationsOnly;
}
