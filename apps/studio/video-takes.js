import { jumpSample, jumpSupportSamples, maxRecordingSamples } from './recording-limits.js';

// Only omit sustained gaps outside the performance. Short detector misses
// and all interior samples retain their original place in the take.
export function visibleRange(frames, jumps, cuts = []) {
  const end = frames.length - 1;
  if (end < 1) return;
  const visible = (frame) => (frame.image && frame.world) || Number.isFinite(frame.weaponAngle);
  let first = 0,
    last = end;
  while (first <= last && !visible(frames[first])) ++first;
  while (last > first && !visible(frames[last])) --last;
  if (last <= first || frames[last].time - frames[first].time < 0.2 - 1e-9) return;
  const origin = frames[0].time;
  if (first < 2 || frames[first].time - origin < 0.25) first = 0;
  if (end - last < 2 || frames[end].time - frames[last].time < 0.25) last = end;
  if (!first && last === end) return;

  // A cut needs at least 0.2 s on either side. If trimming would
  // dissolve a cut, exclude the incomplete shot instead of blending
  // the end of one performance with the start of another.
  const left = first,
    right = last;
  for (const cut of cuts) {
    if (cut <= first || cut > last) continue;
    if (first && frames[cut - 1].time - frames[first].time < 0.2 - 1e-9) first = cut;
    else if (last < end && frames[last].time - frames[cut].time < 0.2 - 1e-9) last = cut - 1;
  }
  if (last <= first || frames[last].time - frames[first].time < 0.2 - 1e-9) return;

  // Preserve edited samples and the solver's support window around
  // each manual apex, even when the apex rounds onto a boundary.
  const dt = (frames[end].time - origin) / end;
  const support = jumpSupportSamples(Math.min(30, 1 / dt));
  for (const mark of jumps ?? []) {
    const index = jumpSample(mark.apex, dt);
    if (index - support < first) first = 0;
    if (index + support > last) last = end;
  }
  // A click or a cleared aim can leave a private copy in the edit map.
  // Only active edits on the shot fragment protect that edge.
  const edited = (frame) => frame.poseEdited || Number.isFinite(frame.weaponAngle);
  for (let i = left; i < first; i++) if (edited(frames[i])) first = 0;
  for (let i = right; i > last; i--) if (edited(frames[i])) last = end;
  if (!first && last === end) return;
  const start = frames[first].time;
  return {
    first,
    last,
    partialShot: first > left || last < right,
    start,
    end: frames[last].time,
    jumps: jumps?.map((mark) => ({ ...mark, apex: mark.apex - (start - origin) })),
  };
}

// A take owns its edits, but can share the immutable detector samples with
// other takes. Never cache a physics sequence per take (up to 108001 poses).
export function trackedRange(take) {
  const { bank, start, end } = take;
  if (!bank || start < bank[0].time || end > bank.at(-1).time) return [];
  const first = nearest(bank, start),
    last = nearest(bank, end);
  if (first === last || Math.abs(bank[first].time - start) > 1e-7 || Math.abs(bank[last].time - end) > 1e-7)
    return [];
  const frames = bank.slice(first, last + 1);
  for (let i = 0; i < frames.length; i++) frames[i] = take.edits.get(frames[i].time) ?? frames[i];
  return frames;
}

function nearest(bank, time) {
  return Math.max(
    0,
    Math.min(
      bank.length - 1,
      Math.round(((time - bank[0].time) / (bank.at(-1).time - bank[0].time)) * (bank.length - 1)),
    ),
  );
}

// Preserve uniform timing and the exact observation times. Out-of-bank
// trims remain valid ranges and can be tracked from the original video.
export function sampleTime(take, time) {
  const { bank } = take;
  return bank && time >= bank[0].time && time <= bank.at(-1).time ? bank[nearest(bank, time)].time : time;
}

export function canTrackTake(takes, current, count) {
  const banks = new Set(takes.filter((t) => t !== current && t.bank).map((t) => t.bank));
  for (const bank of banks) count += bank.length;
  return count <= 2 * maxRecordingSamples;
}

export function trimTake(take, start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.2 - 1e-9)
    throw new Error('A take needs at least 0.2 seconds.');
  const jumps = take.jumps?.flatMap(({ apex, lift }) => {
    const time = apex + take.start;
    return time > start && time < end ? [{ apex: time - start, lift }] : [];
  });
  return {
    ...take,
    start,
    end,
    jumps,
    edits: new Map([...take.edits].filter(([time]) => time >= start && time <= end)),
  };
}

// A manual split shares a boundary pose. A scene cut must never include
// the first pose of the next shot in the preceding animation.
export function splitTake(take, boundaries) {
  if (!boundaries.length) throw new Error('Choose a split inside the take.');
  const parts = [];
  let start = take.start;
  for (const [end, next] of boundaries) {
    if (!(end <= next && next < take.end)) throw new Error('Split outside this take.');
    parts.push(trimTake(take, start, end));
    start = next;
  }
  parts.push(trimTake(take, start, take.end));
  return parts;
}
