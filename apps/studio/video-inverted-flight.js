import { massCenter } from './video-flight-fit.js';

const gravity = 9.81;
const clearance = 0.005;

// Bounded to the current shot. Leave one unmodified sample on each
// side to measure the change of velocity at the two supported keys.
function available(input, turn) {
  const { positions, rig, frames, stride, start, end, rate, turns } = input;
  const { first, last } = turn;
  const pads = rig.joints.flatMap((b, i) => (b.foot ? [3 * i + 1, 3 * i + 4] : []));
  const free = (i) => {
    const frame = frames[i];
    if (!frame?.image || frame.cut || frame.poseEdited || Number.isFinite(frame.weaponAngle)) return false;
    // A separate inverted interval may also have been unwound by the
    // caller. It must not become a support for this rotation.
    if (turns?.some((t) => (t.first !== first || t.last !== last) && t.first <= i && i <= t.last))
      return false;
    const row = i * stride;
    for (let k = row; k < row + stride; ++k) if (!(Math.abs(positions[k]) < 1000)) return false;
    return pads.some((k) => Math.abs(positions[row + k]) <= 0.0005);
  };
  if (first <= start || last >= end - 1) return;
  for (let i = first - 1; i <= last + 1; ++i) if (!free(i)) return;
  const extra = Math.floor(0.48 * rate);
  let low = first,
    high = last;
  while (low > Math.max(first - extra, start + 1) && free(low - 2)) --low;
  while (high < Math.min(last + extra, end - 2) && free(high + 2)) ++high;
  return { low, high };
}

// Rotate the solved pose about its loaded mass centre. During the
// search, only compute Y. Materialize a full trial for the winning
// interval, including the prop direction about the origin.
function rotate(input, i, centre, target, angle, trial, row) {
  const { positions: p, rig, stride } = input;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const { prop } = rig;
  const offset = i * stride;
  for (let j = 0; j < stride; j += 3) {
    const k = offset + j,
      axis = prop && j === stride - 3;
    const dx = p[k] - (axis ? 0 : centre[0]),
      dy = p[k + 1] - (axis ? 0 : centre[1]);
    const y = c * dy - s * dx + (axis ? 0 : target[1]);
    if (axis) {
      const socket = offset + 3 * prop.joint;
      const grip = target[1] + c * (p[socket + 1] - centre[1]) - s * (p[socket] - centre[0]);
      if (!(grip + y * prop.length > clearance)) return false;
    } else if (!(y > clearance)) return false;
    if (!trial) continue;
    const out = row + j;
    trial[out] = c * dx + s * dy + (axis ? 0 : target[0]);
    trial[out + 1] = y;
    trial[out + 2] = axis ? p[k + 2] : p[k + 2] + (target[2] - centre[2]);
    if (!(Math.max(Math.abs(trial[out]), Math.abs(trial[out + 1]), Math.abs(trial[out + 2])) < 1000))
      return false;
  }
  return true;
}

// A long tail, trunk or held tool can intersect the floor when rotated
// in the human flight time. Try the observed interval first, then the
// shortest available extension. Gravity and all link lengths stay fixed.
export function fitInvertedFlight(input, turn) {
  const { positions, rig, stride, rate, friction = 0.8, start, end, frames, masses } = input;
  const { first, last, angle } = turn;
  if (
    !(rate >= 15 && rate <= 36 && friction >= 0 && friction <= 2) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    !(end <= frames?.length && end * stride <= positions.length) ||
    masses?.length !== stride / 3 ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    last - first < 4 ||
    last - first > 1.2 * rate ||
    angle?.length !== last - first + 1 ||
    !angle.every((x, k) => Number.isFinite(x) && (!k || Math.abs(x - angle[k - 1]) < 1.65)) ||
    Math.abs(angle[0]) > 1e-5 ||
    Math.abs(Math.abs(angle.at(-1)) - 2 * Math.PI) > 1e-5 ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop))
  )
    return;
  const bounds = available(input, turn);
  if (!bounds) return;
  const { low, high } = bounds;
  const centres = Array.from({ length: high - low + 3 }, (_, i) => massCenter(input, low - 1 + i));
  const at = (i) => centres[i - low + 1];
  const fall = gravity / (rate * rate);
  const target = new Float64Array(3);
  const course = (a, b, i) => {
    const t = (i - a) / (b - a);
    for (let j = 0; j < 3; j++) target[j] = (1 - t) * at(a)[j] + t * at(b)[j];
    target[1] += 0.5 * fall * (i - a) * (b - i);
    return target;
  };
  // Ground impulse per unit mass times dt. Reject negative support
  // impulses, excessive impact speed and any violation of friction.
  function supported(i, dir, airborne) {
    const d = (j) => at(i - dir)[j] + airborne[j] - 2 * at(i)[j];
    const up = d(1) + fall;
    return up >= 0 && up * rate <= 8 && Math.hypot(d(0), d(2)) <= friction * up + 1e-6;
  }
  function attempt(a, b, blend, trial) {
    for (let i = a + 1; i < b; i++) {
      const observed = angle[Math.min(last, Math.max(first, i)) - first];
      const change = blend * ((angle.at(-1) * (i - a)) / (b - a) - observed);
      if (
        Math.abs(change) > 0.6 ||
        !rotate(input, i, at(i), course(a, b, i), observed + change, trial, (i - a) * stride)
      )
        return false;
    }
    return true;
  }
  const limit = Math.min(high - low, Math.floor(1.5 * rate));
  for (let n = last - first; n <= limit; n++) {
    const extra = n - (last - first);
    // Prefer measured timing and symmetric extension. Mix in uniform
    // rotation only to share the movement with the extra airborne keys.
    for (const blend of extra ? [0.15, 0.25, 0.4] : [0]) {
      for (let k = 0; k <= extra; k++) {
        // Visit the central split first, then alternate earlier/later.
        const left = Math.floor(extra / 2) + (k % 2 ? (k + 1) / 2 : -k / 2);
        const a = first - left,
          b = a + n;
        if (
          a < low ||
          b > high ||
          Math.abs(2 * left - extra) > 0.18 * rate ||
          !supported(a, 1, course(a, b, a + 1)) ||
          !supported(b, -1, course(a, b, b - 1)) ||
          !attempt(a, b, blend)
        )
          continue;
        const trial = positions.slice(a * stride, (b + 1) * stride);
        if (!attempt(a, b, blend, trial)) continue;
        const fitted = { ...input, positions: trial };
        if (!supported(a, 1, massCenter(fitted, 1)) || !supported(b, -1, massCenter(fitted, n - 1))) continue;
        positions.set(trial, a * stride);
        return { first: a, last: b };
      }
    }
  }
}
