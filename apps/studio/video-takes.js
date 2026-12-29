import { maxRecordingSamples } from './recording-limits.js';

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
