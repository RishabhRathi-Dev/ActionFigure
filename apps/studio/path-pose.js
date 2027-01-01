import { MathUtils } from 'three';
import { defaults, PoseFitError } from './core.js';
import { reachHand } from './drag.js';
import { jumpMoments } from './jump-phases.js';
import { editJump, trialJumpKeys, withinReach } from './jump-trajectory.js';

// A path is edited on its own clock. In particular, an in-between point
// on a jump is not a new key on the pelvis or on any of the support tracks.
function flightAt(take, step, joints, clock) {
  const { period, times } = clock;
  const elapsed = (a, b) => (period ? (b - a + period) % period : times[b] - times[a]);
  const contains = ({ takeoff: a, landing: b }) => elapsed(a, step) >= 0 && elapsed(a, step) <= elapsed(a, b);
  const jump = jumpMoments(take.keys, joints, !!period).find(contains);
  if (jump) return { jump, elapsed };
  if (
    !clock.jump ||
    clock.jump.landing > clock.last ||
    (take.keys.some((k) => k.flight) && clock.measuredTrial) ||
    !contains(clock.jump)
  )
    return;
  return { jump: clock.jump, elapsed, raw: true };
}

// Pulling the hips on the ground should flex the legs, even on an
// upward drag. Oppose excessive COM travel with a small counter-lean.
function grounded(take, step, solver, labels, pads, balance) {
  const { joints } = solver.start;
  if (!balance.pads.length) throw new Error('Choose a planted frame or drag the arc of an existing jump.');
  if (pads.some((i) => take.keys.some((k) => !k.offset && k.joint >= i - 2 && k.joint <= i)))
    throw new Error('Remove the leg rotation keys before moving the hips along a planted path.');
  const spine = labels.indexOf('Spine'),
    chest = labels.indexOf('Chest'),
    neck = labels.indexOf('Neck');
  const channels = new Set([0, spine, chest, neck].filter((i) => i >= 0));
  const { angles, offsets, keys, seconds, shapeKeys } = solver.prepare(channels, new Set());
  const neutral = keys.filter((k) => !k.joint).concat(take.keys.filter((k) => k.joint));
  const leg = Math.min(
    ...pads.map((i) => {
      const [a, b, c] = joints.slice(i - 3, i).map((j) => j.p);
      return a.distanceTo(b) + b.distanceTo(c);
    }),
  );
  const { gravity = defaults.gravity, friction = defaults.friction } = take.physics ?? {};
  const transfer = (friction * gravity * seconds ** 2) / 6;
  return (delta) => {
    if (delta.length() > 0.42 * leg) return;
    const root = { joint: 0, step, degrees: angles[0], offset: offsets[0].clone().add(delta).toArray() };
    if (!withinReach([root])) return;
    const base = { ...take, plantFeet: true, keys: [...neutral, root] };
    const pose = solver.probe(base);
    const desired = balance.target(delta);
    const center = balance.measure(pose);
    if (!center || !desired) return;
    const error = desired.sub(center).setY(0);
    function valid(proposal, trial) {
      const actual = balance.measure(trial);
      if (!actual || actual.clone().sub(balance.center).setY(0).length() > transfer + 1e-6) return;
      if (pads.some((i) => [i, i + 1].some((j) => trial.joints[j].p.distanceTo(joints[j].p) > 1e-5))) return;
      shapeKeys?.(proposal);
      solver.check(proposal);
      return { take: proposal, pose: trial };
    }
    if (chest > 0 && error.lengthSq() > 1e-10) {
      const arm = joints[chest].p.clone().sub(joints[0].p);
      // Small-angle inverse of displacement = rotation cross lever.
      const turn = arm
        .clone()
        .cross(error)
        .multiplyScalar(1.8 / Math.max(1e-6, arm.lengthSq()))
        .clampLength(0, 0.24);
      const body = [];
      for (const [i, gain] of [
        [spine, 0.55],
        [chest, 0.45],
        [neck, -0.75],
      ]) {
        if (i < 0) continue;
        const degrees = [turn.x, -turn.z, turn.y].map((r, j) =>
          MathUtils.clamp(angles[i][j] + gain * MathUtils.radToDeg(r), -180, 180),
        );
        body.push({ joint: i, step, degrees });
      }
      const counter = { ...take, plantFeet: true, keys: [...keys, root, ...body] };
      try {
        const adjusted = solver.probe(counter);
        const change = balance.measure(adjusted)?.sub(center).setY(0);
        if (change && change.distanceToSquared(error) < error.lengthSq()) {
          const result = valid(counter, adjusted);
          if (result) return result;
        }
      } catch (e) {
        if (!(e instanceof PoseFitError)) throw e;
      }
      // The counter-lean can put a front leg just beyond its reach.
      // Reprobe the neutral torso so clip validation uses the right curve.
      return valid(base, solver.probe(base));
    }
    return valid(base, pose);
  };
}

// The hands are free in flight. Only key their own chains, leaving the
// takeoff, flight and landing tracks byte-for-byte intact.
function airborneArms(take, step, solver, targets) {
  const indices = new Set(targets.flatMap((t) => [t.bend, t.wrist]));
  const { keys, angles, shapeKeys } = solver.prepare(indices, new Set());
  return (delta, lower) => {
    const active = new Map([...indices].map((j) => [j, { joint: j, step, degrees: angles[j] }]));
    const base = lower
      ? lower.keys.filter((k) => !indices.has(k.joint)).concat(keys.filter((k) => indices.has(k.joint)))
      : keys;
    const proposal = { ...take, keys: [...base, ...active.values()] };
    for (const { i, end, bend, wrist } of targets) {
      const current = solver.probe(proposal);
      const reach = reachHand(current, i, solver.angles, end.p.clone().add(delta), wrist);
      active.get(bend).degrees = reach.bend;
      active.get(wrist).degrees = reach.degrees;
    }
    const pose = solver.probe(proposal);
    if (targets.some(({ i, end }) => pose.joints[i].p.clone().sub(end.p).distanceTo(delta) > 0.0005)) return;
    shapeKeys?.(proposal, targets, pose);
    solver.check(proposal, !!lower);
    return { take: proposal, pose };
  };
}

function airborne(take, step, index, solver, targets, pads, flight) {
  const { jump, elapsed, raw } = flight;
  const { joints } = solver.start;
  const { takeoff, apex, landing } = jump;
  const { position, last, capacity } = solver.path;
  const feet = targets.filter((t) => t.end.foot);
  if (index && !feet.length) return airborneArms(take, step, solver, targets);
  if (step === takeoff) throw new Error('Takeoff stays planted. Drag the airborne path to change this jump.');
  const whole = !index || feet.length === pads.length;
  if (!whole && step === landing)
    throw new Error('Drag the airborne foot or move the landing with the hips.');
  if (!whole && feet.length !== targets.length) {
    const legs = airborne(take, step, feet[0].i, solver, feet, pads, flight);
    const arms = airborneArms(
      take,
      step,
      solver,
      targets.filter((t) => !t.end.foot),
    );
    return (delta) => {
      const result = legs(delta);
      return result && arms(delta, result.take);
    };
  }
  // Pulling a single airborne foot on an unkeyed capture must not
  // straighten the measured pelvis curve or disturb the other legs.
  if (!whole && raw) {
    const selected = new Set(feet.map((t) => t.i));
    const { keys: guards, offsets, shapeKeys } = solver.prepare(selected, selected);
    for (const joint of selected)
      for (const step of [takeoff, landing])
        if (!guards.some((k) => k.joint === joint && k.step === step))
          guards.push({ joint, step, degrees: [0, 0, 0], offset: solver.path.offset(joint, step) });
    return (delta) => {
      const lifted = feet.map(({ i: joint }) => ({
        joint,
        step,
        degrees: [0, 0, 0],
        offset: offsets[joint].clone().add(delta).toArray(),
      }));
      const proposal = { ...take, keys: [...guards, ...lifted] };
      if (!withinReach(lifted)) return;
      shapeKeys?.(proposal);
      const pose = solver.probe(proposal);
      solver.check(proposal, true);
      return { take: proposal, pose };
    };
  }
  if (
    raw &&
    take.keys.some((k) => k.step >= takeoff && k.step <= landing && (!k.joint || joints[k.joint].foot))
  )
    throw new Error('This jump already has body or foot edits. Adjust its existing keys.');
  const keys = raw ? [...take.keys, ...trialJumpKeys(joints, jump)] : take.keys;
  if (keys.length > capacity) throw new Error('Remove a few keys before adjusting this jump.');
  const start = position(takeoff),
    peak = position(apex),
    end = position(landing);
  const duration = elapsed(takeoff, landing);
  const fraction = elapsed(takeoff, apex) / duration;
  const u = elapsed(takeoff, step) / duration;
  const w = u < fraction ? u / fraction : (1 - u) / (1 - fraction);
  const rise = w * (2 - w);
  const height = peak.y - (start.y + end.y) / 2,
    range = end.x - start.x;
  const profile = { jump, start, peak, end, last, fraction, height, range };
  const sampled = keys.some((k) => k.flight && k.step === apex);
  const initial = raw ? solver.probe({ ...take, keys }) : solver.start;
  const correction = joints[index].p.clone().sub(initial.joints[index].p);
  // A newly copied trial may have lateral sway at the apex. The jump
  // editor straightens the chord, so invert that change at the picked point.
  const sway = initial.joints[0].p.clone().sub(start.clone().lerp(end, u));
  const root = keys.find((k) => !k.joint && k.step === apex).offset;
  return (delta) => {
    const shift = delta.clone().add(correction);
    let next;
    if (whole) {
      if (!rise && Math.hypot(shift.x, shift.z) < 1e-6)
        throw new Error('The landing stays on the floor. Drag the arc above it to change height.');
      const high = height + (rise ? shift.y / rise : 0);
      if (sampled || shift.x || shift.z) {
        shift.x += sway.x;
        shift.z += sway.z;
      }
      if (high < 0.002 || Math.max(Math.abs(shift.x / u), Math.abs(shift.z / u)) > 4) return;
      next = editJump(keys, joints, profile, high, range + shift.x / u, shift.z / u);
    } else {
      // The tuck is quintic while lateral offsets are linear on each
      // half of the flight. Invert both weights at the picked sample.
      const tuck = w ** 3 * (10 + w * (6 * w - 15));
      next = keys.map((k) => {
        if (k.step !== apex || !feet.some((t) => t.i === k.joint)) return k;
        const [x, y, z] = k.offset;
        return { ...k, offset: [x + shift.x / w, y + shift.y / tuck, z + shift.z / w] };
      });
      if (
        !sampled &&
        next.some((k) => k.step === apex && joints[k.joint].foot && k.offset[1] <= root[1] + 0.001)
      )
        return;
    }
    if (next.length > capacity) throw new Error('Remove a few keys before adjusting this jump.');
    if (!withinReach(next)) return;
    const proposal = { ...take, keys: next };
    const pose = solver.probe(proposal);
    solver.check(proposal, true);
    return { take: proposal, pose };
  };
}

export function beginPathPose(take, step, index, solver, labels, targets, pads) {
  const { joints } = solver.start;
  const flight = flightAt(take, step, joints, solver.path);
  if (!flight && index) {
    // Grouped soles normally lift the body. Never build another launch
    // inside a flight whose contact endpoints were cut off or obscured.
    if (
      pads.length &&
      pads.every((i) => targets.some((t) => t.i === i)) &&
      pads.every((i) => [joints[i].p, joints[i + 1].p].every((p) => p.y - (solver.ground?.(p) ?? 0) > 0.001))
    )
      throw new Error('Choose a grounded frame or a jump with a clear takeoff and landing.');
    return;
  }
  const balance = solver.balance(new Set());
  if (!balance) throw new Error('Auto pose needs a rig with valid body masses.');
  const handles = index ? targets.map((t) => t.i) : [0];
  const fit = flight
    ? airborne(take, step, index, solver, targets, pads, flight)
    : grounded(take, step, solver, labels, pads, balance);
  return (motion) => {
    if (!Number.isFinite(motion.length())) throw new Error('Invalid drag.');
    if (motion.lengthSq() < 1e-12) return { take };
    let lo = 0,
      hi = 1,
      solution;
    for (let n = 0; n < 11; n++) {
      const f = n ? (lo + hi) / 2 : 1;
      let trial;
      try {
        trial = fit(motion.clone().multiplyScalar(f));
      } catch (e) {
        if (!(e instanceof PoseFitError)) throw e;
      }
      if (trial) {
        solution = trial;
        lo = f;
        if (f === 1) break;
      } else hi = f;
    }
    if (
      !solution ||
      solution.pose.joints[index].p.distanceTo(joints[index].p) < Math.min(0.0001, motion.length() / 2)
    )
      throw new Error(
        flight
          ? 'This jump is at its limit. Drag closer to the apex.'
          : 'The planted legs cannot reach that position. Move the hips lower or closer to the feet.',
      );
    const goals = handles.map((i) => ({ i, goal: joints[i].p.clone().add(motion) }));
    const goal = goals.find((t) => t.i === index).goal;
    const inAir = !!flight && step !== flight.jump.landing && step !== flight.jump.takeoff;
    return {
      take: solution.take,
      guide: {
        goal,
        goals,
        start: balance.center,
        supported: !inAir,
        flight: inAir,
        falloff: solver.path.falloff,
        limited: goals.some(({ i, goal }) => solution.pose.joints[i].p.distanceTo(goal) > 0.002),
      },
    };
  };
}
