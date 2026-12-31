import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';

const manifest = new URL('../fixtures/video/bearings.json', import.meta.url);
const { revision, references } = JSON.parse(await readFile(manifest, 'utf8'));

// Source samples refer to an exact encode. Filenames and metadata can
// survive a trim, replacement or retime and cannot identify that encode.
export async function referenceFor(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  const digest = hash.digest('hex');
  const match = references.find((r) => r.sha256 === digest);
  return match && { revision, ...structuredClone(match) };
}

function regressions(summary, baseline) {
  if (!baseline) return [];
  const warnings = [];
  if (summary.scored < baseline.scored) warnings.push('Fewer source marks scored');
  if (summary.over90 > baseline.over90) warnings.push('More errors above 90°');
  if (summary.weak > baseline.weak) warnings.push('More projections below 5%');
  if (summary.within20 < baseline.within20) warnings.push('Fewer bearings within 20°');
  if (summary.scored && baseline.scored && summary.meanDegrees > baseline.meanDegrees) {
    const increase = summary.meanDegrees - baseline.meanDegrees;
    warnings.push(
      increase > summary.meanToleranceDegrees
        ? 'Mean error increased beyond the mean visual tolerance'
        : 'Mean error increased within the mean visual tolerance',
    );
  }
  return warnings;
}

// Compare directed bearings in camera XY, before any destination-rig
// reinterpretation. Weak projections stay in the error denominator.
export function scoreBearings(reference, sequence, first = 0) {
  const { marks, samples, baseline } = reference;
  const { count, track } = sequence;
  const positions = track?.positions;
  const stride = positions?.length / count;
  if (
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    !Array.isArray(marks) ||
    !Number.isSafeInteger(first) ||
    first < 0 ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    first + count > samples ||
    !Number.isSafeInteger(stride) ||
    stride < 3 ||
    stride % 3 ||
    !(Array.isArray(positions) || ArrayBuffer.isView(positions)) ||
    !positions.every(Number.isFinite) ||
    (sequence.rig && !sequence.rig.prop)
  )
    throw Error('Invalid bearing reference or prop track');
  for (let i = stride - 3; i < positions.length; i += stride) {
    const norm = Math.hypot(positions[i], positions[i + 1], positions[i + 2]);
    if (!(Math.abs(norm - 1) < 1e-5)) throw Error('Invalid prop direction');
  }

  let previous = -1,
    scored = 0,
    weak = 0,
    over90 = 0,
    within20 = 0,
    withinTolerance = 0;
  let errors = 0,
    tolerances = 0;
  for (const [index, degrees, tolerance] of marks) {
    if (
      !Number.isInteger(index) ||
      index <= previous ||
      index >= samples ||
      !Number.isFinite(degrees) ||
      Math.abs(degrees) > 180 ||
      !Number.isFinite(tolerance) ||
      tolerance < 0 ||
      tolerance > 180
    )
      throw Error('Invalid bearing mark');
    previous = index;
    if (index < first || index >= first + count) continue;
    const k = (index - first + 1) * stride - 3;
    const x = positions[k],
      y = positions[k + 1];
    const span = Math.hypot(x, y);
    if (span === 0) throw Error('Undefined bearing at source sample ' + index);
    const actual = (Math.atan2(y, x) * 180) / Math.PI;
    const error = Math.abs(((actual - degrees + 540) % 360) - 180);
    scored++;
    if (span < 0.05) weak++;
    if (error > 90) over90++;
    if (error <= 20) within20++;
    if (error <= tolerance) withinTolerance++;
    errors += error;
    tolerances += tolerance;
  }
  const result = {
    marked: marks.length,
    scored,
    missing: marks.length - scored,
    weak,
    over90,
    within20,
    withinTolerance,
    meanDegrees: scored ? Number((errors / scored).toFixed(8)) : null,
    meanToleranceDegrees: scored ? tolerances / scored : null,
  };
  return { ...result, warnings: regressions(result, baseline) };
}
