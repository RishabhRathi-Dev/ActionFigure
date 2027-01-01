import { Euler, MathUtils, Quaternion } from 'three';
import { poseSteps } from './pose-timing.js';
import { recordingIndex } from './recording.js';

// From a keyed frame, try its following gap first. Prefer a visible
// in-sequence gap over jumping across the end of the draft.
export function breakdownStep({ keys, step, last, times }) {
  const columns = poseSteps(keys);
  const i = columns.indexOf(step);
  if (i < 0) return step;
  if (columns.length < 2) return;
  const other = [columns[i + 1], columns[i - 1]].find((j) => j !== undefined && Math.abs(step - j) > 1);
  if (other !== undefined) {
    if (!times) return Math.round((step + other) / 2);
    const midpoint = (times[step] + times[other]) / 2;
    const nearest = recordingIndex({ times, count: last + 1 }, midpoint);
    return MathUtils.clamp(nearest, Math.min(step, other) + 1, Math.max(step, other) - 1);
  }
  if (times || (i !== 0 && i !== columns.length - 1)) return;
  const period = last + 1;
  const start = columns.at(-1),
    end = columns[0] + period;
  if (end - start > 1) return Math.round((start + end) / 2) % period;
}

const rotation = (degrees) =>
  new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX'));

// In ZYX, (w−y, x+z) points along half (roll+yaw), and (w+y, x−z)
// along half (roll−yaw). This keeps the interpolated orientation accurate
// on either side of ±90° pitch. Set roll to zero only at the pole itself.
function angles({ x, y, z, w }) {
  const plus = Math.hypot(w + y, x - z);
  const minus = Math.hypot(w - y, x + z);
  const sum = Math.atan2(x + z, w - y);
  const difference = Math.atan2(x - z, w + y);
  const pitch = 2 * Math.atan2(plus, minus) - Math.PI / 2;
  const turn =
    minus < 1e-12
      ? [0, pitch, -2 * difference]
      : plus < 1e-12
        ? [0, pitch, 2 * sum]
        : [sum + difference, pitch, sum - difference];
  return turn.map(MathUtils.radToDeg).map((v) => (v > 180 ? v - 360 : v < -180 ? v + 360 : v));
}

function channel(a, b, sampled) {
  // A draft stores signed Euler curves. A move from -170 to +170 can
  // deliberately pass through zero, just as it does in Take::angles.
  if (!sampled) {
    if (a.every((v, i) => Math.abs(b[i] - v) < 1e-8)) return;
    return (t) => (t === 1 ? [...b] : a.map((v, i) => v + t * (b[i] - v)));
  }

  // Sampled corrections follow the shortest arc in model ZYX space.
  // Compare quaternion components in one hemisphere. acos(dot) loses
  // precision at a hold, and +180 and -180 can encode the same pose.
  const from = rotation(a);
  const to = rotation(b);
  const sign = from.dot(to) < 0 ? -1 : 1;
  if (['x', 'y', 'z', 'w'].every((k) => Math.abs(from[k] - sign * to[k]) < 1e-10)) return;
  return (t) => {
    if (t === 0 || t === 1) return [...(t ? b : a)];
    return angles(from.clone().slerp(to, t));
  };
}

// Build a slider from one immutable key list. Every preview starts at that
// snapshot. Only the final list needs to go through history and validation.
export function poseBreakdown({ keys, step, last, times, selected, capacity = Infinity, protectedAt }) {
  if (!Number.isInteger(step) || step < 0 || step > last || !Number.isInteger(last))
    return { reason: 'Choose a frame inside this motion.' };
  if (protectedAt?.(step)) return { reason: 'Choose an unprotected frame.' };
  if (selected?.length === 0) return { reason: 'Select bones to blend.' };

  // Match the actual neighbouring thumbnails even in selection mode.
  // Unwrap the draft clock for the fraction only. Never cross a clip cut.
  const period = last + 1;
  let left = -Infinity,
    right = Infinity;
  for (const { step: i } of keys) {
    if (i === step) return { reason: 'Scrub to an empty frame between poses.' };
    if (i < step || !times) left = Math.max(left, i < step ? i : i - period);
    if (i > step || !times) right = Math.min(right, i > step ? i : i + period);
  }
  const previous = left < 0 ? left + period : left;
  const next = right > last ? right - period : right;
  if (!Number.isFinite(left) || !Number.isFinite(right) || previous === next)
    return { reason: 'Choose a frame between two keyed poses.' };
  const fraction = times
    ? (times[step] - times[left]) / (times[right] - times[left])
    : (step - left) / (right - left);
  if (!(fraction > 0 && fraction < 1) || (times && times[right] <= times[left]))
    return { reason: 'The sample clock must increase between poses.' };

  // Inserting a root or pad placement would split the support or flight
  // curve, even with a zero offset. Only blend shared rotation channels.
  const start = new Map();
  for (const key of keys)
    if (key.step === previous && !key.offset && (!selected || selected.includes(key.joint)))
      start.set(key.joint, key.degrees);
  const channels = [];
  for (const { step: i, joint, offset, degrees } of keys) {
    if (i !== next || offset || !start.has(joint)) continue;
    const sample = channel(start.get(joint), degrees, !!times);
    if (sample) channels.push({ joint, sample });
  }
  const count = channels.length;
  if (!count)
    return {
      reason: selected
        ? 'No shared rotation changes on the selected bones.'
        : 'No shared rotation changes between these poses.',
    };
  if (keys.length + count > capacity)
    return { reason: 'This edit would exceed the limit of ' + capacity + ' keys.' };
  return {
    previous,
    next,
    fraction,
    count,
    blend(amount) {
      if (!Number.isFinite(amount) || amount < 0 || amount > 1)
        throw new Error('Choose a blend between 0% and 100%.');
      return keys.concat(channels.map(({ joint, sample }) => ({ joint, step, degrees: sample(amount) })));
    },
  };
}
