import { massCenter } from './video-flight-fit.js';

const gravity = 9.81;
const contact = 0.0005,
  clearance = 0.005;

// Only for short, corroborated support exchanges. First and last are
// grounded. Fit the loaded centre under gravity, including held mass,
// leaving all observed relative positions and shaft directions alone.
function trial(input, { first, last }) {
  const {
    rig,
    positions: p,
    stride,
    rate,
    masses,
    frames,
    mode,
    loop,
    friction = 0.8,
    start = 0,
    end = frames?.length,
  } = input;
  const n = last - first,
    { joints, prop } = rig,
    size = 3 * joints.length;
  if (
    !(
      Array.isArray(frames) &&
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end <= frames.length &&
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      first > Math.max(start, 0) &&
      last + 1 < Math.min(end, frames.length) &&
      rate >= 15 &&
      rate <= 36 &&
      n >= 4 &&
      n / rate >= 0.13 &&
      n / rate <= 0.42 &&
      friction > 0 &&
      friction <= 2 &&
      mode === 'body' &&
      !loop &&
      stride === size + (prop ? 3 : 0) &&
      p instanceof Float32Array &&
      p.length >= (last + 2) * stride &&
      masses?.length * 3 === stride &&
      masses.every((m) => m > 0 && Number.isFinite(m))
    )
  )
    return false;
  const pads = joints.flatMap((b, j) => (b.foot ? [3 * j + 1] : []));
  const height = Math.max(...joints.map((b) => b.p.y));
  if (!(pads.length >= 2 && height > 0 && Number.isFinite(height))) return false;
  const gap = (i, j) => Math.min(p[i * stride + j], p[i * stride + j + 3]);
  for (let i = first - 1; i <= last + 1; i++) {
    const f = frames[i];
    if (
      !f?.image ||
      f.poseEdited ||
      Number.isFinite(f.weaponAngle) ||
      (i > first - 1 && f.cut) ||
      !pads.some((j) => Math.abs(gap(i, j)) <= contact)
    )
      return false;
  }
  const transfer = (a, b) => pads.some((j) => Math.abs(gap(a, j)) <= contact && gap(b, j) > 0.02 * height);
  if (!transfer(first, last) || !transfer(last, first)) return false;
  const a = massCenter(input, first),
    b = massCenter(input, last);
  const fall = gravity / (rate * rate),
    peak = (fall * n * n) / 8;
  if (Math.abs(b[1] - a[1]) >= 0.5 * fall * n * (n - 1)) return false;
  const source = p.subarray((first - 1) * stride, (last + 2) * stride);
  if (!source.every(Number.isFinite)) return false;
  const q = source.slice(),
    bank = { ...input, positions: q };
  let displacement = 0;
  for (let i = 1; i < n; i++) {
    const c = massCenter(input, first + i),
      row = (i + 1) * stride;
    const shift = c.map(
      (v, d) => a[d] + ((b[d] - a[d]) * i) / n + (d === 1 ? 0.5 * fall * i * (n - i) : 0) - v,
    );
    if (
      !(
        shift[1] > clearance &&
        shift[1] <= Math.min(0.35, peak + 0.08 * height) &&
        Math.hypot(shift[0], shift[2]) <= Math.min(0.1, 0.045 * height + 0.2 * peak)
      )
    )
      return false;
    displacement = Math.max(displacement, Math.hypot(...shift));
    for (let j = 0; j < size; j += 3) {
      const k = row + j;
      q[k] += shift[0];
      q[k + 1] += shift[1];
      q[k + 2] += shift[2];
      if (!(q[k + 1] > clearance && Math.max(Math.abs(q[k]), q[k + 1], Math.abs(q[k + 2])) < 1000))
        return false;
    }
    if (prop && !(q[row + 3 * prop.joint + 1] + q[row + size + 1] * prop.length > clearance)) return false;
  }
  const c = Array.from({ length: n + 3 }, (_, i) => massCenter(bank, i));
  for (let i = 1; i <= n + 1; i++) {
    const [x, y, z] = c[i].map((v, k) => c[i - 1][k] + c[i + 1][k] - 2 * v + (k === 1 ? fall : 0));
    if (i === 1 || i === n + 1) {
      if (!(y > 0 && y * rate <= 5 && Math.hypot(x, z) <= friction * y + 1e-6)) return false;
    } else if (!(Math.hypot(x, y, z) < 1e-6)) return false;
  }
  return { displacement, positions: q.subarray(2 * stride, (n + 1) * stride), offset: (first + 1) * stride };
}

// Preserve the observed timing whenever possible. When a loaded or
// longer body cannot use that interval, compare only adjacent supports
// confirmed by the detector. Minimize peak change in world position.
export function fitExchange(input, window) {
  let best = trial(input, window);
  if (!best && window.alternatives?.length <= 2) {
    for (const option of window.alternatives) {
      if (
        !(
          (option.first === window.first - 1 && option.last === window.last) ||
          (option.first === window.first && option.last === window.last + 1)
        )
      )
        continue;
      const candidate = trial(input, option);
      if (!candidate) continue;
      if (best && Math.abs(candidate.displacement - best.displacement) < 1e-8) return false;
      if (!best || candidate.displacement < best.displacement) best = candidate;
    }
  }
  if (!best) return false;
  input.positions.set(best.positions, best.offset);
  return true;
}
