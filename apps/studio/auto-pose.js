import { MathUtils, Vector3 } from 'three';
import { defaults, PoseFitError, steps } from './core.js';
import { reachHand } from './drag.js';
import { createPoseBalance } from './pose-balance.js';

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
function channels(core, take, step, indices, foot, padSpans) {
  const angles = [],
    offsets = [],
    keys = take.keys.filter((k) => k.step !== step || !indices.has(k.joint));
  const span = foot < 0 ? 30 : 36;
  let duration = span;
  for (const k of keys)
    if (k.joint === 0) duration = Math.min(duration, wrap(k.step - step), wrap(step - k.step));
  for (const joint of indices) {
    const translated = joint === 0 || joint === foot;
    angles[joint] = core.angles(joint, step / steps);
    if (translated) offsets[joint] = new Vector3().fromArray(core.offset(joint, step / steps));
    // Start loading the stance before lifting a foot.
    for (const width of joint === foot ? padSpans : [-span, span]) {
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
function padWindow(core, step, foot, descending) {
  return [-1, 1].map((sign) => {
    for (let n = 1; n < 14; ++n) {
      const { joints } = core.sample(wrap(step + n * sign) / steps);
      if (descending) {
        if (joints[foot].p.y < 0.001) return sign * Math.max(1, n - 1);
      } else if (joints[foot].planted && !joints.some((j, i) => i !== foot && j.foot && j.planted))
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
function crouch(joints, foot, delta, shift) {
  let drop = 0;
  for (let i = 0; i < joints.length; ++i) {
    if (!joints[i].foot) continue;
    const d = joints[i - 3].p
      .clone()
      .sub(joints[i - 1].p)
      .add(shift);
    if (i === foot) d.sub(delta);
    const length = legLength(joints, i);
    drop = Math.max(drop, d.y - Math.sqrt(Math.max(0, length ** 2 - d.x ** 2 - d.z ** 2)));
  }
  return drop;
}

// Work in metres in the viewport frame. Only authoring rotations use the
// model axes (forward, left, up). The scratch reactor is isolated from undo,
// the active clip and the saved review reference.
export function beginAutoPose(core, scratch, take, step, index, roles) {
  const phase = step / steps;
  const start = core.sample(phase);
  function prepare(indices, foot) {
    const padSpans = foot >= 0 ? padWindow(core, step, foot, false) : [];
    const entry = channels(core, take, step, indices, foot, padSpans);
    const downKeys =
      foot >= 0 && start.joints[foot].p.y > 0.001
        ? channels(core, take, step, indices, foot, padWindow(core, step, foot, true)).keys
        : entry.keys;
    return {
      ...entry,
      downKeys,
      seconds: (entry.duration * start.duration) / (steps * take.speed),
      midpoints: padSpans.map((span) => wrap(step + Math.round(span / 2))),
      capacity: 256,
    };
  }
  return beginBodyDrag(take, step, index, roles, {
    start,
    balance: (foot) => createPoseBalance(core, start, foot),
    prepare,
    probe: (proposal) => scratch.probe(proposal, phase),
    angles: (i) => scratch.angles(i, phase),
    check: (proposal) => scratch.checkAutoPose(proposal),
  });
}

// Authored walks and sampled performances have different clocks and
// interpolation rules. Both use this body solve in the same world frame.
export function beginBodyDrag(take, step, index, roles, solver) {
  const { start } = solver;
  const { joints } = start;
  if (!autoController(joints, roles, index)) throw new Error('Choose a hand, foot or paw.');
  const end = joints[index];
  const foot = end.foot ? index : -1;
  if (foot >= 0 && take.keys.some((k) => !k.offset && k.joint >= foot - 2 && k.joint <= foot))
    throw new Error('This leg has rotation keys. Remove them to steer the foot with Auto pose.');
  const balance = solver.balance(foot);
  if (!balance) throw new Error('Auto pose needs a rig with valid body masses.');
  const labels = roles ?? joints.map((j) => j.name);
  const custom = labels[index] === 'Custom';
  const side = custom ? (end.p.z < joints[0].p.z ? -1 : 1) : labels[index].startsWith('Left') ? -1 : 1;
  const spine = labels.indexOf('Spine'),
    chest = labels.indexOf('Chest'),
    neck = labels.indexOf('Neck');
  const tail = labels.indexOf('Tail 1');
  const wrist = custom ? index : end.parent,
    bend = joints[wrist].parent,
    mount = joints[bend].parent;
  const leg = legLength(joints, foot >= 0 ? foot : joints.findIndex((j) => j.foot));
  const upper = joints[mount].p.distanceTo(joints[bend].p);
  const lower = joints[bend].p.distanceTo(end.p);
  const reach = end.foot ? leg : upper + lower;
  const jointsToKey = new Set([0, spine, chest, neck, tail].filter((i) => i >= 0));
  if (end.foot) jointsToKey.add(foot);
  else for (const i of custom ? [bend, wrist] : [mount, bend, wrist]) jointsToKey.add(i);
  const freeArms = [];
  for (const [i, j] of joints.entries()) {
    if (j.foot || labels[i] === 'Custom' || !autoController(joints, roles, i) || i === index) continue;
    const elbow = joints[j.parent].parent;
    if (take.keys.some((k) => k.joint === elbow)) continue;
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
  } = solver.prepare(jointsToKey, foot);
  // A cubic ease covering d metres in T seconds has peak acceleration
  // 6d/T². Use available friction to budget the additional horizontal shift.
  const { friction = defaults.friction, gravity = defaults.gravity } = take.physics ?? {};
  const transferLimit = (friction * gravity * seconds ** 2) / 6;

  function fit(delta, extra) {
    const goal = end.p.clone().add(delta);
    const shift = (balance.target(delta) ?? balance.center.clone())
      .sub(balance.center)
      .setY(0)
      .clampLength(0, transferLimit);
    const target = balance.center.clone().add(shift);
    const load = shift.clone().divideScalar(leg);
    const amount = delta.length() / reach;
    const { x, y, z } = delta.clone().divideScalar(reach);
    const pitch = end.foot ? 35 * load.x - 6 * x : 25 * x - 9 * y;
    const roll = end.foot ? 33 * load.z + 6 * z - side * 14 * y : 26 * z - 8 * side * y;
    const twist = side * (end.foot ? -15 : 36) * x;
    const active = new Map();
    for (const i of jointsToKey) active.set(i, { joint: i, step, degrees: angles[i] });
    function rotate(i, rx, ry, rz) {
      if (i < 0) return;
      active.get(i).degrees = [rx, ry, rz].map((d, axis) => clamp(angles[i][axis] + d, -180, 180));
    }
    rotate(0, 0.18 * roll, 0.14 * pitch, (end.foot ? -0.5 : 0.18) * twist);
    rotate(spine, 0.45 * roll, 0.48 * pitch, 0.4 * twist);
    rotate(chest, 0.37 * roll, 0.38 * pitch, 0.42 * twist);
    rotate(neck, -0.68 * roll, -0.7 * pitch, -0.45 * twist);
    rotate(tail, 0, -0.5 * pitch, -0.6 * twist - 18 * load.z);
    for (const { elbow, sign } of freeArms) {
      const swing = end.foot ? side * sign * x : x;
      rotate(elbow, -sign * 18 * amount, 21 * swing + 0.4 * pitch, 0);
    }
    if (end.foot) active.get(foot).offset = offsets[foot].clone().add(delta).toArray();
    else if (!custom) rotate(mount, -side * 28 * y, 0, side * 28 * x);
    const proposal = {
      ...take,
      plantFeet: true,
      keys: [...(delta.y < 0 ? downKeys : keys), ...active.values()],
    };
    // A low sideways step should clear the ground on the way out and
    // back. Keep the requested endpoint and leave existing foot curves alone.
    if (
      end.planted &&
      !take.keys.some((k) => k.joint === foot) &&
      proposal.keys.length + midpoints.length <= capacity
    ) {
      const lift = Math.min(0.045 * leg, 0.25 * Math.hypot(delta.x, delta.z));
      if (lift > delta.y && lift > 0.002) {
        for (const midpoint of midpoints) {
          const offset = delta.clone().multiplyScalar(0.5).setY(lift).toArray();
          proposal.keys.push({
            joint: foot,
            step: midpoint,
            degrees: [0, 0, 0],
            offset,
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
      const needed = crouch(joints, foot, delta, shift);
      drop = Math.max(drop, needed + Math.min(needed, leg * 0.012));
      if (drop > 0.3 * leg) return null;
      root.offset = offsets[0]
        .clone()
        .add(shift)
        .setY(offsets[0].y - drop)
        .toArray();
      if (!end.foot) {
        active.get(bend).degrees = angles[bend];
        active.get(wrist).degrees = angles[wrist];
      }
      pose = solver.probe(proposal);
      if (!end.foot) {
        // Lower the shoulder if the reaching hand would otherwise stop
        // short below it. Solve again on the new trunk, never on the last
        // pointer event's arm rotations.
        const aim = pose.joints[mount].p.clone().sub(goal);
        const missing = aim.y - Math.sqrt(Math.max(0, reach ** 2 - aim.x ** 2 - aim.z ** 2));
        if (missing > 0 && pass < 3) drop = Math.min(0.27 * leg, drop + missing);
        const arm = reachHand(pose, index, solver.angles, goal, wrist);
        active.get(bend).degrees = arm.bend;
        active.get(wrist).degrees = arm.degrees;
        pose = solver.probe(proposal);
      }
      const center = balance.measure(pose);
      if (!center) return null;
      const error = target.clone().sub(center).setY(0);
      if (error.length() < 0.0005 && Math.abs(root.offset[1] - offsets[0].y + drop) < 1e-6) break;
      shift.add(error).clampLength(0, 0.42 * leg);
    }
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
    if (end.foot) {
      const clearance = Math.min(end.p.y, joints[foot + 1].p.y) - (solver.ground ?? 0);
      delta.y = Math.max(delta.y, clearance > 0.001 ? -clearance : 0);
    }
    if (delta.lengthSq() < 1e-12) return { take };
    const goal = end.p.clone().add(motion);
    // A neighboring frame can need more knee flexion than this frame.
    // Try a lower stance before attenuating the requested displacement.
    for (const scale of [1, 0.8, 0.6, 0.4, 0.2, 0.1]) {
      const solution = solve(delta.clone().multiplyScalar(scale));
      if (!solution) continue;
      const miss = solution.pose.joints[index].p.distanceTo(goal);
      return {
        take: solution.take,
        guide: {
          goal,
          start: balance.center,
          supported: balance.pads.length > 0,
          limited: miss > 0.012 * reach,
        },
      };
    }
    throw new Error('This stance is out of reach. Move closer or shorten the stride.');
  };
}
