import { Vector3 } from 'three';
import { landmark } from './retarget.js';

const gravity = 9.81;
const ground = 0.0005; // Preserve near-contact samples within half a millimetre.

// Native masses correspond to the point coordinates in metres. The last
// triplet of an armed pose stores a direction, not a world-space point.
export function massCenter({ rig, positions, stride, masses }, frame, out = new Float64Array(3)) {
  const row = frame * stride;
  let total = 0,
    x = 0,
    y = 0,
    z = 0;
  const n = rig.joints.length;
  for (let j = 0; j < n; ++j) {
    const k = row + 3 * j,
      m = masses[j];
    total += m;
    x += m * positions[k];
    y += m * positions[k + 1];
    z += m * positions[k + 2];
  }
  if (rig.prop) {
    const k = row + 3 * rig.prop.joint,
      axis = row + 3 * n;
    const half = rig.prop.length / 2,
      m = masses[n];
    total += m;
    x += m * (positions[k] + half * positions[axis]);
    y += m * (positions[k + 1] + half * positions[axis + 1]);
    z += m * (positions[k + 2] + half * positions[axis + 2]);
  }
  out[0] = x / total;
  out[1] = y / total;
  out[2] = z / total;
  return out;
}

function visible(frame, id) {
  const p = landmark(frame?.image, id);
  if (p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) >= 0.55) return p;
}

function observed({ frames, mode, markerHeight, aspect }, first, i, n, rising) {
  if (!frames) return rising;
  const frame = frames[first + i];
  if (mode === 'side' || mode === 'front')
    return (
      rising &&
      frame?.pair?.length === 2 &&
      frame.pair.every(
        (p) =>
          p?.x >= 0 &&
          p.x < markerHeight * aspect &&
          p.y >= 0 &&
          p.y < markerHeight &&
          (p.confidence ?? 1) >= 0.55,
      ) &&
      Math.hypot(frame.pair[0].x - frame.pair[1].x, frame.pair[0].y - frame.pair[1].y) > 0.002 * markerHeight
    );
  const seen = (id) => {
    const p = visible(frame, id);
    if (!p || rising) return !!p;
    // Tucking a large branch can suppress the destination COM rise.
    // Require independent lift of both hip and ankle in the source.
    const a = visible(frames[first], id),
      b = visible(frames[first + n], id);
    return a && b && a.y + (b.y - a.y) * (i / n) - p.y > 0.01;
  };
  return (seen(23) || seen(24)) && (seen(27) || seen(28));
}

// At a supported key the second difference is the change in COM velocity
// times dt. Constrain that change before fitting the interior. The ground
// impulse per kg, in the same units, adds g * dt² to the vertical component.
function edgeResidual(input, frame, step, shift, offset, verticalOnly) {
  const { start, end, frames, friction = 0.8, rate } = input;
  const outside = frame - step;
  if (outside < start || outside >= end || frames?.[Math.max(outside, frame)]?.cut) return new Vector3();
  const point = (i) => new Vector3().fromArray(massCenter(input, i));
  const old = point(outside)
    .add(point(frame + step))
    .addScaledVector(point(frame), -2);
  const desired = new Vector3().fromArray(shift, offset).add(old);
  if (verticalOnly) {
    // With fixed lateral motion, do not reduce the available normal
    // impulse or increase the magnitude of the velocity discontinuity.
    const dy = Math.min(Math.abs(old.y), Math.max(old.y, desired.y));
    return new Vector3(0, dy - desired.y, 0);
  }
  const bounded = desired.clone().clampLength(0, old.length());
  // Both bounds are convex, so mixing with the original stays safe.
  // An already infeasible impulse may improve, but must not worsen.
  const fall = gravity / (rate * rate);
  bounded.y = Math.max(bounded.y, Math.min(old.y, -fall));
  const excess = Math.max(0, Math.hypot(old.x, old.z) - friction * (old.y + fall));
  const lateral = Math.hypot(bounded.x, bounded.z);
  const budget = Math.max(0, friction * (bounded.y + fall) + excess);
  if (lateral > budget) {
    bounded.x *= budget / lateral;
    bounded.z *= budget / lateral;
  }
  return bounded.sub(desired);
}

// Two known supports determine a unique ballistic centre trajectory.
// Translating the entire pose by its COM residual minimizes the sum of
// mass-weighted squared point changes and leaves all link vectors intact.
function fitArc(input, first, last, result) {
  const { positions: p, rig, stride, strength, rate, frames } = input;
  const n = last - first,
    duration = n / rate;
  if (duration < 0.14 || duration > 1.2) return;
  const a = massCenter(input, first),
    b = massCenter(input, last);
  const lift = 0.5 * gravity * duration * duration;
  // No interior apex if even the best-fit launch or landing points away.
  if (Math.abs(b[1] - a[1]) >= lift) return;
  const error = new Float64Array(3 * (n + 1)),
    clearance = new Float64Array(n + 1),
    current = new Float64Array(3);
  // A marker measures a single angle. Respect the chosen root path
  // (fixed or planar) even when a heavy branch moves the body centre.
  const verticalOnly = input.mode === 'side' || input.mode === 'front';
  const size = 3 * rig.joints.length;
  let peak = 0,
    gain = 1,
    evidence = 0;
  const limit = Math.min(0.18, lift / 4);
  for (let i = 1; i < n; ++i) {
    const frame = first + i,
      row = frame * stride;
    if (frames?.[frame]?.poseEdited) return;
    // A hand, tail or the *tip* of the prop can still support the body.
    let low = Infinity;
    for (let j = row; j < row + size; j += 3) {
      low = Math.min(low, p[j + 1]);
      // Leave headroom for the translation in the AFVM coordinate range.
      if (Math.max(Math.abs(p[j]), p[j + 1], Math.abs(p[j + 2])) > 1000 - limit) return;
    }
    if (rig.prop) low = Math.min(low, p[row + 3 * rig.prop.joint + 1] + rig.prop.length * p[row + size + 1]);
    if (!(low > ground)) return;
    const t = i / n,
      rise = lift * t * (1 - t);
    massCenter(input, frame, current);
    const k = 3 * i;
    for (let axis = 0; axis < 3; ++axis) error[k + axis] = a[axis] + t * (b[axis] - a[axis]) - current[axis];
    if (verticalOnly) error[k] = error[k + 2] = 0;
    const rising = -error[k + 1] > Math.max(0.01, 0.15 * rise);
    if ((rising || low > Math.max(0.03, 0.5 * rise)) && observed(input, first, i, n, rising)) ++evidence;
    error[k + 1] += rise;
    clearance[i] = Math.max(0, low - ground - 1e-5);
  }
  // Reject tracking gaps and toe-off noise that did not lift the COM.
  if (2 * evidence <= n - 1 || !error.every(Number.isFinite)) return;
  const launch = edgeResidual(input, first, 1, error, 3, verticalOnly);
  const landing = edgeResidual(input, last, -1, error, 3 * (n - 1), verticalOnly);
  // With the two edge velocities fixed, the minimum squared acceleration
  // residual has zero fourth difference. This cubic is zero at 0 and n,
  // and equals the required corrections at 1 and n-1, respectively.
  const shift = error.slice();
  for (let i = 1; i < n; ++i) {
    const k = 3 * i;
    const w = (i * (n - i)) / ((n - 1) * (n - 2));
    for (let d = 0; d < 3; ++d)
      shift[k + d] += w * ((n - 1 - i) * launch.getComponent(d) + (i - 1) * landing.getComponent(d));
    const dy = shift[k + 1];
    if (dy < 0) gain = Math.min(gain, clearance[i] / -dy);
    peak = Math.max(peak, Math.hypot(shift[k], dy, shift[k + 2]));
  }
  if (!Number.isFinite(peak)) return;
  ++result.flights;
  // A single scale blends the entire arc without clipping individual keys.
  // Include both zero-offset endpoints in the 1.5 m/s correction limit.
  for (let k = 3; k < shift.length; k += 3) {
    const step = Math.hypot(
      shift[k] - shift[k - 3],
      shift[k + 1] - shift[k - 2],
      shift[k + 2] - shift[k - 1],
    );
    if (step > 0) gain = Math.min(gain, 1.5 / (rate * step));
  }
  if (peak > limit) gain = Math.min(gain, limit / peak);
  // An incompatible edge request can move the interior away from the
  // ballistic path. Accept only improvements in position and acceleration.
  let position = 0,
    acceleration = 0;
  for (let k = 3; k < shift.length - 3; ++k) {
    const delta = shift[k + 3] + shift[k - 3] - 2 * shift[k];
    const residual = error[k + 3] + error[k - 3] - 2 * error[k];
    position += shift[k] * (2 * error[k] - gain * shift[k]);
    acceleration += delta * (2 * residual - gain * delta);
  }
  if (position <= 0 || acceleration <= 0) gain = 0;
  gain *= strength;
  if (gain * peak > 1e-6) {
    for (let i = 1; i < n; ++i) {
      const row = (first + i) * stride,
        k = 3 * i;
      for (let j = row; j < row + size; j += 3) {
        p[j] += gain * shift[k];
        p[j + 1] += gain * shift[k + 1];
        p[j + 2] += gain * shift[k + 2];
      }
    }
    ++result.corrected;
    result.peak = Math.max(result.peak, gain * peak);
  }
  input.onFlight?.(first, last);
}

// The shot is half-open. Even on a looping take never infer a missing
// launch or landing from another shot or from the opposite end of a loop.
export function fitFlight(input) {
  const { rig, positions, stride, start, end, rate, strength, frames, masses, friction = 0.8 } = input;
  const result = { flights: 0, corrected: 0, peak: 0 };
  if (input.mode === 'upper' || strength === 0) return result;
  const n = rig.joints.length,
    prop = rig.prop;
  if (
    !(Number.isFinite(strength) && strength > 0 && strength <= 1) ||
    !(Number.isFinite(friction) && friction >= 0 && friction <= 2) ||
    !(Number.isFinite(rate) && rate > 0 && rate <= 1000) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    stride !== 3 * (n + Number(!!prop)) ||
    positions.length % stride ||
    end * stride > positions.length ||
    masses?.length !== stride / 3 ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    (prop &&
      !(
        Number.isInteger(prop.joint) &&
        prop.joint >= 0 &&
        prop.joint < n &&
        Number.isFinite(prop.length) &&
        prop.length > 0
      ))
  )
    throw new Error('Invalid flight correction data.');
  const pads = rig.joints.flatMap((joint, j) => (joint.foot && j + 1 < n ? [3 * j + 1] : []));
  let first;
  for (let i = start; i < end; ++i) {
    if (frames?.[i]?.cut) first = undefined;
    const row = i * stride;
    if (!pads.some((k) => Math.min(positions[row + k], positions[row + k + 3]) <= ground)) continue;
    if (first !== undefined && i - first >= 4) fitArc(input, first, i, result);
    first = i;
  }
  return result;
}
