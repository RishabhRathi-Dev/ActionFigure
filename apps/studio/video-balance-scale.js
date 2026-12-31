import { landmark } from './retarget.js';

// A change of apparent size during a one-leg balance can come from the
// tucked limb. Re-estimating range from that limb then moves the hips in
// depth and sideways. Look for a stationary stance in the image instead.
export function fixedStanceScale(frames, aspect, start, end, rate) {
  const n = end - start;
  if (!(rate >= 12 && rate <= 36 && n >= rate * 0.6 && n <= rate * 6)) return false;
  const dist = (a, b) => Math.hypot(aspect * (b.x - a.x), b.y - a.y);
  let pan = 0,
    run = 0,
    best = 0,
    side;
  let base, span;
  for (let i = start; i < end; i++) {
    const f = frames[i];
    if (!f?.image || f.poseEdited || Number.isFinite(f.weaponAngle) || (i > start && f.cut)) return false;
    pan += f.pan ?? 0;
    if (!(Math.abs(pan) < 0.025)) return false;
    const p = (j) => landmark(f.image, j);
    const seen = (v) => v && v.x > 0 && v.x < 1 && v.y > 0 && v.y < 1 && (v.visibility ?? 1) > 0.5;
    const feet = [p(27), p(28), p(31), p(32)];
    if (![p(11), p(12), p(23), p(24)].every(seen)) return false;
    if (!base) {
      if (!feet.every(seen)) return false;
      base = feet;
      span = (p(27).y + p(28).y - p(11).y - p(12).y) / 2;
      if (!(span > 0.15 && Math.abs(feet[2].y - feet[3].y) < 0.06 * span)) return false;
    }
    // A toe can pivot farther sideways than the planted ankle.
    if ((p(11).x - p(12).x) * aspect < 0.12 * span) return false;
    let planted = false,
      raised;
    for (let j = 0; j < 2; j++) {
      const ankle = feet[j],
        toe = feet[j + 2],
        other = feet[1 - j];
      if (
        !seen(ankle) ||
        !seen(toe) ||
        dist(ankle, base[j]) > 0.105 * span ||
        dist(toe, base[j + 2]) > 0.18 * span ||
        Math.abs(toe.y - base[j + 2].y) > 0.06 * span
      )
        continue;
      planted = true;
      if (seen(other) && ankle.y - other.y > 0.23 * span) raised = j;
    }
    if (!planted) return false;
    run = raised === undefined ? 0 : raised === side ? run + 1 : 1;
    side = raised;
    best = Math.max(best, run);
  }
  return best >= rate * 0.25;
}
