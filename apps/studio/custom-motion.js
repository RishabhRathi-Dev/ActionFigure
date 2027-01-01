import { Vector3 } from 'three';
import { defaults, steps } from './core.js';
import { beginBodyDrag } from './auto-pose.js';
import { compileClipKeys, maxClipKeys } from './clip-keys.js';
import { clipFloor } from './clip-placement.js';
import { contactSource, createClipBalance, markClipContacts } from './clip-contacts.js';
import { recordingIndex } from './recording.js';
import { trackedPose } from './tracked-preview.js';
import { maxRecordingSamples } from './recording-limits.js';
import { flightSteps } from './motion-path.js';
import { sampledFlightAt } from './auto-flight.js';
import { pathChannels } from './path-window.js';

export function motionRig(core, draft) {
  const take = core.load({ ...draft, keys: [], speed: 1, travel: false, plantFeet: false });
  const rig = core.stance(take.physics?.load);
  const template = take.design && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  return { take, rig, roles };
}

function motionBank(core, draft, seconds, count) {
  const { take, rig, roles } = motionRig(core, draft);
  rig.duration = seconds;
  rig.travel = 0;
  const dt = seconds / (count - 1);
  const times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  const positions = new Float32Array(count * 3 * (rig.joints.length + Number(!!rig.prop)));
  return {
    take,
    rig,
    count,
    times,
    roles,
    tracked: true,
    sourceMotion: true,
    mode: 'body',
    loop: false,
    track: { positions },
  };
}

// Start from the compiled neutral stance, never from a frozen walking step.
export function newMotion(core, draft, seconds = 2) {
  const maxSeconds = Math.floor((maxRecordingSamples - 1) / 60);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > maxSeconds)
    throw new Error('Choose a duration between 1 and ' + maxSeconds + ' seconds.');
  return newMotionFrames(core, draft, seconds * 60 + 1);
}

export function newMotionFrames(core, draft, count) {
  if (!Number.isInteger(count) || count < 13 || count > maxRecordingSamples)
    throw new Error('Choose between 13 and ' + maxRecordingSamples.toLocaleString() + ' frames.');
  const source = motionBank(core, draft, (count - 1) / 60, count);
  const row = source.rig.joints.flatMap((j) => j.p.toArray());
  if (source.rig.prop) row.push(...source.rig.prop.axis.toArray());
  for (let i = 0; i < source.count; ++i) source.track.positions.set(row, i * row.length);
  source.selfAnimated = true;
  return source;
}

// Solved trials already include playback speed, key corrections and muscle
// drive. Preserve their world-space contacts, aligning an in-place view
// with the selected frame so the picked ring stays under the pointer.
export function trialMotion(core, { take, frames, movement }, step, protectedAt) {
  const authored = !frames[0].stats;
  const seconds = frames[0].duration / (authored ? take.speed : 1);
  const source = motionBank(core, take, seconds, frames.length);
  if (authored) source.loop = true;
  // Keep the measured contacts when a trial is copied for another edit
  // first. Retiming uses the current clock. A trimmed arc is ignored.
  if (!authored && movement) source.track.trialJump = flightSteps(frames);
  if (authored || !movement) {
    const keyed = new Set(take.keys.map((k) => k.step));
    const pins = [];
    for (let i = 0; i < frames.length; ++i)
      if (keyed.has(i % steps) || protectedAt?.(i % steps)) pins.push(i);
    if (pins.length) source.pinSteps = pins;
  }
  const { positions } = source.track;
  const anchor = take.travel ? 0 : step;
  let cursor = 0;
  frames.forEach(({ joints, prop, travel }, i) => {
    const dx = ((i - anchor) * travel) / (frames.length - 1);
    for (const { p } of joints) {
      positions[cursor++] = p.x + dx;
      positions[cursor++] = p.y;
      positions[cursor++] = p.z;
    }
    if (prop) {
      prop.axis.toArray(positions, cursor);
      cursor += 3;
    }
  });
  return source;
}

// Corrections use real sample times. An edit at either edge stays on that
// side of the clip, including on variable-rate solves and looped playback.
export function beginClipAutoPose(core, clip, index, selected, { path, falloff, shape } = {}) {
  const { source, keys: initial, evaluator, step, model } = clip;
  const contacts = contactSource(clip);
  const { times, roles } = source;
  const start = markClipContacts(contacts, step, evaluator.pose(step));
  const take = { ...source.take, keys: initial };
  const settings = model?.solve ? model.settings : source.resolved;
  // Auto Pose and the contact pass must use the same traction budget.
  if (settings) take.physics = { ...take.physics, friction: settings.friction, gravity: defaults.gravity };
  const nearby = (seconds) => recordingIndex(source, times[step] + seconds);
  const first = nearby(-0.32),
    last = nearby(0.32);
  let candidate;
  const pathClock = path && {
    times,
    radius: falloff,
    shape,
    pinSteps: source.pinSteps,
    jump: source.track.trialJump ?? sampledFlightAt(source, step),
    measuredTrial: !!source.track.trialJump,
    poseAt: evaluator.pose,
    floor: (p) => clipFloor(source, p),
    angles: evaluator.angles,
    offset: (joint, i) => evaluator.offset?.(joint, i) ?? [0, 0, 0],
    last: source.count - 1,
    capacity: maxClipKeys,
    position: (i) => evaluator.pose(i).joints[0].p,
    trial: (proposal) => compileClipKeys(source, proposal.keys),
  };
  function prepare(indices, feet, liftSeconds, reserveGround) {
    if (pathClock && !liftSeconds) {
      const result = pathChannels(take, step, indices, feet, pathClock);
      // Start at the displayed controllers even when a correction pass
      // has already displaced them from the original recording.
      const raw = trackedPose(source, step);
      for (const joint of result.offsets.keys()) {
        if (!result.offsets[joint]) continue;
        const displayed = start.joints[joint].p.clone().sub(raw.joints[joint].p);
        if (displayed.distanceTo(result.offsets[joint]) > 1e-6) result.offsets[joint] = displayed;
      }
      return result;
    }
    const keys = initial.filter((k) => k.step !== step || !indices.has(k.joint));
    const angles = [],
      offsets = [],
      midpoints = new Map();
    let seconds = 0.32;
    // Use the same surrounding samples for the entire stance, even with
    // irregular recording times or an existing nearby position key.
    const bounds = new Map();
    if (liftSeconds)
      for (const sign of [-1, 1]) {
        const limit = sign < 0 ? 0 : source.count - 1;
        const available = Math.abs(times[limit] - times[step]);
        const ground = reserveGround ? Math.min(0.12, available / 6) : 0;
        let at = nearby(sign * Math.min(liftSeconds, available - ground));
        if (at === step && step !== limit) at += sign;
        for (const k of keys)
          if (indices.has(k.joint) && sign * (k.step - step) > 0 && sign * (at - k.step) > 0) at = k.step;
        bounds.set(sign, at);
      }
    for (const joint of indices) {
      const pad = feet.has(joint);
      const translated = joint === 0 || pad;
      const offset = (i) => evaluator.offset?.(joint, i) ?? [0, 0, 0];
      angles[joint] = evaluator.angles(joint, step);
      if (translated) offsets[joint] = new Vector3().fromArray(offset(step));
      if (pad || liftSeconds) {
        // The drag starts at the displayed sole. A pelvis turn may have
        // moved it since capture, but placement keys use the raw world path.
        const raw = trackedPose(source, step).joints[joint].p;
        const displayed = start.joints[joint].p.clone().sub(raw);
        if (displayed.distanceTo(offsets[joint]) > 1e-6) offsets[joint] = displayed;
        midpoints.set(joint, []);
      }
      // Adding a new outermost point replaces the old implicit fade.
      // Preserve that edge explicitly so two distant fixes do not blend
      // across an otherwise untouched part of the recording.
      const prior = initial.filter((k) => k.joint === joint).sort((a, b) => a.step - b.step);
      if (!source.selfAnimated && prior.length) {
        const sign = step < prior[0].step ? -1 : step > prior.at(-1).step ? 1 : 0;
        const edge = sign < 0 ? prior[0] : prior.at(-1);
        if (sign && (edge.degrees.some(Boolean) || edge.offset?.some(Boolean))) {
          const time = times[edge.step] + sign * 0.25;
          const at = recordingIndex(source, time);
          if (
            sign * (times[step] - time) > Math.max(0.32, liftSeconds ?? 0) &&
            at !== edge.step &&
            at !== step
          ) {
            const guard = { joint, step: at, degrees: [0, 0, 0] };
            if (translated) guard.offset = [0, 0, 0];
            keys.push(guard);
          }
        }
      }
      // On a blank timeline successive poses are the artist's keyframes.
      // Recorded clips return to the original performance on either side.
      for (const sign of [-1, 1]) {
        const at = bounds.get(sign) ?? nearby(sign * (pad ? 0.16 : 0.32));
        if (step === at) continue;
        if (pad && !liftSeconds && Math.abs(at - step) > 1) {
          const mid = recordingIndex(source, (times[step] + times[at]) / 2);
          midpoints.get(joint).push(Math.max(Math.min(step, at) + 1, Math.min(Math.max(step, at) - 1, mid)));
        }
        if (source.selfAnimated && !pad && !liftSeconds) continue;
        if (keys.some((k) => k.joint === joint && sign * (k.step - step) > 0 && sign * (at - k.step) >= 0))
          continue;
        const guard = { joint, step: at, degrees: evaluator.angles(joint, at) };
        if (translated) guard.offset = offset(at);
        keys.push(guard);
      }
    }
    if (indices.size + keys.length > maxClipKeys)
      throw new Error('Remove a few keys before adding this pose.');
    for (const key of keys)
      if (key.joint === 0) seconds = Math.min(seconds, Math.abs(times[key.step] - times[step]));
    const clock = liftSeconds && {
      last: source.count - 1,
      contacts: [...bounds.values()],
      position: (i) => evaluator.pose(i).joints[0].p,
      seconds: (i) => times[i] - times[step],
      nearest: nearby,
      root: (i) => ({
        joint: 0,
        step: i,
        degrees: evaluator.angles(0, i),
        offset: evaluator.offset?.(0, i) ?? [0, 0, 0],
      }),
    };
    return { angles, offsets, keys, midpoints, seconds, capacity: maxClipKeys, clock };
  }
  return beginBodyDrag(
    take,
    step,
    index,
    roles,
    {
      start,
      path: pathClock,
      prepare,
      preserveUpper: !source.selfAnimated,
      ground: (p) => clipFloor(source, p),
      balance: (feet) => createClipBalance(core, contacts, step, start, feet),
      probe(proposal) {
        candidate = compileClipKeys(source, proposal.keys);
        return candidate.pose(step, true);
      },
      angles: (j) => candidate.angles(j, step),
      check(proposal, lift) {
        if (pathClock?.falloff) {
          candidate = compileClipKeys(source, proposal.keys);
          if (lift) return candidate.validate?.();
          const { first, last } = pathClock.falloff;
          for (let i = first; i <= last; ++i) candidate.pose(i, true);
          return;
        }
        if (lift) return candidate.validate?.();
        // The last probe has the final arm and torso. Include all samples
        // between the two guard poses, including the source's terminal row.
        for (let i = first; i <= last; ++i) if (i !== step) candidate.pose(i, true);
      },
    },
    selected,
  );
}
