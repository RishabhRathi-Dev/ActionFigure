import { fitImpacts } from './video-impact-fit.js';
import { landmark } from './retarget.js';
import { massCenter } from './video-flight-fit.js';

// Fit a single higher support only when both shoes change levels and stay
// there. A short, steady setup and recovery are needed to distinguish a
// step from a tuck, a camera zoom or a performer walking away.
function stance(frames, aspect, start, n) {
  const rows = [];
  for (let i = start; i < start + n; i++) {
    const p = (j) => landmark(frames[i]?.image, j);
    const ids = [11, 12, 23, 24, 27, 28, 31, 32];
    if (
      !ids.every((j) => {
        const v = p(j);
        return v && v.x > 0 && v.x < 1 && v.y > 0 && v.y < 1 && (v.visibility ?? 1) > 0.35;
      })
    )
      continue;
    const span = (i, j) => Math.hypot(aspect * (p(i).x - p(j).x), p(i).y - p(j).y);
    const length = (k) => span(11 + k, 23 + k) + span(23 + k, 25 + k) + span(25 + k, 27 + k);
    const near = (p(27).visibility ?? 1) >= (p(28).visibility ?? 1) ? 0 : 1;
    const knee = p(25 + near);
    if (!(knee && knee.x > 0 && knee.x < 1 && knee.y > 0 && knee.y < 1 && (knee.visibility ?? 1) > 0.55))
      continue;
    rows.push([length(near), p(27).y, p(28).y, p(31).y, p(32).y, (aspect * (p(31).x + p(32).x)) / 2]);
  }
  if (rows.length < 0.7 * n) return;
  const mid = rows[0].map((_, k) => {
    const col = rows.map((row) => row[k]).sort((a, b) => a - b);
    return (col[(col.length - 1) >> 1] + col[col.length >> 1]) / 2;
  });
  if (!(mid[0] > 0.18) || rows.some((row) => row.some((x, j) => Math.abs(x - mid[j]) > 0.085 * mid[0])))
    return;
  return mid;
}

export function landingRise(frames, aspect, rate, first, last) {
  const window = Math.round(0.23 * rate);
  if (
    !(
      Array.isArray(frames) &&
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      first < last &&
      aspect >= 0.05 &&
      aspect <= 20 &&
      rate >= 15 &&
      rate <= 36 &&
      window <= first &&
      last + window < frames.length &&
      frames.length <= rate * 4
    )
  )
    return 0;
  if (
    frames.some(
      (f) => !f?.image || f.poseEdited || f.cut || Number.isFinite(f.weaponAngle) || Math.abs(f.pan) > 0.015,
    )
  )
    return 0;
  let pan = 0;
  for (const frame of frames) {
    pan += frame.pan ?? 0;
    if (!(Math.abs(pan) < 0.035)) return 0;
  }
  const before = stance(frames, aspect, 0, window),
    after = stance(frames, aspect, frames.length - window, window);
  if (!before || !after) return 0;
  const scale = (before[0] + after[0]) / 2;
  if (Math.abs(before[0] - after[0]) > 0.09 * scale || Math.abs(before[5] - after[5]) < 0.35 * scale)
    return 0;
  const floor = (i) => {
    const ends = [27, 28, 31, 32]
      .map((j) => landmark(frames[i].image, j))
      .filter((p) => p && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1 && (p.visibility ?? 1) > 0.45);
    return ends.length >= 2 ? Math.max(...ends.map((p) => p.y)) : NaN;
  };
  const launch = floor(first),
    land = floor(last);
  if (
    !(
      launch - land > 0.075 * scale &&
      Math.abs(launch - Math.max(before[3], before[4])) < 0.07 * scale &&
      Math.abs(land - Math.max(after[3], after[4])) < 0.07 * scale
    )
  )
    return 0;
  // A late camera lift can make a flat arrival appear raised.
  if (frames.length - last >= 2 * window) {
    const prior = Array.from({ length: window }, (_, j) => floor(frames.length - 2 * window + j))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (
      prior.length < window * 0.7 ||
      Math.abs(prior[prior.length >> 1] - Math.max(after[3], after[4])) > 0.07 * scale
    )
      return 0;
  }
  const levels = before.slice(1, 5).map((y, j) => (y - after[j + 1]) / scale);
  if (
    Math.min(...levels) < 0.075 ||
    Math.max(...levels) > 0.27 ||
    Math.max(...levels) - Math.min(...levels) > 0.08
  )
    return 0;
  // Nominal performer shoulder-to-ankle chain in metres. Use the same
  // stage scale before retargeting, independent of the actor's costume.
  const shift = levels.reduce((a, b) => a + b) / 4;
  if (Math.abs((launch - land) / scale - shift) > 0.055) return 0;
  return 1.37 * shift;
}

// A vertical translation linear in flight time preserves the fitted
// acceleration. The changed contact impulses still need checking.
export function fitLandingLevel(input, arc, height) {
  const { first, last } = arc;
  const { positions: p, stride, rig, rate, friction, masses } = input;
  const count = p.length / stride;
  if (
    !Number.isInteger(count) ||
    !(p instanceof Float32Array) ||
    masses?.length * 3 !== stride ||
    !masses.every((m) => m > 0 && Number.isFinite(m)) ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    !(rate >= 15 && rate <= 36 && friction >= 0 && friction <= 2) ||
    stride !== 3 * (rig.joints.length + Number(!!rig.prop))
  )
    return;
  if (!(height > 0 && height <= 0.4 && first >= 1 && last > first && last + 1 < count && count <= 4 * rate))
    return;
  const direction = Math.sign(p[last * stride] - p[first * stride]);
  if (!direction) return;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [3 * j, 3 * j + 3] : []));
  let near = -Infinity,
    far = Infinity;
  for (let i = 0; i < count; i++) {
    if (i > first && i < last) continue;
    for (const j of pads) {
      const k = i * stride + j;
      if (p[k + 1] > 0.05) continue;
      if (i <= first) near = Math.max(near, direction * p[k]);
      else far = Math.min(far, direction * p[k]);
    }
  }
  if (!Number.isFinite(far - near) || far - near < 0.12) return;
  const lip = (near + far) / 2;
  const bank = p.slice();
  for (let i = first + 1; i < count; i++) {
    const lift = height * Math.min(1, (i - first) / (last - first));
    for (let k = i * stride + 1; k < i * stride + rig.joints.length * 3; k += 3) bank[k] += lift;
  }
  const level = { first, last, height, edge: direction * lip, direction };
  if (input.frames && input.mode === 'body') {
    const start = stance(input.frames, input.aspect, 0, Math.round(0.23 * rate));
    if (start) {
      const adjusted = bank.slice();
      if (
        fitImpacts({ ...input, positions: adjusted }, level, 1.37 / start[0]) &&
        clearLanding(input, adjusted, level)
      ) {
        p.set(adjusted);
        return level;
      }
    }
  }
  if (!clearLanding(input, bank, level)) return;
  p.set(bank);
  return level;
}

function clearLanding(
  { stride, rig, rate, friction, masses },
  bank,
  { first, last, height, edge, direction },
) {
  const lip = direction * edge,
    count = bank.length / stride;
  const x = (i, j) => direction * bank[i * stride + 3 * j] - lip;
  const y = (i, j) => bank[i * stride + 3 * j + 1];
  function clear(a, h, b, k) {
    if (!Number.isFinite(a + h + b + k) || Math.min(h, k) < -1e-6) return false;
    if ((a >= 0 && h < height - 1e-6) || (b >= 0 && k < height - 1e-6)) return false;
    if ((a < 0 && b < 0) || (a >= 0 && b >= 0)) return true;
    return h + ((k - h) * a) / (a - b) >= height - 1e-6;
  }
  for (let i = 0; i < count; i++) {
    for (const [j, bone] of rig.joints.entries()) {
      const k = i * stride + 3 * j + 1;
      if (!(Math.abs(bank[k]) < 1000)) return;
      if (i > first && i < last && !(bank[k] > 0.005)) return;
      const h = y(i, j),
        a = x(i, j);
      if (j && !clear(a, h, x(i, bone.parent), y(i, bone.parent))) return;
      if (i && !clear(a, h, x(i - 1, j), y(i - 1, j))) return;
      if (h < height - 1e-6 && i >= last) return;
    }
    if (rig.prop) {
      const { joint, length } = rig.prop;
      const tipX = (t) => x(t, joint) + direction * length * bank[(t + 1) * stride - 3];
      const tipY = (t) => y(t, joint) + length * bank[(t + 1) * stride - 2];
      if (i > first && i < last && !(tipY(i) > 0.005)) return;
      if (!clear(x(i, joint), y(i, joint), tipX(i), tipY(i))) return;
      if (i && !clear(tipX(i - 1), tipY(i - 1), tipX(i), tipY(i))) return;
    }
  }
  const centre = (i) => massCenter({ positions: bank, stride, rig, masses }, i);
  for (const i of [first, last]) {
    const a = centre(i - 1),
      b = centre(i),
      c = centre(i + 1);
    const second = (j) => a[j] + c[j] - 2 * b[j];
    const up = second(1) + 9.81 / (rate * rate);
    if (!(up >= 0 && up * rate <= 8 && Math.hypot(second(0), second(2)) <= friction * up + 1e-6)) return;
  }
  return true;
}
