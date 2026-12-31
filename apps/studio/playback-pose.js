import { Quaternion } from 'three';
import { fitClipSupports } from './clip-support.js';
import { clipFloor } from './clip-placement.js';

// A state may run at 24 fps next to a 60 Hz handoff or a variable-rate
// recording. Render on the actual display clock while keeping the editor
// cursor, physics measurements and stored samples on the original clock.
export function playbackPose(source, poseAt, index, seconds) {
  const a = poseAt(index);
  if (!a || !Number.isFinite(seconds) || !source.times) return a;
  const elapsed = seconds - source.times[index];
  if (!elapsed) return a;
  const next = index + Math.sign(elapsed);
  const dt = source.times[next] - source.times[index];
  const u = elapsed / dt;
  if (!(u > 0 && u < 1) || Math.abs(dt) > 0.1) return a;
  const b = poseAt(next);
  const q = new Quaternion();
  function swing(from, to) {
    const length = from.length();
    if (!length) return from;
    q.setFromUnitVectors(from.normalize(), to.normalize()).slerp(identity, 1 - u);
    return from.applyQuaternion(q).multiplyScalar(length);
  }
  const joints = [],
    released = new Set();
  let planted = false;
  for (const [j, bone] of a.joints.entries()) {
    const parent = bone.parent;
    const other = b.joints[j].p;
    const p =
      parent < 0
        ? bone.p.clone().lerp(other, u)
        : swing(bone.p.clone().sub(a.joints[parent].p), other.clone().sub(b.joints[parent].p)).add(
            joints[parent].p,
          );
    joints.push({ ...bone, p });
    if (bone.foot) {
      if (
        bone.p.distanceToSquared(other) < 1e-10 &&
        a.joints[j + 1].p.distanceToSquared(b.joints[j + 1].p) < 1e-10
      )
        planted = true;
      else released.add(j);
    }
  }
  const pose = { ...a, joints };
  if (a.prop) pose.prop = { ...a.prop, axis: swing(a.prop.axis.clone(), b.prop.axis.clone()) };
  if (planted) fitClipSupports(a, pose, [], (p) => clipFloor(source, p), released);
  return pose;
}
const identity = new Quaternion();
