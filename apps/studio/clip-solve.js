import { peakShift } from './clip-results.js';
import { compileClipKeys } from './clip-keys.js';
import { applyClipMuscles } from './clip-muscle.js';
import { correctClipPhysics } from './clip-physics.js';
import { defaults, PoseFitError } from './core.js';
import { footprintPads, stabilizePlants } from './auto-plants.js';
import { balanceMotion } from './auto-balance.js';
import { fitAutoFlights } from './auto-flight.js';
import { applySecondaryMotion } from './secondary-motion.js';
import { secondaryWeights } from './secondary-settings.js';
import { resolveSelfCollisions } from './self-collision.js';
import { pathAnchors } from './path-retime.js';
import { timingWindow } from './timing-window.js';

function carryMomentum(source, keys, edited, strength, window) {
  if (!keys.length || !strength) return edited;
  try {
    const curve = compileClipKeys(source, keys, { momentum: true, strength });
    if (window) return window.bake(curve);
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
export function solveEditedClip(core, { source, keys, settings, mute, previewAt }) {
  if (mute !== undefined) {
    const { take } = source;
    if (!Number.isInteger(mute) || !take.muscles?.[mute]) throw new Error('Unknown muscle.');
    const muscles = take.muscles.filter((_, i) => i !== mute);
    source = { ...source, take: { ...take, muscles } };
  }
  const authored = compileClipKeys(source, keys);
  const window = timingWindow(source, previewAt);
  if (!window) authored.validate?.();
  const edited = window ? (keys.length ? window.bake(authored) : window.source) : authored.bake();
  // Contact samples describe a foot trajectory. Keep that path exact in
  // the limb solve, but allow the pelvis and secondary bones to respond
  // even on a densely keyed swing.
  const contacts = keys.filter((key) => key.contact);
  const bodyKeys = contacts.length ? keys.filter((key) => !key.contact) : keys;
  // Both sides of a playback cut must stay at their authored positions
  // through all stages, including muscle pulls and secondary motion.
  const pins = source.poseTimes || (contacts.length && source.times) ? pathAnchors(source) : source.pinSteps;
  const protectedSamples = pins ? [...bodyKeys, ...pins.map((step) => ({ step }))] : bodyKeys;
  const protectedKeys = window ? window.pins(protectedSamples) : protectedSamples;
  const feet = window ? window.pins(contacts) : contacts;
  const auto = settings?.autoPhysics === true;
  const secondary = settings?.secondary;
  const only = settings?.secondaryOnly === true;
  if (only && (auto || !secondary)) throw new Error('Invalid secondary motion mode.');
  const strength = settings?.strength ?? 1;
  const motionSource = contacts.length && !source.poseTimes ? { ...source, pinSteps: pins } : source;
  const motion = auto ? carryMomentum(motionSource, keys, edited, strength, window) : edited;
  if (window) source = window.source;
  const pulls = only
    ? { sequence: edited, affected: 0, maxCorrection: 0 }
    : applyClipMuscles(core, motion, protectedKeys, { ...settings, source, clock: window?.muscles });
  const result = correctClipPhysics(
    core,
    source,
    pulls.sequence,
    feet.length ? [...protectedKeys, ...feet] : protectedKeys,
    only ? { ...settings, strength: 0 } : settings,
  );
  if (auto || secondary) {
    const pin = new Uint8Array(source.count);
    pin[0] = pin[source.count - 1] = 1;
    for (const { step } of protectedKeys) pin[step] = 1;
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
      poseOrigin: window?.poseOrigin,
    };
    if (auto) {
      const footprints = footprintPads(contacts);
      const plants = stabilizePlants(source, result.positions, feet, {
        pin,
        strength,
        clearFloor: true,
        footprints,
        fullKeys: keys,
        first: window?.first,
      });
      result.positions = plants.positions;
      result.stats.plants = plants.stats.plants;
      result.stats.lifted = plants.stats.lifted;
      result.stats.slipBefore = plants.stats.slipBefore;
      result.stats.slipAfter = plants.stats.slipAfter;
      options.stance = plants.stance;
      // Authored jump arcs already specify the world trajectory. Refitting
      // the centre of mass would move the pelvis as the legs tuck. Keep
      // these pins local to the flight fit so follow-through still runs.
      let flightPin = pin;
      if (authored.flightSpans?.length || feet.length) {
        flightPin = pin.slice();
        for (const { step } of feet) flightPin[step] = 1;
        const first = window?.first ?? 0;
        for (const [start, end] of authored.flightSpans ?? [])
          if (end >= first && start < first + source.count)
            flightPin.fill(1, Math.max(0, start - first), end - first + 1);
      }
      result.stats.flights =
        strength && gravity ? fitAutoFlights(source, result.positions, { ...options, pin: flightPin }) : 0;
      const route = authored.route && ((i) => authored.route(i + (window?.first ?? 0)));
      Object.assign(
        result.stats,
        balanceMotion(source, result.positions, {
          ...options,
          contacts,
          footprints,
          route,
          sampleOrigin: window?.first,
        }),
      );
      Object.assign(result.stats, resolveSelfCollisions(source, result.positions, options));
    }
    if (secondary) {
      const softness = secondaryWeights(source, secondary);
      Object.assign(
        result.stats,
        applySecondaryMotion(source, result.positions, {
          ...options,
          softness,
          damping: secondary.damping,
        }),
      );
    }
  }
  result.stats.peak = peakShift(source, edited.track.positions, result.positions);
  result.stats.pulled = pulls.affected;
  result.stats.pullShift = pulls.maxCorrection;
  if (window) result.first = window.first;
  return result;
}
