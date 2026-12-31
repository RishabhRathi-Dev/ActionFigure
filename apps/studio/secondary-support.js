import { createSelfContact } from './self-contact.js';

// Scale the incoming rotations together before accepting a row. Clipping
// individual XYZ values would change bone lengths and detach hard children.
const tolerance = 1e-7;
const length = (p, k, h) => Math.hypot(p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]);

// A quadratic shoulder brings the response smoothly to full strength.
function knee(limit) {
  if (limit <= 0.8) return Math.max(0, limit);
  return limit >= 1.2 ? 1 : 1 - (1.2 - limit) ** 2 / 0.8;
}

export function createSecondarySupport(source, positions, { softness, pin, masses, times }) {
  const {
    rig: { joints, prop },
    count,
    landing,
  } = source;
  const n = joints.length,
    stride = 3 * (n + Number(!!prop));
  const fixed = new Set([0]);
  let reach = 0,
    feet = 0;
  for (const [j, bone] of joints.entries()) {
    const role = source.roles?.[j] ?? bone.name;
    if (/^(Pelvis|Spine|Chest|Neck|Head|(Left|Right) (shoulder|elbow))$/.test(role)) fixed.add(j);
    if (!bone.foot) continue;
    if (joints[j + 1]?.parent === j) fixed.add(j + 1);
    for (let h = j; h >= 0; h = joints[h].parent) fixed.add(h);
    const ankle = bone.parent,
      bend = joints[ankle]?.parent,
      mount = joints[bend]?.parent;
    if (mount >= 0) {
      reach += length(positions, 3 * ankle, 3 * bend) + length(positions, 3 * bend, 3 * mount);
      feet++;
    }
  }
  const moving = new Uint8Array(n + Number(!!prop));
  for (const [j, bone] of joints.entries()) {
    if (!fixed.has(j) && (softness[j] > 0 || moving[bone.parent])) moving[j] = 1;
  }
  if (prop) moving[n] = moving[prop.joint];
  const protectedRows = new Set(source.pinSteps);
  const contacts = createSelfContact(source);
  let originalDepth;
  const total = masses?.reduce((a, b) => a + b, 0);
  const budget = feet && total > 0 ? (0.015 * reach * total) / feet : Infinity;
  const height = landing?.height ?? 0;
  // The last triple is a unit direction. Test the actual displacements
  // at the socket, loaded centre and tip, including the swept stage edge.
  function point(p, r, j, c) {
    return j < n ? p[r + 3 * j + c] : p[r + 3 * prop.joint + c] + prop.length * p[r + 3 * n + c];
  }
  const side = (x) => (height ? (x - landing.edge) * landing.direction : -1);
  function crossing(x, y, u, v) {
    if ((x >= 0 && u >= 0) || (x < 0 && u < 0)) return height;
    return y + ((v - y) * x) / (x - u);
  }
  function assess(i, trial, soft) {
    if (trial?.length !== stride) return -1;
    const row = i * stride;
    let limit = Infinity,
      mx = 0,
      my = 0,
      mz = 0;
    for (let j = 0; j < moving.length; j++) {
      const k = 3 * j,
        b = row + k;
      if (!moving[j]) {
        if (
          trial[k] !== positions[b] ||
          trial[k + 1] !== positions[b + 1] ||
          trial[k + 2] !== positions[b + 2]
        )
          return -1;
        continue;
      }
      const parent = j < n ? joints[j].parent : prop.joint;
      const x = point(trial, 0, j, 0),
        y = point(trial, 0, j, 1),
        z = point(trial, 0, j, 2);
      if (!Number.isFinite(x + y + z)) return -1;
      if (j < n) {
        const err = length(trial, k, 3 * parent) - length(positions, b, row + 3 * parent);
        if (Math.abs(err) > 2e-6 + 2e-7 * Math.max(Math.abs(x), Math.abs(y), Math.abs(z))) return -1;
      } else if (Math.abs(Math.hypot(trial[k], trial[k + 1], trial[k + 2]) - 1) > 1e-5) return -1;
      const a = point(positions, row, j, 0),
        h = point(positions, row, j, 1);
      const s = side(x),
        old = side(a);
      const level = s >= 0 ? height : 0;
      const same = s >= 0 === old >= 0;
      if (y < Math.min(level, h - (old >= 0 ? height : 0) + level) - tolerance && (!same || !soft)) return 0;
      if (height) {
        const safe = (p, r, q) => {
          const u = side(point(p, r, q, 0)),
            v = point(p, r, q, 1);
          const baseline = p === trial ? row : r;
          const before = crossing(
            old,
            h,
            side(point(positions, baseline, q, 0)),
            point(positions, baseline, q, 1),
          );
          return crossing(s, y, u, v) >= Math.min(height, before) - tolerance;
        };
        if (
          !safe(trial, 0, parent) ||
          (i && !safe(positions, row - stride, j)) ||
          (i + 1 < count && !safe(positions, row + stride, j))
        )
          return 0;
      }
      if (soft && h - y > tolerance && same) {
        if (h <= level) return -1;
        limit = Math.min(limit, (h - level) / (h - y));
        // Approach a low point before contact. A falling branch cannot
        // retain a correction that the next sample would have to undo.
        for (let l = i + 1; l < count && l <= i + 6 && times[l] - times[i] < 0.08; l++) {
          const r = l * stride;
          const floor = side(point(positions, r, j, 0)) >= 0 ? height : 0;
          const free = Math.max(0, point(positions, r, j, 1) - floor);
          limit = Math.min(limit, free / (h - y) + 14 * (times[l] - times[i]));
        }
      }
      if (total > 0) {
        const m = masses[j];
        if (j < n) {
          mx += (x - a) * m;
          my += (y - h) * m;
          mz += (z - positions[b + 2]) * m;
        } else {
          const grip = 3 * parent;
          const delta = (c) =>
            trial[grip + c] -
            positions[row + grip + c] +
            0.5 * prop.length * (trial[k + c] - positions[b + c]);
          mx += delta(0) * m;
          my += delta(1) * m;
          mz += delta(2) * m;
        }
      }
    }
    const displacement = Math.hypot(mx, my, mz);
    if (!soft && displacement > budget) return 0;
    if (displacement) limit = Math.min(limit, budget / displacement);
    // Compare to this frame's driven pose. A folded limb can already be
    // in contact. Let it separate, but never push it deeper with a spring.
    for (const { a, b, depth } of contacts(trial)) {
      if (!moving[a] && !moving[b]) continue;
      if (!originalDepth) {
        originalDepth = new Map();
        for (const pair of contacts(positions.subarray(row, row + stride)))
          originalDepth.set(pair.a * n + pair.b, pair.depth);
      }
      if (depth > (originalDepth.get(a * n + b) ?? 0) + tolerance) return 0;
    }
    return soft ? knee(limit) : 1;
  }
  const pinned = (i) => pin?.[i] || protectedRows.has(i);
  function solve(i, buildRow, cap, preview) {
    let row = buildRow(cap);
    // Predicted ceilings already include soft mass and ground limits.
    // Always retest exact geometry, particularly at a moving stage edge.
    const limit = assess(i, row, preview || !limits);
    if (limit < 0) return 0;
    let gain = cap * limit;
    if (gain !== cap) {
      if (gain > 0) row = buildRow(gain);
      if (!gain || assess(i, row, false) !== 1) {
        // Check the rebuilt spherical trajectory, including at a stage
        // discontinuity. Zero gain always means the unmodified sample.
        let high = gain || cap;
        gain = 0;
        for (let k = 0; k < 10; k++) {
          const mid = (high + gain) / 2;
          if (assess(i, buildRow(mid), false) === 1) gain = mid;
          else high = mid;
        }
        if (!gain) return 0;
        row = buildRow(gain);
      }
    }
    if (!preview) positions.set(row, i * stride);
    return gain;
  }
  let previous = -2,
    applied = 1,
    limits;
  function fit(i, buildRow, cap = 1, preview = false) {
    if (pinned(i)) return 0;
    originalDepth = undefined;
    if (preview) {
      const limit = solve(i, buildRow, cap, true);
      if (limit < 1) (limits ??= new Float64Array(count).fill(1))[i] = limit;
      return limit;
    }
    if (previous === i - 1) cap = Math.min(cap, applied + 14 * (times[i] - times[previous]));
    previous = i;
    applied = cap > 0 ? solve(i, buildRow, cap, false) : 0;
    return applied;
  }
  // A hard stop can otherwise retract an entire branch in one sample.
  // Ease each angular constraint in and out in seconds, never across a key.
  function envelope() {
    if (!limits) return null;
    const caps = limits.slice();
    for (let i = 0; i < count; i++) {
      if (limits[i] === 1) continue;
      for (const step of [-1, 1]) {
        for (let j = i + step; j >= 0 && j < count && !pinned(j); j += step) {
          const t = Math.abs(times[j] - times[i]) / 0.09;
          if (t >= 1) break;
          caps[j] = Math.min(caps[j], limits[i] + (1 - limits[i]) * t * t * (3 - 2 * t));
        }
      }
    }
    return caps;
  }
  return { fit, envelope };
}
