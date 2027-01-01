import { defaults, MocapCorrectionError } from './core.js';
import { checkRecording, checkedLanding } from './glb.js';
import { massCenter } from './video-flight-fit.js';
import { recordingInterval } from './recording-limits.js';

const contact = 0.0005;
const timeTolerance = 1e-10;
const freeAxis = 1,
  constrainedAxis = 2;
const floorAt = (s, x) =>
  s.landing && (x - s.landing.edge) * s.landing.direction >= 0 ? s.landing.height : 0;
const length = (p, j, a) => Math.hypot(p[j] - p[a], p[j + 1] - p[a + 1], p[j + 2] - p[a + 2]);
const travel = (p, j, a) => Math.hypot(p[j] - p[a], p[j + 2] - p[a + 2]);

function prepare(core, source, edited, keys, options) {
  checkRecording(source);
  const { count, take } = source;
  const landing = checkedLanding(source.landing, count);
  const { strength = 1, friction = take.physics?.friction ?? defaults.friction } = options;
  const fail = () => {
    throw new Error('Invalid recorded physics input.');
  };
  if (!Number.isFinite(strength) || strength < 0 || strength > 1 || !Array.isArray(keys)) fail();
  const physics = { ...defaults, ...take.physics, friction };
  core.load({ ...take, physics });
  const rig = core.stance(physics.load);
  const { joints, prop } = rig;
  const n = joints.length;
  const stride = 3 * (n + Number(!!prop));
  const original = source.track.positions;
  const input = edited instanceof Float32Array ? edited : edited?.track?.positions;
  if (
    source.rig.joints.length !== n ||
    !!source.rig.prop !== !!prop ||
    !(input instanceof Float32Array && original instanceof Float32Array) ||
    original.length !== count * stride ||
    input.length !== original.length
  )
    fail();
  const rest = joints.map(({ parent, p }, j) => (j ? p.distanceTo(joints[parent].p) : 0));
  const pads = [],
    stance = new Uint8Array(n);
  let scale = 0;
  for (let j = 0; j < n; j++) {
    if (joints[j].parent !== source.rig.joints[j].parent) fail();
    if (!joints[j].foot) continue;
    pads.push(j);
    scale = Math.max(scale, (rest[j - 1] + rest[j - 2]) / 0.927);
  }
  if (!pads.length) fail();
  scale = Math.max(0.25, Math.min(2, scale));
  const times =
    source.times ?? Float64Array.from({ length: count }, (_, i) => (i * source.rig.duration) / (count - 1));
  if (edited?.times && (edited.times.length !== count || !times.every((t, i) => edited.times[i] === t)))
    fail();
  const pin = new Uint8Array(count);
  pin[0] = pin[count - 1] = 1;
  for (const key of keys) {
    if (!Number.isInteger(key?.step) || key.step < 0 || key.step >= count) fail();
    pin[key.step] = 1;
  }
  const s = {
    rig,
    pads,
    // A retimed automatic pass will fit the complete plant interval.
    // Local anchors on a variable clock can alternate which heel wins,
    // leaving a false step in what was one stationary contact.
    deferAnchors: !!source.poseTimes && options.autoPhysics === true,
    continuous: recordingInterval(source),
    stance,
    times,
    stride,
    original,
    input,
    count,
    landing,
    strength,
    friction,
    scale,
    rest,
    pin,
    masses: core.mocapMasses(),
    positions: input.slice(),
  };
  // Check the packed rows against the loaded skeleton before requesting any
  // WASM work. Never treat a prop axis as an additional world-space joint.
  for (const p of original === input ? [input] : [original, input]) {
    for (let row = 0; row < p.length; row += stride) {
      for (let j = 0; j < n; j++) {
        const k = row + 3 * j;
        if (!(Math.max(Math.abs(p[k]), Math.abs(p[k + 1]), Math.abs(p[k + 2])) <= 1000)) fail();
        if (j) {
          const span = length(p, k, row + 3 * joints[j].parent);
          if (!(span > 0 && Math.abs(span - rest[j]) < 0.0002)) fail();
        }
      }
      const a = row + n * 3;
      if (prop && !(Math.abs(Math.hypot(p[a], p[a + 1], p[a + 2]) - 1) < 1e-5)) fail();
    }
  }
  // Preserve actual flight and the samples immediately around take-off
  // and touchdown. The source already includes gravity. Never add it twice.
  for (let i = 0; i < count; i++) {
    const supported = (p) =>
      pads.some((j) => {
        const k = i * stride + 3 * j;
        return p[k + 1] - floorAt(s, p[k]) <= contact || p[k + 4] - floorAt(s, p[k + 3]) <= contact;
      });
    if (!supported(original) || !supported(input) || (landing && i > landing.first && i < landing.last))
      pin.fill(1, Math.max(0, i - 1), i + 2);
  }
  return s;
}

// Minimize the time integral of squared acceleration added by the edits.
// Each interior time cell measures the difference in incoming and outgoing
// residual velocity. Its row of coefficients is [1/L, -1/L-1/R, 1/R].
// A change to sample i affects at most three rows. Sum their weighted
// normal equations and solve only for sample i, holding its neighbors fixed.
function relaxation(s, i) {
  const { times, stride, input, original, positions } = s;
  const weights = [0, 0, 0, 0, 0];
  for (let q = Math.max(1, i - 1); q <= Math.min(s.count - 2, i + 1); q++) {
    const left = times[q] - times[q - 1],
      right = times[q + 1] - times[q];
    if (!s.continuous(left) || !s.continuous(right)) continue;
    const gain = q === i ? -1 / left - 1 / right : q < i ? 1 / right : 1 / left;
    const scale = gain / (left + right);
    const index = q - i + 2;
    weights[index - 1] += scale / left;
    weights[index] -= scale * (1 / left + 1 / right);
    weights[index + 1] += scale / right;
  }
  // The center is always the unmodified edit. For acceptance, the left
  // neighbors may include previously accepted corrections.
  return (k) => {
    let value = 0;
    for (let j = 0; j < 5; j++) {
      if (weights[j] === 0) continue;
      const a = k + (j - 2) * stride;
      const point = j === 2 ? input[a] : positions[a];
      value += weights[j] * (point - original[a]);
    }
    return -value / weights[2];
  };
}

// Motion capture noise is measured in world space. A short leg at high
// frame rates can exceed its quiet-stance speed on a few millimetres of
// jitter. Only relax that limit for a rigid, near-zero-net excursion of
// the whole foot in both banks. Pivots, rolls and travel stay excluded.
function quietFoot(s, pad, left, right) {
  const { stride: d, scale } = s;
  const noise = Math.min(0.004, 0.012 * scale);
  const banks = s.input === s.original ? [s.input] : [s.original, s.input];
  let quiet = true;
  for (const p of banks) {
    for (const j of [pad, pad + 3]) {
      for (const k of [j - d, j, j + d]) {
        if (floorAt(s, p[k]) !== 0 || (j === pad && Math.abs(p[k + 1]) > contact)) return false;
      }
      if (length(p, j, j - d) > 0.22 * left * scale || length(p, j, j + d) > 0.22 * right * scale)
        quiet = false;
    }
  }
  if (quiet) return true;
  if (Math.max(left, right) > 0.05 + timeTolerance) return false;
  for (const p of banks) {
    for (const j of [pad, pad + 3]) {
      if (length(p, j - d, j + d) > 0.0002 || length(p, j, j - d) > noise || length(p, j, j + d) > noise)
        return false;
    }
    for (const k of [pad - d, pad + d]) {
      const turn = (c) => p[k + 3 + c] - p[k + c] - (p[pad + 3 + c] - p[pad + c]);
      if (Math.hypot(turn(0), turn(1), turn(2)) > 0.0002) return false;
    }
  }
  return true;
}

function guide(s, i, p, row, anchors, base, affected) {
  const { original: o, input: b, stride: d, times, rig, stance, scale } = s;
  const at = i * d,
    left = times[i] - times[i - 1],
    right = times[i + 1] - times[i];
  if (!s.continuous(left) || !s.continuous(right)) return false;
  // Keep the entire support chain intact while allowing residual
  // correction on a swinging leg (including quadruped forelimbs).
  stance.fill(0);
  for (const pad of s.pads) {
    const k = at + 3 * pad;
    if (b[k + 1] - floorAt(s, b[k]) <= contact || b[k + 4] - floorAt(s, b[k + 3]) <= contact)
      for (let j = pad + 1; j >= 0; j = rig.joints[j].parent) stance[j] = 1;
  }
  const residual = relaxation(s, i);
  let active = false;
  for (let j = 1; j < rig.joints.length; j++) {
    const a = 3 * j,
      parent = 3 * rig.joints[j].parent;
    const k = at + a,
      h = at + parent;
    // The native guide handles floor penetration and contact. Keep the
    // explicit pose edits on keyed samples, even when they are infeasible.
    if (b[k + 1] < -1e-6) {
      affected[j] = constrainedAxis;
      active = true;
    }
    if (stance[j]) continue;
    let norm = 0,
      delta = 0;
    for (let c = 0; c < 3; c++) {
      const v = b[k + c] - b[h + c];
      const edit = v - (o[k + c] - o[h + c]);
      const value = v + 0.25 * (residual(k + c) - residual(h + c));
      p[row + a + c] = value;
      norm += value * value;
      delta += edit * edit;
    }
    const changed = delta > 1e-14 && norm > 1e-12;
    if (changed && !affected[j]) affected[j] = freeAxis;
    const ratio = changed ? length(b, k, h) / Math.sqrt(norm) : 1;
    for (let c = 0; c < 3; c++) {
      const axis = changed ? ratio * p[row + a + c] : b[k + c] - b[h + c];
      p[row + a + c] = p[row + parent + c] + axis;
    }
    active ||= changed;
  }
  if (s.deferAnchors) return active;
  const f = left / (left + right);
  // Require a planted pad and a quiet toe. A raised toe is valid on a
  // planted heel. Preserve its measured pitch, even when the solver
  // suggests flattening it. Native anchors live only on the low plane.
  for (const [slot, pad] of s.pads.entries()) {
    const k = at + 3 * pad;
    if (!quietFoot(s, k, left, right)) continue;
    const hx = b[k + 3] - b[k],
      hz = b[k + 5] - b[k + 2],
      span = Math.hypot(hx, hz);
    if (span < 1e-5) continue;
    const jitter = (a) => (1 - f) * b[a - d] + f * b[a + d] - b[a];
    const dx = jitter(k),
      dz = jitter(k + 2);
    if (Math.hypot(dx, dz) < 1e-6) continue;
    // Half the interpolation residual removes alternating jitter without
    // reversing its sign. Constant-velocity drift is left untouched.
    const weight = Math.min(0.5, (0.012 * scale) / Math.hypot(dx, dz));
    anchors.set([b[k] + weight * dx, b[k + 2] + weight * dz, hx / span, hz / span, 1], base + slot * 5);
    affected.fill(constrainedAxis, pad - 2, pad + 1);
    active = true;
  }
  return active;
}

// A grounded paw cannot be improved by making either end slip more.
// Compare the stored result against both adjacent edges. The left edge may
// have been accepted already. The right edge is still the original edit.
function slip(s, p, i, reference) {
  const { input: b, stride: d, times } = s;
  let peak = 0;
  for (const pad of s.pads) {
    for (const j of [pad, pad + 1]) {
      const k = i * d + 3 * j;
      if (b[k + 1] - floorAt(s, b[k]) > contact) continue;
      if (p[k + 1] - floorAt(s, p[k]) > contact) return Infinity;
      for (const side of reference ? [-1, 1] : [-1]) {
        if (i + side < 0 || i + side >= s.count) continue;
        const dt = Math.abs(times[i + side] - times[i]);
        if (!s.continuous(dt)) continue;
        const a = k + side * d;
        if (b[a + 1] - floorAt(s, b[a]) > contact) continue;
        const travelNow = travel(p, k, a);
        if (reference && travelNow > travel(b, k, a)) return Infinity;
        peak = Math.max(peak, travelNow / dt);
      }
    }
  }
  return peak;
}

// Ground reaction per unit mass integrated over the Voronoi time cell.
// Do not increase the required impulse outside the Coulomb cone.
function deficit(s, centers, i) {
  const a = s.times[i] - s.times[i - 1],
    b = s.times[i + 1] - s.times[i];
  if (!s.continuous(a) || !s.continuous(b)) return 0;
  const impulse = (j) => (centers[j + 3] - centers[j]) / b - (centers[j] - centers[j - 3]) / a;
  const k = 3 * i,
    normal = impulse(k + 1) + (9.81 * (a + b)) / 2;
  return Math.max(-normal, Math.hypot(impulse(k), impulse(k + 2)) - s.friction * normal, 0);
}

function accept(s, i, stats) {
  const {
    input: b,
    positions: p,
    rig: { joints, prop },
    stride: d,
    scale,
  } = s;
  const at = i * d;
  let maximum = 0;
  for (let j = 1; j < joints.length; j++) {
    const k = at + 3 * j,
      parent = at + joints[j].parent * 3;
    const shift = Math.hypot(p[k] - b[k], p[k + 1] - b[k + 1], p[k + 2] - b[k + 2]);
    maximum = Math.max(maximum, shift);
    if (
      !(
        Math.max(Math.abs(p[k]), Math.abs(p[k + 1]), Math.abs(p[k + 2])) <= 1000 &&
        shift <= 0.032 * scale * s.strength &&
        Math.abs(length(p, k, parent) - s.rest[j]) < 0.0002 &&
        p[k + 1] - floorAt(s, p[k]) >= Math.min(0, b[k + 1] - floorAt(s, b[k])) - 1e-6
      )
    )
      return false;
  }
  if (maximum < 1e-7 || !Number.isFinite(slip(s, p, i, true))) return false;
  if (prop) {
    const h = at + 3 * prop.joint,
      axis = at + 3 * joints.length;
    const clear = (v) => v[h + 1] + v[axis + 1] * prop.length - floorAt(s, v[h] + v[axis] * prop.length);
    if (clear(p) < Math.min(0, clear(b)) - 1e-6) return false;
  }
  const center = massCenter(s, i);
  const k = 3 * i;
  if (Math.hypot(...center.map((v, c) => v - s.originalCenters[k + c])) > 0.002 * scale) return false;
  s.centers.set(center, k);
  for (let q = Math.max(1, i - 1); q <= Math.min(s.count - 2, i + 1); q++) {
    if (deficit(s, s.centers, q) > deficit(s, s.originalCenters, q) + 1e-5) {
      s.centers.set(s.originalCenters.subarray(k, k + 3), k);
      return false;
    }
  }
  stats.maxCorrection = Math.max(stats.maxCorrection, maximum);
  stats.changed++;
  return true;
}

// Projection, Float32 storage or a rejected neighbor can turn a valid
// guide into an isolated kink. For a quadratic with its minimum at u,
// moving by v changes the energy by v*(v-2u) times the same positive
// diagonal coefficient on every coordinate. Require a nonincrease on
// edited free limbs. Ground contacts have a separate slip constraint.
function smoother(s, i, affected) {
  if (!affected.includes(freeAxis)) return true;
  const ideal = relaxation(s, i);
  let change = 0;
  for (let j = 1; j < affected.length; j++) {
    if (affected[j] !== freeAxis) continue;
    for (let c = 0; c < 3; c++) {
      const k = i * s.stride + 3 * j + c;
      const v = s.positions[k] - s.input[k];
      change += v * (v - 2 * ideal(k));
    }
  }
  return change <= 1e-16;
}

// Retain the original root and prop axis exactly. Follow the simulated
// directions, restoring each recorded link length before Float32 storage.
function apply(s, i, simulated, guideRows, affected, row, stats) {
  const {
    input: b,
    positions: p,
    stride: d,
    rig: { joints },
    strength,
  } = s;
  const at = i * d;
  for (let j = 1; j < joints.length; j++) {
    const a = 3 * j,
      h = 3 * joints[j].parent,
      k = at + a,
      parent = at + h;
    if (
      !affected[j] &&
      b[parent] === p[parent] &&
      b[parent + 1] === p[parent + 1] &&
      b[parent + 2] === p[parent + 2]
    )
      continue;
    const vector = (v, c) => v[row + a + c] - v[row + h + c];
    let x = b[k] - b[parent],
      y = b[k + 1] - b[parent + 1],
      z = b[k + 2] - b[parent + 2];
    if (affected[j]) {
      // Use the full solve for contacts and clearance. For an edited free
      // limb, bound constraint noise to the size of the guide correction.
      let target = simulated;
      if (affected[j] === freeAxis) {
        const delta = Math.hypot(
          vector(guideRows, 0) - x,
          vector(guideRows, 1) - y,
          vector(guideRows, 2) - z,
        );
        const noise = (c) => vector(simulated, c) - vector(guideRows, c);
        if (Math.hypot(noise(0), noise(1), noise(2)) > delta) target = guideRows;
      }
      x += strength * (vector(target, 0) - x);
      y += strength * (vector(target, 1) - y);
      z += strength * (vector(target, 2) - z);
    }
    const norm = Math.hypot(x, y, z);
    if (!(norm > 1e-8)) return false;
    const radius = length(b, k, parent);
    let ratio = radius / norm;
    // Interpolating two safe orientations can make a planted heel dip
    // below the floor. Keep the ground height and solve the horizontal
    // radius of the same rod instead of clipping a single coordinate.
    const floor = floorAt(s, p[parent] + ratio * x);
    const dy = floor - p[parent + 1];
    if (y * ratio < dy && Math.abs(dy) <= radius && Math.hypot(x, z) > 1e-8) {
      ratio = Math.sqrt(Math.max(0, radius * radius - dy * dy)) / Math.hypot(x, z);
      p[k + 1] = floor;
    } else p[k + 1] = p[parent + 1] + ratio * y;
    p[k] = p[parent] + ratio * x;
    p[k + 2] = p[parent + 2] + ratio * z;
  }
  return smoother(s, i, affected) && accept(s, i, stats);
}

// A native solve is transactional. If one interval cannot be simulated,
// bisect the window and leave only the offending interval as authored.
function solve(core, s, start, end, dt, stats) {
  const { input, stride: d, positions, pin } = s;
  const samples = end - start + 1,
    width = 5 * s.pads.length,
    n = s.rig.joints.length;
  const batch = input.slice(start * d, (end + 1) * d);
  const anchors = new Float64Array(samples * width);
  const affected = new Uint8Array(samples * n);
  const mask = (j) => affected.subarray(j * n, (j + 1) * n);
  const active = [];
  for (let j = 1; j < samples; j++)
    if (!pin[j + start] && guide(s, j + start, batch, j * d, anchors, j * width, mask(j))) active.push(j);
  if (!active.length) return;
  const guideRows = batch.slice();
  try {
    const { ticks, normalImpulse } = core.correctMocap(batch, anchors, dt);
    stats.ticks += ticks;
    stats.normalImpulse += normalImpulse;
  } catch (error) {
    if (!(error instanceof MocapCorrectionError)) throw error;
    if (samples <= 2) stats.skipped++;
    else {
      const middle = Math.floor((start + end) / 2);
      solve(core, s, start, middle, dt, stats);
      solve(core, s, middle, end, dt, stats);
    }
    return;
  }
  for (const j of active) {
    const i = start + j;
    if (!apply(s, i, batch, guideRows, mask(j), j * d, stats))
      positions.set(input.subarray(i * d, (i + 1) * d), i * d);
  }
}

export function correctClipPhysics(core, source, edited, keys = [], options = {}) {
  const s = prepare(core, source, edited, keys, options);
  const { count, times, pin, input, positions } = s;
  const stats = {
    ticks: 0,
    normalImpulse: 0,
    maxCorrection: 0,
    changed: 0,
    protected: 0,
    skipped: 0,
    slipBefore: 0,
    slipAfter: 0,
  };
  s.centers = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    if (pin[i]) stats.protected++;
    massCenter(s, i, s.centers.subarray(3 * i, 3 * i + 3));
    stats.slipBefore = Math.max(stats.slipBefore, slip(s, input, i, false));
  }
  s.originalCenters = s.centers.slice();

  // Bound scratch space and preserve the original clock. A variable-rate
  // recording gets one native interval per distinct duration, never an
  // average dt. Overlap one row to initialize each new native solve.
  for (let start = 0; start < count - 1 && s.strength > 0; ) {
    let end = start + 1;
    const dt = times[end] - times[start];
    while (end + 1 < count && end - start < 256 && Math.abs(times[end + 1] - times[end] - dt) < timeTolerance)
      end++;
    if (dt < 0.001 - timeTolerance || dt > 1 + timeTolerance) {
      stats.skipped += end - start;
      start = end;
      continue;
    }
    // Subtracting decimal timestamps can put a nominal 1 ms interval a
    // few ulps below the native minimum. Do not drop that interval.
    solve(core, s, start, end, Math.max(0.001, Math.min(1, dt)), stats);
    start = end;
  }
  for (let i = 0; i < count; i++) stats.slipAfter = Math.max(stats.slipAfter, slip(s, positions, i, false));
  return { positions, stats };
}
