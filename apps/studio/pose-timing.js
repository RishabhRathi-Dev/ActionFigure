export function poseSteps(keys) {
  return [...new Set(keys.map((key) => key.step))].sort((a, b) => a - b);
}

// Include the last pose for one exposure. Between the endpoints use the
// source clock so variable-rate motion retains its original timing.
export function previewTime(section, elapsed, time) {
  const start = time(section.first);
  const end = time(section.last);
  const duration = end - start + (end - time(section.last - 1));
  section.elapsed = (section.elapsed + Math.max(0, elapsed)) % duration;
  return Math.min(end, start + section.elapsed);
}

// The ruler snaps halfway points forward. Use the same rule on an uneven
// sample clock, allowing for roundoff when the clock is actually uniform.
function nearest(times, seconds, lo, hi) {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const halfway = (times[mid] + times[mid + 1]) / 2;
    if (seconds + 4 * Number.EPSILON * Math.abs(halfway) < halfway) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

function stretchSteps(steps, anchor, target, times, last) {
  const first = steps[0],
    end = steps.at(-1);
  if (first === end || (anchor !== first && anchor !== end))
    throw new Error('Drag the first or last of at least two selected poses to stretch timing.');
  const left = anchor === first ? target : first;
  const right = anchor === end ? target : end;
  if (right - left < steps.length - 1)
    throw new Error('Leave at least one frame for each of the ' + steps.length + ' selected poses.');
  if (times !== undefined) {
    if (times?.length !== last + 1) throw new Error('The sample clock does not match the timeline.');
    // Stretching two neighbouring samples over thousands of frames can
    // amplify tiny timestamp roundoff. Keep regular clocks in frame units.
    const tick = (times[last] - times[0]) / last;
    let regular = true;
    for (let i = 0; i <= last; i++) {
      if (!Number.isFinite(times[i]) || (i && times[i] <= times[i - 1]))
        throw new Error('Sample times must increase from frame to frame.');
      if (Math.abs(times[0] + tick * i - times[i]) > 4 * Number.EPSILON * Math.abs(times[i])) regular = false;
    }
    if (regular) times = undefined;
  }
  const time = (i) => times?.[i] ?? i;
  const duration = time(end) - time(first);
  const span = time(right) - time(left);
  const result = [left];
  for (let i = 1; i < steps.length - 1; i++) {
    const elapsed = time(steps[i]) - time(first);
    const ideal = time(left) + (elapsed * span) / duration;
    // Reserve room for every later column, including the fixed endpoint.
    // A tight compression can otherwise round adjacent poses onto one frame.
    const lo = result.at(-1) + 1;
    const hi = right - (steps.length - 1 - i);
    result.push(times ? nearest(times, ideal, lo, hi) : Math.max(lo, Math.min(hi, Math.round(ideal))));
  }
  result.push(right);
  return result;
}

// Always work from the pointer-down snapshot. Steps are inclusive absolute
// frame indices, independent of zoom, display numbering or playback looping.
export function retimePoses({
  keys,
  steps,
  anchor,
  target,
  stretch = false,
  copy = false,
  last,
  times,
  capacity = Infinity,
}) {
  const valid = (step) => Number.isInteger(step) && step >= 0 && step <= last;
  if (!Number.isInteger(last) || last < 0 || !Array.isArray(keys) || keys.some((k) => !valid(k?.step)))
    throw new Error('The pose keys do not match this timeline.');
  const occupied = new Set(keys.map((k) => k.step));
  if (
    !Array.isArray(steps) ||
    !steps.includes(anchor) ||
    steps.some((step, i) => !occupied.has(step) || (i && step <= steps[i - 1]))
  )
    throw new Error('Select keyed frames on this timeline before changing timing.');
  if (!valid(target)) throw new Error('Keep the selected poses inside the timeline.');
  if (anchor === target) return { keys, steps, changed: false };

  const destinations = stretch
    ? stretchSteps(steps, anchor, target, times, last)
    : steps.map((step) => step + (target - anchor));
  if (!destinations.every(valid)) throw new Error('Keep the selected poses inside the timeline.');

  // A move can reuse another selected column. A copy must keep every
  // original column intact, even if it happens to key different bones.
  if (!copy) for (const step of steps) occupied.delete(step);
  if (destinations.some((step) => occupied.has(step)))
    throw new Error('A pose already occupies a destination frame. Choose empty frames.');
  const mapping = new Map(steps.map((step, i) => [step, destinations[i]]));
  const source = copy ? keys.filter((k) => mapping.has(k.step)) : keys;
  if (source.length + (copy ? keys.length : 0) > capacity)
    throw new Error('This edit would exceed the limit of ' + capacity + ' keys.');
  const result = structuredClone(source);
  for (const key of result) {
    // A return key moved on its own is now an explicit constraint.
    // Moving an entire falloff window keeps its keys tied to the center.
    const move = mapping.has(key.step);
    if (key.pathCenter !== undefined) {
      if (move && mapping.has(key.pathCenter)) key.pathCenter = mapping.get(key.pathCenter);
      else if (move || mapping.has(key.pathCenter)) delete key.pathCenter;
    }
    if (move) key.step = mapping.get(key.step);
  }
  return { keys: copy ? [...keys, ...result] : result, steps: destinations, changed: true };
}
