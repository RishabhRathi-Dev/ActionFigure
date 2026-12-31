import { defaults, PoseFitError } from './core.js';

// A whole-body translation has no stationary leg to solve against. Share
// one displacement and one pair of timing guards across the pelvis and
// every stance channel. Legs with authored FK already follow the pelvis.
export function beginBodyLift(take, step, index, solver, pads, handles) {
  const { joints } = solver.start;
  const balance = solver.balance(new Set());
  if (!balance) throw new Error('Auto pose needs a rig with valid body masses.');
  const feet = new Set(pads);
  const floor = (p) => solver.ground?.(p) ?? 0;
  let clearance = Infinity;
  for (const [i, j] of joints.entries())
    if (j.foot) {
      const toe = joints[i + 1].p;
      clearance = Math.min(clearance, j.p.y - floor(j.p), toe.y - floor(toe));
    }
  if (!Number.isFinite(clearance) || clearance < 0.001) clearance = 0;
  const gravity = take.physics?.gravity || defaults.gravity;
  return (motion) => {
    if (!Number.isFinite(motion.length())) throw new Error('Invalid drag.');
    const lift = motion.clone();
    // Drag down from flight until contact. Only the pelvis can continue
    // down past the floor, flexing the legs into a landing or anticipation.
    if (index !== 0) lift.y = Math.max(-clearance, lift.y);
    if (lift.lengthSq() < 1e-12) return { take };
    const carry = index !== 0 || clearance > 0 || lift.y > 0;
    const indices = new Set(carry ? [0, ...pads] : [0]);
    // Refining an airborne key should keep the existing landing guards.
    const height = Math.min(2, clearance + Math.max(0, lift.y));
    const seconds = height > 0 ? Math.max(0.12, Math.sqrt((2 * height) / gravity)) : 0.25;
    const { angles, offsets, keys } = solver.prepare(indices, feet, seconds);
    const goals = handles.map((i) => ({ i, goal: joints[i].p.clone().add(motion) }));
    const goal = goals.find((t) => t.i === index).goal;
    let cap = 1;
    for (const i of indices) {
      for (const axis of ['x', 'y', 'z']) {
        const d = lift[axis];
        if (d) cap = Math.min(cap, (Math.sign(d) * 2 - offsets[i][axis]) / d);
      }
    }
    if (cap <= 0) throw new Error('This pose is at its translation limit.');
    function fit(scale) {
      const move = lift.clone().multiplyScalar(scale);
      const bodyKeys = [...indices].map((joint) => {
        const offset = offsets[joint].clone().add(move);
        if (joint !== 0) offset.y = Math.max(offset.y, offsets[joint].y - clearance);
        return { joint, step, degrees: angles[joint], offset: offset.toArray() };
      });
      const proposal = { ...take, plantFeet: true, keys: [...keys, ...bodyKeys] };
      try {
        const pose = solver.probe(proposal);
        solver.check(proposal, true);
        // An edit can also bring an airborne figure back to the ground.
        const grounded = pose.joints.some((joint, i) => {
          if (!joint.foot) return false;
          const toe = pose.joints[i + 1].p;
          return joint.p.y <= floor(joint.p) + 0.0005 || toe.y <= floor(toe) + 0.0005;
        });
        return {
          take: proposal,
          guide: {
            start: balance.center,
            goal,
            goals,
            supported: grounded,
            flight: !grounded,
            limited: pose.joints[index].p.distanceTo(goal) > 0.002,
          },
        };
      } catch (error) {
        if (!(error instanceof PoseFitError)) throw error;
      }
    }
    const full = fit(cap);
    if (full) return full;
    // Preserve the nearest feasible crouch on a short leg or uneven floor.
    let low = 0,
      high = cap,
      result;
    for (let i = 0; i < 9; i++) {
      const mid = (low + high) / 2;
      const pose = fit(mid);
      if (pose) {
        result = pose;
        low = mid;
      } else high = mid;
    }
    if (result) return result;
    throw new Error('This body position is out of reach. Move closer or shorten the stride.');
  };
}
