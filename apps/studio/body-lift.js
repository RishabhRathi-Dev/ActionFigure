import { defaults, PoseFitError } from './core.js';
import { carryJump, withinReach } from './jump-trajectory.js';

// The same jump can be pulled by its hips or its soles. Keep the picked
// point exact. A foot lift is the sum of the pelvis rise and knee tuck.
function jumpShape(height, byFeet, span) {
  const tuck = byFeet ? Math.min(span, height / 3) : Math.min(span, height / 2, 2 - height);
  const bend = tuck > 0.001 ? tuck : 0;
  return { rise: byFeet ? height - bend : height, tuck: bend };
}

// Work in unwrapped sample indices until writing the keys. On a walk the
// apex may straddle the loop seam. On a clip, samples can be irregular.
function groundPhases(entry, step, indices, take, rise, span, gravity) {
  const { clock, keys, capacity } = entry;
  const { period, contacts, seconds, nearest, root } = clock;
  const wrap = (i) => (period ? (i + period) % period : i);
  const phases = [];
  let space = capacity - keys.length - indices.size;
  for (const contact of contacts) {
    if (contact === step || space < 2) continue;
    const sign = Math.sign(contact - step);
    const edge = wrap(contact);
    // Keep manual contact poses and any neighboring edits intact.
    if (take.keys.some((k) => indices.has(k.joint) && k.step === edge)) continue;
    if (keys.some((k) => k.step === edge && indices.has(k.joint) && Math.abs(k.offset?.[1]) > 1e-6)) continue;
    const landing = sign > 0;
    const depth = Math.min(span * (landing ? 1 : 0.86), rise * (landing ? 0.62 : 0.52));
    const flight = Math.abs(seconds(contact));
    const speed = (2 * rise) / flight;
    // Stop the incoming vertical speed over the available compression.
    // Lower into anticipation and stand back up more slowly than push-off.
    const drive = Math.max(0.04, (2 * depth) / speed);
    const settle = Math.sqrt((6 * depth) / gravity) * (landing ? 1.1 : 1);
    const at = (dt) => nearest(sign * (flight + dt));
    let end = at(drive + settle);
    for (const key of keys) {
      if (!indices.has(key.joint)) continue;
      let i = key.step;
      if (period && (i - step) * sign < 0) i += sign * period;
      if ((i - contact) * sign > 0 && (end - i) * sign > 0) end = i;
    }
    const room = (end - contact) * sign;
    if (room < 2) continue;
    const duration = Math.abs(seconds(end)) - flight;
    const fit = Math.min(1, duration / (drive + settle));
    const distance = Math.max(1, Math.min(room - 1, (at(drive * fit) - contact) * sign));
    const bottom = contact + sign * distance;
    const dip = root(wrap(bottom));
    const drop = Math.min(depth * fit, 2 + dip.offset[1]);
    if (drop < 0.001) continue;
    const recovery = keys.some((k) => k.joint === 0 && k.step === wrap(end)) ? null : root(wrap(end));
    phases.push({ dip, drop, recovery, edge });
    space -= recovery ? 2 : 1;
  }
  return phases;
}

// Give a free upright figure an arm swing into the jump. Rotate the upper
// arms about the shoulders and counter the forward lean at the neck. Keep
// captured action, props, authored gestures and non-human gaits intact.
function armSwing(take, labels, phases, step, rise, span, space) {
  if (take.species !== 0 || take.acting || phases.length !== 2 || !phases.every((p) => p.recovery)) return [];
  const joints = ['Spine', 'Neck', 'Left elbow', 'Right elbow'].map((name) => labels.indexOf(name));
  if (joints.includes(-1) || space < 7 * joints.length || take.keys.some((k) => k.joint !== 0 && !k.offset))
    return [];
  const [load, land] = phases;
  const weight = Math.min(1, Math.sqrt(rise / span), Math.min(load.drop, land.drop) / (0.5 * span));
  const keys = [];
  function bend(at, lean, swing) {
    for (const [n, joint] of joints.entries()) {
      const pitch = [lean, -lean, swing, swing][n] * weight;
      keys.push({ joint, step: at, degrees: [0, pitch, 0] });
    }
  }
  bend(load.recovery.step, 0, 0);
  bend(load.dip.step, 12, 15);
  bend(load.edge, 2, -28);
  bend(step, 4, -40);
  bend(land.edge, 3, -14);
  bend(land.dip.step, 13, -30);
  bend(land.recovery.step, 0, 0);
  return keys;
}

// Legs with authored FK already follow the pelvis. Only build a new
// jump when every stance chain is available to flex independently.
export function beginBodyLift(take, step, index, solver, pads, handles, labels) {
  const { joints } = solver.start;
  const balance = solver.balance(new Set());
  if (!balance) throw new Error('Auto pose needs a rig with valid body masses.');
  const feet = new Set(pads);
  const free =
    pads.length && handles.every((i) => !i || feet.has(i)) && joints.every((j, i) => !j.foot || feet.has(i));
  const keyed = (i) => take.keys.find((k) => k.joint === i && k.step === step)?.offset?.[1];
  const sampled =
    free &&
    take.keys.some((k) => !k.joint && k.step === step && k.flight) &&
    pads.every((i) => keyed(i) !== undefined);
  const apex =
    sampled ||
    (free &&
      keyed(0) > 0.001 &&
      pads.every((i) => keyed(i) >= keyed(0) - 1e-6 && Math.abs(keyed(i) - keyed(pads[0])) <= 1e-6));
  const oldTuck = apex && !sampled ? keyed(pads[0]) - keyed(0) : 0;
  const span = Math.min(
    ...pads.map((i) => {
      const hip = joints[i - 3].p,
        knee = joints[i - 2].p,
        ankle = joints[i - 1].p;
      const length = hip.distanceTo(knee) + knee.distanceTo(ankle);
      return Math.min(0.18 * length, 0.25 * Math.max(0, hip.y - ankle.y + oldTuck));
    }),
  );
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
    const carry = sampled || index !== 0 || clearance > 0 || lift.y > 0;
    const indices = new Set(carry ? [0, ...pads] : [0]);
    const height = Math.min(2, (apex ? keyed(index) : clearance) + lift.y);
    const shape = jumpShape(height, index !== 0, span);
    // On a second drag, use the nearest existing takeoff and touchdown.
    const seconds = apex
      ? Infinity
      : height > 0
        ? Math.max(0.12, Math.sqrt((2 * shape.rise) / gravity))
        : 0.25;
    const fresh = free && !clearance && !apex && shape.tuck > 0;
    const entry = solver.prepare(indices, feet, seconds, fresh);
    const { angles, offsets, keys } = entry;
    const jump = apex || (fresh && [...indices].every((i) => Math.abs(offsets[i].y) <= 1e-6));
    // Read the original support positions before any trial pose replaces
    // the scratch evaluator. Keep a pre-existing manual landing intact.
    const { contacts, period, position } = entry.clock;
    const landing = period ? contacts[1] % period : contacts[1];
    const travel =
      jump &&
      Math.hypot(lift.x, lift.z) > 1e-8 &&
      (apex || !take.keys.some((k) => k.step === landing && indices.has(k.joint)));
    const anchors = travel && contacts.map(position);
    const phases = jump && !apex ? groundPhases(entry, step, indices, take, shape.rise, span, gravity) : [];
    const swing =
      solver.preserveUpper || solver.start.prop
        ? []
        : armSwing(
            take,
            labels,
            phases,
            step,
            shape.rise,
            span,
            entry.capacity - keys.length - indices.size - 4,
          );
    const goals = handles.map((i) => ({ i, goal: joints[i].p.clone().add(motion) }));
    const goal = goals.find((t) => t.i === index).goal;
    let cap = 1;
    for (const i of indices) {
      for (const axis of ['x', 'y', 'z']) {
        if (jump && axis === 'y' && i !== index) continue;
        const d = lift[axis];
        if (d) cap = Math.min(cap, (Math.sign(d) * 2 - offsets[i][axis]) / d);
      }
    }
    if (cap <= 0) throw new Error('This pose is at its translation limit.');
    function fit(scale, flex, upper = []) {
      const move = lift.clone().multiplyScalar(scale);
      const high = (apex ? offsets[index].y : 0) + move.y;
      const tuck =
        jump && !sampled ? (apex && !move.y ? oldTuck : jumpShape(high, index !== 0, span).tuck) * flex : 0;
      const bodyKeys = [...indices].map((joint) => {
        const offset = offsets[joint].clone().add(move);
        if (sampled) {
          // The measured jump already contains its knee motion.
          offset.y = keyed(joint) + move.y;
        } else if (jump) {
          const rise = high - (index === 0 ? 0 : tuck);
          offset.y = joint === 0 ? rise : Math.max(0, rise + tuck);
        } else if (joint !== 0) offset.y = Math.max(offset.y, offsets[joint].y - clearance);
        return {
          joint,
          step,
          degrees: angles[joint],
          offset: offset.toArray(),
          ...(sampled && !joint && { flight: true }),
        };
      });
      if (flex)
        for (const { dip, drop, recovery } of phases) {
          const offset = [...dip.offset];
          offset[1] -= drop * flex;
          bodyKeys.push({ ...dip, offset });
          if (recovery) bodyKeys.push(recovery);
        }
      const proposal = { ...take, plantFeet: true, keys: [...keys, ...bodyKeys, ...upper] };
      if (anchors && (sampled || tuck > 0.001)) {
        proposal.keys = carryJump(proposal.keys, joints, step, entry.clock, move, anchors);
        if (proposal.keys.length > entry.capacity || !withinReach(proposal.keys)) return;
      }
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
    // Keep the selected handle on target even on short or already folded
    // legs. Exhaust the optional knee travel before reducing the lift.
    if (swing.length) {
      const full = fit(cap, 1, swing);
      if (full) return full;
    }
    if (jump)
      for (const flex of [1, 0.5, 0.25, 0.125]) {
        const full = fit(cap, flex);
        if (full) return full;
      }
    const straight = fit(cap, 0);
    if (straight) return straight;
    // Preserve the nearest feasible crouch on a short leg or uneven floor.
    let low = 0,
      high = cap,
      result;
    for (let i = 0; i < 9; i++) {
      const mid = (low + high) / 2;
      const pose = fit(mid, 0);
      if (pose) {
        result = pose;
        low = mid;
      } else high = mid;
    }
    if (result) return result;
    throw new Error('This body position is out of reach. Move closer or shorten the stride.');
  };
}
