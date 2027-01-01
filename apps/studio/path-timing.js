import { falloffWeight, pathFalloff } from './path-falloff.js';
import { timingInterval } from './recording-limits.js';

export { timingInterval };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const visible = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

// A weight trace can collapse to a few pixels in an in-place walk or
// when the camera looks along the line of travel. Only count the visible
// branch containing the grip, bounded by the timing brush and any cuts.
function massRange(screen, { step, first = 0, before = Infinity, after = Infinity, times }) {
  const origin = screen[step - first];
  if (!visible(origin)) return;
  let low = step,
    high = step,
    scrub = true;
  const connected = (i, j) => {
    const p = screen[j - first];
    if (!visible(p) || (times && !timingInterval(Math.abs(times[j] - times[i])))) return false;
    if (Math.hypot(p.x - origin.x, p.y - origin.y) >= 8) scrub = false;
    return true;
  };
  while (step - low + 1 <= before && connected(low, low - 1)) --low;
  while (high - step + 1 <= after && connected(high, high + 1)) ++high;
  // A long hold can have moving tails beyond the clock's speed limits.
  // A drag straight to either tail would immediately saturate the warp.
  if (!scrub && low < step && step < high) {
    const at = (i) => (times ? times[i] : i);
    const held = (end, sign) => {
      const half = Math.abs(at(end) - at(step)) / 2;
      let i = step;
      while (i !== end && Math.abs(at(i) - at(step)) <= half) {
        i += sign;
        const p = screen[i - first];
        if (Math.hypot(p.x - origin.x, p.y - origin.y) >= 1) return false;
      }
      return true;
    };
    scrub = held(low, -1) && held(high, 1);
  }
  return { low, high, scrub: scrub && low < high };
}

export function massTimeScrub(screen, options) {
  return !!massRange(screen, options)?.scrub;
}

// Project onto a local branch of the visible polyline. Only compare local
// minima, so a preference for the last branch at a crossing can't make the
// pointer lag along a densely sampled straight line.
export function projectPathTime(screen, x, y, options) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const { step, first = 0, period, before = Infinity, after = Infinity, radius = Infinity, times } = options;
  let { previous = step } = options;
  const mass = options.mass && massRange(screen, options);
  if (options.mass && !mass) return null;
  const start = screen[0],
    end = screen[period];
  // A travelling walk has a duplicate time at the seam but different
  // projected locations. Do not draw a shortcut between them.
  const closed =
    !mass &&
    period &&
    (screen.length === period ||
      (visible(start) && visible(end) && Math.hypot(start.x - end.x, start.y - end.y) < 0.5));
  const low = mass?.low ?? Math.ceil(Math.max(step - before, closed ? step - period / 2 : first));
  const high =
    mass?.high ?? Math.floor(Math.min(step + after, closed ? step + period / 2 : first + screen.length - 1));
  if (mass) previous = clamp(previous, low, high);
  if (closed) previous += period * Math.round((step - previous) / period);
  const wrap = (i) => (closed ? first + ((((i - first) % period) + period) % period) : i);
  const point = (i) => (i < low || i > high ? undefined : screen[wrap(i) - first]);
  const at = (i) => (times ? times[i] : i / 60);
  // Compare time at crossings. Counting samples can prefer the other
  // branch after a previous edit has compressed just one side.
  const prior = mass && interpolate(previous, at);
  const gapFromPrevious = (frame) =>
    mass ? 60 * Math.abs(interpolate(frame, at) - prior) : Math.abs(frame - previous);
  let hit = null,
    best = Infinity;
  function consider(frame, px, py) {
    const distance = Math.hypot(x - px, y - py);
    if (!(distance <= radius)) return;
    const gap = gapFromPrevious(frame);
    const score = distance + Math.min(4, gap * 0.4);
    if (score > best || (score === best && hit && gap >= gapFromPrevious(hit.frame))) return;
    best = score;
    const nearest =
      frame - Math.floor(frame) === 0.5 && previous < frame ? Math.floor(frame) : Math.round(frame);
    hit = { frame, step: wrap(nearest), x: px, y: py, distance };
  }
  if (mass?.scrub) {
    const dx = x - point(step).x;
    // A 32 px pull moves at most 100 ms, or a third of the brush
    // on short spans. Irregular capture rates get the same feel.
    const span = Math.abs(at(dx < 0 ? low : high) - at(step));
    const frame = frameAtTime(low, high, at, at(step) + dx * Math.min(1 / 320, span / 96));
    consider(
      frame,
      interpolate(frame, (i) => point(i).x),
      interpolate(frame, (i) => point(i).y),
    );
    if (hit) hit.scrub = true;
    return hit;
  }
  for (let i = low; i <= high; i++) {
    const p = point(i);
    if (!visible(p)) continue;
    const last = point(i - 1),
      firstAtPoint = i;
    // Quantized subpixel motion can put several samples at the same
    // pixel. Treat the run as one vertex, not a row of local minima.
    let next = point(i + 1);
    while (next?.x === p.x && next.y === p.y) {
      ++i;
      next = point(i + 1);
    }
    const dot = (q) => (x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y);
    const ahead = visible(next) ? dot(next) : 0;
    if (ahead <= 0 && (!visible(last) || dot(last) <= 0))
      consider(clamp(previous, firstAtPoint, i), p.x, p.y);
    if (!visible(next)) continue;
    const dx = next.x - p.x,
      dy = next.y - p.y;
    const length = dx * dx + dy * dy;
    if (ahead > 0 && ahead < length) {
      const u = ahead / length;
      consider(i + u, p.x + u * dx, p.y + u * dy);
    }
  }
  return hit;
}

function interpolate(i, at) {
  const a = Math.floor(i);
  return i === a ? at(a) : at(a) + (i - a) * (at(a + 1) - at(a));
}

function frameAtTime(low, high, at, t) {
  if (t <= at(low)) return low;
  if (t >= at(high)) return high;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (at(mid) <= t) low = mid;
    else high = mid;
  }
  return low + (t - at(low)) / (at(high) - at(low));
}

// A drag from S to T asks for pose T at the original time of S. Preserve
// every pose and change only the clock, with fixed times outside the brush.
export function pathTiming({ times, step, target = step, stops = [], shape = 'smooth', ...options }) {
  const span = pathFalloff({ ...options, times, step, stops, shape });
  let { first, last } = span;
  for (let i = first + 1; i <= step; ++i) if (!timingInterval(times[i] - times[i - 1])) first = i;
  for (let i = last; i > step; --i) if (!timingInterval(times[i] - times[i - 1])) last = i - 1;
  const before = step - first,
    after = last - step;
  const start = times[first],
    anchor = times[step],
    end = times[last];
  const original = (i) => times[i];
  const stamp = (i) => interpolate(i, original);
  const result = new Float64Array(last - first + 1);
  const at = (i) => result[i - first];
  const time = (i) => (i <= first || i >= last ? stamp(i) : interpolate(i, at));
  function source(i) {
    if (i <= first || i >= last || target === step) return i;
    if (i === step) return target;
    return frameAtTime(first, last, at, stamp(i));
  }
  let center = anchor;
  function weight(i) {
    if (i < first || i > last) return 0;
    const dt = stamp(i) - center;
    if (dt === 0) return 1;
    return falloffWeight(dt / (dt < 0 ? center - start : end - center), shape);
  }
  function fit(frame) {
    center = stamp(frame);
    if (!(start < center && center < end)) return false;
    // Playback interpolates linearly in time between adjacent poses.
    // Normalize at the fractional hit to keep its exact requested time.
    const shift = (anchor - center) / interpolate(frame, weight);
    let prev = (result[0] = start);
    for (let i = first + 1; i <= last; ++i) {
      const t = times[i] + shift * weight(i);
      const dt = t - prev,
        old = times[i] - times[i - 1];
      if (!timingInterval(dt) || dt < old / 3 || dt > 3 * old || Math.fround(t) - Math.fround(prev) < 0.0001)
        return false;
      result[i - first] = prev = t;
    }
    return true;
  }
  const pinned = stops instanceof Set ? stops.has(step) : stops.includes(step);
  target = before && after && !pinned && Number.isFinite(target) ? clamp(target, first, last) : step;
  if (target !== step && !fit(target)) {
    // Reduce the entire gesture, never an individual interval. Clamping
    // intervals separately can move an endpoint or produce a speed kink.
    let good = step,
      bad = target;
    for (let i = 0; i < 22; ++i) {
      const mid = (good + bad) / 2;
      if (fit(mid)) good = mid;
      else bad = mid;
    }
    target = good;
    if (target !== step) fit(target);
  }
  if (target === step) {
    center = anchor;
    for (let i = first; i <= last; i++) result[i - first] = times[i];
  }
  const seconds = Math.min(anchor - start, end - anchor);
  return { first, last, before, after, seconds, target, source, time, weight };
}
