import { Vector3 } from 'three';
import { clipFloor } from './clip-placement.js';
import { contactHull, createPoseBalance, releasedPads } from './pose-balance.js';
import { recordingInterval } from './recording-limits.js';

// A clip stores world positions without contact flags. Distinguish a quiet
// plant from a foot passing the floor, including a roll about just the toe.
const tolerance = 0.0005; // Match the video flight fitter's near-contact band.

// A stationary leg can be lowered onto the floor for hundreds of samples
// with just two contact keys. Keep the whole hold eligible for support.
// A regular placement between the keys ends the artist's override.
export function heldContact(a, b) {
  return (
    a?.contact &&
    b?.contact &&
    a.offset?.[1] < 0 &&
    (a.yaw ?? 0) === (b.yaw ?? 0) &&
    a.offset.every((v, i) => Math.abs(v - b.offset?.[i]) < 1e-9)
  );
}

function editedContact(keys, joint, step) {
  if (!keys?.length) return false;
  let before, after;
  for (const key of keys) {
    if (key.joint !== joint) continue;
    if (key.step === step) return key.contact;
    if (key.step < step && (!before || before.step < key.step)) before = key;
    if (key.step > step && (!after || after.step > key.step)) after = key;
  }
  return heldContact(before, after);
}

// Contact speed follows the visible physics result. Only an explicit
// contact edit can bring touchdown forward into a captured swing.
export function contactSource({ source, resolved, evaluator, keys = source.editorKeys }) {
  if (keys !== source.editorKeys) source = { ...source, editorKeys: keys };
  if (resolved) return { ...source, resolved };
  if (!evaluator?.pose || source.resolved) return source;
  const placed = keys?.some((k) => k.joint && k.offset && (k.contact || k.offset[0] || k.offset[2]));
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

  function site(index, scale, edited) {
    const k = (step - first) * stride + index * 3;
    const raw = step * stride + index * 3;
    const p = pose.joints[index].p;
    const override = edited && sequence.posed;
    const level = clipFloor(sequence, override ? p : { x: bank[k] });
    const onFloor = (height) => Math.abs(height - level) <= tolerance;
    if (!onFloor(p.y) || clipFloor(sequence, p) !== level) return;
    if (!edited && (!onFloor(original[raw + 1]) || clipFloor(sequence, { x: original[raw] }) !== level))
      return;
    if (!override && !onFloor(bank[k + 1])) return;
    if (!sequence.posed && !(Math.hypot(p.x - bank[k], p.z - bank[k + 2]) <= tolerance)) return;
    const adjacent = edited ? tolerance : 0.002;
    for (const next of [step - 1, step + 1]) {
      if (next < 0 || next >= count || (landing && next > landing.first && next < landing.last)) continue;
      const t = times ? Math.abs(times[next] - times[step]) : dt;
      // Match the plant solver at cuts. A slow replay must not turn
      // motion in the captured poses into an apparent hold.
      const capture = poseTimes ? Math.abs(poseTimes[next] - poseTimes[step]) : t;
      if (!continuous(t) || !continuous(capture)) continue;
      const h = (next - first) * stride + index * 3;
      if (h < 0 || h >= bank.length) continue;
      // Bound both speed and distance on sparse captures. Never connect
      // opposite ends of a loop or borrow the other side of a landing.
      const limit = scale * Math.min(0.025, 0.18 * t, 0.18 * capture) + 0.0002;
      if (!override) {
        if (clipFloor(sequence, { x: bank[h] }) !== level || !(Math.abs(bank[h + 1] - level) <= adjacent))
          continue;
        if (Math.hypot(bank[h] - bank[k], bank[h + 2] - bank[k + 2]) > limit) continue;
      }
      // A foot can settle in a new location, with or without a jump.
      // Verify the edited neighbour before counting an offset hold.
      if (sequence.posed) {
        if (!nearby.has(next)) nearby.set(next, sequence.posed(next));
        const other = nearby.get(next).joints[index].p;
        if (clipFloor(sequence, other) !== level || Math.abs(other.y - level) > adjacent) continue;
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
    const edited = editedContact(sequence.editorKeys, i, step);
    const pad = site(i, scale, edited);
    const toe = rig.joints[i + 1]?.parent === i && site(i + 1, scale, edited);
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
