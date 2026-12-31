import { MathUtils, Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';
import { planTargetContacts } from './video-contacts.js';
import { movePaw } from './video-transfer.js';

const ground = 0.0005;

// The detector decides *when* a hold is plausible. The solved geometry
// decides which end of the sole touches the floor. Neither alone is a
// reason to pin a limb. Never infer a contact from a missing observation.
export function fitSupport(input) {
  const { rig, positions, stride, start, end, rate, frames, mode, forelegs, strength } = input;
  const result = { supports: 0, corrected: 0, peak: 0 };
  if (
    mode !== 'body' ||
    !Number.isFinite(strength) ||
    !(strength > 0 && strength <= 1) ||
    !(rate >= 5 && rate <= 36) ||
    end - start < 3
  )
    return result;
  if (
    !(positions instanceof Float32Array) ||
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(end) ||
    end > maxRecordingSamples
  )
    throw new Error('Invalid support fitting range.');
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const quad = pads.length === 4;
  const n = end - start;
  const plantEdges = new Uint8Array(n * pads.length);
  planTargetContacts({
    ...input,
    rate: Math.min(rate, 30),
    aspect: input.aspect ?? 1,
    landmarks: quad && forelegs !== 'arms' ? [27, 28, 28, 27] : undefined,
    plantEdges,
  });
  result.pads = pads;
  result.plantEdges = plantEdges;
  if (!plantEdges.some(Boolean)) return result;
  // Keep the native impulse boundary keys. Translations immediately
  // before takeoff or on touchdown would change the inferred velocity.
  const pinned = new Uint8Array(n);
  if (input.loop) pinned[0] = pinned[n - 1] = 1;
  for (let i = 0; i < n; ++i) {
    if (i && frames[start + i]?.cut) pinned[i - 1] = pinned[i] = 1;
    const offset = (start + i) * stride;
    if (pads.every((j) => Math.min(positions[offset + 3 * j + 1], positions[offset + 3 * j + 4]) >= 1e-5))
      pinned.fill(1, Math.max(0, i - 1), i + 2);
  }

  // Reuse one five-joint scratch chain across legs. Keep the hip and
  // original path intact until the entire interval passes verification.
  const work = new Float32Array(15 * n);
  const x = new Float64Array(n),
    z = new Float64Array(n);
  const pivot = new Uint8Array(n);
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  for (const [slot, pad] of pads.entries()) {
    if (quad && slot % 2 && forelegs === 'arms') continue;
    const moves = (j) => j >= pad - 2 && j <= pad + 1;
    if (moves(rig.prop?.joint) || rig.joints.some((b, j) => moves(b.parent) && !moves(j))) continue;
    const upper = link(pad - 2),
      lower = link(pad - 1),
      span = upper + lower;
    if (!(Math.min(upper, lower) > 1e-5 && Number.isFinite(span))) continue;
    const at = (i) => (i + start) * stride + 3 * pad;
    const opposite = 3 * (pads[(slot + pads.length / 2) % pads.length] - pad);
    const near = (k) => Math.max(positions[k + 1], positions[k + 1 - stride]) <= ground;
    pivot.fill(0);
    for (let i = 1; i < n; ++i) {
      if (
        !plantEdges[i * pads.length + slot] ||
        frames[i + start]?.poseEdited ||
        frames[i + start - 1]?.poseEdited ||
        frames[i + start]?.cut
      )
        continue;
      const k = at(i);
      const fixed = near(k),
        toe = near(k + 3);
      if (!fixed && !toe) continue;
      // During a turn one point can be stationary while the other swings
      // freely. Anchor the quieter grounded point without changing yaw.
      const travel = (p) =>
        (positions[p] - positions[p - stride]) ** 2 + (positions[p + 2] - positions[p + 2 - stride]) ** 2;
      pivot[i] = toe && (!fixed || travel(k + 3) < travel(k)) ? 2 : 1;
    }
    for (let i = 1; i < n; ) {
      if (!pivot[i]) {
        ++i;
        continue;
      }
      const first = i - 1;
      while (i < n && pivot[i]) ++i;
      const last = i - 1;
      fitInterval(
        {
          positions,
          rate,
          n,
          at,
          upper,
          lower,
          span,
          opposite,
          first,
          last,
          x,
          z,
          pivot,
          work,
          strength,
          pinned,
        },
        result,
      );
    }
  }
  return result;
}

function fitInterval(info, result) {
  const {
    positions: p,
    n,
    at,
    rate,
    upper,
    lower,
    span,
    first,
    last,
    x,
    z,
    pivot,
    work,
    strength,
    pinned,
  } = info;
  // Integrate slip at the rolling contact, not the position of the ankle.
  // At a toe-to-pad transition there must be no jump by one foot length.
  x[first] = z[first] = 0;
  let path = 0,
    sx = 0,
    sz = 0;
  for (let i = first + 1; i <= last; ++i) {
    const k = at(i) + (pivot[i] === 2 ? 3 : 0);
    const prior = at(i - 1) + (pivot[i] === 2 ? 3 : 0);
    const dx = p[k] - p[prior],
      dz = p[k + 2] - p[prior + 2];
    path += Math.hypot(dx, dz);
    x[i] = x[i - 1] + dx;
    z[i] = z[i - 1] + dz;
    sx += x[i];
    sz += z[i];
  }
  const drift = Math.hypot(x[last], z[last]);
  // A smooth directional shuffle can remain on the floor throughout.
  if (drift > 0.06 * span && drift > 0.85 * path) return;
  ++result.supports;
  if (path < 1e-5 * span) return;
  const duration = last - first + 1;
  const fade = Math.max(1, 0.095 * rate);
  const change = new Vector3();
  for (let i = first; i <= last; ++i) {
    // Ease inside the support. A small allowance at the ends lets the
    // anchor reduce directional drift instead of moving it to toe-off.
    const margin = Math.min(
      first || pinned[first] ? i - first : fade,
      last < n - 1 || pinned[last] ? last - i : fade,
    );
    const allowance = pinned[i]
      ? 0
      : MathUtils.lerp(0.25 / rate, 0.06, MathUtils.smoothstep(margin, 0, fade));
    change
      .set(sx / duration - x[i], 0, sz / duration - z[i])
      .clampLength(0, allowance * span)
      .multiplyScalar(strength);
    x[i] = change.x;
    z[i] = change.z;
  }
  // Shorten a whole proposal rather than dropping an unreachable key
  // between two fitted neighbours. A rejected interval leaves no trace.
  for (const factor of [1, 0.5, 0.25, 0.125, 0.0625]) {
    for (let i = first; i <= last; ++i) {
      const k = at(i);
      work.set(p.subarray(k - 9, k + 6), i * 15);
      change.set(factor * x[i], 0, factor * z[i]);
      if (change.lengthSq() > 1e-12) movePaw(work, i * 15 + 9, upper, lower, change, 0.14 * strength);
    }
    const checked = verify(info);
    if (!checked) continue;
    for (let i = first; i <= last; ++i) p.set(work.subarray(15 * i + 3, 15 * i + 15), at(i) - 6);
    result.corrected += checked.corrected;
    result.peak = Math.max(result.peak, checked.peak);
    return;
  }
}

function verify({ positions: p, at, rate, n, first, last, opposite, span, pivot, work }) {
  let corrected = 0,
    peak = 0,
    before = 0,
    after = 0,
    total = 0,
    maxBefore = 0,
    maxAfter = 0;
  const old = new Vector3(),
    next = new Vector3(),
    other = new Vector3();
  const prev = [new Vector3(), new Vector3()],
    prevFit = [new Vector3(), new Vector3()];
  const original = (v, i, j) => v.fromArray(p, at(i) - 9 + j);
  const fitted = (v, i, j) => (i < first || i > last ? original(v, i, j) : v.fromArray(work, i * 15 + j));
  const a0 = new Vector3(),
    a1 = new Vector3();
  const acceleration = (read, v, i, j) =>
    read(v, i, j)
      .add(read(other, i - 2, j))
      .addScaledVector(read(other, i - 1, j), -2);
  // Test the actual links through both boundaries. Never let a smaller
  // residual inside the interval buy a larger slide next to it.
  const begin = Math.max(0, first - 2);
  for (let i = begin; i <= Math.min(n - 1, last + 2); ++i) {
    let shift = 0;
    for (let j = 3; j <= 12; j += 3) {
      original(old, i, j);
      fitted(next, i, j);
      if (!(next.y >= -1e-6 && Math.max(Math.abs(next.x), Math.abs(next.z)) < 1000)) return;
      shift = Math.max(shift, next.distanceTo(old));
      original(other, i, j + opposite);
      if (next.distanceTo(other) + 1e-6 < Math.min(0.14 * span, old.distanceTo(other))) return;
      if (i > begin + 1) {
        acceleration(original, a0, i, j);
        acceleration(fitted, a1, i, j);
        // An acceleration stencil spans three keys. Divide the slack
        // between independent fits where it straddles support bounds.
        const budget = i >= first + 2 && i <= last ? 0.004 : 0.0015;
        if (a1.length() > a0.length() + budget || a1.distanceTo(a0) > Math.min(0.025 * span, 0.012)) return;
      }
      if (j > 6) {
        if (i <= begin || i > last + 1 || i < first) continue;
        original(other, i - 1, j);
        if (Math.max(old.y, other.y) > ground) continue;
        const a = Math.hypot(old.x - other.x, old.z - other.z);
        fitted(other, i - 1, j);
        const b = Math.hypot(next.x - other.x, next.z - other.z);
        // Guard both contact points, including the other side of a
        // toe roll. Two neighbouring holds can share a release edge.
        const budget = i <= first || i > last ? 0.0002 : 0.0004;
        if (b > a + Math.min(budget, 0.1 * a + 0.00001)) return;
        continue;
      }
      const side = j === 3 ? 0 : 1;
      if (i > begin) {
        const a = old.distanceTo(original(other, i - 1, j));
        const b = next.distanceTo(fitted(other, i - 1, j));
        if (b > a + (0.32 * span) / rate) return;
      }
      old.sub(original(other, i, j - 3));
      next.sub(fitted(other, i, j - 3));
      if (i > begin && next.angleTo(prevFit[side]) > Math.max(16 / rate, old.angleTo(prev[side])) + 1e-6)
        return;
      prev[side].copy(old);
      prevFit[side].copy(next);
    }
    if (!(shift <= 0.09 * span)) return;
    peak = Math.max(peak, shift);
    if (shift > 1e-6) corrected++;
    if (i > first && i <= last) {
      const j = pivot[i] === 2 ? 12 : 9;
      const a = original(old, i, j).distanceTo(original(other, i - 1, j));
      const b = fitted(next, i, j).distanceTo(fitted(other, i - 1, j));
      before += a;
      after += b;
      total += a - b;
      maxBefore = Math.max(maxBefore, a);
      maxAfter = Math.max(maxAfter, b);
    } else if (i > begin && (i === first || i === last + 1)) {
      let extra = 0;
      for (const j of [9, 12]) {
        const a = original(old, i, j).distanceTo(original(other, i - 1, j));
        if (Math.max(old.y, other.y) > ground) continue;
        const b = fitted(next, i, j).distanceTo(fitted(other, i - 1, j));
        extra = Math.max(extra, b - a);
      }
      total -= extra;
    }
  }
  if (corrected && total > 0 && after < before * 0.999 && maxAfter <= maxBefore + 1e-6)
    return { corrected, peak };
}
