import { readFile } from 'node:fs/promises';

const fixture = new URL('../fixtures/video/transfer.json', import.meta.url);
const { first, hz, frames } = JSON.parse(await readFile(fixture, 'utf8'));
if (
  !Number.isInteger(first) ||
  first < 0 ||
  hz !== 30 ||
  !Array.isArray(frames) ||
  frames.length !== 43 ||
  !frames.every(
    (row) =>
      Array.isArray(row) &&
      row.length === 2 &&
      row.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)),
  )
)
  throw Error('Invalid transfer annotations');

// Fixed 30 Hz crop of the grey input. No resampling, fitted time shift
// or duplicate terminal exposure. Slots refer to the stock unarmed Human.
function project({ count, track, times, rig, take }) {
  const stride = 3 * 24;
  const p = track?.positions;
  if (
    count !== frames.length + 1 ||
    times?.length !== count ||
    p?.length !== stride * count ||
    (take && (take.species !== 0 || take.design || take.acting)) ||
    rig?.prop ||
    (rig && rig.joints?.length !== 24)
  )
    throw Error('Expected a complete unarmed Human transfer');
  for (let i = 0; i < count; i++)
    if (!Number.isFinite(times[i]) || Math.abs(times[i] - i / hz) >= 1e-6)
      throw Error('Invalid transfer clock');
  for (const v of p) if (!Number.isFinite(v)) throw Error('Invalid transfer pose');
  return frames.map((_, i) => {
    const down = (j) => -p[i * stride + 3 * j + 1];
    return [Math.max(down(15), down(16)), Math.max(down(6), down(7)), (down(8) + down(17)) / 2];
  });
}

// Each foot has its own opening floor in perspective. Use one common
// shoulder-to-floor scale per subject from the first 0.2 s of double support.
function normalize(rows) {
  const baseline = [0, 1, 2].map((j) => {
    const opening = rows
      .slice(0, 6)
      .map((p) => p[j])
      .sort((a, b) => a - b);
    return (opening[2] + opening[3]) / 2;
  });
  const size = (baseline[0] + baseline[1]) / 2 - baseline[2];
  if (!(size > 0 && Number.isFinite(size))) throw Error('Invalid transfer scale');
  const lifts = baseline.map((base, j) => rows.map((row) => (base - row[j]) / size));
  if (!lifts.every((values) => values.every(Number.isFinite))) throw Error('Invalid transfer height');
  return lifts;
}

// About ten pixels at the original resolution. Keep even one-frame
// interruptions visible and report sensitivity at looser and stricter cuts.
const threshold = 0.022;
function spans(values, limit = threshold) {
  const result = [];
  for (let i = 0; i < values.length; i++) {
    if (values[i] <= limit) continue;
    const start = i;
    while (i + 1 < values.length && values[i + 1] > limit) i++;
    result.push([first + start, first + i]);
  }
  return result;
}

const clearance = ([right, left]) => right.map((v, i) => Math.min(v, left[i]));
const peak = (values) => values.indexOf(Math.max(...values));

function describe(bank, exchange) {
  const [right, left, shoulders] = bank;
  const lower = clearance(bank);
  function foot(values) {
    const swing = spans(values);
    return { swing, apex: swing.length ? first + peak(values) : null, height: Math.max(...values) };
  }
  return {
    air: spans(lower),
    clearance: Math.max(...lower),
    right: foot(right),
    left: foot(left),
    torso: {
      atExchange: shoulders[exchange],
      highest: Math.max(...shoulders),
      lowest: Math.min(...shoulders),
    },
    sensitivity: { atOnePercent: spans(lower, 0.01), atFourPercent: spans(lower, 0.04) },
  };
}

// Absolute source frame IDs, inclusive. The common exchange frame is
// the first peak of the grey input's lower sole. Heights are fractions
// of the standing scale. Image clearance cannot prove physical contact.
export function scoreTransfer(sequence) {
  const source = normalize(frames.map(([grey]) => grey));
  const exchange = peak(clearance(source));
  return {
    threshold,
    exchangeFrame: first + exchange,
    source: describe(source, exchange),
    cascadeur: describe(normalize(frames.map(([, green]) => green)), exchange),
    studio: describe(normalize(project(sequence)), exchange),
  };
}
