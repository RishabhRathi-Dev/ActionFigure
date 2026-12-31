import { commitGrip } from './video-grip-path.js';
import { point, validLines } from './video-direction.js';

const rad = Math.PI / 180;
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A weak primary wrist can flicker across the detector threshold.
// Keep both readings in that overlap. At the edge of the picture
// cropped handles are easily confused with the horizon or a sleeve.
export function secondaryVisible(image) {
  if (point(image, 16, 1, 1, 0.35)) return false;
  const wrist = point(image, 15, 1, 1, 0.5);
  return !!wrist && Math.min(wrist.x, wrist.y, 1 - wrist.x, 1 - wrist.y) >= 0.1;
}

// Evidence from the primary grip must corroborate the directed end.
// A matching axis pointing back along the handle is insufficient.
function confirm(frames, i, end, step, angle, rate) {
  let votes = 0;
  for (let k = 0; k < Math.ceil(0.25 * rate) && i !== end; k++, i += step) {
    const lines = frames[i].weapon;
    if (!validLines(lines)) continue;
    for (let j = 0; j < lines.length; j += 2) {
      if (lines[j + 1] >= 0.22 && lines[j + 1] <= 1 && Math.cos(lines[j] * rad - angle) > 0.96) {
        if (++votes === 3) return true;
        break;
      }
    }
  }
  return false;
}

// Trace a directed shaft through at most three candidates per frame.
// A background edge can briefly outscore the handle. Skip its samples
// only when the two ends can be joined within the angular speed limit.
function follow(frames, first, end, rate) {
  const rows = [];
  const n = end - first,
    span = Math.ceil(0.2 * rate),
    speed = 6 / rate;
  let best;
  for (let i = 0; i < n; i++) {
    const lines = frames[first + i].otherPalm;
    const row = [];
    for (let j = 0; j < lines.length; j += 2) {
      const angle = lines[j] * rad,
        score = lines[j + 1];
      if (!(score >= 0.2 && score <= 1 && angle >= 0 && angle < 2 * Math.PI)) continue;
      const node = { i, angle, total: score - 0.18, strong: score >= 0.35 && j === 0, prev: null };
      for (let k = Math.max(0, i - span); k < i; k++) {
        for (const p of rows[k]) {
          const d = turn(angle - p.angle),
            gap = i - k;
          if (Math.abs(d) > speed * gap) continue;
          const total = p.total + score - 0.18 - (0.1 * d * d) / (speed * speed * gap);
          if (total > node.total) {
            node.total = total;
            node.prev = p;
          }
        }
      }
      if (!best || node.total > best.total) best = node;
      row.push(node);
    }
    rows.push(row);
  }
  // Reject a static rail or horizon. Require a moving line that repeatedly
  // wins on contrast alone, including away from the final direction.
  let count = 0,
    additional = 0,
    strong = 0,
    turned = 0;
  const angles = new Array(n);
  for (let q = best; q; q = q.prev) {
    // Count an exposure only once even if both palms see the line.
    if (!frames[first + q.i].weapon) additional++;
    if (q.strong) {
      strong++;
      if (Math.cos(best.angle - q.angle) < 0.94) turned++;
    }
    angles[q.i] = q.angle;
    if (q.prev) {
      const step = turn(q.angle - q.prev.angle) / (q.i - q.prev.i);
      for (let k = q.prev.i + 1; k < q.i; k++) angles[k] = q.prev.angle + step * (k - q.prev.i);
    }
    count++;
  }
  if (
    turned < 0.15 * rate ||
    count < 0.75 * n ||
    additional < 0.35 * n ||
    strong < 0.35 * n ||
    angles[0] === undefined ||
    angles[n - 1] === undefined
  )
    return;
  return { angles, additional };
}

// Only an uninterrupted run of low primary-wrist confidence is eligible.
// Keep the original attachment, orientation overrides and reliable keys.
export function recoverSecondaryGrip(fit) {
  const { frames, positions, stride, start, end, rate, reverse } = fit;
  if (
    stride !== 75 ||
    !Array.isArray(frames) ||
    !positions ||
    !(rate >= 15 && rate <= 30) ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > frames.length ||
    end - start < rate * 0.5 ||
    end * stride > positions.length
  )
    return 0;
  let found = false;
  for (let i = start; i < end; i++) {
    const f = frames[i];
    if (
      !f ||
      f.poseEdited ||
      Number.isFinite(f.weaponAngle) ||
      !Number.isFinite(f.time) ||
      (i > start && (f.cut || Math.abs((f.time - frames[i - 1].time) * rate - 1) > 0.2))
    )
      return 0;
    if (f.otherPalm) found = true;
  }
  if (!found) return 0;
  const usable = (f) => validLines(f.otherPalm) && secondaryVisible(f.image);
  let matched = 0;
  for (let i = start; i < end; ) {
    if (!usable(frames[i])) {
      i++;
      continue;
    }
    const first = i;
    while (i < end && usable(frames[i])) i++;
    // A short crossing is handled by the primary tracker. After ten
    // seconds an old sighting is too distant to establish hand identity.
    if (i - first < 0.5 * rate || i - first > 10 * rate) continue;
    const path = follow(frames, first, i, rate);
    if (!path) continue;
    const { angles, additional } = path;
    if (
      !confirm(frames, first - 1, start - 1, -1, angles[0], rate) &&
      !confirm(frames, i, end, 1, angles.at(-1), rate)
    )
      continue;
    // Bound changes by the two unchanged neighbours, including depth
    // and the explicit reverse setting. A visible line needs a usable
    // projection just as it does at a primary-palm sighting.
    const from = Math.max(start, first - 1),
      to = Math.min(end, i + 1);
    let valid = true;
    for (let k = from; k < to; k++) {
      const j = k * stride + 72;
      const length = Math.hypot(positions[j], positions[j + 1], positions[j + 2]);
      if (!(Math.abs(length - 1) < 1e-5)) valid = false;
    }
    if (!valid) continue;
    const goals = new Array(to - from);
    for (let k = first; k < i; k++) {
      const j = k - first,
        x = angles[j],
        z = positions[k * stride + 74] * (reverse ? -1 : 1);
      goals[k - from] = {
        angle: x + 0.25 * turn((angles[j - 1] ?? x) - x) + 0.25 * turn((angles[j + 1] ?? x) - x),
        z: Math.max(-0.88, Math.min(0.88, z)),
      };
    }
    commitGrip({ ...fit, start: from, end: to }, goals);
    matched += additional;
  }
  return matched;
}
