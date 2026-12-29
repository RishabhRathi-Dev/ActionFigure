import { rigs } from './core.js';
import { maxRecordingSamples, maxRecordingSeconds } from './recording-limits.js';
import { rawPose } from './recording.js';

// A document opened from disk always goes through full solver validation,
// even if it contains an extra field named preview.
export function isTrackedPreview(candidate) {
  return candidate?.preview === true && candidate.format === undefined;
}

// Keep filenames portable across desktop browsers, including Windows device
// names. Bound the input before normalizing or applying regular expressions.
export function recordingStem(species, name, tracked = false) {
  const text = typeof name === 'string' ? name.slice(0, 96).normalize('NFKC') : '';
  const cleaned = Array.from(text.replace(/[^\p{L}\p{N}\p{M}_-]+/gu, ' '))
    .slice(0, 48)
    .join('')
    .replace(/^[ _-]+|[ _-]+$/g, '');
  const stem =
    /[\p{L}\p{N}]/u.test(cleaned) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(cleaned)
      ? cleaned
      : rigs[species][0] + '-Capture';
  return stem + (tracked ? '-Raw' : '');
}

// Only the tracked rotations are used. A missing or overlapping jump mark
// must not prevent preview, and a stance's nominal foot contacts would be
// misleading before support planning. Rebuild the stance from the validated
// take instead of accepting an arbitrary hierarchy or prop from a document.
export function trackedPreview(core, { take: source, track }) {
  const take = core.load(source);
  const { seconds, joints, rotations } = track ?? {};
  const fail = () => {
    throw new Error('Invalid tracked pose data. Track the selected section again.');
  };
  if (
    take.physics?.movement !== 1 ||
    take.speed !== 1 ||
    take.travel ||
    take.keys.length ||
    !Number.isFinite(seconds) ||
    seconds < 0.2 ||
    seconds > maxRecordingSeconds ||
    !Array.isArray(joints) ||
    !joints.length ||
    joints.length > 16 ||
    !Array.isArray(rotations)
  )
    fail();
  const count = rotations.length / (4 * joints.length);
  if (!Number.isInteger(count) || count < 2 || count > maxRecordingSamples) fail();
  const rig = core.stance(take.physics.load);
  if (new Set(joints).size !== joints.length) fail();
  for (const j of joints) if (!Number.isInteger(j) || j < 1 || j >= rig.joints.length) fail();
  for (let i = 0; i < rotations.length; i += 4) {
    let squared = 0;
    for (let k = i; k < i + 4; ++k) {
      if (!Number.isFinite(rotations[k])) fail();
      squared += rotations[k] * rotations[k];
    }
    if (Math.abs(squared - 1) >= 1e-6) fail();
  }
  rig.duration = seconds;
  for (const joint of rig.joints) joint.planted = false;
  const template = take.design && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  const times = new Float64Array(count);
  for (let i = 1; i < count - 1; ++i) times[i] = (i * seconds) / (count - 1);
  times[count - 1] = seconds;
  return { take, rig, count, times, roles, tracked: true, track: { joints, rotations, seconds } };
}

// Derive one frame at a time, even for day-long recordings.
export function trackedPose({ rig, track, count }, index) {
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error('Tracked frame out of range.');
  if (track.positions) {
    let cursor = index * (rig.joints.length + Number(!!rig.prop)) * 3;
    const point = (v) => {
      const p = v.clone().fromArray(track.positions, cursor);
      cursor += 3;
      return p;
    };
    const joints = rig.joints.map((j) => ({ ...j, p: point(j.p) }));
    const prop = rig.prop && { ...rig.prop, axis: point(rig.prop.axis).normalize() };
    return { ...rig, joints, prop };
  }
  return rawPose({ base: rig, track }, index);
}
