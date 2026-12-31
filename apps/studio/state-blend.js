import { MathUtils, Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';

// Scale each boundary velocity into displacement over the transition.
// Limit the slopes together. Two independently saturated slopes can
// produce a stop halfway through an otherwise continuous motion.
function slopes(delta, first, last) {
  if (!delta) return [0, 0];
  const a = MathUtils.clamp(first / delta, 0, 3);
  const b = MathUtils.clamp(last / delta, 0, 3);
  const scale = (delta * 3) / Math.max(3, Math.hypot(a, b));
  return [a * scale, b * scale];
}

function translation([previous, a, b, next], left, right) {
  const incoming = a.clone().sub(previous).multiplyScalar(left);
  const outgoing = next.clone().sub(b).multiplyScalar(right);
  for (const axis of ['x', 'y', 'z']) {
    [incoming[axis], outgoing[axis]] = slopes(b[axis] - a[axis], incoming[axis], outgoing[axis]);
  }
  return (out, t, start, end) =>
    out.lerpVectors(a, b, t).addScaledVector(incoming, start).addScaledVector(outgoing, end);
}

// The minimum rotation between two actual link directions, in radians.
// An exact half turn in one source sample has no unique angular velocity.
function spin(a, b, scale) {
  const axis = new Vector3().crossVectors(a, b);
  const s = axis.length();
  return s < 1e-10 ? axis.setScalar(0) : axis.multiplyScalar((scale * Math.atan2(s, a.dot(b))) / s);
}

function direction([previous, a, b, next], left, right, prop) {
  const length = prop ? 1 : (a.length() + b.length()) / 2;
  if (Math.abs(a.length() - length) > 0.0002 || Math.abs(b.length() - length) > 0.0002)
    throw new Error('Transition endpoints have incompatible link lengths.');
  for (const v of [previous, a, b, next]) {
    if (!v.lengthSq()) throw new Error('A transition link has no direction.');
    v.normalize();
  }
  const incoming = spin(previous, a, left),
    outgoing = spin(b, next, right);
  const normal = new Vector3().crossVectors(a, b);
  const angle = Math.atan2(normal.length(), a.dot(b));
  if (angle < 1e-10) return (out) => out.copy(a).multiplyScalar(length);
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
  const [enter, leave] = slopes(angle, incoming.dot(normal), outgoing.dot(normal));
  // Retain compatible out-of-plane motion. Bound the bend by the forward
  // rate so a reversal stops instead of starting a spurious sideways arc.
  const side = (velocity, tangent, rate) => {
    const bound = Math.min(rate, angle);
    return MathUtils.clamp(-velocity.dot(tangent), -bound, bound);
  };
  const up = side(incoming, tangent, enter);
  const down = side(outgoing, new Vector3().crossVectors(normal, b), leave);
  return (out, t, start, end) => {
    const turn = angle * t + enter * start + leave * end;
    const tilt = up * start + down * end;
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
  function edge(clip, last) {
    const {
      count,
      times,
      track: { positions },
    } = clip;
    if (
      !Number.isInteger(count) ||
      count < 2 ||
      times?.length !== count ||
      positions.length !== count * stride
    )
      throw new Error('Incomplete transition clip.');
    const i = last ? count - 2 : 0;
    const dt = times[i + 1] - times[i];
    const rows = positions.subarray(i * stride, (i + 2) * stride);
    if (!(dt > 0 && Number.isFinite(seconds / dt)) || !rows.every(Number.isFinite))
      throw new Error('Invalid transition samples or timing.');
    return { first: rows.subarray(0, stride), last: rows.subarray(stride), scale: seconds / dt };
  }
  const left = edge(from, true),
    right = edge(to, false);
  const rows = [left.first, left.last, right.first, right.last];
  const parents = joints.map((j) => j.parent);
  if (prop) parents.push(-1); // Stored axis, independent of the grip position.
  const curves = parents.map((parent, i) => {
    const points = rows.map((row) => {
      const p = new Vector3().fromArray(row, 3 * i);
      return parent < 0 ? p : p.sub(new Vector3().fromArray(row, 3 * parent));
    });
    return i === 0
      ? translation(points, left.scale, right.scale)
      : direction(points, left.scale, right.scale, parent < 0);
  });
  const positions = new Float32Array(count * stride);
  const times = Float64Array.from({ length: count }, (_, i) =>
    i === count - 1 ? seconds : (seconds * i) / (count - 1),
  );
  positions.set(left.last);
  positions.set(right.first, (count - 1) * stride);
  const points = parents.map(() => new Vector3());
  for (let i = 1; i < count - 1; ++i) {
    const u = i / (count - 1),
      t = u * u * (3 - 2 * u),
      start = u * (1 - u) ** 2,
      end = -u * u * (1 - u);
    for (let j = 0; j < curves.length; ++j) {
      const p = curves[j](points[j], t, start, end);
      if (parents[j] >= 0) p.add(points[parents[j]]);
      p.toArray(positions, i * stride + 3 * j);
    }
  }
  return { positions, count, times };
}
