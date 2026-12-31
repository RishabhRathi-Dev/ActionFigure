import { MathUtils, Vector3 } from 'three';
import { fitClipSupports } from './clip-support.js';
import { contactHull, project } from './pose-balance.js';
import { massCenter } from './video-flight-fit.js';

const footPads = (rig) => rig.joints.flatMap((j, k) => (j.foot ? [k] : []));
const ground = 0.0005;
const stride = (rig) => 3 * (rig.joints.length + Number(!!rig.prop));

// Offset the recorded footprint by the difference between the two neutral
// stances, rotated by the recorded pelvis heading. This also separates the
// fore and hind paws when an opposing pair follows the same human foot.
function footprints(source, target, scale, pad, driver, heading, rise) {
  const {
    count,
    times,
    track: { positions: p },
  } = source;
  const d = stride(source.rig);
  const dest = target.track.positions,
    dt = stride(target.rig);
  const v = target.rig.joints[pad].p.clone().addScaledVector(source.rig.joints[driver].p, -scale);
  const toe = target.rig.joints[pad + 1].p.clone().addScaledVector(source.rig.joints[driver + 1].p, -scale);
  const goal = new Float64Array(3 * count);
  const contact = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const k = i * d + driver * 3,
      r = 3 * i;
    const y = Math.min(p[k + 1], p[k + 4]);
    const floor = i >= (source.landing?.last ?? count) ? source.landing.height : 0;
    if (y <= floor + ground && !(source.landing && i > source.landing.first && i < source.landing.last))
      contact[i] = p[k + 1] > floor + ground ? 2 : 1;
    const c = heading[2 * i],
      s = heading[2 * i + 1];
    goal[r] = p[k] * scale + c * v.x + s * v.z;
    const level = i >= (target.landing?.last ?? count) ? target.landing.height : 0;
    goal[r + 1] = contact[i] ? level : Math.max(y * scale + rise[i], level + ground + 1e-5);
    goal[r + 2] = p[k + 2] * scale - s * v.x + c * v.z;
  }
  // A twisting body over a quiet support must not drag the new footprint.
  // Keep one orientation through each hold and ease offsets through swing.
  let previous = -1,
    dx = 0,
    dz = 0;
  for (let a = 0; a < count; a++) {
    if (!contact[a]) continue;
    const roll = contact[a] === 2;
    const site = driver * 3 + (roll ? 3 : 0);
    let b = a;
    for (; b + 1 < count && contact[b + 1] === contact[a]; b++) {
      const k = b * d + site;
      if (Math.hypot(p[k] - p[k + d], p[k + 2] - p[k + d + 2]) > ground) break;
    }
    if (b === a) continue;
    // A slow slide can pass each local speed check while covering metres.
    const start = a * d + site,
      end = b * d + site;
    if (Math.hypot(p[end] - p[start], p[end + 2] - p[start + 2]) > 0.002) {
      a = b;
      continue;
    }
    const mid = (a + b) >> 1;
    const c = heading[mid * 2],
      s = heading[mid * 2 + 1],
      k = mid * d + driver * 3 + 3;
    const ax = roll ? p[k] * scale + c * toe.x + s * toe.z : goal[mid * 3];
    const az = roll ? p[k + 2] * scale - s * toe.x + c * toe.z : goal[mid * 3 + 2];
    // A raised heel revolves about the loaded toe, whose length belongs
    // to the destination. Convert the fixed toe back to a moving heel.
    const heel = (i, x, j) => (roll ? x + dest[i * dt + pad * 3 + j] - dest[i * dt + pad * 3 + j + 3] : x);
    const x = heel(a, ax, 0) - goal[3 * a],
      z = heel(a, az, 2) - goal[3 * a + 2];
    for (let i = previous + 1; i < a; i++) {
      const t = MathUtils.smoothstep(times[i], times[Math.max(0, previous)], times[a]);
      goal[i * 3] += MathUtils.lerp(dx, x, t);
      goal[i * 3 + 2] += MathUtils.lerp(dz, z, t);
    }
    dx = heel(b, ax, 0) - goal[3 * b];
    dz = heel(b, az, 2) - goal[3 * b + 2];
    for (let i = a; i <= b; i++) {
      goal[i * 3] = heel(i, ax, 0);
      goal[i * 3 + 2] = heel(i, az, 2);
    }
    previous = b;
    a = b;
  }
  if (previous >= 0)
    for (let i = previous + 1; i < count; i++) {
      const t = 1 - MathUtils.smoothstep(times[i], times[previous], times.at(-1));
      goal[i * 3] += dx * t;
      goal[i * 3 + 2] += dz * t;
    }
  const ankle = target.rig.joints[pad].parent,
    bend = target.rig.joints[ankle].parent,
    mount = target.rig.joints[bend].parent;
  const link = (a, b) => target.rig.joints[a].p.distanceTo(target.rig.joints[b].p);
  const a = link(ankle, bend),
    b = link(bend, mount);
  return { pad, ankle, bend, mount, goal, contact, span: a + b, near: Math.abs(a - b) };
}

// Intersect the two-link workspace with the support plane. A contact
// keeps its height while the reachable horizontal radius is exhausted.
// An airborne ankle can take the shortest route back to the sphere.
function attainable(base, edited, leg, v, i, flight) {
  const { ankle, mount, span, near, contact } = leg;
  const hip = edited.joints[mount].p;
  const at = base.joints[ankle].p;
  const axis = at.clone().add(v).sub(hip);
  const d = axis.length();
  // Release the last part of a free stretch gradually. At full extension
  // a small ankle displacement otherwise causes a large change in bend.
  const far =
      flight && d > 0.75 * span ? span * (0.75 + 0.22 * Math.tanh((d / span - 0.75) / 0.22)) : span * 0.998,
    close = near + 0.001 * span;
  if (d >= close && d <= far) return;
  const radius = d < close ? close : far;
  const minY = axis.y;
  if (!contact[i] && d > 0) axis.setLength(radius);
  axis.y = MathUtils.clamp(Math.max(minY, axis.y), -radius, radius);
  const horizontal = Math.sqrt(Math.max(0, radius ** 2 - axis.y ** 2));
  const length = Math.hypot(axis.x, axis.z);
  if (length > 1e-8) {
    axis.x *= horizontal / length;
    axis.z *= horizontal / length;
  } else {
    axis.x = horizontal;
    axis.z = 0;
  }
  v.copy(hip).add(axis).sub(at);
}

// The stance must not be lifted by a long swinging tail or lowered jaw.
// Bound a free branch at the floor by rotating the affected link. Carry
// its translation through all children and maintain room for the prop.
function branches(rig, legs) {
  const { joints, prop } = rig;
  const body = new Set();
  for (const { mount } of legs) for (let j = mount; j >= 0; j = joints[j].parent) body.add(j);
  const limb = new Set(legs.flatMap(({ pad, bend, ankle }) => [bend, ankle, pad, pad + 1]));
  const free = joints.flatMap((_, j) => (body.has(j) || limb.has(j) ? [] : [j]));
  const clipped = new Set();
  const minimum = new Float64Array(joints.length);
  const length = joints.map(({ p, parent }) => (parent < 0 ? 0 : p.distanceTo(joints[parent].p)));
  const bounds = (axisY) => {
    if (!prop) return;
    let needed = Math.max(0, -axisY * prop.length);
    for (let j = prop.joint; j >= 0; j = joints[j].parent) {
      minimum[j] = needed;
      needed = Math.max(0, needed - length[j]);
    }
  };
  const v = new Vector3();
  function fit(base, pose, floor) {
    for (const j of free) {
      const parent = joints[j].parent;
      const p = pose.joints[j].p,
        a = pose.joints[parent].p;
      v.subVectors(base.joints[j].p, base.joints[parent].p);
      const y = floor + minimum[j] - a.y;
      if (v.y < y) {
        clipped.add(j);
        const h = Math.sqrt(Math.max(0, v.lengthSq() - y * y));
        v.y = 0;
        if (v.lengthSq() < 1e-14) v.x = 1;
        v.setLength(h).setY(y);
      }
      p.copy(a).add(v);
    }
  }
  // Lift the adjacent samples of a grazing branch just enough to avoid
  // snapping in or out of a vertical link. Translate its children together.
  function ease(positions, times, d) {
    const angle = new Float64Array(times.length);
    const parent = new Vector3();
    for (const j of clipped) {
      const members = new Set([j]);
      for (const [k, q] of joints.entries()) if (members.has(q.parent)) members.add(k);
      const link = (i) =>
        v.fromArray(positions, i * d + j * 3).sub(parent.fromArray(positions, i * d + joints[j].parent * 3));
      const pitch = () => Math.atan2(v.y, Math.hypot(v.x, v.z));
      for (let i = 0; i < times.length; i++) {
        link(i);
        angle[i] = i ? Math.max(pitch(), angle[i - 1] - 16 * (times[i] - times[i - 1])) : pitch();
      }
      for (let i = times.length - 1; i >= 0; i--) {
        if (i < times.length - 1)
          angle[i] = Math.max(angle[i], angle[i + 1] - 16 * (times[i + 1] - times[i]));
        link(i);
        if (angle[i] <= pitch() + 1e-8) continue;
        const change = v.clone().setY(0);
        if (change.lengthSq() < 1e-14) change.x = 1;
        change
          .setLength(v.length() * Math.cos(angle[i]))
          .setY(v.length() * Math.sin(angle[i]))
          .sub(v);
        for (const k of members) {
          const row = i * d + 3 * k;
          parent.fromArray(positions, row).add(change).toArray(positions, row);
        }
      }
    }
  }
  return { body, bounds, minimum, fit, ease };
}

function smooth(times, values, envelope = false) {
  for (const direction of [1, -1]) {
    for (let i = direction === 1 ? 1 : times.length - 2; i >= 0 && i < times.length; i += direction) {
      const j = i - direction;
      const a = Math.exp(-Math.abs(times[i] - times[j]) / (envelope ? 0.045 : 0.075));
      values[i] = envelope ? Math.min(values[i], values[j] * a) : MathUtils.lerp(values[i], values[j], a);
    }
  }
}

export function fitRetargetSupports(source, result, { scale, pads }, masses) {
  const {
    rig,
    count,
    times,
    track: { positions },
  } = result;
  const d = stride(rig),
    ds = stride(source.rig);
  const heading = new Float64Array(count * 2),
    rise = new Float64Array(count);
  const feet = footPads(source.rig);
  const left = 3 * (feet[0] - 3),
    right = 3 * (feet[feet.length / 2] - 3);
  const p = source.track.positions;
  for (let i = 0; i < count; i++) {
    const row = i * ds;
    const x = p[row + right] - p[row + left],
      z = p[row + right + 2] - p[row + left + 2];
    const len = Math.hypot(x, z);
    heading[i * 2] = len > 1e-6 ? z / len : 1;
    heading[i * 2 + 1] = len > 1e-6 ? x / len : 0;
    if (source.landing) {
      const { first, last, height } = source.landing;
      const t = MathUtils.clamp((times[i] - times[first]) / (times[last] - times[first]), 0, 1);
      rise[i] = t * (result.landing.height - scale * height);
    }
  }
  const legs = footPads(rig).map((j, k) => footprints(source, result, scale, j, pads[k], heading, rise));
  const span = Math.min(...legs.map((l) => l.span));
  const dx = new Float64Array(count),
    dz = new Float64Array(count),
    dy = new Float64Array(count);
  // Share pressure over the new support region. Anticipate changes in
  // stance in seconds, leaving the unweighted airborne path alone.
  const body = { rig, positions, stride: d, masses };
  for (let i = 0; i < count; i++) {
    const support = legs.filter((l) => l.contact[i]);
    if (!support.length || support.length === legs.length) continue;
    const center = new Vector3().fromArray(massCenter(body, i));
    const hull = contactHull(
      support.map(({ pad, goal, contact }) => {
        const site = new Vector3().fromArray(goal, 3 * i);
        if (contact[i] === 2) {
          const k = i * d + 3 * pad;
          site.x += positions[k + 3] - positions[k];
          site.z += positions[k + 5] - positions[k + 2];
        }
        return site;
      }),
    );
    const move = project(hull, center)
      .sub(center)
      .multiplyScalar(0.18)
      .clampLength(0, 0.04 * span);
    dx[i] = move.x;
    dz[i] = move.z;
  }
  smooth(times, dx);
  smooth(times, dz);
  const offsets = [];
  for (const { pad } of legs) offsets[pad] = new Vector3();
  function targets(i) {
    const row = i * d;
    for (const { pad, goal } of legs) {
      const k = row + pad * 3;
      offsets[pad].set(
        goal[3 * i] - positions[k],
        goal[3 * i + 1] - Math.min(positions[k + 1], positions[k + 4], positions[k - 2]),
        goal[3 * i + 2] - positions[k + 2],
      );
    }
  }
  for (let i = 0; i < count; i++) {
    if (!legs.some((l) => l.contact[i])) continue;
    targets(i);
    const r = i * d;
    for (const { pad, ankle, mount, span } of legs) {
      const a = r + 3 * ankle,
        m = r + 3 * mount,
        v = offsets[pad];
      const x = positions[m] + dx[i] - positions[a] - v.x;
      const z = positions[m + 2] + dz[i] - positions[a + 2] - v.z;
      const disk = (span * 0.994) ** 2 - x * x - z * z;
      dy[i] = Math.max(
        -0.22 * span,
        Math.min(dy[i], Math.sqrt(Math.max(0, disk)) + positions[a + 1] + v.y - positions[m + 1] - rise[i]),
      );
    }
  }
  smooth(times, dy, true);
  // Anticipate the lowest rigid point of the new torso.
  const clearance = new Float64Array(count);
  const branchesAt = branches(rig, legs);
  const floorAt = (i) => (i >= (result.landing?.last ?? count) ? result.landing.height : 0);
  for (let i = 0; i < count; i++) {
    const r = i * d;
    let y = Infinity;
    branchesAt.bounds(positions[r + d - 2]);
    for (const j of branchesAt.body) y = Math.min(y, positions[r + 3 * j + 1] - branchesAt.minimum[j]);
    clearance[i] = Math.min(0, y + rise[i] + dy[i] - floorAt(i));
  }
  smooth(times, clearance, true);
  const pose = () => ({ joints: rig.joints.map((j) => ({ ...j, p: new Vector3() })) });
  const base = pose(),
    edited = pose(),
    move = new Vector3();
  for (let i = 0; i < count; i++) {
    targets(i);
    move.set(dx[i], dy[i] + rise[i] - clearance[i], dz[i]);
    const row = i * d;
    for (let j = 0; j < rig.joints.length; j++) {
      const q = base.joints[j].p.fromArray(positions, row + 3 * j);
      edited.joints[j].p.copy(q).add(move);
    }
    const flight = !legs.some((l) => l.contact[i]);
    for (const leg of legs) attainable(base, edited, leg, offsets[leg.pad], i, flight);
    const floor = floorAt(i);
    if (!fitClipSupports(base, edited, offsets, () => floor)) {
      // A transferred knee may bend into the floor. Use an upward pole
      // at the same ankle target before giving up that support.
      for (const { ankle, bend, mount, pad } of legs) {
        edited.joints[ankle].p.copy(base.joints[ankle].p).add(offsets[pad]);
        edited.joints[bend].p.copy(edited.joints[mount].p);
        edited.joints[bend].p.y += 1;
      }
      if (!fitClipSupports(base, edited, offsets, () => floor))
        throw new Error('Cannot fit a retargeted limb above the floor.');
    }
    branchesAt.bounds(positions[row + d - 2]);
    branchesAt.fit(base, edited, floor);
    for (const [j, joint] of edited.joints.entries()) joint.p.toArray(positions, row + 3 * j);
  }
  branchesAt.ease(positions, times, d);
}
