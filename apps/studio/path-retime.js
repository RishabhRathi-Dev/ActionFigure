import { checkRecording } from './glb.js';
import { timingInterval } from './path-timing.js';

const anchors = new WeakMap();

export function pathAnchors({ times, pinSteps }) {
  // Clocks and protection lists are immutable between editor commits.
  // Hovering a path on a long capture must not scan every sample again.
  const cached = anchors.get(times);
  if (cached && cached.pins === pinSteps) return cached.stops;
  const fixed = new Set(pinSteps);
  fixed.add(0).add(times.length - 1);
  // Keep both ends of cuts and sub-millisecond solver gaps fixed.
  for (let i = 1; i < times.length; ++i)
    if (!timingInterval(times[i] - times[i - 1])) fixed.add(i - 1).add(i);
  const stops = Object.freeze([...fixed].sort((a, b) => a - b));
  anchors.set(times, { pins: pinSteps, stops });
  return stops;
}

// A trim inside a warp can leave different end times on the two clocks.
// Validate the authored clock against its own duration in that case.
export function checkPoseTimes({ take, rig, count, variableTime, poseTimes }) {
  if (poseTimes === undefined) return;
  if (!variableTime || !(poseTimes instanceof Float64Array)) throw new Error('Invalid motion pose clock.');
  checkRecording({ take, rig: { ...rig, duration: poseTimes.at(-1) }, count, times: poseTimes });
}

// Move whole samples in time. Re-sampling individual joints or recomputing
// authored curves on the new clock can slide feet and change a keyed arc.
// Keep all pose banks, including an applied solve, shared with the source.
export function retimePath(source, timing) {
  const { times, count } = source;
  const { first, last } = timing;
  if (
    !source.sourceMotion ||
    !(times instanceof Float64Array) ||
    times.at(-1) !== source.rig.duration ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    first > last ||
    last >= count
  )
    throw new Error('Choose a range inside the motion.');
  const warped = times.slice();
  let changed = false;
  for (let i = first + 1; i < last; ++i) {
    warped[i] = timing.time(i);
    if (warped[i] !== times[i]) changed = true;
  }
  if (!changed) return source;
  for (const i of pathAnchors(source))
    if (warped[i] !== times[i]) throw new Error('Keep the protected samples in place.');
  for (let i = first + 1; i <= last; ++i)
    if (
      (warped[i] !== times[i] || warped[i - 1] !== times[i - 1]) &&
      !timingInterval(warped[i] - warped[i - 1])
    )
      throw new Error('Choose a smaller timing adjustment.');
  const result = { ...source, variableTime: true, times: warped, poseTimes: source.poseTimes ?? times };
  checkRecording(result);
  checkPoseTimes(result);
  return result;
}
