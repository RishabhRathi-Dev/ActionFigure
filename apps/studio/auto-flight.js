import { Vector3 } from 'three';
import { clipFloor } from './clip-placement.js';
import { massCenter } from './video-flight-fit.js';
import { recordingInterval } from './recording-limits.js';

const contact = 0.0005;
const center = (s, i) => new Vector3().fromArray(massCenter(s, i));
const velocity = (a, b, dt) => b.clone().sub(a).divideScalar(dt);

// A raised heel can still be supported on its toe. A hand, tail or weapon
// touching the floor interrupts the run without supplying a launch point.
function clearance(s, p, row) {
  let low = Infinity;
  const { joints, prop } = s.rig;
  for (let j = 0; j < joints.length; j++) {
    const k = row + 3 * j;
    low = Math.min(low, p[k + 1] - clipFloor(s, { x: p[k] }));
  }
  if (prop) {
    const axis = row + 3 * joints.length,
      k = row + 3 * prop.joint;
    const x = p[k] + prop.length * p[axis];
    low = Math.min(low, p[k + 1] + prop.length * p[axis + 1] - clipFloor(s, { x }));
  }
  return low;
}

// Recover a local flight from an imported bank without force samples.
// Require actual sole contacts at both ends, clear space under the whole
// rig in between, and a visible rise and fall. Never scan across a cut.
export function sampledFlightAt(source, step) {
  const {
    rig,
    count,
    times,
    track: { positions: p },
  } = source;
  const stride = p.length / count;
  const state = { rig, stride, landing: source.landing };
  const continuous = recordingInterval(source);
  if (clearance(state, p, step * stride) <= contact) return;
  const supports = rig.joints.flatMap((j, i) => (j.foot ? [3 * i, 3 * i + 3] : []));
  let apex = step;
  const y = (i) => p[i * stride + 1];
  function side(sign) {
    for (let i = step + sign; i >= 0 && i < count; i += sign) {
      const dt = Math.abs(times[i] - times[i - sign]);
      if (!continuous(dt) || Math.abs(times[i] - times[step]) > 1.5) return;
      if (clearance(state, p, i * stride) <= contact) {
        if (
          supports.some((offset) => {
            const k = i * stride + offset;
            return Math.abs(p[k + 1] - clipFloor(state, { x: p[k] })) <= contact;
          })
        )
          return i;
        return;
      }
      if (y(i) > y(apex)) apex = i;
    }
  }
  const takeoff = side(-1),
    landing = side(1);
  if (takeoff === undefined || landing === undefined) return;
  const duration = times[landing] - times[takeoff];
  if (duration < 0.14 || duration > 1.5 || apex - takeoff < 2 || landing - apex < 2) return;
  if (y(apex) > Math.max(y(takeoff), y(landing)) + 0.015 && clearance(state, p, apex * stride) > 0.01)
    return { takeoff, apex, landing };
}

// The contact impulse per unit mass is a velocity jump plus the gravity
// integrated over the time cell. Preserve the incoming/outgoing velocity
// unless the fit reduces the discontinuity without worsening traction.
function freeEdge(s, i, side, shift) {
  const outside = i - side;
  if (outside < 0 || outside >= s.count || s.pin?.[i + side]) return false;
  const point = center(s, i);
  const a = Math.abs(s.times[i] - s.times[outside]),
    b = Math.abs(s.times[i] - s.times[i + side]);
  if (!s.continuous(a)) return false;
  const jump = velocity(point, center(s, outside), a).add(velocity(point, center(s, i + side), b));
  const next = jump.clone().addScaledVector(shift, 1 / b);
  const deficit = (v) => {
    const normal = v.y + (s.gravity * (a + b)) / 2;
    return Math.max(0, -normal, Math.hypot(v.x, v.z) - s.friction * normal);
  };
  return next.lengthSq() <= jump.lengthSq() && deficit(next) <= deficit(jump);
}

// The ballistic curve is fixed by the two supports and gravity. At locked
// samples preserve its measured residual. The natural cubic through these
// residuals minimizes integrated squared acceleration error between pins.
function pinnedResidual(times, knots) {
  for (const k of knots) k.acc = new Vector3();
  knots[0].factor = 0;
  for (let j = 1; j < knots.length - 1; j++) {
    const prev = knots[j - 1],
      k = knots[j],
      next = knots[j + 1];
    const a = times[k.i] - times[prev.i],
      b = times[next.i] - times[k.i];
    const divisor = 2 * (a + b) - a * prev.factor;
    k.factor = b / divisor;
    k.acc
      .copy(velocity(k.value, next.value, b))
      .sub(velocity(prev.value, k.value, a))
      .multiplyScalar(6)
      .addScaledVector(prev.acc, -a)
      .divideScalar(divisor);
  }
  for (let j = knots.length - 2; j > 0; j--) knots[j].acc.addScaledVector(knots[j + 1].acc, -knots[j].factor);
  let j = 1;
  return (i) => {
    while (i > knots[j].i) j++;
    const left = knots[j - 1],
      right = knots[j];
    if (i === right.i) return right.value;
    const h = times[right.i] - times[left.i];
    const u = (times[i] - times[left.i]) / h,
      v = 1 - u;
    return left.value
      .clone()
      .lerp(right.value, u)
      .addScaledVector(left.acc, ((v * v * v - v) * h * h) / 6)
      .addScaledVector(right.acc, ((u * u * u - u) * h * h) / 6);
  };
}

// Check the actual stored path. Translation rounding, a sparse clock or
// conflicting keys must not introduce a new acceleration spike or jerk.
function error(times, first, residual) {
  let position = 0,
    acceleration = 0,
    jerk = 0,
    peak = 0,
    previous;
  for (let j = 1; j < residual.length - 1; j++) {
    const i = first + j,
      a = times[i] - times[i - 1],
      b = times[i + 1] - times[i];
    const value = velocity(residual[j], residual[j + 1], b)
      .sub(velocity(residual[j - 1], residual[j], a))
      .multiplyScalar(2 / (a + b));
    position += residual[j].lengthSq() * (a + b);
    acceleration += value.lengthSq() * (a + b);
    peak = Math.max(peak, value.lengthSq());
    if (previous) jerk += value.distanceToSquared(previous) / a;
    previous = value;
  }
  return { position, acceleration, jerk, peak };
}

function fit(s, first, last) {
  const { times, positions, stride, gravity, rig } = s;
  const duration = times[last] - times[first];
  if (last - first < 4 || duration < 0.14 || duration > 1.5) return false;
  const a = center(s, first),
    b = center(s, last);
  const lift = 0.5 * gravity * duration * duration;
  if (Math.abs(a.y - b.y) >= lift) return false;
  const ideal = [],
    residual = [],
    knots = [];
  let evidence = 0,
    top = -Infinity,
    edgeRise = 0,
    peakRise = 0;
  for (let i = first; i <= last; i++) {
    const u = (times[i] - times[first]) / duration;
    const line = a.clone().lerp(b, u),
      actual = center(s, i);
    const rise = lift * u * (1 - u);
    const height = actual.y - line.y;
    if (height > Math.max(0.01, 0.15 * rise)) evidence++;
    if (i === first + 1 || i === last - 1) edgeRise = Math.max(edgeRise, height);
    peakRise = Math.max(peakRise, height);
    top = Math.max(top, actual.y);
    line.y += rise;
    ideal.push(line);
    const shift = line.clone().sub(actual);
    residual.push(shift);
    if (i === first || i === last || s.pin?.[i]) knots.push({ i, value: shift });
  }
  // A constant offset over a missing stretch is not a visible apex.
  if (evidence * 2 <= last - first - 1 || top - Math.max(a.y, b.y) < 0.01 || peakRise - edgeRise < 0.004)
    return false;
  const solve = () => {
    const spline = pinnedResidual(times, knots);
    return residual.map((delta, j) => delta.clone().sub(spline(first + j)));
  };
  let shifts = solve();
  // If the unconstrained fit would worsen a support impulse, pin the
  // adjacent airborne samples as well, retaining both edge velocities.
  if (!freeEdge(s, first, 1, shifts[1]) || !freeEdge(s, last, -1, shifts.at(-2))) {
    if (!s.pin?.[first + 1]) knots.splice(1, 0, { i: first + 1, value: residual[1] });
    if (!s.pin?.[last - 1]) knots.splice(-1, 0, { i: last - 1, value: residual.at(-2) });
    shifts = solve();
  }
  let peak = 0,
    gain = 1;
  for (let j = 1; j < shifts.length; j++) {
    const i = first + j,
      shift = shifts[j];
    peak = Math.max(peak, shift.length());
    const speed = shift.distanceTo(shifts[j - 1]) / (times[i] - times[i - 1]);
    if (speed) gain = Math.min(gain, (i === first + 1 || i === last ? 0.25 : 1.5) / speed);
    if (shift.y < 0) gain = Math.min(gain, (clearance(s, positions, i * stride) - contact - 1e-5) / -shift.y);
  }
  if (peak < 0.00005) return false;
  gain = s.strength * Math.min(gain, Math.min(0.12, lift / 4) / peak);
  if (!(gain * peak > 1e-6)) return false;
  const fitted = positions.slice(first * stride, (last + 1) * stride);
  const trial = { ...s, positions: fitted };
  for (let i = first + 1; i < last; i++) {
    if (s.pin?.[i]) continue;
    const j = i - first,
      row = j * stride,
      shift = shifts[j];
    if (shift.lengthSq() < 1e-20) continue;
    for (let k = row; k < row + 3 * rig.joints.length; k += 3) {
      fitted[k] += gain * shift.x;
      fitted[k + 1] += gain * shift.y;
      fitted[k + 2] += gain * shift.z;
      if (Math.max(Math.abs(fitted[k]), Math.abs(fitted[k + 1]), Math.abs(fitted[k + 2])) > 1000)
        return false;
    }
    if (!(clearance(s, fitted, row) > contact)) return false;
  }
  const before = error(times, first, residual);
  const after = error(
    times,
    first,
    ideal.map((point, i) => point.sub(center(trial, i))),
  );
  if (
    !(
      after.position < before.position &&
      after.acceleration < before.acceleration &&
      after.peak <= before.peak &&
      after.jerk <= before.jerk + 1e-6
    )
  )
    return false;
  positions.set(fitted, first * stride);
  return true;
}

// Operates only on the caller's detached world bank. Never borrow a launch
// or landing from the opposite end of a loop or across a timing gap.
export function fitAutoFlights(
  source,
  positions,
  {
    pin,
    masses,
    times = source.times,
    strength = 1,
    gravity = 9.81,
    friction = source.take?.physics?.friction ?? 0.8,
  },
) {
  if (strength === 0 || gravity === 0) return 0;
  const { rig, count, landing } = source;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  if (
    !(
      positions instanceof Float32Array &&
      positions.length === stride * count &&
      times?.length === count &&
      masses?.length === stride / 3 &&
      masses.every((m) => Number.isFinite(m) && m > 0) &&
      Number.isFinite(friction) &&
      friction >= 0 &&
      (!pin || pin.length === count) &&
      strength > 0 &&
      strength <= 1 &&
      gravity > 0 &&
      gravity <= 30
    )
  )
    throw new Error('Invalid flight samples.');
  const s = {
    rig,
    count,
    landing,
    stride,
    positions,
    pin,
    masses,
    times,
    continuous: recordingInterval(source),
    strength,
    gravity,
    friction,
  };
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [3 * i, 3 * i + 3] : []));
  let first,
    corrected = 0;
  for (let i = 0; i < count; i++) {
    const dt = times[i] - times[i - 1];
    if (!s.continuous(dt)) first = undefined;
    const row = i * stride;
    if (
      pads.some((offset) => {
        const k = row + offset;
        return Math.abs(positions[k + 1] - clipFloor(s, { x: positions[k] })) <= contact;
      })
    ) {
      if (first !== undefined && fit(s, first, i)) corrected++;
      first = i;
    } else if (first !== undefined && !(clearance(s, positions, row) > contact)) first = undefined;
  }
  return corrected;
}
