import { MathUtils, Vector3 } from 'three';
import { movePaw } from './video-transfer.js';

// The two hips provide a heading even if a custom rig has removed
// the tail or renamed the spine. Keep an approach and a release window.
function turnWeights(positions, stride, pads, count, rate) {
  const across = (i) => {
    const p = i * stride + 3 * (pads[0] - 3);
    const q = i * stride + 3 * (pads[pads.length / 2] - 3);
    return new Vector3(positions[p] - positions[q], 0, positions[p + 2] - positions[q + 2]);
  };
  const strength = new Float32Array(count);
  const radius = Math.round(0.12 * rate);
  let prev = across(0);
  for (let i = 1; i < count; i++) {
    const next = across(i);
    if (Math.min(prev.lengthSq(), next.lengthSq()) > 1e-10) {
      const turn = MathUtils.smoothstep(next.angleTo(prev) * rate, 0.4, 1.5);
      for (let j = Math.max(0, i - 1 - radius); j <= Math.min(count - 1, i + radius); j++)
        strength[j] = Math.max(strength[j], turn);
    }
    prev = next;
  }
  return strength;
}

// Fit measured feet and inferred forepaws to the native contact guide.
// Work one shot at a time, after selecting steps and before applying
// floor forces. Arm-driven paws keep their separate measured trajectory.
export function refinePawSupports(core, rig, rate, positions, contacts, plantEdges, stepping, distal = true) {
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const pads = rig.joints.flatMap((b, i) => (b.foot ? [i] : []));
  const n = positions.length / stride;
  if (![2, 4].includes(pads.length) || n < 2 || !plantEdges.some(Boolean)) return;
  const turns = turnWeights(positions, stride, pads, n, rate);
  if (!turns.some(Boolean)) return;
  const guide = core.guideMocap(positions, contacts);
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const edge = new Uint8Array(n + 1);
  const dx = new Float64Array(n),
    dz = new Float64Array(n);
  const limit = new Float64Array(n),
    radius = new Float64Array(n);
  const budget = new Float64Array(n);
  const change = new Vector3();
  const from = new Vector3(),
    to = new Vector3();
  // Reuse one five-joint chain per frame for every leg. Keep the native
  // guide immutable so even the retry pass fits the same observations.
  const fit = new Float64Array(n * 15);
  const rest = distal && pads.length === 4 ? new Float64Array(fit.length) : undefined;
  const changed = new Uint8Array(n);
  const bound = new Float64Array(n);
  let refined = false;
  for (const slot of pads.keys()) {
    const front = pads.length === 4 && slot % 2 === 1;
    if (front && !stepping) continue;
    const pad = pads[slot],
      upper = link(pad - 2),
      lower = link(pad - 1),
      span = upper + lower;
    const at = (j) => j * stride + 3 * pad;
    const weight = (j) => 5 * (pads.length * j + slot) + 4;
    const segment = (a) => new Vector3().fromArray(guide, a).sub(new Vector3().fromArray(guide, a - 3));
    dx.fill(0);
    dz.fill(0);
    limit.fill(0);
    budget.fill(0.24);
    let prevUpper = segment(at(0) - 6),
      prevLower = segment(at(0) - 3);
    for (let j = 0; j < n; j++) {
      const a = at(j);
      const height = guide[a - 2] - guide[a - 8];
      const flat = Math.hypot(guide[a - 3] - guide[a - 9], guide[a - 1] - guide[a - 7]);
      // Keep the current guide feasible when a wrist is nearly straight.
      radius[j] = Math.max(flat, Math.sqrt(Math.max(0, (0.998 * span) ** 2 - height ** 2)));
      edge[j] =
        plantEdges[pads.length * j + slot] && contacts[weight(j)] === 1 && contacts[weight(j - 1)] === 1;
      // Only an inferred recovery step may carry the offset through
      // lift. An observed swing, dropout or flight is never rewritten.
      if ((front && stepping?.[j] === slot) || contacts[weight(j)] === 1) {
        const extension = Math.hypot(flat, height) / span;
        limit[j] = (front ? 0.23 : 0.1) * span * turns[j] * MathUtils.smoothstep(extension, 0.31, 0.56);
      }
      // Precompute a conservative fallback for a fast knee or elbow.
      if (j) {
        const nextUpper = segment(a - 6),
          nextLower = segment(a - 3);
        const rotation = Math.max(prevUpper.angleTo(nextUpper), prevLower.angleTo(nextLower));
        // Share the remaining angular margin equally between both keys.
        // At sparse rates preserve an already large inter-frame swing.
        const scale = Math.min(0.24, 0.5 * Math.max(0, 0.6 - rotation));
        budget[j - 1] = Math.min(budget[j - 1], scale);
        budget[j] = scale;
        prevUpper = nextUpper;
        prevLower = nextLower;
      }
    }

    bound.fill(front ? 0.24 : 0.12);

    const axis = (out, j, offset) => {
      const p = 15 * j + offset;
      return out.set(fit[p] - fit[p - 3], fit[p + 1] - fit[p - 2], fit[p + 2] - fit[p - 1]);
    };
    function tighten(j) {
      bound[j] = budget[j];
      limit[j] = Math.min(limit[j], 2 * span * Math.sin(0.5 * budget[j]));
    }
    // A stationary paw can drive its elbow into a crossing leg during
    // a sharp pivot. Compare both sides against the same unmodified
    // guide so the answer does not depend on which side is fitted first.
    function crowdsElbow(j) {
      const opposite = j * stride + 3 * (pads[(slot + 2) % 4] - 2);
      const gapSq = (p, k) =>
        (p[k] - guide[opposite]) ** 2 +
        (p[k + 1] - guide[opposite + 1]) ** 2 +
        (p[k + 2] - guide[opposite + 2]) ** 2;
      const gap = gapSq(fit, 15 * j + 3);
      return gap < (0.1 * span) ** 2 && 1.5 * gap < gapSq(guide, at(j) - 6);
    }
    const release = 0.075;
    // The first fit establishes the reachable displacement at each key.
    // Repeat once so adjacent samples share any clipped displacement.
    for (let round = 0; round < 2; round++) {
      // Penalize pad velocity on observed holds, offset changes on
      // releases. A positive prior keeps the fit close to the guide.
      // Alternate directions and project into each leg's reach disc.
      for (let pass = 0; pass < (round ? 5 : 12); pass++)
        for (let k = 0; k < n; k++) {
          const j = pass % 2 ? k : n - 1 - k;
          if (!limit[j]) {
            dx[j] = dz[j] = 0;
            continue;
          }
          const a = at(j);
          const l = edge[j],
            r = edge[j + 1];
          const left = l ? 1 : j ? release : 0,
            right = r ? 1 : j + 1 < n ? release : 0;
          const prior = (l || r ? 0.008 : 0.07) * (30 / rate) ** 2;
          function solve(d, i) {
            const prev = j ? left * d[j - 1] + (l ? guide[i - stride] - guide[i] : 0) : 0;
            const next = j + 1 < n ? right * d[j + 1] + (r ? guide[i + stride] - guide[i] : 0) : 0;
            return (prev + next) / (prior + left + right);
          }
          const x = guide[a - 3] - guide[a - 9],
            z = guide[a - 1] - guide[a - 7];
          const tx = x + solve(dx, a),
            tz = z + solve(dz, a + 2);
          const f = Math.min(1, radius[j] / Math.max(1e-10, Math.hypot(tx, tz)));
          const u = f * tx - x,
            v = f * tz - z;
          const g = Math.min(1, limit[j] / Math.max(1e-10, Math.hypot(u, v)));
          dx[j] = g * u;
          dz[j] = g * v;
        }
      function place(j) {
        const a = at(j);
        changed[j] = 0;
        fit.set(guide.subarray(a - 9, a + 6), 15 * j);
        change.set(dx[j], 0, dz[j]);
        if (change.lengthSq() < 1e-12 || !bound[j]) return;
        movePaw(fit, 15 * j + 9, upper, lower, change, bound[j]);
        if (front && bound[j] > budget[j] && crowdsElbow(j)) {
          tighten(j);
          return place(j);
        }
        const delta = Math.hypot(fit[15 * j + 9] - guide[a], fit[15 * j + 11] - guide[a + 2]);
        changed[j] = Number(delta > 0);
        if (delta < change.length() * 0.99) limit[j] = Math.min(limit[j], delta);
      }
      for (let j = 0; j < n; j++) place(j);
      function tooFast(j, offset) {
        const actual = axis(from, j, offset).angleTo(axis(to, j - 1, offset));
        if (actual <= 0.6) return false;
        const a = at(j) - 9 + offset;
        return actual > segment(a).angleTo(segment(a - stride)) + 1e-6;
      }
      // Nearby joints can move together without increasing the angle
      // between keys. Only restrict both endpoints to the conservative
      // margin if their fitted motion actually overshoots the guide.
      // Each key can be tightened at most once. Walk back one edge when
      // replacing its right endpoint so a neighbour cannot lose its cap.
      for (let j = 1; j < n; j++) {
        if (!changed[j - 1] && !changed[j]) continue;
        if (!tooFast(j, 3) && !tooFast(j, 6)) continue;
        let revisit = false;
        for (let t = j - 1; t <= j; t++) {
          if (bound[t] <= budget[t]) continue;
          tighten(t);
          place(t);
          if (t < j) revisit = true;
        }
        if (revisit && j > 1) j -= 2;
      }
    }
    if (rest && settleDistalLinks(fit, rest, changed, guide, at, edge, turns, rate, lower, link(pad), front))
      refined = true;
    for (let j = 0; j < n; j++) {
      const a = at(j);
      if (!changed[j]) continue;
      // A fitted leg already includes the anchor and toe pitch. Skip
      // the second IK request but keep native floor and friction checks.
      positions.set(fit.subarray(15 * j + 3, 15 * j + 15), a - 6);
      contacts[weight(j)] = 0;
    }
  }
  return refined;
}

// A planted paw still has a little travel after its elbow reaches its
// limit. Leave that elbow fixed, and solve only the two links below it.
// Keep the ankle on the circle where the two link spheres intersect.
function settleDistalLinks(fit, rest, changed, guide, at, edge, turns, rate, lower, sole, front) {
  let applied = false;
  const n = changed.length;
  rest.set(fit);
  const span = lower + sole;
  const maxTurn = front ? 0.24 : 0.12;
  const prior = 0.02 * (30 / rate) ** 2;
  const axis = (out, path, k) =>
    out.set(path[k] - path[k - 3], path[k + 1] - path[k - 2], path[k + 2] - path[k - 1]);
  const from = new Vector3(),
    goal = new Vector3(),
    bend = new Vector3(),
    last = new Vector3();
  const shin = new Vector3(),
    foot = new Vector3(),
    pole = new Vector3(),
    tmp = new Vector3();

  // A rigid sweep about the elbow preserves ankle flexion and all heights.
  // Keep its angle separate from the 3D cone. A near-vertical link could
  // otherwise spin freely inside that cone. Reuse a single offset per key.
  const yaw = front ? new Float64Array(n) : undefined;
  const flexPasses = 6;
  const passes = flexPasses + (front ? 3 : 0);
  function withinAngles(j, p, cap) {
    if (shin.angleTo(bend) > maxTurn || foot.angleTo(axis(tmp, rest, p)) > cap) return false;
    for (const t of [j - 1, j + 1]) {
      if (t < 0 || t >= n) continue;
      if (shin.angleTo(axis(tmp, fit, 15 * t + 6)) > 0.6 || foot.angleTo(axis(tmp, fit, 15 * t + 9)) > 0.24)
        return false;
    }
    return true;
  }

  function sweep(j, p, cap, limit, ex, ez, error) {
    const l = edge[j],
      r = edge[j + 1];
    axis(from, fit, p - 3);
    axis(last, fit, p);
    // Closest point on the horizontal arc about the elbow. The toe
    // translates with the pad so its heading is still the measured one.
    const u = fit[p] - fit[p - 6],
      v = fit[p + 2] - fit[p - 4];

    const dot = u * (u + ex) + v * (v + ez),
      cross = v * ex - u * ez;
    if (Math.hypot(dot, cross) < 1e-8 * span ** 2) return false;
    let lo = -0.1 * turns[j],
      hi = -lo;
    for (const t of [j - 1, j + 1]) {
      if (t < 0 || t >= n) continue;
      lo = Math.max(lo, yaw[t] - 1.8 / rate);
      hi = Math.min(hi, yaw[t] + 1.8 / rate);
    }
    const turn = MathUtils.clamp(yaw[j] + Math.atan2(cross, dot), lo, hi) - yaw[j];
    function increasesSlide(q, held, dx, dz) {
      function farther(a, b) {
        const x = fit[a] - fit[b],
          z = fit[a + 2] - fit[b + 2];
        return (x + dx) ** 2 + (z + dz) ** 2 > x * x + z * z;
      }
      // A rotating toe can slide even when the pad improves. Also check
      // that point whenever it carries the contact at both ends.
      const grounded = (k) => fit[k + 4] <= 0.0005 || (held && fit[k + 4] <= fit[k + 1] + 1e-8);
      const toe = grounded(p) && grounded(q);
      return (held && farther(p, q)) || (toe && farther(p + 3, q + 3));
    }
    for (let attempt = 0; attempt < 5; ++attempt) {
      const move = turn * 0.5 ** attempt;
      if (Math.abs(move) <= 1e-5) break;
      const c = Math.cos(move),
        s = Math.sin(move);
      const dx = (c - 1) * u + s * v,
        dz = (c - 1) * v - s * u;
      if (Math.hypot(fit[p] - rest[p] + dx, fit[p + 2] - rest[p + 2] + dz) > limit) continue;
      // Never trade a better local fit for a larger slide on either hold.
      if (
        (ex - dx) ** 2 + (ez - dz) ** 2 >= error ||
        (j > 0 && increasesSlide(p - 15, l, dx, dz)) ||
        (j + 1 < n && increasesSlide(p + 15, r, dx, dz))
      )
        continue;
      shin.set(c * from.x + s * from.z, from.y, c * from.z - s * from.x);
      foot.set(c * last.x + s * last.z, last.y, c * last.z - s * last.x);
      if (!withinAngles(j, p, cap)) continue;
      fit[p - 3] += shin.x - from.x;
      fit[p - 1] += shin.z - from.z;
      fit[p] += dx;
      fit[p + 2] += dz;
      fit[p + 3] += dx;
      fit[p + 5] += dz;
      yaw[j] += move;
      return true;
    }
    return false;
  }

  // Alternate directions. Each accepted adjustment decreases the same
  // local sum of squared support velocities and changes in release offset.
  for (let pass = 0; pass < passes; ++pass) {
    for (let i = 0; i < n; ++i) {
      const j = pass % 2 ? i : n - 1 - i;
      const l = edge[j],
        r = edge[j + 1];
      if ((!l && !r) || !turns[j]) continue;
      const p = 15 * j + 9;
      const left = l ? 1 : j ? 0.3 : 0;
      const right = r ? 1 : j + 1 < n ? 0.3 : 0;
      function residual(k) {
        const prev = j ? left * (fit[k - 15] - rest[l ? k : k - 15]) : 0;
        const next = j + 1 < n ? right * (fit[k + 15] - rest[r ? k : k + 15]) : 0;
        return (prev + next) / (left + right + prior);
      }
      const x = residual(p),
        z = residual(p + 2);
      const ex = rest[p] + x - fit[p],
        ez = rest[p + 2] + z - fit[p + 2];
      const error = ex ** 2 + ez ** 2;
      if (error < 1e-8 * span ** 2) continue;

      axis(bend, guide, at(j) - 3);
      const cap = 0.24 * turns[j];
      // A release is a real step. Limit the change at either endpoint.
      const limit = Math.min(cap * sole, (!l && j) || (!r && j + 1 < n) ? 0.045 * span : Infinity);
      if (pass >= flexPasses) {
        if (sweep(j, p, cap, limit, ex, ez, error)) {
          applied = true;
          changed[j] = 1;
        }
        continue;
      }
      axis(from, rest, p - 3);
      axis(last, rest, p);
      const wanted = Math.hypot(x, z);
      const fraction = Math.min(1, limit / Math.max(wanted, 1e-10));
      for (let attempt = 0; attempt < 6; ++attempt) {
        const f = fraction * 0.6 ** attempt;
        if (((1 - f) * wanted) ** 2 >= error) break;
        goal.addVectors(from, last);
        goal.x += f * x;
        goal.z += f * z;
        const distance = goal.length();
        if (distance >= span || distance <= Math.abs(lower - sole) + 1e-8) continue;
        goal.multiplyScalar(1 / distance);
        const h = (lower ** 2 - sole ** 2 + distance ** 2) / (2 * distance);
        pole.copy(from).addScaledVector(goal, -from.dot(goal));
        if (pole.lengthSq() < 1e-10) continue;
        const radius = Math.sqrt(Math.max(0, lower ** 2 - h ** 2));
        shin.copy(goal).multiplyScalar(h).addScaledVector(pole.normalize(), radius);
        foot.copy(goal).multiplyScalar(distance).sub(shin);
        if (rest[p - 5] + shin.y < 0 || !withinAngles(j, p, cap)) continue;
        shin.add(tmp.fromArray(rest, p - 6)).toArray(fit, p - 3);
        // Translate the complete sole, preserving both contact heights,
        // toe pitch and the existing measured heading.
        fit[p] = rest[p] + f * x;
        fit[p + 2] = rest[p + 2] + f * z;
        fit[p + 3] = rest[p + 3] + f * x;
        fit[p + 5] = rest[p + 5] + f * z;
        applied = true;
        changed[j] = 1;
        break;
      }
    }
  }
  return applied;
}
