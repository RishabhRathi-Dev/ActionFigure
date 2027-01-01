import { recordingIndex } from './recording.js';

// Integrate a smooth speed profile from the picked pose to the return
// pose. All three curves have zero velocity and acceleration at both ends.
// The extra power on one side shifts the peak speed without moving the ends.
export function falloffWeight(fraction, shape = 'smooth') {
  const x = Math.abs(fraction);
  if (!(x < 1)) return 0;
  // Evaluate from the closer end so that rounding cannot overshoot 0 or 1.
  const u = Math.min(x, 1 - x);
  const smooth = u ** 3 * (10 + u * (6 * u - 15));
  const skew = 10 * (x * (1 - x)) ** 3;
  const bias = shape === 'focused' ? -skew : shape === 'broad' ? skew : 0;
  return x < 0.5 ? 1 - (smooth - bias) : smooth + bias;
}

// Clips end at the last recorded sample even during looping playback.
// Only a draft has a periodic clock. Keep its guards distinct at the
// opposite side of the cycle, even with a very wide brush.
export function pathFalloff({
  step,
  times,
  period,
  duration,
  radius = 0.32,
  shape = 'smooth',
  stops = [],
  before = Infinity,
  after = Infinity,
}) {
  const clip = times && { times, count: times.length };
  const dt = clip ? 0 : duration / period;
  const wrap = (i) => (clip ? i : ((i % period) + period) % period);
  const signed = (i) => {
    const d = wrap(i - step);
    return !clip && d > period / 2 ? d - period : d;
  };
  // At exact half frames break ties away from the picked point on both
  // sides. Otherwise equal time intervals can differ by a whole frame.
  const nearest = (sign, seconds) => {
    const epsilon = 4 * Number.EPSILON * Math.max(1, times?.[step] ?? 0, seconds);
    const span = seconds + epsilon;
    return clip ? sign * (recordingIndex(clip, times[step] + sign * span) - step) : Math.round(span / dt);
  };
  const limit = !clip && Math.floor((period - 1) / 2);
  before = Math.min(clip ? step : limit, Math.max(1, nearest(-1, radius)), before);
  after = Math.min(clip ? times.length - 1 - step : limit, Math.max(1, nearest(1, radius)), after);
  for (const stop of stops) {
    const d = signed(stop);
    if (d < 0) before = Math.min(before, -d);
    if (d > 0) after = Math.min(after, d);
  }

  const first = wrap(step - before),
    last = wrap(step + after);
  const left = clip ? times[step] - times[first] : before * dt;
  const right = clip ? times[last] - times[step] : after * dt;
  const seconds = left && right ? Math.min(left, right) : left || right;
  function weight(i) {
    const d = signed(i);
    if (d === 0) return 1;
    if (d <= -before || d >= after) return 0;
    const elapsed = clip ? times[i] - times[step] : d * dt;
    return falloffWeight(elapsed / (d < 0 ? left : right), shape);
  }

  // Reserve knots evenly in time. On irregular clocks several targets
  // can round to one frame, so leave a free index for each remaining knot.
  function samples(budget = 4) {
    const points = [];
    function side(sign, width, span, slots) {
      const n = Math.min(width - 1, slots);
      let previous = 0;
      for (let i = 1; i <= n; ++i) {
        const desired = nearest(sign, (span * i) / (n + 1));
        const room = width - 1 - (n - i);
        const distance = Math.max(previous + 1, Math.min(room, desired));
        const at = wrap(step + sign * distance);
        points.push({ step: at, weight: weight(at) });
        previous = distance;
      }
    }
    const earlier = left > right ? Math.ceil(budget / 2) : Math.floor(budget / 2);
    side(-1, before, left, earlier);
    points.reverse();
    side(1, after, right, budget - earlier);
    return points;
  }
  return { first, last, before, after, seconds, weight, samples };
}
