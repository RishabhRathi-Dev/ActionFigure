import { MathUtils, Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';
import { edgeMotion, transitionBasis } from './transition-momentum.js';

// Scale each boundary velocity into displacement over the transition.
// Limit the slopes together. Two independently saturated slopes can
// produce a stop halfway through an otherwise continuous motion.
function slopes(delta, first, last, smooth) {
  if (!delta) return [0, 0];
  const a = MathUtils.clamp(first / delta, 0, smooth ? 2 : 3);
  const b = MathUtils.clamp(last / delta, 0, smooth ? 2 : 3);
  const scale = (delta * 3) / Math.max(3, Math.hypot(a, b));
  return [a * scale, b * scale];
}

function translation(left, right) {
  const { value: a, velocity: incoming } = left,
    { value: b, velocity: outgoing } = right;
  const smooth = left.reliable && right.reliable;
  const lead = incoming.clone(),
    trail = outgoing.clone();
  for (const axis of ['x', 'y', 'z']) {
    [incoming[axis], outgoing[axis]] = slopes(b[axis] - a[axis], incoming[axis], outgoing[axis], smooth);
  }
  lead.sub(incoming).clampLength(0, 0.65);
  trail.sub(outgoing).clampLength(0, 0.65);
  return (out, basis) => {
    const w = smooth ? basis.smooth : basis.bounded;
    return out
      .lerpVectors(a, b, w.t)
      .addScaledVector(incoming, w.start)
      .addScaledVector(outgoing, w.end)
      .addScaledVector(lead, w.lead)
      .addScaledVector(trail, w.trail);
  };
}

function direction(left, right, prop) {
  const { value: a, velocity: incoming } = left,
    { value: b, velocity: outgoing } = right;
  const length = prop ? 1 : (a.length() + b.length()) / 2;
  if (Math.abs(a.length() - length) > 0.0002 || Math.abs(b.length() - length) > 0.0002)
    throw new Error('Transition endpoints have incompatible link lengths.');
  a.normalize();
  b.normalize();
  const normal = new Vector3().crossVectors(a, b);
  const angle = Math.atan2(normal.length(), a.dot(b));
  const smooth = left.reliable && right.reliable && angle < Math.PI - 0.01;
  if (angle < 1e-10 && (!smooth || !(incoming.lengthSq() + outgoing.lengthSq())))
    return (out) => out.copy(a).multiplyScalar(length);
  // At opposite directions there are infinitely many half circles. Keep
  // turning in the observed plane, or choose a deterministic perpendicular.
  if (normal.lengthSq() < 1e-20) {
    normal.addVectors(incoming, outgoing).projectOnPlane(a);
    if (normal.lengthSq() < 1e-20) normal.copy(incoming);
    if (normal.lengthSq() < 1e-20)
      normal.crossVectors(a, Math.abs(a.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0));
  }
  normal.normalize();
  const tangent = new Vector3().crossVectors(normal, a);
  const [enter, leave] = slopes(angle, incoming.dot(normal), outgoing.dot(normal), smooth);
  // Retain compatible out-of-plane motion. Bound the bend by the forward
  // rate so a reversal stops instead of starting a spurious sideways arc.
  const side = (velocity, tangent, rate) => {
    const bound = Math.min(rate, angle);
    return MathUtils.clamp(-velocity.dot(tangent), -bound, bound);
  };
  const last = new Vector3().crossVectors(normal, b);
  const up = side(incoming, tangent, enter);
  const down = side(outgoing, last, leave);
  const residual = (v, axis, rate, bend) =>
    new Vector3(v.dot(normal) - rate, -v.dot(axis) - bend, 0).clampLength(0, 2.6);
  const lead = residual(incoming, tangent, enter, up);
  const trail = residual(outgoing, last, leave, down);
  return (out, basis) => {
    const { t, start, end, lead: l, trail: r } = smooth ? basis.smooth : basis.bounded;
    const turn = angle * t + enter * start + leave * end + lead.x * l + trail.x * r;
    const tilt = up * start + down * end + lead.y * l + trail.y * r;
    return out
      .copy(a)
      .multiplyScalar(Math.cos(turn))
      .addScaledVector(tangent, Math.sin(turn))
      .multiplyScalar(Math.cos(tilt))
      .addScaledVector(normal, Math.sin(tilt))
      .multiplyScalar(length);
  };
}

// Input rows already share the same world frame. Fit directions relative
// to moving parents, then reconstruct the hierarchy before Float32 packing.
export function blendTransition(from, to, seconds) {
  const count = Math.max(1, Math.round(60 * seconds)) + 1;
  if (!(Number.isFinite(seconds) && seconds > 0 && count <= maxRecordingSamples))
    throw new Error('Invalid transition duration.');
  const { joints, prop } = from.rig;
  const stride = 3 * (joints.length + Number(!!prop));
  if (
    !joints.length ||
    joints.length !== to.rig.joints.length ||
    !!prop !== !!to.rig.prop ||
    prop?.joint !== to.rig.prop?.joint ||
    joints.some(
      ({ parent }, i) =>
        parent !== to.rig.joints[i].parent ||
        !Number.isInteger(parent) ||
        (i === 0 ? parent !== -1 : parent < 0 || parent >= i),
    )
  )
    throw new Error('Transition clips must use the same skeleton and prop.');
  const left = edgeMotion(from, true, stride, seconds),
    right = edgeMotion(to, false, stride, seconds);
  const parents = joints.map((j) => j.parent);
  if (prop) parents.push(-1); // Stored axis, independent of the grip position.
  const curves = parents.map((parent, i) => {
    const a = left.link(i, parent),
      b = right.link(i, parent);
    return i === 0 ? translation(a, b) : direction(a, b, parent < 0);
  });
  const positions = new Float32Array(count * stride);
  const times = Float64Array.from({ length: count }, (_, i) =>
    i === count - 1 ? seconds : (seconds * i) / (count - 1),
  );
  positions.set(left.row);
  positions.set(right.row, (count - 1) * stride);
  const points = parents.map(() => new Vector3());
  for (let i = 1; i < count - 1; ++i) {
    const basis = transitionBasis(i / (count - 1), seconds);
    for (let j = 0; j < curves.length; ++j) {
      const p = curves[j](points[j], basis);
      if (parents[j] >= 0) p.add(points[parents[j]]);
      p.toArray(positions, i * stride + 3 * j);
    }
  }
  return { positions, count, times };
}
