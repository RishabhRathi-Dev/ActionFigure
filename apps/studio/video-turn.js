import { Quaternion, Vector3 } from 'three';

const up = new Vector3(0, 1, 0);

// The midpoint of the least upper and greatest lower rate-limited
// envelopes minimizes the maximum deviation from the measured turn.
// Operate on continuous angles so a full spin is not lost at ±π.
export function limitTurn(angles, step, upper, raw) {
  raw.set(angles);
  upper.set(angles);
  const n = angles.length;
  function extend(i, j) {
    upper[i] = Math.max(upper[i], upper[j] - step);
    angles[i] = Math.min(angles[i], angles[j] + step);
  }
  for (let i = 1; i < n; i++) extend(i, i - 1);
  for (let i = n - 2; i >= 0; i--) extend(i, i + 1);
  for (let i = 0; i < n; i++) angles[i] = 0.5 * (angles[i] + upper[i]);
  // Restore unaffected samples towards their measured direction. Each
  // update stays inside the feasible interval of both neighbours.
  function restore(i) {
    const a = angles[i - 1] ?? angles[i + 1],
      b = angles[i + 1] ?? a;
    if (a === undefined) return;
    const lower = Math.max(a, b) - step,
      higher = Math.min(a, b) + step;
    angles[i] = Math.max(lower, Math.min(higher, raw[i]));
  }
  for (let i = 0; i < n; i++) restore(i);
  for (let i = n - 1; i >= 0; i--) restore(i);
}

function unwrap(q, prior) {
  const d = 2 * Math.atan2(q.y, q.w) - prior;
  return prior + Math.atan2(Math.sin(d), Math.cos(d));
}

export function planBodyTurns(measured, from, start, end, rate, budget) {
  const yaw = new Quaternion(),
    chest = new Quaternion(),
    target = new Quaternion(),
    twist = new Quaternion();
  const across = new Vector3(),
    other = new Vector3();
  function step(i) {
    const k = from * i;
    const delta = (left, right) =>
      across
        .fromArray(measured, k + left * 3)
        .sub(other.fromArray(measured, k + right * 3))
        .setY(0);
    const turn = i === start ? Math.PI : Math.min(12 / rate, Math.PI / 2 - 1e-4);
    if (delta(3, 12).lengthSq() > 1e-6)
      yaw.rotateTowards(target.setFromAxisAngle(up, Math.atan2(-across.x, -across.z)), turn);
    target.copy(yaw);
    // Stay just inside the antipode so interpolation takes the short arc through zero.
    if (delta(8, 17).lengthSq() > 1e-6)
      target.rotateTowards(twist.setFromAxisAngle(up, Math.atan2(-across.x, -across.z)), Math.PI / 2 - 1e-4);
    // A sudden shoulder label exchange can put the shortest quaternion
    // arc on the far side of the pelvis. Return towards the pelvis if
    // that arc would twist the interpolated spine by over a quarter turn.
    twist.copy(chest);
    chest.rotateTowards(target, turn);
    if (Math.abs(chest.dot(yaw)) < Math.SQRT1_2) chest.copy(twist).rotateTowards(yaw, turn);
  }

  if (!(budget < 12) || rate < 8 || end - start < 3) return { yaw, chest, step };
  const n = end - start,
    base = new Float64Array(n),
    top = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    step(i + start);
    base[i] = unwrap(yaw, base[i - 1] ?? 0);
    top[i] = unwrap(chest, top[i - 1] ?? base[0]);
  }
  const scratch = new Float64Array(n),
    raw = new Float64Array(n);
  limitTurn(base, budget / rate, scratch, raw);
  limitTurn(top, budget / rate, scratch, raw);
  return {
    yaw,
    chest,
    step(i) {
      yaw.setFromAxisAngle(up, base[i - start]);
      chest.setFromAxisAngle(up, top[i - start]);
    },
  };
}
