import { Matrix3, Vector3 } from 'three';

const finite = (p) => Number.isFinite(p?.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

// Solve the local least-squares problem inside a ball around the starting
// pelvis. Damping also picks a short displacement on nearly singular rigs.
function step(jacobian, residual, offset, limit) {
  const transpose = jacobian.clone().transpose();
  const normal = transpose.clone().multiply(jacobian);
  const rhs = residual.add(offset.applyMatrix3(jacobian)).applyMatrix3(transpose);
  const solve = (damping) => {
    const matrix = normal.clone();
    for (const i of [0, 4, 8]) matrix.elements[i] += damping;
    return rhs.clone().applyMatrix3(matrix.invert());
  };
  let low = 1e-7;
  const candidate = solve(low);
  if (candidate.length() <= limit) return candidate;
  // The norm decreases monotonically as the multiplier increases.
  let high = low + rhs.length() / limit;
  for (let i = 0; i < 16; ++i) {
    const mid = (low + high) / 2;
    if (solve(mid).length() > limit) low = mid;
    else high = mid;
  }
  return solve(high);
}

// World-space metres, Y up. evaluate applies the existing pose and contact
// solver and returns the achieved mass centre, or null for an invalid pose.
export function solveMassTarget({
  target,
  evaluate,
  start = new Vector3(),
  limit = 0.5,
  tolerance = 0.0005,
  budget = 20,
}) {
  if (
    !finite(target) ||
    !finite(start) ||
    typeof evaluate !== 'function' ||
    !Number.isFinite(limit) ||
    limit < 0 ||
    !Number.isFinite(tolerance) ||
    tolerance < 0 ||
    !Number.isSafeInteger(budget) ||
    budget < 1
  )
    return null;
  target = new Vector3().copy(target);
  start = new Vector3().copy(start);
  let evaluations = 0,
    best = null;
  const done = () => evaluations >= budget || (best && best.error <= tolerance);
  function sample(translation) {
    if (done() || !finite(translation)) return null;
    translation = translation.clone().sub(start).clampLength(0, limit).add(start);
    if (!finite(translation)) return null;
    evaluations++;
    const value = evaluate(translation.clone());
    if (!finite(value)) return null;
    const center = new Vector3().copy(value);
    const error = center.distanceTo(target);
    if (!Number.isFinite(error)) return null;
    const point = { translation, center, error };
    if (!best || error < best.error) best = point;
    return point;
  }

  // A pure horizontal move may be impossible at full leg extension.
  // Allow the knees to flex. If one direction is blocked, keep the
  // feasible components before closing in on the reach boundary.
  function boundary(base, goal, jacobian) {
    const p = base.translation;
    const delta = goal.clone().sub(p);
    const lateral = Math.hypot(delta.x, delta.z);
    let anchor;
    if (lateral > tolerance) {
      if (delta.y !== 0) anchor = sample(goal.clone().setY(p.y));
      const drop = Math.max(0.001, lateral * lateral);
      anchor ??= sample(goal.clone().setY(p.y - drop));
      anchor ??= sample(goal.clone().setY(p.y - 3 * drop));
    }
    if (!anchor) {
      for (const axis of ['x', 'z']) {
        if (Math.abs(delta[axis]) <= tolerance) continue;
        const trial = goal.clone();
        trial[axis] = p[axis];
        if (!trial.equals(p)) sample(trial);
      }
    }
    let low = anchor ?? best,
      high = goal;
    for (let i = 0; i < 20 && !done(); ++i) {
      // The knee's response can change rapidly near extension. Refit
      // the local derivative if one step already made good progress.
      if (budget - evaluations >= 7 && best.error < Math.min(0.25 * base.error, 0.005 + 0.06 * base.error)) {
        const predicted = best.translation.clone().sub(p).applyMatrix3(jacobian).add(base.center);
        if (predicted.distanceTo(best.center) > tolerance) return true;
      }
      if (low.translation.distanceTo(high) <= Math.max(tolerance * 0.25, 1e-7)) break;
      const mid = low.translation.clone().lerp(high, 0.5);
      if (anchor) {
        // As the knees straighten the mass can drift horizontally.
        // Compensate using the last feasible pose while seeking height.
        const predicted = mid.clone().sub(low.translation).applyMatrix3(jacobian).add(low.center);
        const correction = target.clone().sub(predicted).setY(0);
        mid.add(correction);
        // Leave a little bend to allow that lateral step near a fully
        // extended leg. A fixed height would trap the solve on its tip.
        if (delta.y > 0) mid.y -= 0.2 * correction.length();
      }
      const candidate = sample(mid);
      if (candidate) low = candidate;
      else high = mid;
    }
  }

  sample(start);
  if (!best && limit) sample(start.clone().setY(start.y - 0.001));
  if (!best) return null;
  for (let pass = 0; pass < 4 && limit && !done(); ++pass) {
    const base = best;
    const residual = target.clone().sub(base.center);
    const jacobian = new Matrix3();
    // One-sided probes keep this inexpensive even when fitting multiple
    // path knots. Probe the other side if a leg is at its reach limit.
    if (budget - evaluations >= 4) {
      const h = Math.min(limit, 0.002, Math.max(0.0001, base.error / 20));
      for (let axis = 0; axis < 3 && !done(); ++axis) {
        const p = base.translation;
        const x = p.getComponent(axis);
        const sign = Math.sign(residual.getComponent(axis)) || 1;
        for (const direction of [sign, -sign]) {
          if (budget - evaluations < 2) break;
          const probe = p.clone().setComponent(axis, x + direction * h);
          if (probe.distanceTo(start) > limit) continue;
          const samplePoint = sample(probe);
          if (!samplePoint) continue;
          const column = samplePoint.center
            .clone()
            .sub(base.center)
            .divideScalar(direction * h);
          if (finite(column)) column.toArray(jacobian.elements, 3 * axis);
          break;
        }
      }
    }
    const goal = step(jacobian, residual, base.translation.clone().sub(start), limit).add(start);
    if (done() || !finite(goal) || goal.distanceToSquared(base.translation) < 1e-18) break;
    const trial = sample(goal);
    if (!trial) {
      if (boundary(base, goal, jacobian)) continue;
      break;
    }
    if (trial.error >= base.error && best === base) {
      sample(base.translation.clone().lerp(goal, 0.5));
      if (best === base) break;
    }
  }
  return { ...best, reached: best.error <= tolerance, evaluations };
}
