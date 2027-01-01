import { defaults, PoseFitError } from './core.js';
import { compileClipKeys, maxClipKeys } from './clip-keys.js';
import { clipSupportHull, contactSource, createClipBalance } from './clip-contacts.js';
import { clipFloor } from './clip-placement.js';
import { withCorrection } from './clip-results.js';
import { beginClipAutoPose } from './custom-motion.js';
import { sampledFlightAt } from './auto-flight.js';
import { jumpMoments } from './jump-phases.js';
import { withinReach } from './jump-trajectory.js';
import { solveMassTarget } from './mass-target.js';
import { pathAnchors } from './path-retime.js';
import { pathChannels } from './path-window.js';
import { project } from './pose-balance.js';
import { trackedPose } from './tracked-preview.js';

function guide(start, goal, center, falloff, flight = false) {
  const error = goal.distanceTo(center);
  return {
    mass: true,
    start,
    goal,
    center,
    goals: [],
    error,
    limited: error > 0.002,
    supported: !flight,
    flight,
    falloff,
  };
}

// A jump has its own constrained trajectory. The arc editor translates
// the whole rig, including the prop, while preserving the existing tuck.
// Never split an airborne interval by inserting a separate pelvis key.
function arc(core, clip, balance, jump, options) {
  const { source, step } = clip;
  if (step === jump.takeoff || step === jump.landing)
    throw new Error('The contact pose stays planted. Drag the centre of mass in the air.');
  // The shape of a retimed arc still lives on the authored clock.
  const original = source.poseTimes ? { ...source, times: source.poseTimes } : source;
  const evaluator = {
    ...clip.evaluator,
    pose(i) {
      // The contact marker writes flags on the pose it receives.
      const frame = clip.evaluator.pose(i);
      return { ...frame, joints: frame.joints.map((joint) => ({ ...joint })) };
    },
  };
  const solve = beginClipAutoPose(core, { ...clip, source: original, evaluator }, 0, undefined, {
    ...options,
    path: true,
  });
  return (delta) => {
    const { take } = solve(delta);
    const curve = compileClipKeys(source, take.keys);
    for (const i of source.pinSteps ?? []) {
      const held = clip.authored.pose(i);
      if (curve.pose(i, true).joints.some((j, n) => j.p.distanceTo(held.joints[n].p) > 1e-6))
        throw new Error('This jump would move a protected pose.');
    }
    const center = balance.measure(curve.pose(step, true));
    const goal = balance.center.clone().add(delta);
    return { take, guide: guide(balance.center, goal, center, undefined, true) };
  };
}

// A return guard can split an older interpolated correction outside the
// brush. Materialize only the protected values that would otherwise drift.
function protectReturns(clip, next, feet, center) {
  const { source, keys, authored, step } = clip;
  if (!source.pinSteps?.length || (!feet.size && !keys.some((k) => !k.joint))) return;
  const proposed = compileClipKeys(source, [...next, center]);
  const differs = (a, b) => a.some((x, i) => Math.abs(x - b[i]) > 1e-9);
  const occupied = new Set(next.map((k) => k.step * 80 + k.joint));
  for (const joint of [0, ...feet]) {
    for (const i of source.pinSteps) {
      if (occupied.has(i * 80 + joint)) continue;
      const degrees = authored.angles(joint, i);
      const offset = authored.offset?.(joint, i) ?? [0, 0, 0];
      if (!differs(degrees, proposed.angles(joint, i)) && !differs(offset, proposed.offset(joint, i)))
        continue;
      if (next.length + 1 >= maxClipKeys) throw new Error('Remove a few keys before adjusting this path.');
      next.push({ joint, step: i, degrees, offset, pathCenter: step });
    }
  }
}

function stance(clip, pose, balance, hull, { falloff, shape = 'smooth' }) {
  const { source, keys, step, authored, model } = clip;
  if (!balance.pads.length) throw new Error('Choose a planted pose or the airborne part of a jump.');
  if (balance.pads.some((pad) => keys.some((k) => !k.offset && k.joint >= pad - 2 && k.joint <= pad)))
    throw new Error('Remove the planted leg’s rotation keys before shifting weight.');
  const { joints } = pose;
  const raw = trackedPose(source, step);
  const root = joints[0].p.clone().sub(raw.joints[0].p);
  const feet = new Set();
  const take = { ...source.take, keys };
  const flight = source.track.trialJump;
  const pins = new Set(pathAnchors(source));
  if (flight) pins.add(flight.takeoff).add(flight.landing);
  if (source.landing) pins.add(source.landing.first).add(source.landing.last);
  const clock = {
    times: source.times,
    pinSteps: pins,
    radius: falloff,
    shape,
    poseAt: clip.evaluator.pose,
    floor: (p) => clipFloor(source, p),
    angles: authored.angles,
    offset: (j, i) => authored.offset?.(j, i) ?? [0, 0, 0],
    capacity: maxClipKeys,
  };
  const prepare = () => pathChannels(take, step, new Set([0, ...feet]), feet, clock);
  let channels = prepare();
  // The contact pass pins every new key, including return guards. Keep
  // a previously stabilized pad at its displayed position on those rows.
  function shifted(i) {
    const displayed = clip.evaluator.pose(i),
      baseline = authored.pose(i);
    return balance.pads.filter((pad) => displayed.joints[pad].p.distanceTo(baseline.joints[pad].p) > 1e-6);
  }
  for (const pad of shifted(step)) feet.add(pad);
  // Prefer returning to an already clean sample. Otherwise easing a
  // noisy correction across the whole span could look like a slow slide.
  for (const [name, sign] of [
    ['before', -1],
    ['after', 1],
  ]) {
    const width = channels.falloff[name];
    const moved = shifted(step + sign * width);
    if (!moved.length) continue;
    for (let n = 1; n < width && n <= 3; n++)
      if (!shifted(step + sign * (width - n)).length) {
        clock[name] = width - n;
        break;
      }
    if (!clock[name]) for (const pad of moved) feet.add(pad);
  }
  if (feet.size || clock.before || clock.after) channels = prepare();
  const span = channels.falloff;
  const next = channels.keys.map((key) => {
    if (
      !feet.has(key.joint) ||
      key.pathCenter !== step ||
      (key.step !== span.first && key.step !== span.last)
    )
      return key;
    const p = clip.evaluator.pose(key.step).joints[key.joint].p;
    const base = trackedPose(source, key.step).joints[key.joint].p;
    return { ...key, offset: p.clone().sub(base).toArray() };
  });
  for (const joint of feet) {
    const offset = joints[joint].p.clone().sub(raw.joints[joint].p).toArray();
    next.push({ joint, step, degrees: [0, 0, 0], offset, falloff: shape });
  }
  const centerKey = { joint: 0, step, degrees: channels.angles[0], offset: root.toArray(), falloff: shape };
  protectReturns(clip, next, feet, centerKey);
  const leg = Math.min(
    ...balance.pads.map((pad) => {
      const ankle = joints[joints[pad].parent];
      const bend = joints[ankle.parent];
      return ankle.p.distanceTo(bend.p) + bend.p.distanceTo(joints[bend.parent].p);
    }),
  );
  const settings = model?.solve ? model.settings : (clip.resolved ?? source.resolved);
  const friction = settings?.friction ?? take.physics?.friction ?? defaults.friction;
  const gravity = take.physics?.gravity ?? defaults.gravity;
  const transfer = (friction * gravity * channels.seconds ** 2) / 6;
  const start = balance.center;
  const margin = project(hull, start).distanceTo(start);
  function clearance({ joints, prop }) {
    const tip = prop.axis.clone().multiplyScalar(prop.length).add(joints[prop.joint].p);
    return tip.y - clipFloor(source, tip);
  }
  function clearsProp(frame, i) {
    if (!frame.prop) return true;
    const height = clearance(frame);
    return height >= -1e-6 || height >= clearance(clip.evaluator.pose(i)) - 1e-6;
  }
  function fit(translation, validate) {
    const offset = root.clone().add(translation).toArray();
    const key = { ...centerKey, offset };
    if (!withinReach([key])) return;
    const proposal = { ...take, keys: [...next, key] };
    const curve = compileClipKeys(source, proposal.keys);
    try {
      const frame = curve.pose(step, true);
      if (!clearsProp(frame, step)) return;
      for (const pad of balance.pads)
        for (const j of [pad, pad + 1]) if (frame.joints[j].p.distanceTo(joints[j].p) > 1e-5) return;
      const center = balance.measure(frame);
      if (!center) return;
      if (validate) {
        if (Math.hypot(center.x - start.x, center.z - start.z) > transfer + 0.0005) return;
        for (let i = span.first; i <= span.last; i++)
          if (i !== step && !clearsProp(curve.pose(i, true), i)) return;
      }
      return { take: proposal, center };
    } catch (error) {
      if (!(error instanceof PoseFitError)) throw error;
    }
  }
  return (delta) => {
    const goal = start.clone().add(delta);
    // A moving body can pass beyond its stance. Keep its existing
    // allowance and bound the new shift by traction and leg length.
    const target = delta.clone().setY(0).clampLength(0, transfer).add(start).setY(goal.y);
    const support = project(hull, target);
    target
      .sub(support)
      .clampLength(0, margin + Math.min(0.1 * leg, transfer))
      .add(support);
    const solution = solveMassTarget({
      target,
      limit: 0.42 * leg,
      evaluate: (shift) => fit(shift, false)?.center ?? null,
    });
    // A neighbouring pose may have a straighter leg. Back off the whole
    // gesture together instead of clipping those frames individually.
    let best,
      low = 0,
      high = 1;
    for (let i = 0; solution && i < 10; i++) {
      const fraction = i ? (low + high) / 2 : 1;
      const result = fit(solution.translation.clone().multiplyScalar(fraction), true);
      if (result) {
        best = result;
        low = fraction;
        if (low === 1) break;
      } else high = fraction;
    }
    // Reversing a drag into a fully blocked direction must also release
    // the previous preview. Never commit its keys for this new target.
    if (!best || best.center.distanceTo(start) < Math.min(0.0001, delta.length() / 2))
      return { take, guide: guide(start, goal, start, span) };
    return { take: best.take, guide: guide(start, goal, best.center, span) };
  };
}

// Snapshot both the visible solve and the underlying editable channels
// before the first drag update changes the clip's evaluator.
export function beginMassEdit(core, clip, options = {}) {
  const { source, step, keys = source.editorKeys ?? [] } = clip;
  if (!Number.isInteger(step) || step < 0 || step >= source.count)
    throw new Error('Choose a sample inside the motion.');
  if (source.pinSteps?.includes(step)) throw new Error('This pose is protected.');
  const authored = compileClipKeys(source, keys);
  const evaluator = clip.evaluator ?? withCorrection(source, authored, clip.resolved ?? source.resolved);
  const pose = evaluator.pose(step);
  const snapshot = { ...clip, keys, authored, evaluator };
  const contacts = contactSource(snapshot);
  const balance = createClipBalance(core, contacts, step, pose);
  if (!balance) throw new Error('The rig needs valid body masses.');
  const inside = (j) => j && j.takeoff <= step && step <= j.landing && j.landing < source.count;
  const jump =
    jumpMoments(keys, source.rig.joints, false).find(inside) ??
    source.track.trialJump ??
    sampledFlightAt(source, step);
  const solve = inside(jump)
    ? arc(core, snapshot, balance, jump, options)
    : stance(snapshot, pose, balance, clipSupportHull(contacts, step, pose), options);
  return (delta) => {
    if (!Number.isFinite(delta.lengthSq())) throw new Error('Invalid drag.');
    if (delta.lengthSq() < 1e-12) return { take: { ...source.take, keys } };
    return solve(delta);
  };
}
