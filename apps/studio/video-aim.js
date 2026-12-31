import { swingLines } from './video-swing.js';

// Damp changes in inferred depth on alternate samples. A sweep
// reads its two neighbours from the opposite parity, so the result
// does not depend on traversal direction. Keep the screen heading
// and both angular budgets even near a foreshortened projection.
export function easeSwingDepth({ frames, positions, stride, start, end, rate }, smoothing) {
  if (stride !== 75 || rate < 15 || !(smoothing > 0)) return;
  const threshold = Math.cos(16 / rate);
  const weight = Math.min(0.7, 0.75 * smoothing);
  for (let pass = 0; pass < 2; pass++)
    for (let i = start + 1 + pass; i < end - 1; i += 2) {
      if (
        !swingLines(frames, i, start, end) ||
        Number.isFinite(frames[i - 1]?.weaponAngle) ||
        Number.isFinite(frames[i]?.weaponAngle) ||
        Number.isFinite(frames[i + 1]?.weaponAngle)
      )
        continue;
      const k = i * stride + 72;
      const x = positions[k],
        y = positions[k + 1],
        z = positions[k + 2],
        span = Math.hypot(x, y);
      if (span < 1e-6) continue;
      const dx = positions[k - stride] + positions[k + stride];
      const dy = positions[k - stride + 1] + positions[k + stride + 1];
      const dz = positions[k - stride + 2] + positions[k + stride + 2];
      const norm = Math.hypot(dx, dy, dz);
      if (norm < 1e-5) continue;
      const blend = weight / norm;
      const u = span * (1 - weight) + (blend * (x * dx + y * dy)) / span;
      if (u < 1e-6) continue;
      const v = z * (1 - weight) + blend * dz;
      const length = Math.hypot(u, v);
      if (length < 1e-6) continue;
      const scale = u / (length * span),
        nz = v / length;
      const dot = (j) => scale * (positions[j] * x + positions[j + 1] * y) + nz * positions[j + 2];
      if (
        dot(k - stride) < threshold ||
        dot(k + stride) < threshold ||
        scale * (dx * x + dy * y) + nz * dz <= dx * x + dy * y + dz * z
      )
        continue;
      positions[k] = x * scale;
      positions[k + 1] = y * scale;
      positions[k + 2] = nz;
    }
}

// Restore as much inferred tilt as the turns on both sides allow.
// For fixed neighbouring tilt, the feasible arc is given by
// A cos(tilt) + B sin(tilt) >= cos(budget).
function permitted(key, other, limit, target) {
  if (!other) return target;
  const budget = limit * Math.abs(key.i - other.i);
  if (budget >= Math.PI) return target;
  const a = (key.x * other.x + key.y * other.y) * Math.cos(other.tilt);
  const b = Math.sin(other.tilt);
  const r = Math.hypot(a, b),
    threshold = Math.cos(budget);
  if (r < 1e-10 || threshold <= -r) return target;
  const tau = Math.PI * 2;
  const centre = Math.atan2(b, a);
  const anchor = centre + tau * Math.round((key.tilt - centre) / tau);
  const radius = Math.acos(Math.min(1, threshold / r));
  return target > key.tilt
    ? Math.max(key.tilt, Math.min(target, anchor + radius))
    : Math.min(key.tilt, Math.max(target, anchor - radius));
}

// A clicked tip determines a projected heading, not its depth. A fast
// pass towards the lens can reverse that heading while turning only a
// little in 3D. Only fit depth if the original marks exceed the turn
// budget. Each group shares one tilt and retains the marked headings.
export function fitAimDepth({ frames, positions, start, end, stride, rate, reverse }) {
  const limit = 16 / rate;
  if (stride !== 75 || !(limit > 0 && limit < Math.PI)) return 0;
  let count = 0;
  const groups = [],
    keys = [];
  function flush() {
    let changed = false;
    for (const g of groups) {
      if (g.n === 1) continue;
      const tilt = Math.atan2(g.z, g.span);
      for (let j = g.first.index; j <= g.last.index; j++) keys[j].tilt = tilt;
      changed = true;
    }
    if (changed) {
      // One reversal must not tilt a whole sequence of dense marks.
      for (let pass = 0; pass < 4; pass++)
        for (let n = 0; n < keys.length; n++) {
          const j = pass % 2 ? keys.length - 1 - n : n,
            key = keys[j];
          if (Math.abs(key.tilt - key.original) < 1e-7) continue;
          const target = permitted(key, keys[j - 1], limit, key.original);
          key.tilt = permitted(key, keys[j + 1], limit, target);
        }
      for (const { i, original, tilt, x, y } of keys) {
        if (Math.abs(original - tilt) < 1e-7) continue;
        const k = (i + 1) * stride - 3;
        const span = Math.cos(tilt);
        positions[k] = span * x;
        positions[k + 1] = span * y;
        positions[k + 2] = Math.sin(tilt);
        count++;
      }
    }
    groups.length = keys.length = 0;
  }
  for (let i = start; i < end; i++) {
    if (frames[i]?.cut) flush();
    if (!Number.isFinite(frames[i]?.weaponAngle)) continue;
    const k = (i + 1) * stride - 3;
    const span = Math.hypot(positions[k], positions[k + 1]),
      z = positions[k + 2];
    if (!(Number.isFinite(span) && span > 1e-6 && Number.isFinite(z))) {
      flush();
      continue;
    }

    if (groups.length && (i - groups.at(-1).last.i) * limit >= Math.PI) flush();
    const tilt = Math.atan2(z, span);
    const key = {
      i,
      x: positions[k] / span,
      y: positions[k + 1] / span,
      tilt,
      original: tilt,
      index: keys.length,
    };
    keys.push(key);
    let row = { first: key, last: key, span, z, maxSpan: 1, n: 1, sum: z };
    // Merging can make the preceding edge too fast. Check it again.
    // Each mark is pushed and popped once, including long dense edits.
    while (groups.length) {
      const prev = groups.at(-1);
      const step = (row.first.i - prev.last.i) * limit;
      const dot = Math.max(-1, Math.min(1, prev.last.x * row.first.x + prev.last.y * row.first.y));
      if (prev.z * row.z + prev.span * row.span * dot >= Math.cos(step) - 1e-7) break;
      // With equal depth, sin(half the 3D turn) = projected span
      // times sin(half the screen turn). Choose the closest allowed
      // common unit direction to the inferred axes in least squares.
      const sine = Math.sqrt((1 - dot) * 0.5);
      const maxSpan = Math.min(prev.maxSpan, row.maxSpan, sine > 0 ? Math.sin(step * 0.5) / sine : 1);
      const sum = prev.sum + row.sum;
      const projected = (prev.projected ?? prev.span) + (row.projected ?? row.span);
      const radius = Math.min(maxSpan, projected / Math.hypot(projected, sum));
      const depth = (Math.sign(sum) || (reverse ? -1 : 1)) * Math.sqrt(Math.max(0, 1 - radius * radius));
      row = {
        first: prev.first,
        last: row.last,
        n: prev.n + row.n,
        z: depth,
        span: radius,
        maxSpan,
        sum,
        projected,
      };
      groups.pop();
    }
    groups.push(row);
  }
  flush();
  return count;
}

// A coherent moving shaft can remain severely foreshortened after a fast
// reversal. Trust a run rather than a single ray. Preserve exact headings,
// depth sign, manual controls, and the angle budget on both sides.
export function liftProjection({ frames, positions, stride, start, end, rate, reverse }, smoothing) {
  if (stride !== 75 || !(rate >= 15 && rate <= 30 && smoothing > 0)) return;
  const step = 16 / rate,
    radius = Math.round(0.12 * rate);
  function read(i) {
    const k = i * stride + 72,
      x = positions[k],
      y = positions[k + 1],
      z = positions[k + 2],
      span = Math.hypot(x, y);
    return {
      i,
      k,
      x: x / Math.max(span, 1e-9),
      y: y / Math.max(span, 1e-9),
      z,
      span,
      tilt: Math.atan2(z, span),
    };
  }
  let first,
    strong = 0;
  for (let i = start; i <= end; i++) {
    const ray = i < end && swingLines(frames, i, start, end)?.[0];
    const p = ray && read(i);
    const supported =
      ray &&
      p.span > 1e-5 &&
      p.span < 0.65 &&
      ray.score >= 0.7 &&
      ray.clean >= 10 &&
      ray.background <= 0.2 &&
      Math.abs(ray.offset) <= 8 &&
      (reverse ? -1 : 1) * Math.cos(Math.atan2(p.y, p.x) - (ray.angle * Math.PI) / 180) > 0.97;
    if (supported) {
      first ??= i;
      if (ray.score > 1 && ray.clean >= 14) strong++;
      continue;
    }
    if (first == null) continue;
    const a = first,
      hits = strong;
    first = undefined;
    strong = 0;
    if (a <= start || i >= end || i - a < Math.max(3, radius) || hits < 2) continue;
    const before = read(a - 1),
      after = read(i);
    if (!(before.span > 1e-5 && after.span > 1e-5)) continue;
    const reversed = (u, v) => u.x * v.x + u.y * v.y < -0.5;
    if (!reversed(before, read(a)) && !reversed(read(i - 1), after)) continue;
    if (
      frames
        .slice(Math.max(start, a - radius), Math.min(end, i + radius))
        .some((f) => f?.poseEdited || Number.isFinite(f?.weaponAngle))
    )
      continue;
    for (let j = a; j < i; j++) {
      const v = read(j),
        left = read(j - 1),
        right = read(j + 1);
      if (!(left.span > 1e-5 && right.span > 1e-5)) continue;
      const target = Math.min(
        0.75,
        v.span + (Math.min(j - a + 1, i - j) * Math.min(1, smoothing * 2) * 5) / rate,
      );
      const tilt = Math.sign(v.z) * Math.acos(target);
      const next = permitted(v, right, step - 1e-6, permitted(v, left, step - 1e-6, tilt));
      const x = v.x * Math.cos(next),
        y = v.y * Math.cos(next),
        z = Math.sin(next);
      const can = (q) => q.x * x * q.span + q.y * y * q.span + q.z * z > Math.cos(step) + 1e-7;
      if (!can(left) || !can(right)) continue;
      positions[v.k] = x;
      positions[v.k + 1] = y;
      positions[v.k + 2] = z;
    }
  }
}
