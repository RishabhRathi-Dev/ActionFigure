import { Vector3 } from 'three';
import { clipFloor } from './clip-placement.js';
import { contactHull, createPoseBalance, releasedPads } from './pose-balance.js';
import { recordingInterval } from './recording-limits.js';

// A clip stores world positions without contact flags. Distinguish a quiet
// plant from a foot passing the floor, including a roll about just the toe.
const tolerance = 0.0005; // Match the video flight fitter's near-contact band.

// Contact speed follows the visible physics result. Original height
// still decides whether a foot could have been on the floor here.
export function contactSource({ source, resolved, evaluator, keys = source.editorKeys }) {
  if (resolved) return { ...source, resolved };
  if (!evaluator?.pose || source.resolved) return source;
  const placed = keys?.some((k) => k.joint && k.offset && (k.offset[0] || k.offset[2]));
  return placed || evaluator.flightSpans?.length ? { ...source, posed: evaluator.pose } : source;
}

function clipContacts(sequence, step, pose, released) {
  const { rig, count, times, poseTimes, landing, track } = sequence;
  const original = track?.positions;
  const bank = sequence.resolved?.positions ?? original;
  const first = sequence.resolved?.first ?? 0;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const rows = bank?.length / stride;
  const result = { pads: [], sites: [], loaded: [] };
  if (
    !Number.isInteger(step) ||
    step < 0 ||
    step >= count ||
    pose.joints.length !== rig.joints.length ||
    (sequence.resolved?.first === undefined ? rows !== count : step < first || step >= first + rows) ||
    original?.length !== count * stride ||
    (landing && step > landing.first && step < landing.last)
  )
    return result;
  const dt = rig.duration / (count - 1);
  const continuous = recordingInterval(sequence);
  const nearby = new Map();

  function site(index, scale) {
    const k = (step - first) * stride + index * 3;
    const raw = step * stride + index * 3;
    const x = bank[k],
      y = bank[k + 1],
      z = bank[k + 2];
    const level = clipFloor(sequence, { x });
    const p = pose.joints[index].p;
    // A correction may lift or slide a previously planted site. A low
    // swing edited onto the floor cannot establish a new hold by itself.
    if (
      !(
        Math.abs(original[raw + 1] - level) <= tolerance &&
        clipFloor(sequence, { x: original[raw] }) === level &&
        Math.abs(y - level) <= tolerance &&
        Math.abs(p.y - level) <= tolerance &&
        clipFloor(sequence, p) === level &&
        (sequence.posed || Math.hypot(p.x - x, p.z - z) <= tolerance)
      )
    )
      return;
    for (const next of [step - 1, step + 1]) {
      if (next < 0 || next >= count || (landing && next > landing.first && next < landing.last)) continue;
      const t = times ? Math.abs(times[next] - times[step]) : dt;
      // Match the plant solver at cuts. A slow replay must not turn
      // motion in the captured poses into an apparent hold.
      const capture = poseTimes ? Math.abs(poseTimes[next] - poseTimes[step]) : t;
      if (!continuous(t) || !continuous(capture)) continue;
      const h = (next - first) * stride + index * 3;
      if (h < 0 || h >= bank.length) continue;
      if (clipFloor(sequence, { x: bank[h] }) !== level || !(Math.abs(bank[h + 1] - level) <= 0.002))
        continue;
      // Bound both speed and distance on sparse captures. Never connect
      // opposite ends of a loop or borrow the other side of a landing.
      const limit = scale * Math.min(0.025, 0.18 * t, 0.18 * capture) + 0.0002;
      if (Math.hypot(bank[h] - x, bank[h + 2] - z) > limit) continue;
      // A foot can settle in a new location, with or without a jump.
      // Verify the edited neighbour before counting an offset hold.
      if (sequence.posed) {
        if (!nearby.has(next)) nearby.set(next, sequence.posed(next));
        const other = nearby.get(next).joints[index].p;
        if (clipFloor(sequence, other) !== level || Math.abs(other.y - level) > 0.002) continue;
        if (Math.hypot(other.x - p.x, other.z - p.z) > limit) continue;
      }
      return new Vector3(p.x, level, p.z);
    }
  }

  for (const [i, joint] of rig.joints.entries()) {
    if (!joint.foot) continue;
    const ankle = rig.joints[joint.parent],
      bend = rig.joints[ankle?.parent],
      mount = rig.joints[bend?.parent];
    const scale = mount
      ? Math.max(0.25, (ankle.p.distanceTo(bend.p) + bend.p.distanceTo(mount.p)) / 0.927)
      : 1;
    const pad = site(i, scale);
    const toe = rig.joints[i + 1]?.parent === i && site(i + 1, scale);
    if (!pad && !toe) continue;
    if (released?.has(i)) {
      result.loaded.push(i);
      continue;
    }
    result.pads.push(i);
    if (pad) result.sites.push(pad);
    if (toe) result.sites.push(toe);
  }
  return result;
}

export function markClipContacts(sequence, step, pose) {
  const { pads } = clipContacts(sequence, step, pose);
  const { rig } = sequence;
  // trackedPose normally detaches the hierarchy. Also accept a shallow
  // preview copy without ever writing back into the shared rig.
  if (pose === rig) pose = { ...pose };
  if (pose.joints === rig.joints) pose.joints = [...pose.joints];
  pose.joints.forEach((joint, i) => {
    const planted = pads.includes(i);
    if (joint === rig.joints[i]) pose.joints[i] = { ...joint, planted };
    else joint.planted = planted;
  });
  return pose;
}

export function createClipBalance(core, sequence, step, pose, released = -1) {
  const moving = releasedPads(released);
  return createPoseBalance(core, pose, moving, clipContacts(sequence, step, pose, moving));
}

export function clipSupportHull(sequence, step, pose, released = -1) {
  return contactHull(clipContacts(sequence, step, pose, releasedPads(released)).sites);
}
