import { MathUtils, Quaternion, Vector3 } from 'three';
import { timingInterval } from './recording-limits.js';
import { pathBlend } from './path-window.js';

// A key pins the whole pose. Limit each correction to the nearest keyed
// samples on either side, even when those keys belong to a different bone.
export function momentumWindows(keys, time, pinSteps = [], strength = 1, playback) {
  if (!Number.isFinite(strength) || strength < 0 || strength > 1)
    throw new Error('Momentum strength must be between zero and one.');
  if (!strength) return;
  const steps = [...new Set([...pinSteps, ...keys.map((k) => k.step)])].sort((a, b) => a - b);
  const windows = new Map();
  for (let i = 1; i + 1 < steps.length; ++i) {
    const step = steps[i];
    // A key at a cut only has a meaningful velocity on one side.
    if (
      playback &&
      (!timingInterval(playback[step] - playback[step - 1]) ||
        !timingInterval(playback[step + 1] - playback[step]))
    )
      continue;
    const leftStep = steps[i - 1],
      rightStep = steps[i + 1];
    windows.set(step, { left: time(leftStep), right: time(rightStep), leftStep, rightStep });
  }
  return { windows, strength, playback };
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

// Use the same parameter for the easing and tangent. A cubic tangent
// added to a higher-order brush falloff can overshoot near a stop, so
// keep its exact pin values and use a cubic between them.
function playbackBlend(a, b, start, now) {
  const u = start ? (now - a.center) / (a.end - a.center) : (now - b.start) / (b.center - b.start);
  const left = start ? a.t : b.window.left,
    right = start ? a.window.right : b.t;
  if ((a.falloff || b.falloff) && !a.passing && !b.passing)
    return MathUtils.lerp(pathBlend(a, b, left), pathBlend(a, b, right), MathUtils.smoothstep(u, 0, 1));
  return pathBlend(a, b, MathUtils.lerp(left, right, u));
}

// Sparse path knots already carry velocity in the authored pose. Keep
// that curve as the zero-strength reference, including at foreign pins.
export function compileMomentum(points, momentum, path) {
  if (!momentum?.playback || !path) return tangents(points, momentum ?? path);
  const original = tangents(points, path);
  if (!original) return tangents(points, momentum);
  const angular = !!points[0].q;
  const planned = [];
  for (const p of points) p.plan = { ...p, velocity: undefined };
  // A foreign pin can split a generated segment. Sample just the nearest
  // pin on each side instead of allocating knots across long recordings.
  for (let i = 1; i < points.length; ++i) {
    const a = points[i - 1],
      b = points[i];
    planned.push(a.plan);
    if (!a.velocity && !b.velocity) continue;
    const pin = (t) => {
      const u = pathBlend(a, b, t);
      const value = angular ? a.q.clone().slerp(b.q, u) : a.p.clone().lerp(b.p, u);
      original(a, b, t, value);
      return { t, passing: true, placed: a.placed, [angular ? 'q' : 'p']: value };
    };
    const window = momentum.windows.get(a.step),
      right = window?.right,
      left = momentum.windows.get(b.step)?.left;
    if (right < b.t) a.plan.next = pin(right);
    if (right !== undefined && right === left) {
      // A single pin splits the segment into two moving spans. Give
      // both sides one slope, unless the pin itself borders a cut.
      b.plan.previous = a.plan.next;
      a.plan.next.step = window.rightStep;
      planned.push(a.plan.next);
    } else if (left > a.t) b.plan.previous = pin(left);
  }
  planned.push(points.at(-1).plan);
  const physical = tangents(planned, { ...momentum, strength: 1 });
  if (!physical) return original;
  const target = angular ? new Quaternion() : new Vector3();
  return (a, b, t, out, step) => {
    original(a, b, t, out);
    if (!a.plan || !b.plan) return;
    const left = t > b.plan.previous?.t ? b.plan.previous : a.plan,
      right = t < a.plan.next?.t ? a.plan.next : b.plan;
    if (!physical(left, right, t, target, step)) return;
    if (angular) out.slerp(target, momentum.strength);
    else out.lerp(target, momentum.strength);
  };
}

function tangents(points, momentum) {
  if (!momentum || points.length < 3) return;
  const { windows, strength, playback } = momentum;
  const angular = !!points[0].q;
  let active = false;
  // Only real passing keys carry velocity. Implicit capture fades, cuts,
  // and transitions between free FK and support fitting keep their easing.
  for (let i = 1; i + 1 < points.length; ++i) {
    const b = points[i],
      a = b.previous ?? points[i - 1],
      c = b.next ?? points[i + 1];
    if (a.placed !== b.placed || b.placed !== c.placed) continue;
    const window = windows.get(b.step);
    if (!window) continue;
    const { left, right, leftStep, rightStep } = window;
    // If another bone pins the interval, measure displacement to its
    // original eased pose. Time that displacement on the playback clock.
    const start = playback?.[leftStep] ?? left,
      center = playback?.[b.step] ?? b.t,
      end = playback?.[rightStep] ?? right;
    const l = center - start,
      r = end - center;
    const incoming = change(a, b).multiplyScalar(
      (playback ? 1 - pathBlend(a, b, left) : MathUtils.smoothstep(l, 0, b.t - a.t)) / l,
    );
    const outgoing = change(b, c).multiplyScalar(
      (playback ? pathBlend(b, c, right) : MathUtils.smoothstep(r, 0, c.t - b.t)) / r,
    );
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
    b.window = window;
    b.start = start;
    b.center = center;
    b.end = end;
    active = true;
  }
  if (!active) return;

  const delta = new Vector3(),
    turn = new Quaternion();
  return (a, b, t, out, step) => {
    // The cubic residual has unit slope at the passing key and zero
    // value and slope at its neighbor. Preserve every pin exactly.
    if (t === a.t) return;
    const now = playback?.[step] ?? t;
    const start = a.velocity && now < a.end;
    const end = b.velocity && now > b.start;
    if (!start && !end) return;
    if (playback) {
      const blend = MathUtils.lerp(pathBlend(a, b, t), playbackBlend(a, b, start, now), strength);
      if (angular) out.copy(a.q).slerp(b.q, blend);
      else out.copy(a.p).lerp(b.p, blend);
    }
    delta.setScalar(0);
    if (start)
      delta.addScaledVector(a.velocity, (now - a.center) * ((a.end - now) / (a.end - a.center)) ** 2);
    if (end)
      delta.addScaledVector(b.velocity, (now - b.center) * ((now - b.start) / (b.center - b.start)) ** 2);
    if (!angular) return out.add(delta);
    // Compose a local exponential so both sides have the same angular
    // velocity without interpolating Euler components across a wrap.
    const angle = delta.length();
    if (angle) {
      delta.multiplyScalar(Math.sin(angle) / angle);
      out.multiply(turn.set(delta.x, delta.y, delta.z, Math.cos(angle)));
    }
    return out;
  };
}
