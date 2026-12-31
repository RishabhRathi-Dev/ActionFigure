import { landmark } from './retarget.js';

const toeNoise = 0.055;
function sample(f, aspect) {
  if (!f?.image || f.poseEdited || Number.isFinite(f.weaponAngle)) return;
  const points = [11, 12, 23, 24, 27, 28, 29, 30, 31, 32].map((id) => landmark(f.image, id));
  if (
    !points.every(
      (p) => p && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99 && (p.visibility ?? 1) >= 0.65,
    )
  )
    return;
  const [s, t, h, k] = points;
  const hip = (h.y + k.y) / 2,
    shoulder = (s.y + t.y) / 2,
    span = hip - shoulder;
  if (!(span > 0.06)) return;
  const frontal = aspect * Math.abs(s.x - t.x) > 0.35 * span && aspect * Math.abs(h.x - k.x) > 0.2 * span;
  const feet = [0, 1].map((j) => ({
    x: aspect * points[8 + j].x,
    toe: points[8 + j].y,
    heel: points[6 + j].y,
    ankle: points[4 + j].y,
  }));
  return { frontal, hip, shoulder, span, feet, x: (aspect * (h.x + k.x)) / 2 };
}

// Look for sustained opposite single-foot support outside the exchange.
// A rolling heel is allowed only while that same toe remains stationary.
function anchor(rows, i, step, side, w) {
  const ref = rows[i],
    s = ref.span,
    foot = ref.feet[side];
  const sum = { toe: 0, ankle: 0, heel: 0 };
  for (let j = 0; j <= w; j++) {
    const v = rows[i + j * step],
      p = v.feet[side],
      other = v.feet[1 - side];
    if (
      !v.frontal ||
      Math.abs(p.x - foot.x) > 0.06 * s ||
      Math.abs(foot.toe - p.toe) > toeNoise * s ||
      Math.abs(foot.ankle - p.ankle) > 0.14 * s ||
      Math.abs(foot.heel - p.heel) > 0.18 * s ||
      Math.min(p.toe - other.toe, p.ankle - other.ankle, p.heel - other.heel) < 0.2 * s
    )
      return;
    for (const key of ['toe', 'heel', 'ankle']) sum[key] += p[key] / (w + 1);
  }
  return sum;
}

function confirms(rows, a, b, side, w) {
  const from = anchor(rows, a, -1, side, w),
    to = anchor(rows, b, 1, 1 - side, w);
  if (!from || !to) return false;
  const s = (rows[a].span + rows[b].span) / 2;
  if (Math.abs(from.toe - to.toe) > 0.18 * s) return false;
  const clearance = (v, ref, j) =>
    Math.min(ref.toe - v.feet[j].toe, ref.ankle - v.feet[j].ankle, ref.heel - v.feet[j].heel) / s;
  let high = 0,
    peak = 0,
    previous = -Infinity,
    next = Infinity,
    first,
    last;
  for (let i = a; i <= b; i++) {
    const v = rows[i],
      rise = clearance(v, from, side),
      drop = clearance(v, to, 1 - side);
    if (
      !v.frontal ||
      Math.abs(v.span - s) > 0.12 * s ||
      Math.max(Math.abs(v.x - rows[a].x), Math.abs(v.x - rows[b].x)) > 0.25 * s ||
      Math.max(
        ...[a, b].map((k) =>
          Math.max(Math.abs(v.hip - rows[k].hip), Math.abs(v.shoulder - rows[k].shoulder)),
        ),
      ) >
        0.15 * s
    )
      return false;
    if (i > a && i < b) {
      const both = Math.min(rise, drop);
      if (both < 0.015) return false;
      // Trim uncertain end samples symmetrically. Air must be a single
      // uninterrupted interval above the same noise as a stationary toe.
      if (both > toeNoise) {
        if (last !== undefined && i > last) return;
        first ??= i - 1;
        last = i + 1;
      }
      if (both > 0.085) high++;
      peak = Math.max(peak, both);
    }
    if (rise < previous - 0.08 || drop > next + 0.08) return false;
    previous = Math.max(previous, rise);
    next = Math.min(next, drop);
  }
  if (high >= Math.max(2, Math.ceil(0.25 * (b - a))) && peak > 0.15)
    return { first, last, early: first > a, late: last < b };
}

export function supportExchange({ frames, aspect, rate, start, end }) {
  const n = end - start;
  if (
    !Array.isArray(frames) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > frames.length ||
    !(rate >= 15 && rate <= 36 && n >= 0.6 * rate && n <= 4 * rate && aspect >= 0.05 && aspect <= 20)
  )
    return;
  const rows = [];
  let pan = 0;
  for (let i = start; i < end; i++) {
    const f = frames[i];
    const v = sample(f, aspect);
    pan += f?.pan ?? 0;
    if (!v || (i > start && f.cut) || !(Math.abs(pan) < 0.025)) return;
    rows.push(v);
  }
  const w = Math.max(3, Math.round(0.13 * rate)),
    lo = Math.max(5, Math.ceil(0.16 * rate)),
    hi = Math.floor(0.5 * rate);
  const candidates = [];
  for (let a = w; a + lo + w < n; a++)
    for (let b = Math.min(n - 1 - w, a + hi); b >= a + lo; b--) {
      for (const side of [0, 1]) {
        const pair = confirms(rows, a, b, side, w);
        if (!pair || pair.last - pair.first < lo) continue;
        if (candidates.length && a >= candidates[0].last) return;
        candidates.push(pair);
      }
    }
  if (!candidates.length) return;
  // Adjacent contact classifications are uncertain by about a frame.
  // Pick an actually observed pair nearest the midpoint of the consensus.
  const mid = (k) => candidates.reduce((s, c) => s + c[k], 0) / candidates.length;
  const a = mid('first'),
    b = mid('last');
  const error = (c) => (c.first - a) ** 2 + (c.last - b) ** 2;
  const result = candidates.reduce((v, c) => (error(c) < error(v) ? c : v));
  const first = start + result.first,
    last = start + result.last;
  // An adjacent support may also be credible when the toe has just
  // started to leave the floor. Do not extend past the observed window.
  const alternatives = [];
  const matching = candidates.filter((c) => c.first === result.first && c.last === result.last);
  if (matching.some((c) => c.early)) alternatives.push({ first: first - 1, last });
  if (matching.some((c) => c.late)) alternatives.push({ first, last: last + 1 });
  return { first, last, alternatives };
}
