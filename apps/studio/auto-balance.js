import { MathUtils, Vector3 } from 'three';
import { clipFloor } from './clip-placement.js';
import { fitClipSupports } from './clip-support.js';
import { contactHull, pressureArm, project } from './pose-balance.js';
import { massCenter } from './video-flight-fit.js';
import { recordingInterval } from './recording-limits.js';

// Each observation touches at most three consecutive samples. Accumulate
// the normal equations in three diagonals, then solve with band Cholesky.
// A protected sample has zero displacement, but its velocity can still
// couple the two neighboring intervals through an acceleration row.
function trajectory(count, pin) {
  const diagonal = new Float64Array(count);
  const first = new Float64Array(count);
  const second = new Float64Array(count);
  const rhs = new Float64Array(count);
  function row(i, a, b, c, target, weight) {
    if (pin[i - 1]) a = 0;
    if (pin[i]) b = 0;
    if (pin[i + 1]) c = 0;
    diagonal[i - 1] += weight * a * a;
    diagonal[i] += weight * b * b;
    diagonal[i + 1] += weight * c * c;
    first[i] += weight * a * b;
    first[i + 1] += weight * b * c;
    second[i + 1] += weight * a * c;
    rhs[i - 1] += weight * a * target;
    rhs[i] += weight * b * target;
    rhs[i + 1] += weight * c * target;
  }
  function solve() {
    for (let i = 0; i < count; i++) {
      if (pin[i]) diagonal[i] = 1;
      if (i >= 2) {
        second[i] /= diagonal[i - 2];
        first[i] -= second[i] * first[i - 1];
        rhs[i] -= second[i] * rhs[i - 2];
      }
      if (i) {
        first[i] /= diagonal[i - 1];
        rhs[i] -= first[i] * rhs[i - 1];
      }
      diagonal[i] = Math.sqrt(diagonal[i] - first[i] ** 2 - second[i] ** 2);
      rhs[i] /= diagonal[i];
    }
    for (let i = count - 1; i >= 0; i--) {
      if (i + 2 < count) rhs[i] -= second[i + 2] * rhs[i + 2];
      if (i + 1 < count) rhs[i] -= first[i + 1] * rhs[i + 1];
      rhs[i] /= diagonal[i];
    }
    return rhs;
  }
  return { row, solve };
}

function support(s, i) {
  const sites = [],
    p = new Vector3();
  let grounded = false,
    buried = false;
  for (const [slot, pad] of s.pads.entries()) {
    for (const j of [pad, pad + 1]) {
      p.fromArray(s.positions, i * s.stride + 3 * j);
      const clearance = p.y - s.floor(p);
      if (clearance < -0.0005) buried = true;
      if (Math.abs(clearance) > 0.0005) continue;
      grounded = true;
      if (s.stance[i] & (1 << slot)) sites.push(p.clone());
    }
  }
  if (!grounded) s.air[i] = 1;
  // A free torso rotation can put a paw below the floor. The remaining
  // visible paws alone are not a reliable estimate of the pressure area.
  if (buried || !sites.length) return;
  const center = new Vector3().fromArray(s.centers, i * 3);
  const hull = contactHull(sites);
  const target = project(hull, center);
  const floor = sites.reduce((sum, p) => sum + p.y, 0) / sites.length;
  s.height[i] = Math.max(0, center.y - floor);
  s.shift[2 * i] = target.x - center.x;
  s.shift[2 * i + 1] = target.z - center.z;
  if (!i || i === s.count - 1 || !s.gravity) return;
  const l = s.times[i] - s.times[i - 1],
    r = s.times[i + 1] - s.times[i];
  if (!s.continuous(l) || !s.continuous(r)) return;
  const arm = pressureArm(s.height[i], s.gravity);
  const pressure = center.clone();
  for (const axis of [0, 2]) {
    const k = i * 3 + axis;
    const accel =
      (2 * ((s.centers[k - 3] - s.centers[k]) / l + (s.centers[k + 3] - s.centers[k]) / r)) / (l + r);
    pressure.setComponent(axis, center.getComponent(axis) - arm * accel);
  }
  const desired = project(hull, pressure).sub(center);
  s.pressure[2 * i] = desired.x;
  s.pressure[2 * i + 1] = desired.z;
}

// When an edited step leaves a supported pose, redistribute the old
// load toward the pads still on the floor. Even when a tripod contains
// the COM, the animal should unload the paw before lifting it. Ease in
// with clearance so a rolling toe or a small tracking error cannot kick
// the body sideways. The trajectory solve will anticipate this change.
function unload(s, sites, lifted) {
  let x = 0,
    z = 0;
  for (const site of sites) {
    x += site.x + site.dx;
    z += site.z + site.dz;
  }
  x /= sites.length;
  z /= sites.length;
  for (const site of lifted) {
    const dx = x - site.x,
      dz = z - site.z;
    const load = MathUtils.smoothstep(site.clearance, 0.0005, 0.025 * s.scale);
    const gain = load * Math.min(0.25, (0.06 * s.scale) / Math.hypot(dx, dz));
    sites.push({ x: site.x, z: site.z, dx: gain * dx, dz: gain * dz });
  }
}

// Carry the loaded body with the planted part of the foot. Compare
// world samples so sparse holds and cropped previews use the same load
// estimate. A swinging foot or a new touchdown has no previous anchor.
function footprintShifts(s, editedPads, moved, original) {
  if (!editedPads.size || !original || !s.gravity || !s.friction) return;
  const { count, positions, stride, masses, pads } = s;
  const total = masses.reduce((a, b) => a + b, 0);
  const shifts = new Float64Array(2 * count);
  const grounded = (p, k) => Math.abs(p[k + 1] - s.floor({ x: p[k] })) <= 0.0005;
  for (let i = 1; i < count - 1; i++) {
    if (!s.height[i] || s.pin[i]) continue;
    const row = i * stride;
    // Carry the original mounts and feet with the route before
    // measuring their residuals. A stationary stance turned as one
    // rigid body should not demand any further weight shift.
    const route = s.route?.(i);
    const rootX = route?.offset.x ?? 0,
      rootZ = route?.offset.z ?? 0;
    const angle = route?.heading ?? 0;
    if (s.turn) s.turn[i] = angle;
    const c = Math.cos(angle) - 1,
      t = Math.sin(angle);
    const xAt = (k) =>
      original[k] + rootX + c * (original[k] - original[row]) + t * (original[k + 2] - original[row + 2]);
    const zAt = (k) =>
      original[k + 2] + rootZ + c * (original[k + 2] - original[row + 2]) - t * (original[k] - original[row]);
    const sites = [],
      lifted = [];
    let massX = 0,
      massZ = 0;
    for (const [slot, pad] of pads.entries()) {
      const edited = angle || rootX || rootZ || moved?.has(pad);
      if (!(s.stance[i] & (1 << slot))) {
        if (!editedPads.has(pad)) continue;
        const heel = row + 3 * pad;
        const clearance = (k) => positions[k + 1] - s.floor({ x: positions[k] });
        const gap = Math.min(clearance(heel), clearance(heel + 3));
        if (gap > 0.0005)
          for (const k of [heel, heel + 3])
            if (grounded(original, k)) lifted.push({ x: xAt(k), z: zAt(k), clearance: gap });
        continue;
      }
      let loaded = false;
      for (const j of [pad, pad + 1]) {
        const k = row + 3 * j;
        if (!grounded(positions, k) || !grounded(original, k)) continue;
        const x = xAt(k),
          z = zAt(k);
        sites.push({ x, z, dx: edited ? positions[k] - x : 0, dz: edited ? positions[k + 2] - z : 0 });
        loaded = true;
      }
      if (!edited || !loaded) continue;
      // The foot has already moved some mass. In particular, a turn
      // around a fixed heel only needs to counterbalance the rotating
      // ankle and toes. A raised toe contributes mass but no support.
      for (const j of [s.legs[slot].ankle, pad, pad + 1]) {
        const k = row + 3 * j;
        massX += ((positions[k] - xAt(k)) * masses[j]) / total;
        massZ += ((positions[k + 2] - zAt(k)) * masses[j]) / total;
      }
    }
    if (!sites.length) continue;
    if (lifted.length) unload(s, sites, lifted);
    const x = s.centers[3 * i] - massX,
      z = s.centers[3 * i + 2] - massZ;
    const [a, b] = sites;
    let dx = 0,
      dz = 0;
    if (sites.length === 2) {
      // Exact load split along the line between two contacts.
      const u = b.x - a.x,
        v = b.z - a.z;
      const d = u * u + v * v;
      const t = d > 1e-12 ? MathUtils.clamp(((x - a.x) * u + (z - a.z) * v) / d, 0, 1) : 0.5;
      dx = MathUtils.lerp(a.dx, b.dx, t);
      dz = MathUtils.lerp(a.dz, b.dz, t);
    } else {
      // With several paws the split is underdetermined. Prefer nearer
      // sites, keeping every weight positive even for a narrow stance.
      let sum = 0;
      for (const p of sites) {
        const weight = 1 / Math.hypot(p.x - x, p.z - z, 0.1 * s.height[i]);
        sum += weight;
        dx += weight * p.dx;
        dz += weight * p.dz;
      }
      dx /= sum;
      dz /= sum;
    }
    dx -= massX;
    dz -= massZ;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) continue;
    const gain = Math.min(1, s.friction / 0.8, (s.height[i] * s.friction) / distance);
    shifts[2 * i] = dx * gain;
    shifts[2 * i + 1] = dz * gain;
  }
  return shifts;
}

// A turn must rotate the gait's forward and lateral transfer limits
// with it. Clamping the world axes instead changes the load on a foot
// simply because the actor is now travelling along a diagonal.
function limitTransfer(s, i) {
  const limit = Math.min(s.height[i] * s.friction, 0.15 * s.scale);
  const angle = s.turn?.[i] ?? 0;
  const c = Math.cos(angle),
    t = Math.sin(angle);
  const x = s.shift[2 * i],
    z = s.shift[2 * i + 1];
  const forward = MathUtils.clamp(c * x - t * z, -limit, limit);
  const side = MathUtils.clamp(t * x + c * z, -limit, limit);
  s.shift[2 * i] = c * forward + t * side;
  s.shift[2 * i + 1] = c * side - t * forward;
}

// Fit the actual loaded centre of mass in seconds. Penalize acceleration
// and displacement, with a support term for the horizontal axes. For a
// pendulum of height h, pressure = COM - h/g * horizontal acceleration.
// Solving both directions in time lets weight move before a foot lifts.
function solveAxis(s, axis) {
  const { centers, count, pin, times, gravity, friction } = s;
  const { row, solve } = trajectory(count, pin);
  const horizontal = axis !== 1;
  const tau = horizontal ? 0.105 : 0.034;
  for (let i = 1; i < count - 1; i++) {
    const l = times[i] - times[i - 1],
      r = times[i + 1] - times[i];
    if (!s.continuous(l) || !s.continuous(r)) continue;
    const dt = (l + r) / 2;
    const carry = horizontal && s.follow ? s.follow[2 * i + (axis === 2 ? 1 : 0)] : 0;
    row(i, 0, 1, 0, carry, dt);
    const a = 1 / (l * dt),
      c = 1 / (r * dt),
      b = -a - c;
    if (s.air[i - 1] || s.air[i] || s.air[i + 1]) {
      // Dampen the added velocity at launch and touchdown. Do not
      // smooth the impact or the acceleration of the airborne body.
      row(i, a, b, c, 0, dt * 0.1 ** 4);
      continue;
    }
    const k = i * 3 + axis;
    const accel = a * (centers[k - 3] - centers[k]) + c * (centers[k + 3] - centers[k]);
    row(i, a, b, c, -accel, dt * tau ** 4);
    if (!horizontal || !s.height[i] || !gravity || !friction) continue;
    const h = s.height[i];
    const arm = pressureArm(h, gravity);
    const traction = Math.min(1, friction / 0.8);
    const shift = s.shift[2 * i + (axis === 2 ? 1 : 0)];
    const pressure = s.pressure[2 * i + (axis === 2 ? 1 : 0)];
    // Do not force a walking figure into static equilibrium. The pressure
    // term permits the body to travel beyond the planted foot.
    row(i, -arm * a, 1 - arm * b, -arm * c, pressure + arm * accel, dt * 0.005 * traction);
    row(i, 0, 1, 0, shift, dt * 0.22 * traction);
  }
  return solve();
}

function loadPose(rig) {
  return { joints: rig.joints.map((j) => ({ ...j, p: new Vector3() })) };
}

// Keep the entire foot path, including the heel and toe during roll and
// swing. A small crouch can recover reach when a leg is already straight.
function fit(s, i, shift, gain, apply) {
  const { base, pose, pads, floor, positions, stride } = s;
  const row = i * stride;
  for (const [j, joint] of base.joints.entries()) joint.p.fromArray(positions, row + 3 * j);
  const delta = shift.clone().multiplyScalar(gain);
  for (const { ankle, bend, mount } of s.legs) {
    const a = base.joints[ankle].p,
      b = base.joints[bend].p,
      m = base.joints[mount].p;
    const span = a.distanceTo(b) + m.distanceTo(b);
    const rise = span ** 2 - (m.x + delta.x - a.x) ** 2 - (m.z + delta.z - a.z) ** 2;
    if (rise > 0) delta.y = Math.min(delta.y, Math.sqrt(rise) + a.y - m.y);
  }
  if (delta.y < -0.04 * s.scale * s.strength) return false;
  for (const [j, joint] of pose.joints.entries()) joint.p.copy(base.joints[j].p).add(delta);
  if (!fitClipSupports(base, pose, [], floor)) return false;
  const budget = Math.min(0.04 * s.scale * s.strength, 3 * delta.length() + 0.001 * s.scale);
  if (s.legs.some(({ bend }) => pose.joints[bend].p.distanceTo(base.joints[bend].p) > budget)) return false;
  const clears = (p, q) => q.y - floor(q) >= Math.min(0, p.y - floor(p)) - 1e-6;
  if (
    !pose.joints.every(
      ({ p }, j) =>
        clears(base.joints[j].p, p) && Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1000,
    )
  )
    return false;
  const prop = s.rig.prop;
  if (prop) {
    const tip = new Vector3().fromArray(positions, row + stride - 3).multiplyScalar(prop.length);
    if (!clears(tip.clone().add(base.joints[prop.joint].p), tip.add(pose.joints[prop.joint].p))) return false;
  }
  if (apply) for (const [j, joint] of pose.joints.entries()) joint.p.toArray(positions, row + 3 * j);
  return true;
}

// Near a straight limb the derivative of the knee position is unbounded.
// Taper the requested translation there, then measure the actual IK result
// and find a safe fraction before committing any sample.
function capacity(s, i, shift) {
  const point = (j) => new Vector3().fromArray(s.positions, i * s.stride + 3 * j);
  let hi = 1,
    lo = 0;
  for (const { ankle, bend, mount } of s.legs) {
    const a = point(ankle),
      b = point(bend),
      m = point(mount);
    const length = a.distanceTo(b) + m.distanceTo(b);
    hi = Math.min(hi, MathUtils.smoothstep(1 - a.distanceTo(m) / length, 0, 0.008));
  }
  if (!hi || fit(s, i, shift, hi, false)) return hi;
  for (let n = 0; n < 10; n++) {
    const mid = (lo + hi) / 2;
    if (fit(s, i, shift, mid, false)) lo = mid;
    else hi = mid;
  }
  return lo;
}

// A hard cut at the reach budget gives an otherwise smooth trajectory
// a velocity jump. Approach that budget with continuous acceleration.
function softLimit(distance, limit) {
  const band = limit * 0.35;
  const start = limit - band;
  return distance <= start ? distance : start + band * Math.tanh((distance - start) / band);
}

// An edited step out of a still pose needs time to load the opposite
// leg before lift and settle after touchdown. Relax only the idle guard,
// never a protected pose, and only around changes on the edited pad.
function transferWindow(s, editedPads, original) {
  if (!editedPads.size || !original) return;
  const { count, times, positions, stride, floor, continuous } = s;
  const moving = new Float64Array(count);
  const grounded = (p, k) =>
    Math.abs(p[k + 1] - floor({ x: p[k] })) <= 0.0005 ||
    Math.abs(p[k + 4] - floor({ x: p[k + 3] })) <= 0.0005;
  // Compare the actual paths so a long, sparsely keyed one-foot hold
  // sustains its weight shift even when both keys are outside a preview.
  for (const pad of editedPads) {
    for (let i = 0, k = 3 * pad; i < count; i++, k += stride)
      if (grounded(original, k) !== grounded(positions, k)) moving[i] = 1;
  }
  for (const direction of [-1, 1]) {
    let near = Infinity;
    for (let i = direction < 0 ? count - 1 : 0; i >= 0 && i < count; i += direction) {
      if (moving[i] === 1) near = times[i];
      else if (!continuous(Math.abs(times[i] - times[i - direction]))) near = Infinity;
      else moving[i] = Math.max(moving[i], 1 - MathUtils.smoothstep(Math.abs(times[i] - near), 0, 0.2));
    }
  }
  return moving;
}

export function balanceMotion(
  source,
  positions,
  {
    masses,
    times,
    stance,
    pin: protectedSteps,
    strength,
    gravity,
    friction,
    poseOrigin = 0,
    contacts,
    footprints,
    route,
    sampleOrigin = 0,
  },
) {
  const { rig, count } = source;
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  const stride = positions.length / count;
  const centers = new Float64Array(3 * count);
  const pin = protectedSteps.slice();
  const air = new Uint8Array(count);
  const legs = pads.map((pad) => {
    const ankle = rig.joints[pad].parent,
      bend = rig.joints[ankle].parent;
    return { ankle, bend, mount: rig.joints[bend].parent };
  });
  let routeStart = Infinity,
    routeEnd = -Infinity;
  if (route && contacts) {
    for (const key of contacts) {
      if (key.heading === undefined) continue;
      routeStart = Math.min(routeStart, key.step - sampleOrigin);
      routeEnd = Math.max(routeEnd, key.step - sampleOrigin);
    }
  }
  const s = {
    rig,
    count,
    route,
    turn: routeStart <= routeEnd ? new Float64Array(count) : undefined,
    stride,
    positions,
    masses,
    times,
    continuous: recordingInterval(source),
    pads,
    stance,
    pin,
    air,
    gravity,
    friction,
    centers,
    legs,
    strength,
    floor: (p) => clipFloor(source, p),
    height: new Float64Array(count),
    shift: new Float64Array(2 * count),
    pressure: new Float64Array(2 * count),
    base: loadPose(rig),
    pose: loadPose(rig),
  };
  pin[0] = pin[count - 1] = 1;
  if (source.loop && count > 2) pin[1] = pin[count - 2] = 1;
  for (let i = 0; i < count; i++) {
    massCenter(s, i, centers.subarray(i * 3, i * 3 + 3));
  }
  for (let i = 0; i < count; i++) {
    support(s, i);
    if (air[i]) pin.fill(1, Math.max(0, i - 1), i + 2);
    if (i && !s.continuous(times[i] - times[i - 1])) pin[i] = pin[i - 1] = 1;
  }
  const rest = (j) => new Vector3().copy(rig.joints[j].p);
  s.scale = Math.max(
    0.25,
    Math.min(
      2,
      ...legs.map(({ ankle, bend, mount }) => {
        return (rest(ankle).distanceTo(rest(bend)) + rest(bend).distanceTo(rest(mount))) / 0.927;
      }),
    ),
  );
  // An intentional still pose must not drift toward a new equilibrium.
  const editedPads = new Set(contacts?.map((k) => k.joint));
  const transfer = transferWindow(s, editedPads, source.track?.positions);
  s.follow = footprintShifts(s, editedPads, footprints, source.track?.positions);
  for (let i = 1; i < count - 1; i++) {
    const k = 3 * i;
    if (
      transfer?.[i] !== 1 &&
      stance[i] === stance[i - 1] &&
      stance[i] === stance[i + 1] &&
      [k, k + 1, k + 2].every((j) => centers[j] === centers[j - 3] && centers[j] === centers[j + 3])
    ) {
      // Keep the original equilibrium error of a still pose. Otherwise
      // even a tiny footprint adjustment can abruptly recenter the rig.
      const weight = transfer?.[i] ?? 0;
      // Keep the same boundary condition while reshaping a route.
      // A tiny change in a landing can move the residual load across
      // zero. Pinning the pelvis there abruptly truncates the settling
      // motion several samples earlier. Explicit poses stay protected.
      const onRoute = i >= routeStart && i <= routeEnd;
      if (onRoute || weight || s.follow?.[2 * i] || s.follow?.[2 * i + 1]) {
        for (const j of [2 * i, 2 * i + 1]) {
          const carry = s.follow?.[j] ?? 0;
          s.shift[j] = MathUtils.lerp(carry, s.shift[j], weight);
          s.pressure[j] = MathUtils.lerp(carry, s.pressure[j], weight);
        }
      } else pin[i] = 1;
    }
    if (!pin[i] && s.height[i]) limitTransfer(s, i);
  }
  const stats = { balanced: 0, weightShift: 0 };
  if (!strength || pin.every(Boolean)) return stats;
  const x = solveAxis(s, 0),
    y = solveAxis(s, 1),
    z = solveAxis(s, 2);
  const v = new Vector3(),
    com = new Vector3();
  const shift = (i) => {
    v.set(x[i], Math.max(-0.035 * s.scale, Math.min(0.035 * s.scale, y[i])), z[i]);
    const limit = 0.075 * s.scale;
    if (s.turn) v.setLength(softLimit(v.length(), limit));
    else v.clampLength(0, limit);
    return v.multiplyScalar(strength);
  };
  // Bound each end of a time cell by every reach limit within the cell.
  // The eased interpolation therefore cannot exceed any sample's limit.
  const width = 0.22;
  const cap = new Map();
  const limit = (i) => cap.get(i) ?? 1;
  // Keep neighbours of a reach limit stable as the artist changes the
  // clock. Do not let an unreachable pose cap the other side of a cut.
  const cells = new Float64Array(count);
  const clock = source.poseTimes ?? times;
  let segment = 0;
  for (let i = 1; i < count - 1; i++) {
    if (!s.continuous(times[i] - times[i - 1])) segment += 2;
    cells[i] = (poseOrigin + clock[i]) / width + segment;
    if (pin[i] || shift(i).lengthSq() <= 1e-12) continue;
    const gain = capacity(s, i, v);
    if (gain >= 1) continue;
    const cell = Math.floor(cells[i]);
    for (const j of [cell, cell + 1]) cap.set(j, Math.min(gain, limit(j)));
  }
  for (let i = 1; i < count - 1; i++) {
    const u = cells[i],
      cell = Math.floor(u);
    const gain = MathUtils.lerp(limit(cell), limit(cell + 1), MathUtils.smoothstep(u - cell, 0, 1));
    if (pin[i] || !(shift(i).lengthSq() * gain * gain > 1e-12) || !fit(s, i, v, gain, true)) continue;
    com.fromArray(centers, i * 3).sub(v.fromArray(massCenter(s, i)));
    stats.weightShift = Math.max(stats.weightShift, com.length());
    stats.balanced++;
  }
  return stats;
}
