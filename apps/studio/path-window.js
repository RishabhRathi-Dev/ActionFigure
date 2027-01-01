import { Vector3 } from 'three';
import { falloffWeight, pathFalloff } from './path-falloff.js';
import { reachHand } from './drag.js';
import { recordingIndex } from './recording.js';

// Sampled motion uses a single tangent-free interval on each side.
// Interpolating a series of ease-in/ease-out corrections would bring
// the hand to a brief stop at every intermediate knot.
export function pathBlend(a, b, t) {
  const u = (t - a.t) / (b.t - a.t);
  if (a.passing || b.passing) return u * u * (3 - 2 * u);
  if (a.falloff && b.falloff) {
    const left = 1 - falloffWeight(u, a.falloff);
    return left + u * (falloffWeight(1 - u, b.falloff) - left);
  }
  if (a.falloff) return 1 - falloffWeight(u, a.falloff);
  if (b.falloff) return falloffWeight(1 - u, b.falloff);
  return u * u * (3 - 2 * u);
}

// Interior IK samples should carry velocity through, while the return
// guards come to rest. Reuse the existing bounded momentum tangents.
export function pathMomentum(points) {
  const windows = new Map();
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    const center = b.pathCenter;
    if (center === undefined) continue;
    // An overlapping drag can replace just one neighbor. Carry the
    // tangent through that join, but still stop at explicit poses.
    const continuous = (k) => k.pathCenter !== undefined || k.step === center;
    if (!continuous(a) || !continuous(c)) continue;
    b.passing = true;
    windows.set(b.step, { left: a.t, right: c.t });
  }
  if (windows.size) return { windows, strength: 1 };
}

// A swing can move all the way to touchdown, but never drag the next
// plant along with it. When editing a planted pad, leave time for it to
// return before it becomes the only available support.
export function poseFalloff(options, feet = [], poseAt, floor = () => 0) {
  const span = pathFalloff(options);
  const moving = new Set(feet);
  if (!moving.size || !poseAt) return span;
  const { step, period } = options;
  const pose = poseAt(step);
  if (!pose) return span;
  const low = ({ joints }, i) =>
    [joints[i].p, joints[i + 1].p].some((p) => p.y - floor(p) <= (moving.has(i) ? 1e-7 : 0.0005));
  const swing = [...moving].filter((i) => !low(pose, i));
  const other = pose.joints.flatMap((j, i) => (j.foot && !moving.has(i) ? [i] : []));
  const supported = (p) => other.some((i) => low(p, i));
  const loaded = swing.length < moving.size && other.length > 0;
  function limit(sign, width) {
    for (let n = 1; n < width; ++n) {
      const i = step + sign * n;
      const p = poseAt(period ? (i + period) % period : i);
      if (!p) break;
      if (swing.some((j) => low(p, j))) return n;
      // Allow a brief release at an isolated support sample. A one-frame
      // return would leave no intermediate sample to bend the knee.
      if (loaded && !supported(p)) return Math.min(width, Math.max(n, 6));
    }
    return width;
  }
  const before = limit(-1, span.before);
  const after = limit(1, span.after);
  return before === span.before && after === span.after ? span : pathFalloff({ ...options, before, after });
}

// Reuse generated support knots. A key edited by hand no longer carries
// its pathCenter and an orphaned knot is an ordinary key as well.
export function pathBounds(keys, step, pinSteps = []) {
  const centers = new Set(keys.filter((k) => k.falloff).map((k) => k.step * 80 + k.joint));
  const own = (k) => k.pathCenter !== undefined && centers.has(k.pathCenter * 80 + k.joint);
  const stops = [
    ...new Set([...pinSteps, ...keys.filter((k) => !own(k) && k.step !== step).map((k) => k.step)]),
  ];
  return { stops, own };
}

// Snapshot all return samples before the first preview replaces the live
// pose bank. Existing keys remain actual stops, including on other bones.
export function pathChannels(take, step, indices, feet, clock) {
  const { times, capacity, shape = 'smooth', pinSteps, poseAt, floor } = clock;
  const { stops, own } = pathBounds(take.keys, step, pinSteps);
  const lock = take.review?.lock;
  if (lock && clock.period) {
    const wrap = (i) => (i + clock.period) % clock.period;
    if (step >= lock.start && step <= lock.end)
      throw new Error('This pose is protected. Unlock it in Review before editing.');
    const boundaries = [wrap(lock.start - 1), wrap(lock.end + 1)];
    if (boundaries.includes(step)) throw new Error('Move one frame farther from the protected poses.');
    stops.push(...boundaries);
  }
  const span = poseFalloff({ ...clock, step, stops }, feet, poseAt, floor);
  clock.falloff = span;
  const keys = take.keys.filter(
    (k) => !indices.has(k.joint) || (k.step !== step && (!own(k) || span.weight(k.step) === 0)),
  );
  const angles = [],
    offsets = [],
    midpoints = new Map();
  const guards = [span.first, span.last].filter((i) => i !== step);
  const mids = span.samples(2).map((p) => p.step);
  const read = (joint, i) => {
    const k = { joint, step: i, degrees: clock.angles(joint, i), pathCenter: step };
    if (!joint || feet.has(joint)) k.offset = clock.offset(joint, i);
    return k;
  };
  const frozen = [];
  // Splitting the previous curve at a new guard reparameterizes its
  // far side. Preserve a few original samples there, leaving every old
  // authored pose intact. Flat spans need no extra keys.
  function retain(joint, at, side) {
    const period = clock.period;
    const wrap = (i) => (period ? (i + period) % period : i);
    const width = side < 0 ? span.before : span.after;
    const prior = take.keys.filter((k) => k.joint === joint);
    if (!prior.length) return;
    let distance = Infinity;
    for (const k of prior) {
      const n = wrap(side * (k.step - at));
      if (n >= 0) distance = Math.min(distance, n);
    }
    if (!distance) {
      // Native PCHIP shares the tangent across the peak. Preserve its
      // approach, or the first sample beyond the peak when the two
      // sparse knots would otherwise crowd a short approach.
      if (period && prior.some((k) => k.step === at && k.falloff)) {
        const i = wrap(at + (width <= 5 ? side : -side));
        if (lock && i >= lock.start && i <= lock.end) return;
        if (!keys.some((k) => k.joint === joint && k.step === i)) frozen.push(read(joint, i));
      }
      return;
    }
    if (!Number.isFinite(distance) || distance < 2) return;
    const a = read(joint, at),
      b = read(joint, wrap(at + side * distance));
    if (
      a.degrees.every((v, i) => Math.abs(v - b.degrees[i]) < 1e-8) &&
      (!a.offset || a.offset.every((v, i) => Math.abs(v - b.offset[i]) < 1e-8))
    )
      return;
    const count = Math.min(distance - 1, period ? 3 : 6);
    for (let n = 1; n <= count; n++) {
      const i = wrap(at + side * Math.round((distance * n) / (count + 1)));
      if (span.weight(i) || (lock && i >= lock.start && i <= lock.end)) continue;
      frozen.push(read(joint, i));
    }
  }
  for (const joint of indices) {
    const current = read(joint, step);
    angles[joint] = current.degrees;
    if (current.offset) offsets[joint] = new Vector3().fromArray(current.offset);
    if (feet.has(joint)) midpoints.set(joint, mids);
    // A distant edit should not stretch the original quarter-second
    // implicit return to the new key. Materialize that return first.
    if (times) {
      const prior = take.keys.filter((k) => k.joint === joint).sort((a, b) => a.step - b.step);
      for (const side of [-1, 1]) {
        const edge = side < 0 ? prior.at(-1) : prior[0];
        if (!edge || (!edge.degrees.some(Boolean) && !edge.offset?.some(Boolean))) continue;
        const t = times[edge.step] - side * 0.25;
        const bound = side < 0 ? span.first : span.last;
        if (side * (t - times[bound]) <= 0) continue;
        const at = recordingIndex({ times, count: times.length }, t);
        if (at === bound || at === edge.step) continue;
        const guard = { joint, step: at, degrees: [0, 0, 0] };
        if (current.offset) guard.offset = [0, 0, 0];
        keys.push(guard);
      }
    }
    for (const at of guards) {
      retain(joint, at, at === span.first ? -1 : 1);
      if (!keys.some((k) => k.step === at && k.joint === joint)) keys.push(read(joint, at));
    }
  }
  const occupied = new Set(keys.map((k) => k.step * 80 + k.joint));
  for (const k of frozen) {
    if (keys.length + indices.size >= capacity) break;
    const id = k.step * 80 + k.joint;
    if (occupied.has(id)) continue;
    occupied.add(id);
    keys.push(k);
  }
  const room = capacity - keys.length - indices.size;
  if (room < 0) throw new Error('Remove a few keys before adjusting this path.');
  // Draft channels already have shape-preserving cubic tangents. A pair
  // of sparse knots on either side closely follows the chosen envelope
  // without a key on every frame. Recorded channels evaluate it directly.
  const slots = Math.min(4, 2 * Math.floor(room / (2 * indices.size)));
  const samples = span.samples(slots).map(({ step, weight }) => ({
    step,
    weight,
    initial: poseAt(step),
    originals: times ? [] : [...indices].map((i) => read(i, step)),
  }));
  const start = poseAt(step);
  function shapeKeys(proposal, arms = [], centerPose) {
    const active = new Map();
    for (const k of proposal.keys) {
      if (k.step !== step || !indices.has(k.joint) || take.keys.includes(k)) continue;
      k.falloff = shape;
      active.set(k.joint, k);
    }
    if (!samples.length) return;
    // A horizontal foot drag already has clearance knots. Preserve those
    // vertical arcs and let the original placement solver validate them.
    const lift = new Set(
      proposal.keys
        .filter((k) => feet.has(k.joint) && k.step !== step && span.weight(k.step) > 0)
        .map((k) => k.joint),
    );
    for (const { weight, originals } of samples) {
      for (const k of originals) {
        const i = k.joint,
          target = active.get(i);
        if (!target || lift.has(i) || occupied.has(k.step * 80 + i) || proposal.keys.length >= capacity)
          continue;
        const degrees = k.degrees.map((v, n) =>
          Math.max(-180, Math.min(180, v + weight * (target.degrees[n] - angles[i][n]))),
        );
        const next = { ...k, degrees };
        if (target.offset)
          next.offset = k.offset.map((v, n) => v + weight * (target.offset[n] - offsets[i].getComponent(n)));
        proposal.keys.push(next);
      }
    }
    if (!arms.length) return;
    // Angular offsets alone drift when the shoulder turns through a walk.
    // Fit both hands to the achieved world-space displacement at each
    // sparse sample, measured from the original gesture snapshot.
    const curve = clock.trial(proposal);
    for (const { step: at, weight, initial } of samples) {
      const pose = curve.pose(at);
      for (const { i, bend, wrist } of arms) {
        const grip = initial.joints[i].p
          .clone()
          .addScaledVector(centerPose.joints[i].p.clone().sub(start.joints[i].p), weight);
        const fit = reachHand(pose, i, (j) => curve.angles(j, at), grip, wrist);
        for (const [joint, degrees] of [
          [bend, fit.bend],
          [wrist, fit.degrees],
        ]) {
          const k = proposal.keys.find((k) => k.joint === joint && k.step === at);
          if (k) k.degrees = degrees;
          else if (proposal.keys.length < capacity)
            proposal.keys.push({ joint, step: at, degrees, pathCenter: step });
        }
      }
    }
  }
  return {
    keys,
    angles,
    offsets,
    midpoints,
    capacity,
    shapeKeys,
    falloff: span,
    own,
    seconds: span.seconds * Math.sqrt(6 / (shape === 'smooth' ? 6 : 8.14)),
  };
}
