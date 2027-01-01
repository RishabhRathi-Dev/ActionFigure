import { MathUtils, Quaternion, Vector3 } from 'three';

// A key pins the whole pose. Limit each correction to the nearest keyed
// samples on either side, even when those keys belong to a different bone.
export function momentumWindows(keys, time, pinSteps = [], strength = 1) {
  if (!Number.isFinite(strength) || strength < 0 || strength > 1)
    throw new Error('Momentum strength must be between zero and one.');
  if (!strength) return;
  const steps = [...new Set([...pinSteps, ...keys.map((k) => k.step)])].sort((a, b) => a - b);
  const windows = new Map();
  for (let i = 1; i + 1 < steps.length; ++i)
    windows.set(steps[i], { left: time(steps[i - 1]), right: time(steps[i + 1]) });
  return { windows, strength };
}

// Quaternion logarithm in local coordinates. Match the hemisphere chosen by
// slerp. At an ambiguous half turn keep the original ease in both directions.
function change(a, b) {
  if (!a.q) return b.p.clone().sub(a.p);
  const dot = a.q.dot(b.q);
  const q = a.q.clone().conjugate().multiply(b.q);
  const v = new Vector3(q.x, q.y, q.z);
  const s = v.length();
  if (s < 1e-12 || Math.abs(dot) < 1e-12) return v.setScalar(0);
  return v.multiplyScalar((Math.sign(dot) * Math.atan2(s, Math.abs(dot))) / s);
}

// Weighted harmonic slopes (PCHIP) stay within three times each adjacent
// secant. Each axis stops independently at a hold or direction reversal.
function slope(a, b, w) {
  if (a * b <= 0) return 0;
  return Math.abs(a) < Math.abs(b) ? a / (w + (1 - w) * (a / b)) : b / (1 - w + w * (b / a));
}

export function compileMomentum(points, momentum) {
  if (!momentum || points.length < 3) return;
  const { windows, strength } = momentum;
  const angular = !!points[0].q;
  let active = false;
  // Only real passing keys carry velocity. Implicit capture fades, cuts,
  // and transitions between free FK and support fitting keep their easing.
  for (let i = 1; i + 1 < points.length; ++i) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    if (a.placed !== b.placed || b.placed !== c.placed) continue;
    const window = windows.get(b.step);
    if (!window) continue;
    const { left, right } = window;
    const l = b.t - left,
      r = right - b.t;
    // If another bone pins the interval, its baseline position lies on
    // the eased curve, not the chord at constant speed.
    const incoming = change(a, b).multiplyScalar(MathUtils.smoothstep(l, 0, b.t - a.t) / l);
    const outgoing = change(b, c).multiplyScalar(MathUtils.smoothstep(r, 0, c.t - b.t) / r);
    if (angular && incoming.dot(outgoing) <= 0) continue;
    const w = (l + 2 * r) / (3 * (l + r));
    const velocity = new Vector3(
      slope(incoming.x, outgoing.x, w),
      slope(incoming.y, outgoing.y, w),
      slope(incoming.z, outgoing.z, w),
    );
    if (!velocity.lengthSq()) continue;
    // Scale the shared tangent, including angular rates before exponentiation.
    // The authored curve and both neighboring pins stay fixed.
    b.velocity = velocity.multiplyScalar(strength);
    b.left = left;
    b.right = right;
    active = true;
  }
  if (!active) return;

  const delta = new Vector3(),
    turn = new Quaternion();
  return (a, b, t, out) => {
    // The cubic residual has unit slope at the passing key and zero
    // value and slope at its neighbor. Preserve every pin exactly.
    if (t === a.t) return;
    const start = a.velocity && t < a.right;
    const end = b.velocity && t > b.left;
    if (!start && !end) return;
    delta.setScalar(0);
    if (start) delta.addScaledVector(a.velocity, (t - a.t) * ((a.right - t) / (a.right - a.t)) ** 2);
    if (end) delta.addScaledVector(b.velocity, (t - b.t) * ((t - b.left) / (b.t - b.left)) ** 2);
    if (!angular) return out.add(delta);
    // Compose a local exponential so both sides have the same angular
    // velocity without interpolating Euler components across a wrap.
    const angle = delta.length();
    if (angle) {
      delta.multiplyScalar(Math.sin(angle) / angle);
      out.multiply(turn.set(delta.x, delta.y, delta.z, Math.cos(angle)));
    }
  };
}
