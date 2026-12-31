import { peakShift } from './clip-results.js';
import { compileClipKeys } from './clip-keys.js';
import { applyClipMuscles } from './clip-muscle.js';
import { correctClipPhysics } from './clip-physics.js';
import { defaults, PoseFitError } from './core.js';
import { stabilizePlants } from './auto-plants.js';
import { balanceMotion } from './auto-balance.js';
import { fitAutoFlights } from './auto-flight.js';

function carryMomentum(source, keys, edited, strength) {
  if (!keys.length || !strength) return edited;
  try {
    const curve = compileClipKeys(source, keys, { momentum: true, strength });
    curve.validate?.();
    return curve.bake();
  } catch (error) {
    // A passing tangent can exceed the reach of an almost straight leg.
    // Keep the already validated authored interpolation in that case.
    if (!(error instanceof PoseFitError)) throw error;
    return edited;
  }
}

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
  const protectedKeys = source.pinSteps ? [...keys, ...source.pinSteps.map((step) => ({ step }))] : keys;
  const auto = settings?.autoPhysics === true;
  const strength = settings?.strength ?? 1;
  const motion = auto ? carryMomentum(source, keys, edited, strength) : edited;
  const pulls = applyClipMuscles(core, motion, protectedKeys, { ...settings, source });
  const result = correctClipPhysics(core, source, pulls.sequence, protectedKeys, settings);
  if (auto) {
    const pin = new Uint8Array(source.count);
    pin[0] = pin[source.count - 1] = 1;
    for (const { step } of protectedKeys) pin[step] = 1;
    const plants = stabilizePlants(source, result.positions, [], { pin, strength, clearFloor: true });
    result.positions = plants.positions;
    result.stats.plants = plants.stats.plants;
    result.stats.lifted = plants.stats.lifted;
    result.stats.slipBefore = plants.stats.slipBefore;
    result.stats.slipAfter = plants.stats.slipAfter;
    const times =
      source.times ??
      Float64Array.from({ length: source.count }, (_, i) => (i * source.rig.duration) / (source.count - 1));
    const { gravity, friction } = { ...defaults, ...source.take.physics };
    const options = {
      pin,
      times,
      strength,
      gravity,
      friction: settings.friction ?? friction,
      masses: core.mocapMasses(),
      stance: plants.stance,
    };
    result.stats.flights = strength && gravity ? fitAutoFlights(source, result.positions, options) : 0;
    Object.assign(result.stats, balanceMotion(source, result.positions, options));
  }
  result.stats.peak = peakShift(source, edited.track.positions, result.positions);
  result.stats.pulled = pulls.affected;
  result.stats.pullShift = pulls.maxCorrection;
  return result;
}
