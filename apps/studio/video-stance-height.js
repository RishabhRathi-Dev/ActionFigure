import { landmark } from './retarget.js';
import { movePaw } from './video-transfer.js';
import { massCenter } from './video-flight-fit.js';
import { Vector3 } from 'three';

const median = (values) => {
  const a = Array.from(values).sort((a, b) => a - b);
  return 0.5 * (a[(a.length - 1) >> 1] + a[a.length >> 1]);
};

// Only used for the verified stationary-camera one-leg stance. A lifted leg
// can pull the hip detector upward. Compare changes in shoulder and ear
// height instead. Reject a large head tilt, a folding trunk or a flat root.
function observe(fit, span) {
  const { frames, start, end, stride, rate, positions: p } = fit;
  const n = end - start;
  const upper = new Float64Array(n),
    heads = new Float64Array(n),
    trunks = new Float64Array(n),
    scales = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const f = frames[start + j];
    if (!f?.image || f.poseEdited || Number.isFinite(f.weaponAngle) || (j && f.cut)) return;
    const [a, b, c, d, e, g, h, k] = [7, 8, 11, 12, 23, 24, 27, 28].map((id) => landmark(f.image, id));
    if (
      ![a, b, c, d, e, g].every(
        (q) => q && q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1 && (q.visibility ?? 1) > 0.65,
      )
    )
      return;
    const head = 0.5 * (a.y + b.y),
      shoulder = 0.5 * (c.y + d.y),
      hip = 0.5 * (e.y + g.y);
    const floor = Math.max(
      ...[h, k].filter((q) => q && q.y > 0 && q.y < 1 && (q.visibility ?? 1) > 0.55).map((q) => q.y),
    );
    const size = floor - shoulder;
    if (!(size > 0.15 && shoulder > head && hip > shoulder && hip < floor)) return;
    heads[j] = shoulder - head;
    trunks[j] = hip - shoulder;
    scales[j] = size;
    upper[j] = 0.5 * (shoulder + head);
  }
  const scale = median(scales),
    head = median(heads),
    trunk = median(trunks);
  if (head < 0.07 * scale || head > 0.25 * scale || trunk < 0.26 * scale || trunk > 0.53 * scale) return;
  for (let i = 0; i < n; i++) {
    if (Math.abs(heads[i] - head) > 0.06 * scale || Math.abs(trunks[i] - trunk) > 0.08 * scale) return;
    if (i && Math.abs(upper[i] - upper[i - 1]) > 0.1 * scale) return;
  }
  const profile = new Float64Array(n),
    root = new Float64Array(n);
  // Convert screen changes using one projected hip-to-ankle height.
  const world = span / (scale - trunk);
  for (let i = 0; i < n; i++) {
    root[i] = p[(start + i) * stride + 1];
    profile[i] = -upper[i] * world - root[i];
  }
  if (Math.max(...root) - Math.min(...root) < 0.015 * span) return;
  const radius = Math.ceil(0.16 * rate);
  const smoothed = profile.map((_, i) => {
    let s = 0,
      w = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) {
      const weight = Math.exp(-0.5 * ((j - i) / (0.05 * rate)) ** 2);
      w += weight;
      s += weight * profile[j];
    }
    return s / w;
  });
  const mid = median(smoothed);
  return smoothed.map((d) => d - mid);
}

// Solve in the hip frame, moving the ankle by the opposite amount. Reject
// a partial reach or horizontal clamp before restoring exact ankle positions.
function solve(leg, trial, p, row, dy) {
  const { pad, upper, lower, span, delta } = leg;
  const k = row + pad * 3;
  if (!movePaw(trial, k, upper, lower, delta.set(0, -dy, 0), 0.16)) return false;
  const bendXY = Math.hypot(trial[k - 6] - p[k - 6], trial[k - 5] + dy - p[k - 5]);
  return (
    Math.abs(trial[k + 1] - p[k + 1] + dy) < 1e-6 &&
    Math.hypot(trial[k] - p[k], trial[k + 2] - p[k + 2]) < 1e-6 &&
    bendXY <= 0.06 * span &&
    trial[k - 5] + dy >= 0
  );
}

function energy(input, positions, legs) {
  const { stride } = input,
    com = { ...input, positions };
  let body = 0,
    peak = 0,
    limb = 0,
    joint = 0,
    root = 0,
    angular = 0,
    turn = 0,
    speed = 0;
  const centers = Array.from({ length: 3 }, () => new Float64Array(3));
  const a = new Vector3(),
    b = new Vector3();
  const axis = (k, v) =>
    v.set(
      positions[k] - positions[k - 3],
      positions[k + 1] - positions[k - 2],
      positions[k + 2] - positions[k - 1],
    );
  for (let i = 0; i < positions.length / stride; i++) {
    const c = massCenter(com, i, centers[i % 3]);
    if (i) {
      for (const { pad } of legs)
        for (const j of [pad - 1, pad - 2]) {
          const k = i * stride + j * 3;
          const rad = axis(k, a).angleTo(axis(k - stride, b));
          angular += rad * rad;
          turn = Math.max(turn, rad);
          let s = 0;
          for (let r = k; r < k + 3; r++) s += (positions[r] - positions[r - stride]) ** 2;
          speed = Math.max(speed, s);
        }
    }
    if (i < 2) continue;
    const second = (k) => positions[k] - 2 * positions[k - stride] + positions[k - 2 * stride];
    root += second(i * stride + 1) ** 2;
    let sum = 0;
    for (let j = 0; j < 3; j++) sum += (c[j] - 2 * centers[(i + 2) % 3][j] + centers[(i + 1) % 3][j]) ** 2;
    body += sum;
    peak = Math.max(peak, sum);
    for (const { pad } of legs) {
      let s = 0;
      for (let k = i * stride + 3 * (pad - 2); k < i * stride + 3 * (pad - 1); k++) s += second(k) ** 2;
      limb += s;
      joint = Math.max(joint, s);
    }
  }
  return { body, peak, limb, joint, root, angular, turn, speed };
}

// Include the unchanged pose in every row. No trial writes through to the
// caller until all legs, the prop and the loaded COM agree on a path.
export function fitStanceHeight(input) {
  const { positions: bank, rig, stride, start, end, rate, masses } = input,
    n = end - start;
  const steps = 12;
  if (
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(end) ||
    !input.frames ||
    end > input.frames.length ||
    !(bank instanceof Float32Array) ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop)) ||
    bank.length < stride * end ||
    masses?.length * 3 !== stride ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    !(n >= rate * 0.6 && n <= rate * 6 && rate >= 12 && rate <= 36) ||
    input.loop ||
    input.mode !== 'body' ||
    !(input.friction > 0 && input.friction <= 2)
  )
    return 0;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  if (
    !pads.length ||
    pads.some((j) => j < 3 || j + 1 >= rig.joints.length) ||
    (pads.length === 4 && input.forelegs === 'arms')
  )
    return 0;
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const legs = pads.map((pad) => {
    const upper = link(pad - 2),
      lower = link(pad - 1);
    return { pad, upper, lower, span: upper + lower, delta: new Vector3() };
  });
  if (legs.some((l) => !(l.upper > 1e-5 && l.lower > 1e-5 && Number.isFinite(l.span)))) return 0;
  const moving = new Set(legs.flatMap(({ pad }) => [pad - 2, pad - 1, pad, pad + 1]));
  const fixed = new Set(legs.flatMap(({ pad }) => [pad - 1, pad, pad + 1]));
  if (moving.has(rig.prop?.joint) || rig.joints.some((b, j) => moving.has(b.parent) && !moving.has(j)))
    return 0;
  const span = Math.min(...legs.map((l) => l.span));
  const goal = observe(input, span);
  if (!goal) return 0;
  const p = bank.subarray(start * stride, end * stride),
    trial = p.slice();
  if (!p.every(Number.isFinite) || !goal.some((v) => Math.abs(v) > 0.008 * span)) return 0;
  const old = energy(input, p, legs);
  const values = [];
  for (let i = 0; i < n; i++) {
    const row = i * stride;
    if (!legs.some(({ pad }) => Math.min(p[row + 3 * pad + 1], p[row + 3 * pad + 4]) < 1e-5)) return 0;
    const samples = [];
    for (let t = 0; t <= 2 * steps; t++) {
      const dy = ((t <= steps ? t : steps - t) * span * 0.03) / steps;
      trial.set(p.subarray(row, row + stride), row);
      if (t) {
        if (!legs.every((leg) => solve(leg, trial, p, row, dy))) continue;
        let clear = true;
        for (let j = 0; j < rig.joints.length; j++) {
          const k = row + 3 * j;
          if (fixed.has(j)) trial.set(p.subarray(k, k + 3), k);
          else trial[k + 1] += dy;
          if (!fixed.has(j) && !(Math.min(p[k + 1], trial[k + 1]) > 0.005)) clear = false;
        }
        if (rig.prop) {
          const k = row + 3 * rig.prop.joint + 1;
          if (!(Math.min(p[k], trial[k]) + rig.prop.length * trial[row + stride - 2] > 0.005)) clear = false;
        }
        if (!clear) continue;
      }
      const q = trial.slice(row, row + stride);
      samples.push({
        q,
        dy,
        center: massCenter({ ...input, positions: q }, 0),
        error: (dy - goal[i] * 0.5) ** 2,
      });
    }
    values.push(samples);
  }
  const bounds = admissible(input, p, moving, span);
  const path = choose(values, legs, input, old, bounds);
  if (!path) return 0;
  let changed = 0,
    initial = 0,
    error = 0;
  for (let i = 0; i < n; i++) {
    const { q, dy } = values[i][path[i]];
    trial.set(q, i * stride);
    if (path[i]) changed++;
    initial += goal[i] ** 2;
    error += (goal[i] - dy) ** 2;
  }
  if (!changed || !(error < initial)) return 0;
  const after = energy(input, trial, legs);
  if (Object.keys(old).some((k) => !(after[k] <= old[k] + 1e-9))) return 0;
  p.set(trial);
  return changed;
}

// Dynamic programming over consecutive pairs gives every acceleration a
// three-sample stencil, including both ends. The objective penalizes image
// error, loaded acceleration and mean knee acceleration in squared metres.
function choose(values, legs, { rate, friction }, old, bounds) {
  const speed = old.speed + 1e-9,
    peak = old.joint + 1e-9,
    turn = Math.cos(old.turn + 1e-7);
  const weight = 4 * (rate / 30) ** 4;
  const gravity = 9.81 / rate ** 2;
  const cost = (x, y, z, row) => {
    const a = x.center,
      b = y.center,
      c = z.center;
    const u = a[0] + c[0] - 2 * b[0],
      v = a[1] + c[1] - 2 * b[1],
      w = a[2] + c[2] - 2 * b[2];
    const deficit = Math.max(0, -v - gravity, Math.sqrt(u * u + w * w) - friction * (v + gravity));
    let bend = 0,
      knee = 0;
    for (const leg of legs) {
      const k = leg.pad * 3 - 6;
      let d = 0;
      for (let j = k; j < k + 3; j++) d += (x.q[j] + z.q[j] - 2 * y.q[j]) ** 2;
      if (d > row.knee[leg.pad - 2]) return;
      bend += d;
      knee = Math.max(knee, d);
    }
    const body = u * u + v * v + w * w;
    return { deficit, knee, body, objective: body + (0.5 * bend) / legs.length };
  };
  const transition = (x, y) => {
    const a = x.q,
      b = y.q;
    for (const leg of legs) {
      for (const k of [leg.pad * 3 - 6, leg.pad * 3 - 3]) {
        let s = 0,
          ab = 0,
          aa = 0,
          bb = 0;
        for (let j = k; j < k + 3; j++) {
          s += (a[j] - b[j]) ** 2;
          const u = a[j] - a[j - 3],
            v = b[j] - b[j - 3];
          ab += u * v;
          aa += u * u;
          bb += v * v;
        }
        if (s > speed || ab < turn * Math.sqrt(aa * bb)) return false;
      }
    }
    return true;
  };
  const n = values.length;
  let total = Float64Array.from(values[0], (x) => x.error);
  const back = [];
  for (let i = 1; i < n; i++) {
    const row = values[i],
      prev = values[i - 1],
      prev2 = i > 1 ? values[i - 2] : [null];
    const baseline = i > 1 ? cost(prev2[0], prev[0], row[0], bounds[i]) : undefined;
    const next = new Float64Array(prev.length * row.length).fill(Infinity);
    back[i] = new Uint8Array(next.length);
    for (const [j, y] of prev.entries()) {
      for (const [k, z] of row.entries()) {
        const key = j * row.length + k;
        const rise = z.dy - y.dy;
        if (rise < bounds[i].vMin || rise > bounds[i].vMax || !transition(y, z)) continue;
        for (let h = 0; h < prev2.length; h++) {
          let score = total[h * prev.length + j] + z.error;
          if (score >= next[key]) continue;
          if (i > 1) {
            const d = rise - y.dy + prev2[h].dy;
            if (d < bounds[i].aMin || d > bounds[i].aMax) continue;
            const c = cost(prev2[h], y, z, bounds[i]);
            if (!c) continue;
            if (c.deficit > baseline.deficit + 1e-7 || c.body > old.peak + 1e-9 || c.knee > peak) continue;
            score += weight * c.objective;
          }
          if (score < next[key]) {
            next[key] = score;
            back[i][key] = h;
          }
        }
      }
    }
    total = next;
  }
  const best = total.indexOf(Math.min(...total));
  if (!Number.isFinite(total[best])) return;
  const path = new Uint8Array(n);
  path[n - 1] = best % values[n - 1].length;
  path[n - 2] = Math.floor(best / values[n - 1].length);
  for (let i = n - 1; i > 1; i--) path[i - 2] = back[i][path[i - 1] * values[i].length + path[i]];
  return path;
}

// All torso joints share a vertical shift. Intersect the velocity and
// acceleration intervals left after accounting for unchanged XZ motion.
// For an armed rig the final triplet encodes a direction. Evaluate the
// moving tip at its actual position rather than treating it as a joint.
function admissible({ rig, rate, stride }, p, moving, span) {
  const n = p.length / stride;
  const bounds = Array.from({ length: n }, () => ({
    knee: [],
    vMin: -Infinity,
    vMax: Infinity,
    aMin: -Infinity,
    aMax: Infinity,
  }));
  const local = Math.min(0.007 * span, 6 / rate ** 2);
  let speed = 0,
    acc = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < n; i++) {
      const row = bounds[i];
      for (let j = 0; j < stride / 3; j++) {
        const k = i * stride + 3 * j;
        const value =
          j < rig.joints.length
            ? (k) => p[k]
            : (k) => p[k + 3 * (rig.prop.joint - j)] + rig.prop.length * p[k];
        const v = (k) => value(k) - value(k - stride),
          a = (k) => v(k) - v(k - stride);
        const v2 = v(k) ** 2 + v(k + 1) ** 2 + v(k + 2) ** 2;
        const a2 = i > 1 ? a(k) ** 2 + a(k + 1) ** 2 + a(k + 2) ** 2 : 0;
        if (!pass) {
          if (moving.has(j)) {
            row.knee[j] = (Math.sqrt(a2) + local) ** 2;
            continue;
          }
          speed = Math.max(speed, v2);
          acc = Math.max(acc, a2);
        } else if (!moving.has(j)) {
          const dv = Math.sqrt(Math.max(0, speed - v2 + v(k + 1) ** 2));
          row.vMin = Math.max(row.vMin, -dv - v(k + 1) - 1e-7);
          row.vMax = Math.min(row.vMax, dv - v(k + 1) + 1e-7);
          if (i > 1) {
            const da = Math.sqrt(
              Math.max(0, Math.min(acc, (Math.sqrt(a2) + local) ** 2) - a2 + a(k + 1) ** 2),
            );
            row.aMin = Math.max(row.aMin, -da - a(k + 1) - 1e-7);
            row.aMax = Math.min(row.aMax, da - a(k + 1) + 1e-7);
          }
        }
      }
    }
  }
  return bounds;
}
