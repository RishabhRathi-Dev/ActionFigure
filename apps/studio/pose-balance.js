import { Vector3 } from 'three';

const finite = (v) => Number.isFinite(v?.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const grounded = (p) => finite(p) && Math.abs(p.y) <= 1e-6;
const cross = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);

// Existing single-controller callers use -1 for an upper-body reach.
export function releasedPads(released) {
  return released instanceof Set ? released : new Set(released === -1 ? [] : [released]);
}

// Pad flags describe the authored stance. As in the walk planner, a raised
// toe cannot carry pressure. Never use a display radius as a contact patch.
function contacts({ joints }, released) {
  const pads = [];
  const sites = [];
  const loaded = [];
  joints.forEach((j, i) => {
    if (!j.foot || !j.planted || !grounded(j.p)) return;
    if (released.has(i)) {
      loaded.push(i);
      return;
    }
    pads.push(i);
    sites.push(new Vector3(j.p.x, 0, j.p.z));
    const toe = joints[i + 1];
    if (toe?.parent === i && grounded(toe.p)) sites.push(new Vector3(toe.p.x, 0, toe.p.z));
  });
  return { pads, sites, loaded };
}

// Monotone chain in the ground plane. A single point and a line segment
// are both valid supports. Do not duplicate the first vertex at the end.
export function contactHull(sites) {
  const points = sites
    .slice()
    .sort((a, b) => a.x - b.x || a.z - b.z)
    .filter((p, i, list) => !i || p.x !== list[i - 1].x || p.z !== list[i - 1].z);
  if (points.length < 3) return points;
  function half(order) {
    const boundary = [];
    for (const p of order) {
      while (boundary.length > 1 && cross(boundary.at(-2), boundary.at(-1), p) <= 0) boundary.pop();
      boundary.push(p);
    }
    boundary.pop();
    return boundary;
  }
  return [...half(points), ...half(points.reverse())];
}

export function supportHull(pose, released = -1) {
  return contactHull(contacts(pose, releasedPads(released)).sites);
}

// The linear pendulum approximation in Auto Physics and its viewport
// guide use the same upper bound for very tall rigs or low gravity.
export const pressureArm = (height, gravity) => Math.min(0.25, height / gravity);

// Closest admissible pressure point, returned at the requested COM height.
export function project(region, p) {
  const n = region.length;
  if (n === 1) return region[0].clone().setY(p.y);
  let inside = n > 2,
    best = Infinity;
  const q = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = region[i],
      b = region[(i + 1) % n];
    if (cross(a, b, p) < 0) inside = false;
    const x = b.x - a.x,
      z = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z)));
    const u = a.x + x * t,
      v = a.z + z * t;
    const d = (p.x - u) ** 2 + (p.z - v) ** 2;
    if (d < best) {
      q.set(u, p.y, v);
      best = d;
    }
  }
  return inside ? p.clone() : q;
}

// Snapshot the compiled masses and stance once per gesture. The solver
// measures each candidate after applying joint rotations and support IK.
export function createPoseBalance(core, pose, released = -1, support) {
  let masses;
  try {
    masses = core.mocapMasses();
  } catch {
    return null;
  }
  const { joints, prop } = pose ?? {};
  const moving = releasedPads(released);
  if (
    !joints?.length ||
    masses?.length !== joints.length + Number(!!prop) ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    [...moving].some((i) => !Number.isInteger(i) || !joints[i]?.foot)
  )
    return null;
  const total = masses.reduce((a, b) => a + b);
  if (!Number.isFinite(total)) return null;
  function measure(candidate, out = new Vector3()) {
    if (candidate?.joints?.length !== joints.length || !!candidate.prop !== !!prop) return null;
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < joints.length; i++) {
      const p = candidate.joints[i]?.p,
        m = masses[i];
      if (!finite(p)) return null;
      x += m * p.x;
      y += m * p.y;
      z += m * p.z;
    }
    if (prop) {
      const { axis, joint, length } = candidate.prop;
      const grip = candidate.joints[joint]?.p;
      if (!grip || joint !== prop.joint || !finite(axis) || !(length > 0)) return null;
      const load = masses.at(-1);
      x += load * (grip.x + 0.5 * length * axis.x);
      y += load * (grip.y + 0.5 * length * axis.y);
      z += load * (grip.z + 0.5 * length * axis.z);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    return out.set(x / total, y / total, z / total);
  }
  const center = measure(pose);
  if (!center) return null;
  const { pads, sites, loaded } = support ?? contacts(pose, moving);
  const region = contactHull(sites);
  if (!region.length) return { center, pads, measure, target: () => null };
  // The shortest leg giving up weight bounds a shared transfer. A foot
  // already in swing carries no load, even when it started the gesture.
  let span = Infinity;
  for (const pad of loaded.length ? loaded : [pads[0]]) {
    const ankle = joints[joints[pad].parent],
      bend = joints[ankle?.parent],
      mount = joints[bend?.parent];
    if (!mount) return null;
    span = Math.min(span, ankle.p.distanceTo(bend.p) + bend.p.distanceTo(mount.p));
  }
  if (!(span > 1e-6 && Number.isFinite(span))) return null;
  const closest = project(region, center);
  const margin = closest.distanceTo(center);
  if (moving.size) {
    // Redistribute a little pressure to every remaining site. This pulls
    // away from the edge even when the projection already lies on a paw.
    const mean = sites.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(sites.length);
    const transfer = closest
      .lerp(mean.setY(center.y), 0.2)
      .sub(center)
      .clampLength(0, 0.3 * span);
    if (!loaded.length) transfer.set(0, 0, 0);
    function target(delta) {
      if (!finite(delta)) return null;
      const t = Math.min(1, Math.hypot(delta.x, Math.max(0, delta.y), delta.z) / (0.1 * span));
      return center.clone().addScaledVector(transfer, t * t * (3 - 2 * t));
    }
    return { center, pads, measure, target };
  }

  function target(delta) {
    if (!finite(delta)) return null;
    if (!delta.x && !delta.z) return center.clone();
    // Follow a quarter of a short horizontal reach, tapering toward a
    // maximum shift of one tenth of a leg for a distant pointer.
    const gain = 0.25 / Math.hypot(1, delta.x / (0.4 * span), delta.z / (0.4 * span));
    const wanted = center.clone();
    wanted.x += gain * delta.x;
    wanted.z += gain * delta.z;
    // A moving COM need not be vertically above the stance foot. Keep
    // the initial dynamic allowance, but never increase its distance from
    // support. Projecting onto this expanded hull avoids a single-leg snap.
    const pressure = project(region, wanted);
    return wanted.sub(pressure).clampLength(0, margin).add(pressure);
  }
  return { center, pads, measure, target };
}
