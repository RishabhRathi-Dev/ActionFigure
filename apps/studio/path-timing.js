import { falloffWeight, pathFalloff } from './path-falloff.js';

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const visible = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

// Project onto a local branch of the visible polyline. Only compare local
// minima, so a preference for the last branch at a crossing can't make the
// pointer lag along a densely sampled straight line.
export function projectPathTime(
  screen,
  x,
  y,
  { step, previous = step, first = 0, period, before = Infinity, after = Infinity, radius = Infinity },
) {
  const start = screen[0],
    end = screen[period];
  // A travelling walk has a duplicate time at the seam but different
  // projected locations. Do not draw a shortcut between them.
  const closed =
    period &&
    (screen.length === period ||
      (visible(start) && visible(end) && Math.hypot(start.x - end.x, start.y - end.y) < 0.5));
  const low = Math.ceil(Math.max(step - before, closed ? step - period / 2 : first));
  const high = Math.floor(Math.min(step + after, closed ? step + period / 2 : first + screen.length - 1));
  if (closed) previous += period * Math.round((step - previous) / period);
  const wrap = (i) => (closed ? first + ((((i - first) % period) + period) % period) : i);
  const point = (i) => (i < low || i > high ? undefined : screen[wrap(i) - first]);
  let hit = null,
    best = Infinity;
  function consider(frame, px, py) {
    const distance = Math.hypot(x - px, y - py);
    if (!(distance <= radius)) return;
    const gap = Math.abs(frame - previous);
    const score = distance + Math.min(4, gap * 0.4);
    if (score > best || (score === best && hit && gap >= Math.abs(hit.frame - previous))) return;
    best = score;
    const nearest =
      frame - Math.floor(frame) === 0.5 && previous < frame ? Math.floor(frame) : Math.round(frame);
    hit = { frame, step: wrap(nearest), x: px, y: py, distance };
  }
  for (let i = low; i <= high; i++) {
    const p = point(i);
    if (!visible(p)) continue;
    const last = point(i - 1),
      next = point(i + 1);
    const dot = (q) => (x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y);
    const ahead = visible(next) ? dot(next) : 0;
    if (ahead <= 0 && (!visible(last) || dot(last) <= 0)) consider(i, p.x, p.y);
    if (!visible(next)) continue;
    const dx = next.x - p.x,
      dy = next.y - p.y;
    const length = dx * dx + dy * dy;
    if (!length) consider(clamp(previous, i, i + 1), p.x, p.y);
    else if (ahead > 0 && ahead < length) {
      const u = ahead / length;
      consider(i + u, p.x + u * dx, p.y + u * dy);
    }
  }
  return hit;
}

// The contact solver needs at least 1 ms. Playback holds rather than
// interpolating samples more than 100 ms apart.
export const timingInterval = (dt) => dt >= 0.001 - 1e-10 && dt <= 0.1;
function interpolate(i, at) {
  const a = Math.floor(i);
  return i === a ? at(a) : at(a) + (i - a) * (at(a + 1) - at(a));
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
    const t = stamp(i);
    let low = first,
      high = last;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (at(mid) <= t) low = mid;
      else high = mid;
    }
    return low + (t - at(low)) / (at(high) - at(low));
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
