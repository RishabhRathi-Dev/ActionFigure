import { MathUtils, Vector3 } from 'three';
import { defaults, PoseFitError, steps } from './core.js';
import { reachHand } from './drag.js';
import { createPoseBalance } from './pose-balance.js';
import { beginBodyLift } from './body-lift.js';
import { beginPathPose } from './path-pose.js';
import { pathChannels } from './path-window.js';

const clamp = MathUtils.clamp;
const wrap = (step) => (step + steps) % steps;

// Custom designs carry their driver's role separately from the display name.
export function autoController(joints, roles, i) {
  if (!joints[i]) return false;
  if (joints[i].foot) return true;
  // A user-built branch has no anatomical labels. Offer its last two
  // links as a chain, without commandeering a single accessory or socket.
  if (roles?.[i] === 'Custom')
    return roles[joints[i].parent] === 'Custom' && !joints.some((j) => j.parent === i);
  for (const name of ['hand', 'wrist', 'elbow', 'shoulder']) {
    if ((roles?.[i] ?? joints[i]?.name)?.split(' ').at(-1) !== name) return false;
    i = joints[i].parent;
  }
  return true;
}

// Snapshot every participating channel before the first pointer event.
// Sample the incoming curves for the ease in and out. Closer existing keys
// already bound this edit and must never be replaced by a return key.
function channels(core, take, step, indices, padSpans) {
  const angles = [],
    offsets = [],
    keys = take.keys.filter((k) => k.step !== step || !indices.has(k.joint));
  const span = padSpans.size ? 36 : 30;
  let duration = span;
  for (const k of keys)
    if (k.joint === 0) duration = Math.min(duration, wrap(k.step - step), wrap(step - k.step));
  for (const joint of indices) {
    const translated = joint === 0 || padSpans.has(joint);
    angles[joint] = core.angles(joint, step / steps);
    if (translated) offsets[joint] = new Vector3().fromArray(core.offset(joint, step / steps));
    // Start loading the stance before lifting a foot.
    for (const width of padSpans.get(joint) ?? [-span, span]) {
      const before = width < 0;
      const distance = (k) => wrap(before ? step - k.step : k.step - step);
      if (keys.some((k) => k.joint === joint && distance(k) <= Math.abs(width))) continue;
      const end = wrap(step + width);
      const guard = { joint, step: end, degrees: core.angles(joint, end / steps) };
      if (translated) guard.offset = core.offset(joint, end / steps);
      keys.push(guard);
    }
  }
  if (keys.length + indices.size > 256)
    throw new Error('Auto pose needs more space. Clear some pose keys first.');
  return { angles, offsets, keys, duration };
}

// Return a lifted pad to the walk before it becomes the only support.
// At a contact boundary allow a brief flight instead of a one-frame jump.
// Downward edits in swing must finish before the pad touches the ground.
function padWindow(core, step, foot, descending, feet) {
  return [-1, 1].map((sign) => {
    for (let n = 1; n < 14; ++n) {
      const { joints } = core.sample(wrap(step + n * sign) / steps);
      if (descending) {
        if (joints[foot].p.y < 0.001) return sign * Math.max(1, n - 1);
      } else if (joints[foot].planted && !joints.some((j, i) => !feet.has(i) && j.foot && j.planted))
        return sign * Math.max(6, n - 1);
    }
    return sign * 14;
  });
}

function legLength(joints, pad) {
  const [mount, bend, ankle] = joints.slice(pad - 3, pad);
  return mount.p.distanceTo(bend.p) + bend.p.distanceTo(ankle.p);
}

// Estimate how much the pelvis must descend to stay inside each leg's
// reach sphere. The native pass checks the actual rotated hip positions.
function crouch(joints, feet, delta, shift) {
  let drop = 0;
  for (let i = 0; i < joints.length; ++i) {
    if (!joints[i].foot) continue;
    const d = joints[i - 3].p
      .clone()
      .sub(joints[i - 1].p)
      .add(shift);
    if (feet.has(i)) d.sub(delta);
    const length = legLength(joints, i);
    drop = Math.max(drop, d.y - Math.sqrt(Math.max(0, length ** 2 - d.x ** 2 - d.z ** 2)));
  }
  return drop;
}

// Work in metres in the viewport frame. Only authoring rotations use the
// model axes (forward, left, up). The scratch reactor is isolated from undo,
// the active clip and the saved review reference.
export function beginAutoPose(
  core,
  scratch,
  take,
  step,
  index,
  roles,
  selected,
  { path, falloff, shape } = {},
) {
  const phase = step / steps;
  const start = core.sample(phase);
  const clock = path && {
    period: steps,
    duration: start.duration / take.speed,
    radius: falloff,
    shape,
    capacity: 256,
    position: (i) => core.sample(i / steps).joints[0].p,
    poseAt: (i) => core.sample(i / steps),
    angles: (joint, i) => core.angles(joint, i / steps),
    offset: (joint, i) => core.offset(joint, i / steps),
    trial(proposal) {
      scratch.probe(proposal, phase);
      return { pose: (i) => scratch.sample(i / steps), angles: (j, i) => scratch.angles(j, i / steps) };
    },
  };
  function prepare(indices, feet, liftSeconds, reserveGround) {
    if (clock && !liftSeconds) return pathChannels(take, step, indices, feet, clock);
    if (liftSeconds) {
      // The live core already contains the previous pointer move. Read the
      // original curves for this height's takeoff and landing instead.
      scratch.probe(take, phase);
      const dt = start.duration / (steps * take.speed);
      // Reserve a short loading and recovery interval on a fast loop.
      const ground = reserveGround ? clamp(Math.round(0.12 / dt), 4, steps / 12) : 1;
      const width = clamp(Math.round(liftSeconds / dt), 1, steps / 2 - ground);
      const times = [-1, 1].map((sign) => {
        let distance = width;
        for (const k of take.keys)
          if (k.step !== step && indices.has(k.joint))
            distance = Math.min(distance, wrap(sign * (k.step - step)));
        return sign * distance;
      });
      const pose = channels(scratch, take, step, indices, new Map([...indices].map((i) => [i, times])));
      return {
        ...pose,
        capacity: 256,
        clock: {
          period: steps,
          contacts: times.map((n) => step + n),
          position: (i) => scratch.sample(wrap(i) / steps).joints[0].p,
          seconds: (i) => (i - step) * dt,
          nearest: (t) => step + clamp(Math.round(t / dt), 1 - steps / 2, steps / 2 - 1),
          root: (i) => ({
            joint: 0,
            step: i,
            degrees: scratch.angles(0, i / steps),
            offset: scratch.offset(0, i / steps),
          }),
        },
      };
    }
    const spans = new Map(),
      down = new Map(),
      midpoints = new Map();
    for (const foot of feet) {
      const widths = padWindow(core, step, foot, false, feet);
      spans.set(foot, widths);
      down.set(foot, start.joints[foot].p.y > 0.001 ? padWindow(core, step, foot, true, feet) : widths);
      midpoints.set(
        foot,
        widths.map((span) => wrap(step + Math.round(span / 2))),
      );
    }
    const entry = channels(core, take, step, indices, spans);
    const downKeys = [...feet].some((i) => spans.get(i) !== down.get(i))
      ? channels(core, take, step, indices, down).keys
      : entry.keys;
    return {
      ...entry,
      downKeys,
      seconds: (entry.duration * start.duration) / (steps * take.speed),
      midpoints,
      capacity: 256,
    };
  }
  return beginBodyDrag(
    take,
    step,
    index,
    roles,
    {
      start,
      path: clock,
      balance: (feet) => createPoseBalance(core, start, feet),
      prepare,
      probe: (proposal) => scratch.probe(proposal, phase),
      angles: (i) => scratch.angles(i, phase),
      check: (proposal) => scratch.checkAutoPose(proposal),
    },
    selected,
  );
}

// Only Auto Pose handles become targets. A connected selection can include
// elbows, spine and hips that must remain free to solve the pose.
function dragTargets(joints, roles, index, selected) {
  if (!autoController(joints, roles, index)) throw new Error('Choose a hand, foot or paw.');
  const group = selected?.includes(index) ? selected : [index];
  const ids = [...new Set(group)].filter((i) => autoController(joints, roles, i)).sort((a, b) => a - b);
  const hinges = new Set();
  return ids.map((i) => {
    const end = joints[i];
    const custom = roles[i] === 'Custom';
    const side = custom ? (end.p.z < joints[0].p.z ? -1 : 1) : roles[i].startsWith('Left') ? -1 : 1;
    if (end.foot) return { i, end, side, reach: legLength(joints, i) };
    const wrist = custom ? i : end.parent;
    const bend = joints[wrist].parent;
    const mount = joints[bend].parent;
    if (hinges.has(bend)) throw new Error('These tips share a hinge. Select tips on separate branches.');
    hinges.add(bend);
    const reach = joints[mount].p.distanceTo(joints[bend].p) + joints[bend].p.distanceTo(end.p);
    return { i, end, side, reach, custom, wrist, bend, mount };
  });
}

// Authored walks and sampled performances have different clocks and
// interpolation rules. Both use this body solve in the same world frame.
export function beginBodyDrag(take, step, index, roles, solver, selected) {
  const { start } = solver;
  const { joints } = start;
  const labels = roles ?? joints.map((j) => j.name);
  const pads = joints.flatMap((j, i) => (j.foot ? [i] : []));
  const rotated = (foot) => take.keys.some((k) => !k.offset && k.joint >= foot - 2 && k.joint <= foot);
  if (index === 0 && !solver.path)
    return beginBodyLift(
      take,
      step,
      index,
      solver,
      pads.filter((i) => !rotated(i)),
      [0],
      labels,
    );
  const targets = index === 0 ? [] : dragTargets(joints, labels, index, selected);
  const arms = targets.filter((t) => !t.end.foot);
  const feet = new Set(targets.filter((t) => t.end.foot).map((t) => t.i));
  for (const foot of feet)
    if (rotated(foot))
      throw new Error('This leg has rotation keys. Remove them to steer the foot with Auto pose.');
  if (solver.path) {
    const solve = beginPathPose(take, step, index, solver, labels, targets, pads);
    if (solve) return solve;
  }
  if (feet.size && feet.size === pads.length)
    return beginBodyLift(
      take,
      step,
      index,
      solver,
      pads,
      targets.map((t) => t.i),
      labels,
    );
  const balance = solver.balance(feet);
  if (!balance) throw new Error('Auto pose needs a rig with valid body masses.');
  const spine = labels.indexOf('Spine'),
    chest = labels.indexOf('Chest'),
    neck = labels.indexOf('Neck');
  const tail = labels.indexOf('Tail 1');
  const leg = feet.size
    ? Math.min(...[...feet].map((i) => legLength(joints, i)))
    : legLength(
        joints,
        joints.findIndex((j) => j.foot),
      );
  const reach = Math.min(...targets.map((t) => t.reach));
  const jointsToKey = new Set([0, spine, chest, neck, tail].filter((i) => i >= 0));
  for (const foot of feet) jointsToKey.add(foot);
  // Joint order is parent first. An extra tip attached to a driven hand
  // needs its updated mount, while independent limbs share a single probe.
  const pending = new Set();
  for (const arm of arms) {
    const { custom, bend, wrist, mount } = arm;
    for (let ancestor = mount; ancestor >= 0; ancestor = joints[ancestor].parent) {
      if (!pending.has(ancestor)) continue;
      arm.refreshMount = true;
      pending.clear();
      break;
    }
    pending.add(bend);
    pending.add(wrist);
    if (!custom) jointsToKey.add(mount);
    jointsToKey.add(bend);
    jointsToKey.add(wrist);
  }
  const freeArms = [];
  for (const [i, j] of joints.entries()) {
    if (j.foot || labels[i] === 'Custom' || !autoController(joints, roles, i) || arms.some((t) => t.i === i))
      continue;
    const elbow = joints[j.parent].parent;
    if (
      take.keys.some(
        (k) =>
          k.joint === elbow && (!solver.path || (k.pathCenter !== step && !(k.step === step && k.falloff))),
      )
    )
      continue;
    jointsToKey.add(elbow);
    freeArms.push({ elbow, sign: labels[i].startsWith('Left') ? -1 : 1 });
  }
  const {
    angles,
    offsets,
    keys,
    seconds,
    downKeys = keys,
    midpoints,
    capacity,
    shapeKeys,
    falloff,
    own,
  } = solver.prepare(jointsToKey, feet);
  // A cubic ease covering d metres in T seconds has peak acceleration
  // 6d/T². Use available friction to budget the additional horizontal shift.
  const { friction = defaults.friction, gravity = defaults.gravity } = take.physics ?? {};
  const transferLimit = (friction * gravity * seconds ** 2) / 6;

  function fit(delta, extra) {
    const shift = (balance.target(delta) ?? balance.center.clone())
      .sub(balance.center)
      .setY(0)
      .clampLength(0, transferLimit);
    const target = balance.center.clone().add(shift);
    const load = shift.clone().divideScalar(leg);
    const amount = delta.length() / reach;
    // Blend postural requests, never the hand targets. Opposite hands
    // cancel each other's twist and share one traction and COM budget.
    let pitch = 0,
      roll = 0,
      twist = 0,
      rootTwist = 0,
      swingArm = 0,
      swingLeg = 0;
    for (const { side, end, reach: span } of targets) {
      const { x, y, z } = delta.clone().divideScalar(span);
      const turn = side * (end.foot ? -15 : 36) * x;
      pitch += (end.foot ? 35 * load.x - 6 * x : 25 * x - 9 * y) / targets.length;
      roll += (end.foot ? 33 * load.z + 6 * z - side * 14 * y : 26 * z - 8 * side * y) / targets.length;
      twist += turn / targets.length;
      rootTwist += ((end.foot ? -0.5 : 0.18) * turn) / targets.length;
      if (end.foot) swingLeg += (side * x) / targets.length;
      else swingArm += x / targets.length;
    }
    const active = new Map();
    for (const i of jointsToKey) active.set(i, { joint: i, step, degrees: angles[i] });
    function rotate(i, rx, ry, rz) {
      if (i < 0) return;
      active.get(i).degrees = [rx, ry, rz].map((d, axis) => clamp(angles[i][axis] + d, -180, 180));
    }
    rotate(0, 0.18 * roll, 0.14 * pitch, rootTwist);
    rotate(spine, 0.45 * roll, 0.48 * pitch, 0.4 * twist);
    rotate(chest, 0.37 * roll, 0.38 * pitch, 0.42 * twist);
    rotate(neck, -0.68 * roll, -0.7 * pitch, -0.45 * twist);
    rotate(tail, 0, -0.5 * pitch, -0.6 * twist - 18 * load.z);
    for (const { elbow, sign } of freeArms) {
      const swing = swingArm + sign * swingLeg;
      rotate(elbow, -sign * 18 * amount, 21 * swing + 0.4 * pitch, 0);
    }
    for (const foot of feet) active.get(foot).offset = offsets[foot].clone().add(delta).toArray();
    for (const { custom, mount, side, reach: span } of arms)
      if (!custom) rotate(mount, -side * 28 * (delta.y / span), 0, side * 28 * (delta.x / span));
    const proposal = {
      ...take,
      plantFeet: true,
      keys: [...(delta.y < 0 ? downKeys : keys), ...active.values()],
    };
    // A low sideways step should clear the ground on the way out and
    // back. Keep the requested endpoint and leave existing foot curves alone.
    for (const foot of feet) {
      const mids = midpoints.get(foot);
      if (
        !joints[foot].planted ||
        take.keys.some((k) => k.joint === foot && (!own || (!own(k) && !(k.step === step && k.falloff)))) ||
        proposal.keys.length + mids.length > capacity
      )
        continue;
      const placed = falloff ? offsets[foot].clone().add(delta) : delta;
      const lift = Math.min(0.045 * leg, 0.25 * Math.hypot(placed.x, placed.z));
      if (lift > placed.y && lift > 0.002) {
        for (const midpoint of mids) {
          const offset = placed
            .clone()
            .multiplyScalar(falloff?.weight(midpoint) ?? 0.5)
            .setY(lift)
            .toArray();
          proposal.keys.push({
            joint: foot,
            step: midpoint,
            degrees: [0, 0, 0],
            offset,
            ...(falloff && { pathCenter: step }),
          });
        }
      }
    }
    const root = active.get(0);
    let drop = Math.max(0, Math.min(0, offsets[0].y) + leg * (extra + 0.04 * amount));
    let pose;
    // A planted lower leg follows the floor, not the translation of the
    // trunk. Remeasure after each solve, including the moving prop midpoint.
    for (let pass = 0; pass < 4; ++pass) {
      const needed = crouch(joints, feet, delta, shift);
      drop = Math.max(drop, needed + Math.min(needed, leg * 0.012));
      if (drop > 0.3 * leg) return null;
      root.offset = offsets[0]
        .clone()
        .add(shift)
        .setY(offsets[0].y - drop)
        .toArray();
      for (const { bend, wrist } of arms) {
        active.get(bend).degrees = angles[bend];
        active.get(wrist).degrees = angles[wrist];
      }
      pose = solver.probe(proposal);
      // Solve the limbs against the same torso and original bend planes.
      // Refit the pelvis by the largest shortfall, never their sum.
      let lowering = 0;
      for (const { i, end, bend, wrist, mount, reach: span, refreshMount } of arms) {
        if (refreshMount) pose = solver.probe(proposal);
        const goal = end.p.clone().add(delta);
        const aim = pose.joints[mount].p.clone().sub(goal);
        const missing = aim.y - Math.sqrt(Math.max(0, span ** 2 - aim.x ** 2 - aim.z ** 2));
        lowering = Math.max(lowering, missing);
        const arm = reachHand(pose, i, solver.angles, goal, wrist);
        active.get(bend).degrees = arm.bend;
        active.get(wrist).degrees = arm.degrees;
      }
      if (lowering > 0 && pass < 3) drop = Math.min(0.27 * leg, drop + lowering);
      if (arms.length) pose = solver.probe(proposal);
      const center = balance.measure(pose);
      if (!center) return null;
      const error = target.clone().sub(center).setY(0);
      if (error.length() < 0.0005 && Math.abs(root.offset[1] - offsets[0].y + drop) < 1e-6) break;
      shift.add(error).clampLength(0, 0.42 * leg);
    }
    // Two independent reach clamps would let a held object stretch.
    // Retry the entire translation at a smaller scale if any target misses.
    if (
      targets.length > 1 &&
      targets.some(
        ({ i, end, reach }) =>
          pose.joints[i].p.clone().sub(end.p).distanceTo(delta) > Math.max(0.00025, 0.00045 * reach),
      )
    )
      return null;
    shapeKeys?.(proposal, arms, pose);
    solver.check(proposal);
    return { take: proposal, pose };
  }

  function solve(delta) {
    let low = 0,
      high = 0,
      solution;
    for (const extra of [0, 0.025, 0.08, 0.16]) {
      try {
        solution = fit(delta, extra);
        if (!solution || !extra) return solution;
        high = extra;
        break;
      } catch (error) {
        if (!(error instanceof PoseFitError)) throw error;
        if (error.floor) return null;
        low = extra;
      }
    }
    // Refine the smallest safe lowering to avoid a visible pop at the
    // transition where a stance would otherwise stop being reachable.
    for (let i = 0; solution && i < 4; i++) {
      const mid = (low + high) / 2;
      try {
        const candidate = fit(delta, mid);
        if (!candidate) break;
        solution = candidate;
        high = mid;
      } catch (error) {
        if (!(error instanceof PoseFitError)) throw error;
        low = mid;
      }
    }
    // At exact extension a millimetre of body movement can whip the knee
    // through several degrees. Leave a small reserve on constrained poses.
    if (solution) {
      try {
        return fit(delta, high + 0.006) ?? solution;
      } catch (error) {
        if (!(error instanceof PoseFitError)) throw error;
      }
    }
    return solution;
  }

  return (motion) => {
    if (!Number.isFinite(motion.length())) throw new Error('Invalid drag.');
    const delta = motion.clone().clampLength(0, 0.82 * reach);
    for (const foot of feet) {
      const clearance = Math.min(
        ...[foot, foot + 1].map((i) => {
          const p = joints[i].p;
          return p.y - (solver.ground?.(p) ?? 0);
        }),
      );
      delta.y = Math.max(delta.y, clearance > 0.001 ? -clearance : 0);
    }
    if (delta.lengthSq() < 1e-12) return { take };
    const goals = targets.map(({ i, end }) => ({ i, goal: end.p.clone().add(motion) }));
    // A neighboring frame can need more knee flexion than this frame.
    // Try a lower stance before attenuating the requested displacement.
    let high = 1;
    const scales = [1, 0.8, 0.6, 0.4, 0.2, 0.1];
    if (targets.length > 1) scales.push(0.05, 0.025, 0.0125);
    for (const scale of scales) {
      let solution = solve(delta.clone().multiplyScalar(scale));
      if (!solution) {
        high = scale;
        continue;
      }
      // Keep both hands together at the boundary of the shorter reach.
      let low = scale;
      if (targets.length > 1 && scale < 1)
        for (let n = 0; n < 5; n++) {
          const mid = (high + low) / 2;
          const next = solve(delta.clone().multiplyScalar(mid));
          if (next) {
            solution = next;
            low = mid;
          } else high = mid;
        }
      return {
        take: solution.take,
        guide: {
          goal: goals.find((t) => t.i === index).goal,
          goals,
          start: balance.center,
          falloff,
          supported: balance.pads.length > 0,
          limited: goals.some(
            ({ i, goal }, n) => solution.pose.joints[i].p.distanceTo(goal) > 0.012 * targets[n].reach,
          ),
        },
      };
    }
    throw new Error('This stance is out of reach. Move closer or shorten the stride.');
  };
}
