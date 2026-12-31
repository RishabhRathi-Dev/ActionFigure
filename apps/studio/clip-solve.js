import { peakShift } from './clip-results.js';
import { compileClipKeys } from './clip-keys.js';
import { applyClipMuscles } from './clip-muscle.js';
import { correctClipPhysics } from './clip-physics.js';

// Rebuild from the source on every pass. In particular, muting one pull
// must not start from the result that already contains its displacement.
export function solveEditedClip(core, { source, keys, settings, mute }) {
  if (mute !== undefined) {
    const { take } = source;
    if (!Number.isInteger(mute) || !take.muscles?.[mute]) throw new Error('Unknown muscle.');
    const muscles = take.muscles.filter((_, i) => i !== mute);
    source = { ...source, take: { ...take, muscles } };
  }
  const authored = compileClipKeys(source, keys);
  authored.validate?.();
  const edited = authored.bake();
  const pulls = applyClipMuscles(core, edited, keys, { ...settings, source });
  const result = correctClipPhysics(core, source, pulls.sequence, keys, settings);
  result.stats.peak = peakShift(source, edited.track.positions, result.positions);
  result.stats.pulled = pulls.affected;
  result.stats.pullShift = pulls.maxCorrection;
  return result;
}
