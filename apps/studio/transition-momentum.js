import { Vector3 } from 'three';

// Use logarithmic displacement at the boundary direction. Unlike a
// chord, this measures a constant angular speed exactly on a great circle.
function spin(a, b) {
  const axis = new Vector3().crossVectors(a, b);
  const s = axis.length();
  return s < 1e-10 ? axis.setScalar(0) : axis.multiplyScalar(Math.atan2(s, a.dot(b)) / s);
}

// One-sided estimates use a short window in seconds. Keep the nearest
// velocity dominant for clean motion. Give the wider estimate more say
// when an unusually short exposure magnifies tracking noise.
export function edgeMotion(clip, last, stride, seconds) {
  const {
    count,
    times,
    track: { positions },
  } = clip;
  if (!Number.isInteger(count) || count < 2 || times?.length !== count || positions.length !== count * stride)
    throw new Error('Incomplete transition clip.');
  const step = last ? -1 : 1;
  const at = last ? count - 1 : 0;
  const samples = [];
  for (let i = at; i >= 0 && i < count && samples.length < 12; i += step) {
    const age = step * (times[i] - times[at]);
    if (samples.length >= 2 && age > 0.09) break;
    const row = positions.subarray(i * stride, (i + 1) * stride);
    if (
      (samples.length && (!(age > samples.at(-1).age) || !Number.isFinite(seconds / age))) ||
      !row.every(Number.isFinite)
    )
      throw new Error('Invalid transition samples or timing.');
    samples.push({ age, row });
  }
  function link(j, parent) {
    const point = (row) => {
      const p = new Vector3().fromArray(row, 3 * j);
      if (parent >= 0) p.sub(new Vector3().fromArray(row, 3 * parent));
      if (j && !p.lengthSq()) throw new Error('A transition link has no direction.');
      return p;
    };
    const value = point(samples[0].row);
    const ref = value.clone().normalize();
    const velocity = new Vector3(),
      mean = new Vector3();
    let weight = 0;
    for (let k = 1; k < samples.length; k++) {
      const { age, row } = samples[k];
      const next = point(row);
      const delta = j ? spin(ref, next.normalize()) : next.sub(value);
      delta.multiplyScalar(step / age);
      if (k === 1) velocity.copy(delta);
      else {
        mean.addScaledVector(delta, age);
        weight += age;
      }
    }
    const dt = samples[1].age;
    if (weight && velocity.lengthSq() > 1e-12)
      velocity.lerp(mean.divideScalar(weight), Math.max(0.2, 1 - dt / 0.008));
    const reliable = dt <= 0.15 && velocity.length() < (j ? 30 : 15);
    return { value, velocity: velocity.multiplyScalar(seconds), reliable };
  }
  return { row: samples[0].row, link };
}

// Cancel the cubic's endpoint acceleration locally. Taper this correction
// after 80 ms to avoid concentrating the whole move in the middle. Return
// any remaining velocity to the path with damped decay. The cubic window
// makes its value, rate and acceleration vanish at the opposite edge.
export function transitionBasis(u, seconds) {
  const v = 1 - u;
  const bounded = { t: u * u * (3 - 2 * u), start: u * v * v, end: -v * u * u, lead: 0, trail: 0 };
  const a = u * u * v ** 3 * Math.exp((-seconds * u) / 0.08);
  const b = v * v * u ** 3 * Math.exp((-seconds * v) / 0.08);
  const rate = seconds / 0.11;
  const carry = (s, r) => s * r ** 3 * (1 + (3 + rate) * s) * Math.exp(-rate * s);
  return {
    smooth: {
      t: bounded.t + 3 * (b - a),
      start: bounded.start + 2 * a - b,
      end: bounded.end + a - 2 * b,
      lead: carry(u, v),
      trail: -carry(v, u),
    },
    bounded,
  };
}
