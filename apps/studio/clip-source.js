import { recordingPose } from './recording.js';
import { trackedPose } from './tracked-preview.js';
import { checkRecording } from './glb.js';

// Video motion is already packed for editing. Raw targets and the separate
// in-place simulation use rotations and solver rows respectively. Convert
// those once, keeping the solver's actual clock (including sparse jumps).
export function editableRecording(sequence) {
  checkRecording(sequence);
  if (sequence.sourceMotion) return sequence;
  const { take, rig, roles, count, times, tracked } = sequence;
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const positions = new Float32Array(stride * count);
  const clock = new Float64Array(count);
  const dt = rig.duration / (count - 1);
  for (let i = 0; i < count; ++i) {
    const pose = tracked ? trackedPose(sequence, i) : recordingPose(sequence, i);
    let offset = i * stride;
    for (const joint of pose.joints) {
      joint.p.toArray(positions, offset);
      offset += 3;
    }
    if (pose.prop) pose.prop.axis.toArray(positions, offset);
    clock[i] = tracked ? (i === count - 1 ? rig.duration : i * dt) : times[i];
  }
  return {
    take,
    rig: { ...rig, travel: 0 },
    roles,
    count,
    times: clock,
    variableTime: !tracked,
    track: { positions },
    sourceMotion: true,
    tracked: true,
  };
}

// Extend the landing plane under paws that reach beyond the root route.
export function stageLanding(view, { rig, landing, track, resolved }) {
  if (!landing?.height) return view.landing(null);
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const positions = resolved?.positions ?? track.positions;
  let reach = 0;
  for (let k = 0; k < positions.length; k += stride)
    for (let j = k; j < k + 3 * rig.joints.length; j += 3)
      if (positions[j + 1] <= landing.height + 0.05)
        reach = Math.max(reach, landing.direction * (positions[j] - landing.edge));
  view.landing(landing, reach);
}

// Fit a bounded set of samples even on a day-long recording. Include the
// current pose, edited extrema and short raised landings at full height.
export function clipBounds(source, poseAt, step, keys, follow) {
  const indices = new Set([step, source.count - 1]);
  const { landing } = source;
  if (landing) {
    indices
      .add(landing.first)
      .add(landing.last)
      .add(Math.round((landing.first + landing.last) / 2));
  }
  for (let i = 0; i < source.count; i += Math.ceil(source.count / 240)) indices.add(i);
  for (const k of keys) indices.add(k.step);
  return Array.from(indices, (i) => {
    const pose = poseAt(i);
    if (follow) {
      const dx = pose.joints[0].p.x;
      for (const j of pose.joints) j.p.x -= dx;
    }
    return pose;
  });
}
