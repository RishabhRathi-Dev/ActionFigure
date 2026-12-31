import { Matrix3, Quaternion, Vector3 } from 'three';
import { massCenter } from './video-flight-fit.js';

// The discrete angular momentum about the moving centre of mass is
// sum(m * r[i] cross r[i+1]) / dt. Work in units of L * dt, so all
// intervals share the same scale. Approximate each interval's inertia
// at its midpoint. Use the actual midpoint particle of an attached prop.
export function measureMomentum(input, first, last, inertias, planar) {
  const { rig, stride, positions, masses } = input;
  const a = new Vector3(),
    b = new Vector3(),
    cross = new Vector3();
  const prop = rig.prop;
  const centres = [];
  const intervals = [];
  function relative(i, j, target) {
    const row = i * stride;
    target.fromArray(positions, row + 3 * j);
    if (j === rig.joints.length) {
      const k = row + 3 * prop.joint;
      target.multiplyScalar(0.5 * prop.length);
      target.x += positions[k];
      target.y += positions[k + 1];
      target.z += positions[k + 2];
    }
    target.sub(centres[i - first]);
  }
  const mean = new Vector3();
  for (let i = first; i <= last; i++) {
    centres.push(new Vector3().fromArray(massCenter(input, i)));
    if (i === first) continue;
    const L = new Vector3();
    let dot = 0,
      xx = 0,
      yy = 0,
      zz = 0,
      xy = 0,
      xz = 0,
      yz = 0;
    for (let j = 0; j < masses.length; j++) {
      relative(i - 1, j, a);
      relative(i, j, b);
      const m = masses[j];
      L.addScaledVector(cross.crossVectors(a, b), m);
      if (planar) dot += m * (a.x * b.x + a.y * b.y);
      if (!inertias) continue;
      const { x, y, z } = a.add(b).multiplyScalar(0.5);
      xx += m * x * x;
      yy += m * y * y;
      zz += m * z * z;
      xy += m * x * y;
      xz += m * x * z;
      yz += m * y * z;
    }
    if (planar) planar.push(dot);
    if (inertias) {
      const I = new Matrix3().set(yy + zz, -xy, -xz, -xy, xx + zz, -yz, -xz, -yz, xx + yy);
      if (!(I.determinant() > 1e-6 * (xx + yy + zz) ** 3)) return;
      inertias.push(I.invert());
    }
    mean.add(L);
    intervals.push(L);
  }
  mean.multiplyScalar(1 / intervals.length);
  const variance = intervals.reduce((s, L) => s + L.distanceToSquared(mean), 0) / intervals.length;
  return { intervals, centres, variance };
}

// Find small rotations that reduce torque during free flight. Impose
// identity rotation at both supported ends. For the linearized problem
// dTheta = inv(I) * (target - L*dt), sum(dTheta) = 0 determines target.
// Re-evaluate the exact discrete objective after applying finite rotations.
export function settleSpin(input, first, last) {
  const { positions, rig, stride, rate, masses, frames, grip, strength } = input;
  const n = last - first;
  if (n < 4 || n > 60 || !(strength > 0) || !(rate > 0)) return false;
  for (let i = first + 1; i < last; i++) if (frames?.[i]?.poseEdited) return false;
  const inverse = [];
  const initial = measureMomentum(input, first, last, inverse);
  if (!initial || !(initial.variance > 0)) return false;
  const { centres, intervals } = initial;
  const sum = new Matrix3().multiplyScalar(0),
    target = new Vector3();
  for (const [i, I] of inverse.entries()) {
    for (let j = 0; j < 9; j++) sum.elements[j] += I.elements[j];
    target.add(intervals[i].clone().applyMatrix3(I));
  }
  if (!(sum.determinant() > 0)) return false;
  target.applyMatrix3(sum.invert());
  const angles = [new Vector3()];
  let peak = 0,
    speed = 0;
  for (let i = 0; i < n; i++) {
    const step = target.clone().sub(intervals[i]).applyMatrix3(inverse[i]);
    const theta = angles[i].clone().add(step);
    peak = Math.max(peak, theta.length());
    speed = Math.max(speed, step.length() * rate);
    angles.push(theta);
  }
  if (!(peak > 1e-4) || angles[n].length() > 1e-7) return false;
  const span = Math.max(...rig.joints.map((j) => j.p.y));
  const prop = rig.prop;
  const lock = prop && (grip?.startsWith('track') || grip === 'marker');
  let gain = Math.min(0.85, (lock ? 0.035 : 0.065) / peak, 0.5 / speed);
  const fraction = prop ? masses.at(-1) / masses.reduce((s, m) => s + m, 0) : 0;
  const rotate = new Quaternion(),
    point = new Vector3(),
    delta = new Vector3();
  const original = positions.subarray(first * stride, (last + 1) * stride);
  // A small angular change can move the end of a long tail or prop a
  // long way. Bound the whole trajectory by arc length before rotating.
  for (let i = 1; i < n; i++) {
    const row = i * stride;
    let radius = 0;
    for (let j = 0; j < rig.joints.length; j++)
      radius = Math.max(radius, point.fromArray(original, row + 3 * j).distanceTo(centres[i]));
    if (lock) radius += (fraction * prop.length) / 2;
    else if (prop) {
      point
        .fromArray(original, row + 3 * prop.joint)
        .addScaledVector(delta.fromArray(original, row + stride - 3), prop.length);
      radius = Math.max(radius, point.distanceTo(centres[i]));
    }
    const arc = radius * angles[i].length();
    if (arc > 0) gain = Math.min(gain, (0.0319 * span) / arc);
  }
  gain *= strength;
  if (!(gain * peak > 1e-4)) return false;
  const trial = original.slice();
  let maximum = 0;
  for (let i = 1; i < n; i++) {
    const row = i * stride;
    const theta = angles[i];
    const angle = theta.length() * gain;
    if (!angle) continue;
    rotate.setFromAxisAngle(theta.normalize(), angle);
    delta.set(0, 0, 0);
    if (prop) {
      const k = row + stride - 3;
      point.fromArray(original, k).applyQuaternion(rotate);
      if (lock) {
        // Preserve the measured direction exactly. Offset all particles
        // to account for the mass whose orientation is held in world space.
        delta
          .fromArray(original, k)
          .sub(point)
          .multiplyScalar((-fraction * prop.length) / 2);
      } else point.toArray(trial, k);
    }
    for (let j = 0; j < rig.joints.length; j++) {
      const k = row + 3 * j;
      point.fromArray(original, k).sub(centres[i]).applyQuaternion(rotate).add(centres[i]).add(delta);
      if (!(point.y > 0.00051 && Math.max(Math.abs(point.x), point.y, Math.abs(point.z)) < 999.99995))
        return false;
      point.toArray(trial, k);
      maximum = Math.max(
        maximum,
        Math.hypot(point.x - original[k], point.y - original[k + 1], point.z - original[k + 2]),
      );
    }
    if (prop) {
      const socket = row + 3 * prop.joint,
        axis = row + stride - 3;
      if (trial[socket + 1] + trial[axis + 1] * prop.length <= 0.00051) return false;
      const moved = (k) =>
        trial[socket + k] - original[socket + k] + (trial[axis + k] - original[axis + k]) * prop.length;
      maximum = Math.max(maximum, Math.hypot(moved(0), moved(1), moved(2)));
    }
  }
  if (!(maximum <= 0.032 * span)) return false;
  const fitted = measureMomentum({ ...input, positions: trial }, 0, n);
  if (!(fitted.variance < initial.variance * 0.995)) return false;
  original.set(trial);
  return true;
}
