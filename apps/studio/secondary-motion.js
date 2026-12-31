import { MathUtils, Quaternion, Vector3 } from 'three';
import { createSecondarySupport } from './secondary-support.js';

const continuous = (dt) => dt >= 0.001 - 1e-10 && dt <= 0.15 + 1e-10;

function protection(source, times, protectedSteps) {
  const pin = protectedSteps.slice();
  const end = source.count - 1;
  pin[0] = pin[end] = 1;
  if (source.loop && end > 1) pin[1] = pin[end - 1] = 1;
  for (let i = 1; i <= end; i++) {
    if (!continuous(times[i] - times[i - 1])) pin[i] = pin[i - 1] = 1;
  }
  // Keep simulating through a key so that an authored abrupt stop can
  // still excite follow-through. Ease only the visible swing to the key.
  const fade = new Float64Array(source.count);
  let previous = 0,
    next = end;
  for (let i = 0; i <= end; i++) {
    if (pin[i]) previous = i;
    fade[i] = times[i] - times[previous];
  }
  for (let i = end; i >= 0; i--) {
    if (pin[i]) next = i;
    fade[i] = MathUtils.smoothstep(Math.min(fade[i], times[next] - times[i]), 0, 0.09);
  }
  return { pin, fade };
}

// Each change of the driven centre's velocity gives an angular impulse
// about the attachment. Integrate the damped spring analytically between
// impulses, including the critically damped limit at the top of the dial.
function spring(softness, damping, depth, mass) {
  const offset = new Vector3(),
    rate = new Vector3();
  const goal = new Vector3(),
    velocity = new Vector3(),
    arm = new Vector3();
  const v = new Vector3(),
    impulse = new Vector3(),
    before = new Vector3();
  // Each parent also drives its children. Increase dissipation along
  // long, flexible chains so repeated resonances cannot amplify a stop.
  const zeta = 1 - (0.75 * (1 - damping)) / Math.sqrt(1 + 0.25 * Math.max(0, depth - 3));
  const limit = (0.36 / Math.sqrt(depth)) * Math.min(1, 8 / depth);
  let previous = 0;
  return (joint, dt) => {
    const { pivot, lever, axis, variance } = joint;
    if (!dt) {
      previous = 0;
      offset.setScalar(0);
      rate.setScalar(0);
    } else {
      const inertia = Math.max(0.0004, lever.lengthSq() + variance);
      const omega = MathUtils.clamp(
        24 / Math.sqrt(1 + Math.sqrt(inertia) * 2 + mass * 0.12 + depth * 0.14),
        9,
        24,
      );
      const drag = omega * zeta;
      const w = omega * Math.sqrt(1 - zeta ** 2);
      const decay = Math.exp(-drag * dt);
      const c = decay * Math.cos(w * dt),
        s = decay * (w ? Math.sin(w * dt) / w : dt);
      // A packed point can move by one Float32 ulp during constant travel.
      // Ignore that uncertainty instead of treating it as a new impulse.
      const noise = 3e-7 * Math.max(1, Math.abs(goal.x), Math.abs(goal.y), Math.abs(goal.z));
      v.addVectors(pivot.point, lever).sub(goal).divideScalar(dt);
      if (previous) {
        impulse.subVectors(v, velocity);
        if (impulse.lengthSq() > (noise * (1 / dt + 1 / previous)) ** 2)
          rate.addScaledVector(impulse.cross(lever), 1 / inertia);
      }
      velocity.copy(v);
      previous = dt;
      // Small rotational drag also gives a steady turn some lag. Uniform
      // translation contributes nothing to this relative angular change.
      if (arm.distanceToSquared(lever) > noise ** 2)
        rate.addScaledVector(impulse.crossVectors(lever, arm), (0.24 * omega) / inertia);
      rate.clampLength(0, 3 * omega);
      before.copy(offset);
      offset
        .multiplyScalar(c + drag * s)
        .addScaledVector(rate, s)
        .clampLength(0, 1.5);
      rate.multiplyScalar(c - drag * s).addScaledVector(before, -omega * omega * s);
    }
    arm.copy(lever);
    goal.addVectors(pivot.point, lever);
    const angle = offset.length();
    if (angle) axis.copy(offset).divideScalar(angle);
    joint.angle = softness * limit * Math.tanh((0.65 * angle) / 0.36);
  };
}

function mechanism(rig, softness, damping, masses) {
  const { joints, prop } = rig;
  const nodes = [];
  for (const [i, j] of joints.entries()) {
    const pivot = nodes[j.parent];
    const depth = (pivot?.depth ?? 0) + softness[i];
    nodes.push({
      pivot,
      depth,
      index: i * 3,
      base: new Vector3(),
      point: new Vector3(),
      center: new Vector3(),
      lever: new Vector3(),
      variance: 0,
      mass: masses[i],
      turn: new Quaternion(),
      angle: 0,
      axis: new Vector3(),
    });
  }
  const socket = prop && nodes[prop.joint];
  const payload = prop ? masses[joints.length] : 0;
  if (socket) socket.mass += payload;
  const propFraction = socket && payload / socket.mass;
  for (let i = nodes.length - 1; i > 0; --i) {
    const j = nodes[i];
    if (softness[i]) j.step = spring(softness[i], damping, 1 + j.pivot.depth, j.mass);
    j.pivot.mass += j.mass;
    j.share = j.mass / j.pivot.mass;
  }
  const axis = new Vector3();
  function read(bank, start, shift) {
    for (const j of nodes) {
      j.base.fromArray(bank, start + j.index);
      if (shift) j.base.sub(shift);
      j.point.copy(j.base);
      j.center.copy(j.base);
      j.variance = 0;
    }
    if (socket) {
      axis.fromArray(bank, start + nodes.length * 3);
      socket.center.addScaledVector(axis, prop.length * 0.5 * propFraction);
      socket.variance = prop.length ** 2 * propFraction * (1 / 12 + (1 - propFraction) / 4);
    }
    // Parallel-axis theorem, accumulating subtrees from the tips. The
    // mass-normalized second moment stays meaningful on a folded chain.
    for (let i = nodes.length - 1; i > 0; --i) {
      const { pivot, center, variance, share } = nodes[i];
      if (!pivot.depth) continue;
      pivot.variance =
        MathUtils.lerp(pivot.variance, variance, share) +
        share * (1 - share) * pivot.center.distanceToSquared(center);
      pivot.center.lerp(center, share);
    }
  }
  const active = nodes.filter((j) => j.depth);
  const row = new Float32Array(3 * (joints.length + Number(!!prop)));
  const direction = new Vector3();
  function pose(gain, dt) {
    for (const j of active) {
      const parent = j.pivot;
      if (dt !== undefined && j.step) {
        j.lever.subVectors(j.center, parent.base).applyQuaternion(parent.turn);
        j.step(j, dt);
      }
      if (j.angle) j.turn.setFromAxisAngle(j.axis, j.angle * gain).multiply(parent.turn);
      else j.turn.copy(parent.turn);
      j.point.subVectors(j.base, parent.base).applyQuaternion(j.turn).add(parent.point);
      if (dt === undefined) j.point.toArray(row, j.index);
    }
    if (dt === undefined && socket?.depth)
      direction
        .copy(axis)
        .applyQuaternion(socket.turn)
        .normalize()
        .toArray(row, nodes.length * 3);
  }
  return { read, pose, active, row };
}

// A travelling loop can close up to a rigid translation. Prime the
// oscillators using its previous tail, removing exactly that travel.
function warmup(source, positions, times, model) {
  if (!source.loop || source.count < 4) return 0;
  const end = source.count - 1;
  const stride = model.row.length;
  const delta = new Vector3().fromArray(positions, end * stride).sub(new Vector3().fromArray(positions, 0));
  for (let j = 0; j < stride; ++j) {
    const shift = j < 3 * source.rig.joints.length ? delta.getComponent(j % 3) : 0;
    if (Math.abs(positions[end * stride + j] - positions[j] - shift) > 0.0002) return 0;
  }
  let start = end;
  while (start && times[end] - times[start] < 2 && continuous(times[start] - times[start - 1])) --start;
  if (start >= end - 1) return 0;
  for (let i = start; i < end; ++i) {
    model.read(positions, i * stride, delta);
    model.pose(1, i === start ? 0 : times[i] - times[i - 1]);
  }
  return times[end] - times[end - 1];
}

export function applySecondaryMotion(
  source,
  positions,
  { softness: weights, damping, pin: protectedSteps, masses, times },
) {
  const { rig, count } = source;
  const softness = weights.slice();
  const n = rig.joints.length;
  if (
    softness.length !== n ||
    !softness.every((x) => x >= 0 && x <= 1) ||
    !(damping >= 0 && damping <= 1) ||
    times.length !== count ||
    protectedSteps.length !== count ||
    masses.length !== n + Number(!!rig.prop) ||
    !masses.every((m) => Number.isFinite(m) && m > 0) ||
    positions.length !== count * 3 * masses.length ||
    !times.every((v, i) => Number.isFinite(v) && (!i || v > times[i - 1]))
  )
    throw new Error('Invalid secondary motion settings or sample clock.');
  softness[0] = 0;
  for (const [pad, joint] of rig.joints.entries())
    if (joint.foot) {
      for (let i = pad; i >= 0; i = rig.joints[i].parent) softness[i] = 0;
      if (rig.joints[pad + 1]?.parent === pad) softness[pad + 1] = 0;
    }
  const secondaryBones = softness.filter(Boolean).length;
  if (!secondaryBones || count < 3) return { secondaryBones, secondaryPeak: 0 };
  const { pin, fade } = protection(source, times, protectedSteps);
  const support = createSecondarySupport(source, positions, { softness, pin, masses, times });
  const model = mechanism(rig, softness, damping, masses);
  const { row } = model,
    stride = row.length;
  function pass(preview, caps) {
    let dt = warmup(source, positions, times, model);
    let peak = 0;
    for (let i = 0; i < count; ++i) {
      if (i) dt = times[i] - times[i - 1];
      const start = i * stride;
      model.read(positions, start);
      model.pose(1, continuous(dt) ? dt : 0);
      const raw = positions.subarray(start, start + stride);
      const moving = fade[i] && model.active.some((j) => j.angle > 1e-9);
      support.fit(
        i,
        (gain) => {
          row.set(raw);
          if (moving && gain) model.pose(gain * fade[i]);
          return row;
        },
        caps?.[i],
        preview,
      );
      if (preview) continue;
      for (const { index, base } of model.active) {
        const k = start + index;
        peak = Math.max(
          peak,
          (base.x - positions[k]) ** 2 + (base.y - positions[k + 1]) ** 2 + (base.z - positions[k + 2]) ** 2,
        );
      }
    }
    return Math.sqrt(peak);
  }
  // Preview constraints before committing any row. Replaying the springs
  // needs only per-bone state and one gain per sample, even on long clips.
  pass(true);
  return { secondaryBones, secondaryPeak: pass(false, support.envelope()) };
}
