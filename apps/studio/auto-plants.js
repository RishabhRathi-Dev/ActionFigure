import { Vector3 } from 'three';
import { heldContact } from './clip-contacts.js';
import { clipFloor } from './clip-placement.js';
import { fitClipSupports } from './clip-support.js';
import { recordingInterval } from './recording-limits.js';

const contact = 0.0005;
const travel = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]);
const smooth = (t) => (t >= 1 ? 1 : t * t * (3 - 2 * t));

// A plant occupies one floor plane. Never join both sides of a step, a
// roll onto the toes, or a change in which end of the foot bears weight.
function surface(s, p, k) {
  const floor = s.floor({ x: p[k] });
  if (s.floor({ x: p[k + 3] }) !== floor || Math.min(p[k + 1], p[k + 4]) < floor - contact) return 0;
  const heel = Math.abs(p[k + 1] - floor) <= contact;
  const toe = Math.abs(p[k + 4] - floor) <= contact;
  return heel || toe ? (floor ? 4 : 0) + Number(heel) + 2 * Number(toe) : 0;
}

// A pair of opposite measurement errors can exceed the quiet speed by
// several times. Classify edges as a break (0), quiet (1) or provisional
// (2) until the whole hold is known.
function continuity(s, k, i) {
  const dt = s.poseTimes[i] - s.poseTimes[i - 1];
  if (s.cut[i]) return 0;
  const limit = Math.max(Math.min(0.004, 0.012 * s.scale), 0.18 * s.scale * dt) + 1e-6;
  let distance = 0;
  for (const p of s.banks) {
    if (p !== s.input && (s.edits?.[i] || s.edits?.[i - 1])) continue;
    distance = Math.max(distance, travel(p, k, k - s.stride), travel(p, k + 3, k + 3 - s.stride));
  }
  if (distance <= limit) return 1;
  return distance <= Math.min(0.01, 0.024 * s.scale) ? 2 : 0;
}

// Compare the centres of the early, middle and late contact. A foot can
// deliberately slide out and back with zero linear trend. Compare the
// separation to noise *along that direction*, so even large sideways
// jitter can't hide a smooth forward slide.
function localCentres(bins, n, xx, xz, zz) {
  for (const b of bins) {
    if (b.count < 2) return false;
    b.x /= b.count;
    b.z /= b.count;
    xx -= b.count * b.x * b.x;
    xz -= b.count * b.x * b.z;
    zz -= b.count * b.z * b.z;
  }
  for (const [a, b] of [
    [bins[0], bins[1]],
    [bins[1], bins[2]],
    [bins[0], bins[2]],
  ]) {
    const x = b.x - a.x,
      z = b.z - a.z;
    const d2 = x * x + z * z;
    if (d2 <= contact ** 2) continue;
    // Project pooled within-bin covariance onto the separation. Reject
    // shifts over four standard errors, always capping drift at 4 mm.
    const variance = (xx * x * x + 2 * xz * x * z + zz * z * z) / ((n - 3) * d2);
    if (d2 > 0.004 ** 2 || d2 > 4 ** 2 * variance * (1 / a.count + 1 / b.count)) return false;
  }
  return true;
}

// Test the whole hold in both banks. A steady slide with small alternating
// noise can pass every local speed test. Fit a linear trend on the actual
// capture clock and reject directional travel, rolling and pivoting.
// Sliding a timing dot must not change which samples count as a hold.
function station(s, p, first, last, noisy) {
  const { stride, poseTimes: times, pad, scale } = s;
  const start = first * stride + 3 * pad;
  const n = last - first + 1;
  if (noisy && n < 8) return false;
  const bins = n >= 8 && Array.from({ length: 3 }, () => ({ count: 0, x: 0, z: 0 }));
  let turns = 0,
    sum = 0,
    radius = 0,
    x = 0,
    z = 0,
    xx = 0,
    xz = 0,
    zz = 0,
    time = 0,
    square = 0,
    tx = 0,
    tz = 0;
  for (let i = first, k = start; i <= last; i++, k += stride) {
    const dx = p[k] - p[start],
      dz = p[k + 2] - p[start + 2];
    const turn = (c) => p[k + 3 + c] - p[k + c] - (p[start + 3 + c] - p[start + c]);
    radius = Math.max(radius, Math.hypot(dx, dz));
    if (radius > 0.025 * scale || Math.hypot(turn(0), turn(1), turn(2)) > 0.00025) return false;
    if (i > first) sum += travel(p, k, k - stride);
    const t = (times[i] - times[first]) / (times[last] - times[first]);
    if (bins) {
      const b = bins[Math.min(2, Math.floor(3 * t))];
      b.x += dx;
      b.z += dz;
      b.count++;
      xx += dx * dx;
      zz += dz * dz;
      xz += dx * dz;
      if (noisy && i > first + 1) {
        const v = (j) => p[j] - p[j - stride];
        if (v(k) * v(k - stride) + v(k + 2) * v(k + 2 - stride) < -1e-6) turns++;
      }
    }
    time += t;
    square += t * t;
    tx += t * dx;
    tz += t * dz;
    x += dx;
    z += dz;
  }
  if (noisy && (turns < 3 || radius > 0.25 * sum)) return false;
  if (bins && radius > contact && !localCentres(bins, n, xx, xz, zz)) return false;
  const net = travel(p, start, last * stride + 3 * pad);
  const trend = Math.hypot(tx - (x * time) / n, tz - (z * time) / n) / (square - (time * time) / n);
  // A clean excursion out and back has little net travel but a large
  // radius compared to the length of its path.
  return (
    net <= Math.max(0.0002, 0.55 * sum) &&
    trend <= (noisy ? 0.004 : Math.max(0.002, 0.004 * scale)) &&
    radius <= Math.max(0.004, 0.3 * sum)
  );
}

// Spend only the displacement already present on each edge. An edge of
// zero length stays still, even in the ramps. Smoothstep's maximum slope
// of 1.5 sets the minimum distance budget for an eased trip to the anchor.
function anchor(s, a, b) {
  const { input: p, stride, pad, times, poseTimes, distance, pace } = s;
  const first = a * stride + 3 * pad,
    last = b * stride + 3 * pad;
  distance[a] = 0;
  let left = 0,
    right = 0,
    x = 0,
    z = 0;
  // Estimate the world anchor once in capture time. The easing ramps
  // use playback time, so compressed steps still obey the speed budget.
  const duration = poseTimes[b] - poseTimes[a];
  const fade = Math.min(0.08, 0.3 * (times[b] - times[a]));
  for (let i = a + 1; i <= b; i++) {
    const k = i * stride + 3 * pad;
    const dt = times[i] - times[i - 1];
    const d = Math.min(travel(p, k, k - stride), travel(p, k + 3, k + 3 - stride));
    distance[i] = distance[i - 1] + d;
    left += d * Math.min(1, Math.max(0, (times[a] + fade - times[i - 1]) / dt));
    right += d * Math.min(1, Math.max(0, (times[i] - times[b] + fade) / dt));
    const weight = poseTimes[i] - poseTimes[i - 1];
    x += (weight * (p[k - stride] + p[k])) / 2;
    z += (weight * (p[k + 2 - stride] + p[k + 2])) / 2;
  }
  if (distance[b] < 0.00001) return;
  // Coincident locked ends already define a unique world anchor.
  const fixed = travel(p, first, last) < 1e-7;
  x = fixed ? p[first] : x / duration;
  z = fixed ? p[first + 2] : z / duration;
  const enter = 1.5 * Math.hypot(x - p[first], z - p[first + 2]);
  const leave = 1.5 * Math.hypot(x - p[last], z - p[last + 2]);
  left = Math.max(left, enter);
  right = Math.max(right, leave);
  if (left + right > distance[b]) return;
  // A large noise spike should not spend the whole ease in a single
  // sample. Advance on the real clock, slowing down on low-travel edges.
  // Keep the distance-based ramps if the two timed fades would overlap.
  let path = distance;
  const budget = Math.max(enter, leave);
  if (budget) {
    pace[a] = 0;
    for (let i = a + 1; i <= b; i++) {
      const credit = (distance[i] - distance[i - 1]) / budget;
      pace[i] = pace[i - 1] + Math.min(credit, (times[i] - times[i - 1]) / fade);
    }
    if (pace[b] >= 2) {
      path = pace;
      left = right = 1;
    }
  }
  return (i, shift) => {
    const u = left ? 1 - smooth(path[i] / left) : 0;
    const v = right ? 1 - smooth((path[b] - path[i]) / right) : 0;
    const delta = (q, c) => q + u * (p[first + c] - q) + v * (p[last + c] - q) - p[i * stride + 3 * pad + c];
    return shift.set(delta(x, 0), 0, delta(z, 2));
  };
}

// Solve a whole interval or none of it. Reducing the gain uniformly avoids
// a single-frame pop when one ankle reaches the edge of its workspace.
function fit(s, first, last, target, gain, vertical) {
  const { input: p, positions: q, stride, pad, base, offsets, members, scale } = s;
  let peak = 0;
  for (let i = first + 1; i <= last; i++) {
    const row = i * stride;
    if (i < last) {
      const shift = target(i, offsets[pad]).multiplyScalar(gain);
      if (shift.length() > 0.018 * scale) return;
      if (shift.lengthSq() > 1e-14) {
        base.joints.forEach(({ p: v }, j) => v.fromArray(p, row + j * 3));
        const pose = { ...base };
        if (!fitClipSupports(base, pose, offsets, s.floor, s.released)) return;
        for (const j of members) {
          const k = row + 3 * j,
            from = base.joints[j].p,
            to = pose.joints[j].p;
          const correction = from.distanceTo(to);
          if (correction > Math.min(0.036 * scale, 3 * shift.length() + 0.002 * scale)) return;
          to.toArray(q, k);
          if (s.floor({ x: q[k] }) !== s.floor(from) || q[k + 1] < Math.min(s.floor(from), p[k + 1]) - 1e-6)
            return;
          if (
            vertical &&
            (j === pad || j === pad + 1) &&
            (q[k] !== p[k] || q[k + 2] !== p[k + 2] || q[k + 1] < p[k + 1])
          )
            return;
          peak = Math.max(peak, correction);
        }
      }
    }
    for (const k of [row + 3 * pad, row + 3 * pad + 3])
      if (travel(q, k, k - stride) > travel(p, k, k - stride)) return;
    if (vertical) {
      const limit = scale * (s.times[i] - s.times[i - 1]);
      for (const j of members) {
        const k = row + 3 * j;
        const delta = (c) => q[k + c] - p[k + c] - (q[k + c - stride] - p[k + c - stride]);
        if (Math.hypot(delta(0), delta(1), delta(2)) > limit) return;
      }
    }
  }
  return peak;
}

function applyFit(s, a, b, target, vertical = false) {
  for (const factor of [1, 0.5, 0.25, 0.125]) {
    const peak = fit(s, a, b, target, s.strength * factor, vertical);
    if (peak !== undefined) {
      s.stats.maxCorrection = Math.max(s.stats.maxCorrection, peak);
      if (vertical)
        for (let i = a + 1; i < b; i++) {
          const k = i * s.stride + 3 * s.pad + 1;
          if (s.positions[k] > s.input[k]) s.lifted[i] = 1;
        }
      return;
    }
    for (let t = a + 1; t < b; t++)
      for (const j of s.members) {
        const k = t * s.stride + j * 3;
        s.positions.set(s.input.subarray(k, k + 3), k);
      }
  }
}

// A placed sole can roll around the loaded toe or heel. Count that
// single bearing point without anchoring its rotating neighbour.
function pivot(s, first, last) {
  const { input, stride, pad } = s;
  const start = first * stride + 3 * pad;
  const mask = surface(s, input, start) & 3;
  if (mask !== 1 && mask !== 2) return false;
  const site = mask === 1 ? start : start + 3;
  for (let i = first + 1, k = site + stride; i <= last; i++, k += stride)
    if (travel(input, k, site) > contact) return false;
  return true;
}

function plant(s, first, last, bit, cuts) {
  if (first === last) return;
  // The artist can advance touchdown into an originally airborne run.
  // Test its actual stationarity on the new path, including short holds.
  let edited = false;
  if (s.edits) for (let i = first; i <= last && !edited; ++i) edited = s.edits[i];
  if (!edited && (last - first < 3 || s.poseTimes[last] - s.poseTimes[first] < 0.08)) return;
  const banks = edited ? [s.input] : s.banks;
  if (!banks.every((p) => station(s, p, first, last, cuts?.length))) {
    if (s.placed && pivot(s, first, last)) {
      for (let i = first; i <= last; i++) s.stance[i] |= bit;
      return;
    }
    // A genuine step between two quiet periods must keep its own path.
    // Retry the original quiet runs separately, excluding the fast edges.
    if (cuts?.length) {
      for (const end of cuts) {
        plant(s, first, end - 1, bit);
        first = end;
      }
      plant(s, first, last, bit);
    }
    return;
  }
  for (let i = first; i <= last; i++) s.stance[i] |= bit;
  s.stats.plants++;
  if (!s.strength) return;
  let a = first;
  for (let i = first + 1; i <= last; i++) {
    if (i !== last && !s.pin[i] && !s.edits?.[i]) continue;
    const b = i;
    const target = b > a + 1 && anchor(s, a, b);
    if (target) applyFit(s, a, b, target);
    a = b;
  }
}

// A free torso turn can put the whole paw underground. Translate only
// buried soles. A supporting heel or toe is a pivot, not a lift target.
function clearFloor(s) {
  const { input: p, stride, pad, times, distance: lift } = s;
  let a = 0;
  for (let i = 1; i < times.length; i++) {
    const k = i * stride + 3 * pad;
    const plane = s.floor({ x: p[k] });
    if (
      !s.pin[i] &&
      !s.edits?.[i] &&
      plane === s.floor({ x: p[k + 3] }) &&
      Math.max(p[k + 1], p[k + 4]) < plane - contact
    ) {
      lift[i] = Math.min(0.018 * s.scale, plane - Math.min(p[k + 1], p[k + 4]));
      continue;
    }
    if (i > a + 1) {
      const target = (j, v) => {
        const t = Math.min(times[j] - times[a], times[i] - times[j]);
        return v.set(0, lift[j] * smooth(t / 0.12), 0);
      };
      applyFit(s, a, i, target, true);
    }
    a = i;
  }
}

// Evaluate once on the full set of channels. Sparse placement keys can
// lie entirely outside a local physics preview.
export function footprintPads(keys) {
  return new Set(
    keys.filter((k) => k.contact && (k.yaw || k.offset?.[0] || k.offset?.[2])).map((k) => k.joint),
  );
}

// Build the masks from complete channels, then clip to the local solve.
// Both ends of an authored hold may lie outside a worker preview.
function contactMasks(keys, first, count) {
  const result = new Map();
  if (!keys.some((k) => k.contact)) return result;
  const previous = new Map();
  for (const key of [...keys].sort((a, b) => a.step - b.step)) {
    const { joint, step } = key;
    const prior = previous.get(joint);
    previous.set(joint, key);
    if (!key.contact || step < first) continue;
    const start = heldContact(prior, key) ? prior.step : step;
    if (start >= first + count) continue;
    if (!result.has(joint)) result.set(joint, new Uint8Array(count));
    result.get(joint).fill(1, Math.max(0, start - first), 1 + step - first);
  }
  return result;
}

// Input rows are packed world-space joint xyz triples, followed by the
// optional prop axis. Stance bits follow pad order, independent of names.
export function stabilizePlants(source, input = source.track.positions, keys = [], options = {}) {
  const { rig, count, track, landing } = source;
  const { strength = 1, pin: mask } = options;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const times =
    source.times ?? Float64Array.from({ length: count }, (_, i) => (i * rig.duration) / (count - 1));
  const poseTimes = source.poseTimes ?? times;
  const clock = (t) => t.length === count && t.every((v, i) => Number.isFinite(v) && (!i || v > t[i - 1]));
  if (
    !(input instanceof Float32Array && track.positions instanceof Float32Array) ||
    input.length !== stride * count ||
    track.positions.length !== input.length ||
    !(Number.isFinite(strength) && strength >= 0 && strength <= 1) ||
    (mask !== undefined && (!(mask instanceof Uint8Array) || mask.length !== count)) ||
    !clock(times) ||
    (poseTimes !== times && !clock(poseTimes))
  )
    throw new Error('Invalid contact samples.');
  const pin = new Uint8Array(mask ?? count);
  pin[0] = pin[count - 1] = 1;
  if (landing) pin.fill(1, landing.first, landing.last + 1);
  for (const i of source.pinSteps ?? []) pin[i] = 1;
  const edits = contactMasks(options.fullKeys ?? keys, options.first ?? 0, count);
  const footprints = options.footprints ?? footprintPads(keys);
  for (const { step, joint, contact } of keys) {
    if (!Number.isInteger(step) || step < 0 || step >= count) throw new Error('Invalid protected pose.');
    if (!contact || !rig.joints[joint]?.foot) pin[step] = 1;
  }
  const positions = input.slice(),
    stance = new Uint8Array(count);
  const stats = { plants: 0, changed: 0, lifted: 0, maxCorrection: 0, slipBefore: 0, slipAfter: 0 };
  // Keep repeated pose holds and both sides of a clock gap immutable.
  const cut = new Uint8Array(count);
  const continuous = recordingInterval(source);
  for (let i = 1; i < count; i++) {
    const dt = times[i] - times[i - 1],
      row = i * stride;
    cut[i] = !continuous(dt) || !continuous(poseTimes[i] - poseTimes[i - 1]);
    if (
      cut[i] ||
      (options.clearFloor && input.subarray(row, row + stride).every((v, j) => v === input[row - stride + j]))
    )
      pin[i - 1] = pin[i] = 1;
  }
  const banks = input === track.positions ? [input] : [input, track.positions];
  const base = { joints: rig.joints.map((j) => ({ ...j, p: new Vector3() })) };
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  const s = {
    input,
    positions,
    banks,
    times,
    poseTimes,
    cut,
    stride,
    pin,
    stance,
    stats,
    strength,
    base,
    floor: (p) => clipFloor(source, p),
    distance: new Float64Array(count),
    pace: new Float64Array(count),
    lifted: new Uint8Array(count),
    offsets: [],
  };
  for (const [slot, pad] of pads.entries()) {
    const ankle = rig.joints[pad].parent,
      bend = rig.joints[ankle].parent;
    const mount = rig.joints[bend].parent;
    const link = (a, b) => new Vector3().copy(rig.joints[a].p).distanceTo(rig.joints[b].p);
    s.scale = Math.max(0.25, Math.min(2, (link(ankle, bend) + link(bend, mount)) / 0.927));
    s.pad = pad;
    s.edits = edits.get(pad);
    s.placed = footprints.has(pad);
    s.offsets[pad] = new Vector3();
    s.released = new Set(pads.filter((j) => j !== pad));
    s.members = new Set([bend]);
    for (const [i, joint] of rig.joints.entries()) if (s.members.has(joint.parent)) s.members.add(i);
    const cuts = [];
    let first = 0,
      previous = 0;
    for (let i = 0; i <= count; i++) {
      const k = i * stride + 3 * pad;
      let level =
        i === count || (landing && i > landing.first && i < landing.last) ? 0 : surface(s, input, k);
      if (level && !s.edits?.[i] && surface(s, track.positions, k) !== level) level = 0;
      const edge = previous && previous === level ? continuity(s, k, i) : 0;
      if (!edge) {
        if (previous) plant(s, first, i - 1, 1 << slot, cuts);
        cuts.length = 0;
        first = i;
      } else if (edge === 2) cuts.push(i);
      previous = level;
    }
    if (options.clearFloor && strength && !s.members.has(rig.prop?.joint)) clearFloor(s);
  }
  for (let i = 0; i < count; i++) {
    const row = i * stride;
    stats.lifted += s.lifted[i];
    if (positions.subarray(row, row + stride).some((v, k) => v !== input[row + k])) stats.changed++;
    if (!i || cut[i]) continue;
    for (const pad of pads)
      for (const k of [row + 3 * pad, row + 3 * pad + 3]) {
        const ground = s.floor({ x: input[k] });
        if (Math.abs(input[k + 1] - ground) > contact || Math.abs(input[k - stride + 1] - ground) > contact)
          continue;
        const dt = times[i] - times[i - 1];
        stats.slipBefore = Math.max(stats.slipBefore, travel(input, k, k - stride) / dt);
        stats.slipAfter = Math.max(stats.slipAfter, travel(positions, k, k - stride) / dt);
      }
  }
  return { positions, stance, stats };
}
