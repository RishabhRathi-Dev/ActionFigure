// The display tapers each link from the joint radius to about half
// that size. Use an inner capsule. The human torso has a wider shell.
function radius(joint, role, human) {
  if (!(joint.radius > 0 && Number.isFinite(joint.radius))) return 0;
  if (human && (role === 'Chest' || role === 'Spine')) return 1.08 * joint.radius;
  if (role === 'Head') return (human ? 0.94 : 0.75) * joint.radius;
  return joint.radius * (/toe|claw|tip|ear|horn|tusk|Hinge/.test(role) ? 0.65 : 0.8);
}

const unit = (x) => Math.min(1, Math.max(0, x));

// Closest points on finite segments. In the parallel case choose the
// middle of their common projection to distribute the reaction stably.
function closest(p, i, j, k, l, out) {
  const ax = p[j] - p[i],
    ay = p[j + 1] - p[i + 1],
    az = p[j + 2] - p[i + 2];
  const bx = p[l] - p[k],
    by = p[l + 1] - p[k + 1],
    bz = p[l + 2] - p[k + 2];
  const x = p[i] - p[k],
    y = p[i + 1] - p[k + 1],
    z = p[i + 2] - p[k + 2];
  const aa = ax * ax + ay * ay + az * az,
    bb = bx * bx + by * by + bz * bz;
  const ab = ax * bx + ay * by + az * bz;
  const ca = x * ax + y * ay + z * az,
    cb = x * bx + y * by + z * bz;
  let u = 0,
    v = 0;
  if (aa < 1e-20) {
    if (bb >= 1e-20) v = unit(cb / bb);
  } else if (bb < 1e-20) u = unit(-ca / aa);
  else {
    const d = aa * bb - ab * ab;
    u = d > 1e-12 * aa * bb ? unit((ab * cb - ca * bb) / d) : 0.5 * (unit(-ca / aa) + unit((ab - ca) / aa));
    v = (ab * u + cb) / bb;
    if (v < 0) {
      v = 0;
      u = unit(-ca / aa);
    } else if (v > 1) {
      v = 1;
      u = unit((ab - ca) / aa);
    }
  }
  out.u = u;
  out.v = v;
  out.x = x + ax * u - bx * v;
  out.y = y + ay * u - by * v;
  out.z = z + az * u - bz * v;
  return Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z);
}

// An exact centreline crossing has no separation direction. Use the
// common perpendicular facing the neutral side. Collinear links can
// separate on any perpendicular, preferably toward their rest pose.
function crossing(row, rest, i, j, k, l, q) {
  let ax = row[j] - row[i],
    ay = row[j + 1] - row[i + 1],
    az = row[j + 2] - row[i + 2];
  const bx = row[l] - row[k],
    by = row[l + 1] - row[k + 1],
    bz = row[l + 2] - row[k + 2];
  const rx = rest[i] + rest[j] - rest[k] - rest[l];
  const ry = rest[i + 1] + rest[j + 1] - rest[k + 1] - rest[l + 1];
  const rz = rest[i + 2] + rest[j + 2] - rest[k + 2] - rest[l + 2];
  let x = ay * bz - az * by,
    y = az * bx - ax * bz,
    z = ax * by - ay * bx;
  if (x * x + y * y + z * z < 1e-20) {
    if (ax * ax + ay * ay + az * az < 1e-20) {
      ax = bx;
      ay = by;
      az = bz;
    }
    const t = (ax * rx + ay * ry + az * rz) / (ax * ax + ay * ay + az * az || 1);
    x = rx - t * ax;
    y = ry - t * ay;
    z = rz - t * az;
    if (x * x + y * y + z * z < 1e-20) {
      if (Math.abs(ax) > Math.abs(az)) {
        x = -ay;
        y = ax;
        z = 0;
      } else {
        x = 0;
        y = -az;
        z = ay;
      }
      if (!x && !y && !z) x = 1;
    }
  }
  const scale = (x * rx + y * ry + z * rz < 0 ? -1 : 1) / Math.hypot(x, y, z);
  q.x = x * scale;
  q.y = y * scale;
  q.z = z * scale;
}

export function createSelfContact(source) {
  const joints = source?.rig?.joints ?? [];
  const n = joints.length,
    rest = new Float64Array(n * 3);
  const radii = new Float64Array(n),
    parent = new Int32Array(n);
  const order = [],
    limit = new Float64Array(n * n);
  const q = { x: 0, y: 0, z: 0, u: 0, v: 0 };
  const known = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    const bone = joints[j],
      p = bone?.p;
    if (Number.isFinite(p?.x + p?.y + p?.z)) {
      rest.set([p.x, p.y, p.z], 3 * j);
      known[j] = 1;
    }
    if (!Number.isInteger(bone?.parent) || bone.parent < 0 || bone.parent >= j) continue;
    parent[j] = bone.parent;
    radii[j] = radius(bone, source.roles?.[j] ?? bone.name, source.take?.species === 0);
    if (radii[j]) order.push(j);
  }
  if (order.length < 2) return () => [];
  for (const a of order)
    for (const b of order) {
      if (b <= a || parent[b] === a || parent[b] === parent[a]) continue;
      const reach = radii[a] + radii[b];
      // Tagged shells may already overlap around the neck and hips.
      // Only additional intrusion can require an animation correction.
      const atRest =
        known[a] && known[b] && known[parent[a]] && known[parent[b]]
          ? closest(rest, 3 * parent[a], 3 * a, 3 * parent[b], 3 * b, q)
          : Infinity;
      limit[a * n + b] = Math.min(reach, atRest * 0.98);
    }
  const low = new Float64Array(3 * n),
    high = new Float64Array(3 * n);
  return function contacts(row) {
    const hits = [];
    if (!row || row.length < 3 * n) return hits;
    let x = 0,
      y = 0,
      z = 0;
    for (const j of order) {
      const i = 3 * j,
        h = 3 * parent[j],
        r = radii[j];
      for (let d = 0; d < 3; d++) {
        const a = row[i + d],
          b = row[h + d];
        if (!Number.isFinite(a + b)) return hits;
        low[i + d] = Math.min(a, b) - r;
        high[i + d] = Math.max(a, b) + r;
      }
      x += Math.abs(row[i] - row[h]);
      y += Math.abs(row[i + 1] - row[h + 1]);
      z += Math.abs(row[i + 2] - row[h + 2]);
    }
    // Sweep on the dominant body axis. Adjacent frames usually keep
    // nearly the same order, so insertion sort only moves a few links.
    const axis = x > y && x > z ? 0 : y > z ? 1 : 2;
    for (let i = 1; i < order.length; i++) {
      const j = order[i],
        v = low[3 * j + axis];
      let k = i;
      while (k && low[3 * order[k - 1] + axis] > v) {
        order[k] = order[k - 1];
        k--;
      }
      order[k] = j;
    }
    for (let c = 0; c < order.length; c++) {
      const first = order[c],
        f = 3 * first;
      for (let d = c + 1; d < order.length; d++) {
        const second = order[d],
          s = 3 * second;
        if (low[s + axis] > high[f + axis]) break;
        const a = Math.min(first, second),
          b = Math.max(first, second);
        const reach = limit[a * n + b];
        if (
          !reach ||
          low[f] > high[s] ||
          low[s] > high[f] ||
          low[f + 1] > high[s + 1] ||
          low[s + 1] > high[f + 1] ||
          low[f + 2] > high[s + 2] ||
          low[s + 2] > high[f + 2]
        )
          continue;
        const i = 3 * parent[a],
          j = 3 * a,
          k = 3 * parent[b],
          l = 3 * b;
        const length = closest(row, i, j, k, l, q);
        const depth = reach - length;
        if (depth <= 1e-6) continue;
        // Ignore the socket at the base of a nearby branch, e.g. a jaw
        // hinge. The two shafts can still cross away from that socket.
        if (q.v < 0.1 && (parent[parent[b]] === a || parent[parent[b]] === parent[a])) continue;
        if (q.u < 0.1 && parent[parent[a]] === parent[b]) continue;
        if (length < 1e-9) crossing(row, rest, i, j, k, l, q);
        else {
          q.x /= length;
          q.y /= length;
          q.z /= length;
        }
        hits.push({ a, b, depth, nx: q.x, ny: q.y, nz: q.z, u: q.u, v: q.v });
      }
    }
    if (hits.length > 1) hits.sort((p, q) => p.a - q.a || p.b - q.b);
    return hits;
  };
}
