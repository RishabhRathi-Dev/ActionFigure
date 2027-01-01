import { MathUtils, Quaternion, Vector3 } from 'three';
import { createSelfContact } from './self-contact.js';
import { clipFloor } from './clip-placement.js';

const point = (row, i) => new Vector3().fromArray(row, 3 * i);
const pair = (c) => c.a * 128 + c.b;

// Restrict the response to joints with a free degree of rotation.
// A knee can swivel around hip → ankle without changing foot placement.
// Moving a free link carries all its children, including a held load.
function mobility({ rig: { joints }, roles }) {
  const pivots = new Map();
  const fixed = new Set();
  const chain = joints.map(() => []);
  for (const [i, b] of joints.entries())
    if (b.foot) {
      const ankle = b.parent,
        bend = joints[ankle].parent;
      for (let j = i; j >= 0; j = joints[j].parent) fixed.add(j);
      fixed.add(i + 1);
      pivots.set(bend, { id: bend, parent: joints[bend].parent, ankle, children: [bend] });
      chain[bend].push(bend);
      chain[ankle].push(bend);
    }
  for (const [id, b] of joints.entries()) {
    const role = roles?.[id] ?? b.name;
    if (fixed.has(id) || !/^(Custom|Tail |Trunk |(Left|Right) (elbow|wrist|hand|ear))/.test(role)) continue;
    pivots.set(id, { id, parent: b.parent, children: [] });
    chain[id] = [id, ...chain[b.parent].filter((j) => pivots.get(j).ankle === undefined)];
    for (const j of chain[id]) pivots.get(j).children.push(id);
  }
  // Follow attachments on a bend, but leave its ankle and sole fixed.
  for (const pivot of pivots.values()) {
    if (pivot.ankle === undefined) continue;
    for (const [i, b] of joints.entries())
      if (i !== pivot.ankle && pivot.children.includes(b.parent)) pivot.children.push(i);
  }
  return { chain, pivots };
}

// Jacobian of the distance between the two closest capsule points with
// respect to each joint's rotation vector. A common pivot rotates both
// sides by the same amount and cannot separate them.
function response(row, hits, joints, chain, pivots) {
  const turns = new Map();
  const constraints = [];
  for (const { a, b, u, v, depth, nx, ny, nz } of hits) {
    const normal = new Vector3(nx, ny, nz);
    const terms = [];
    let denom = 0,
      swivelOnly = true;
    for (const [i, t, sign, other] of [
      [a, u, 1, b],
      [b, v, -1, a],
    ]) {
      if (!chain[i]?.length) continue;
      const site = point(row, joints[i].parent).lerp(point(row, i), t);
      for (const j of chain[i].slice(0, 4)) {
        if (chain[other]?.includes(j)) continue;
        const { parent, ankle } = pivots.get(j);
        const base = point(row, parent);
        const gradient = site.clone().sub(base).cross(normal).multiplyScalar(sign);
        if (ankle !== undefined) gradient.projectOnVector(point(row, ankle).sub(base));
        else swivelOnly = false;
        if (!turns.has(j)) turns.set(j, new Vector3());
        const turn = turns.get(j);
        denom += gradient.lengthSq();
        terms.push({ turn, gradient });
      }
    }
    // A knee locked between a hip and planted ankle can only swivel.
    // Near the axis of that swivel a tiny footprint adjustment can
    // reverse the lever arm. Use penetration depth as the damping
    // length so the response goes smoothly through zero at that point.
    if (denom > 0) constraints.push({ depth, denom: denom + (swivelOnly ? depth ** 2 : 0), terms });
  }
  // Simultaneous contacts share joints. Revisit earlier constraints
  // after resolving their neighbours and regularize short lever arms.
  for (let pass = 0; pass < 4; pass++)
    for (const { depth, denom, terms } of constraints) {
      let gap = depth;
      for (const { turn, gradient } of terms) gap -= gradient.dot(turn);
      if (gap > 0)
        for (const { turn, gradient } of terms)
          turn.addScaledVector(gradient, gap / (denom + 0.0001)).clampLength(0, 0.32);
    }
  return turns;
}

function rotate(row, turns, pivots, prop, gain) {
  const trial = row.slice();
  for (const [id, vector] of turns) {
    const { parent, ankle, children } = pivots.get(id);
    const base = point(trial, parent);
    const spin = vector.clone();
    if (ankle !== undefined) spin.projectOnVector(point(trial, ankle).sub(base));
    const angle = spin.length() * gain;
    if (angle < 1e-8) continue;
    const q = new Quaternion().setFromAxisAngle(spin.normalize(), angle);
    for (const j of children)
      point(trial, j)
        .sub(base)
        .applyQuaternion(q)
        .add(base)
        .toArray(trial, 3 * j);
    if (prop && children.includes(prop.joint))
      new Vector3()
        .fromArray(trial, row.length - 3)
        .applyQuaternion(q)
        .normalize()
        .toArray(trial, row.length - 3);
  }
  return trial;
}

function safe(source, row, trial, masses, budget) {
  const { joints, prop } = source.rig;
  const load = new Vector3();
  for (let j = 0; j < joints.length + Number(!!prop); j++) {
    const tip = j === joints.length;
    const p = point(row, j),
      q = point(trial, j);
    if (tip) {
      p.multiplyScalar(prop.length).add(point(row, prop.joint));
      q.multiplyScalar(prop.length).add(point(trial, prop.joint));
    }
    if (q.equals(p)) continue;
    if (
      !Number.isFinite(q.x + q.y + q.z) ||
      q.y - clipFloor(source, q) < Math.min(0, p.y - clipFloor(source, p)) - 1e-6
    )
      return false;
    if (masses) {
      if (tip) {
        p.lerp(point(row, prop.joint), 0.5);
        q.lerp(point(trial, prop.joint), 0.5);
      }
      load.addScaledVector(q.sub(p), masses[j] ?? 0);
    }
  }
  return load.length() <= budget;
}

export function resolveSelfCollisions(source, positions, { pin, times, strength, masses }) {
  const stats = { selfContacts: 0, selfCorrections: 0 };
  if (!strength) return stats;
  const {
    count,
    rig: { joints, prop },
  } = source;
  const stride = positions.length / count;
  const contacts = createSelfContact(source);
  const { chain, pivots } = mobility(source);
  const budget = masses
    ? masses.reduce((sum, m) => sum + m, 0) * 0.012 * Math.max(0.25, joints[0].p.y)
    : Infinity;
  const rows = new Map();
  const sample = (i) => positions.subarray(i * stride, (i + 1) * stride);
  const locked = (i) =>
    i === 0 || i === count - 1 || pin[i] || times[i] - times[i - 1] > 0.15 || times[i + 1] - times[i] > 0.15;
  const total = (arr) => arr.reduce((s, h) => s + h.depth, 0);
  function plan(i) {
    if (rows.has(i)) return rows.get(i);
    const row = sample(i),
      hits = contacts(row);
    stats.selfContacts += hits.length;
    for (const { a, b, depth } of hits)
      if (depth > (stats.selfPeak?.depth ?? 0)) stats.selfPeak = { a, b, depth, step: i };
    const entry = hits.length ? { hits, turns: response(row, hits, joints, chain, pivots) } : null;
    rows.set(i, entry);
    return entry;
  }
  function attempt({ row, hits, turns }, gain) {
    const trial = rotate(row, turns, pivots, prop, gain);
    if (!safe(source, row, trial, masses, budget)) return;
    const remaining = contacts(trial);
    if (total(remaining) >= total(hits) - 1e-7) return;
    if (remaining.some((h) => h.depth > (hits.find((c) => pair(c) === pair(h))?.depth ?? 0) + 1e-6)) return;
    return trial;
  }
  // A symmetric filter uses the actual clip clock. Never borrow samples
  // through a cut or a protected pose. Keep only the active window in RAM.
  function correction(i) {
    if (locked(i)) return;
    const current = plan(i);
    if (!current?.turns.size) return;
    const turns = new Map();
    let sum = 0,
      fade = 1;
    for (const dir of [-1, 1]) {
      for (let k = i + (dir > 0 ? 1 : 0); k >= 0 && k < count; k += dir) {
        const age = Math.abs(times[k] - times[i]);
        if (age > 0.16) break;
        if (locked(k)) {
          fade = Math.min(fade, MathUtils.smoothstep(age, 0, 0.16));
          break;
        }
        if (age >= 0.075) continue;
        const weight = (times[k + 1] - times[k - 1]) * (1 - age / 0.075) ** 2;
        sum += weight;
        for (const [j, v] of plan(k)?.turns ?? []) {
          if (!current.turns.has(j)) continue;
          if (!turns.has(j)) turns.set(j, new Vector3());
          turns.get(j).addScaledVector(v, weight);
        }
      }
    }
    const entry = { row: sample(i), hits: current.hits, turns };
    for (let g = 1; g >= 0.0625; g *= 0.5) {
      const gain = (strength * g * fade) / sum;
      const trial = attempt(entry, gain);
      // The normal can reverse after a link passes through the centre
      // of another. Never accept an apparent improvement that depends
      // on crossing the obstruction at an intermediate strength.
      if (trial && attempt(entry, 0.5 * gain) && attempt(entry, 0.125 * gain))
        return { ...entry, trial, gain };
    }
  }
  // Contact normals can flip when two fast limbs cross. Limit the speed
  // of the correction (not of the performance) on both sides of a flip,
  // and test shortened rotations again for clearance before committing.
  const pending = new Map(),
    caps = new Map();
  let oldest = 0;
  for (let i = 1; i < count; i++) {
    while (oldest < i && times[i] - times[oldest] > 0.16) rows.delete(oldest++);
    const entry = correction(i),
      prior = pending.get(i - 1);
    if (entry) pending.set(i, entry);
    if (entry || prior) {
      let change = 0;
      for (let j = 0; j < joints.length * 3; j += 3) {
        const delta = (k) =>
          (entry ? entry.trial[k] - entry.row[k] : 0) - (prior ? prior.trial[k] - prior.row[k] : 0);
        change = Math.max(change, Math.hypot(delta(j), delta(j + 1), delta(j + 2)));
      }
      const dt = times[i] - times[i - 1];
      if (change > 1.15 * dt) caps.set(i, (1.15 * dt) / change);
    }
    for (const [step, c] of pending) {
      if (i !== count - 1 && times[i] - times[step] < 0.16) break;
      let gain = 1;
      for (const [k, cap] of caps) {
        if (times[step] - times[k] > 0.16) {
          caps.delete(k);
          continue;
        }
        const distance = Math.max(0, times[step] - times[k], times[k - 1] - times[step]);
        gain = Math.min(gain, MathUtils.lerp(cap, 1, MathUtils.smoothstep(distance, 0, 0.16)));
      }
      const trial = gain === 1 ? c.trial : attempt(c, gain * c.gain);
      if (trial) {
        c.row.set(trial);
        stats.selfCorrections++;
      }
      pending.delete(step);
    }
  }
  return stats;
}
