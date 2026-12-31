import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { referenceFor, scoreBearings } from '../scripts/video-bearings.mjs';

function clip(...bearings) {
  const positions = new Float64Array(6 * bearings.length);
  for (const [i, value] of bearings.entries()) {
    const [degrees, span] = Array.isArray(value) ? value : [value, 1];
    const angle = (degrees * Math.PI) / 180;
    positions.set(
      [12, 34, 56, span * Math.cos(angle), span * Math.sin(angle), Math.sqrt(1 - span ** 2)],
      6 * i,
    );
  }
  return { count: bearings.length, track: { positions } };
}

test('Source offsets, the ±180° seam, and inclusive 20° and 90° boundaries use the final triplet', () => {
  const ref = {
    samples: 7,
    marks: [
      [0, 0, 5],
      [1, -179, 2],
      [2, 179, 1],
      [3, 0, 5],
      [4, 0, 5],
      [5, 0, 5],
      [6, 0, 5],
    ],
  };
  const s = scoreBearings(ref, clip(179, -179, 20, 90, [180, 0.04]), 1);
  assert.deepEqual([s.marked, s.scored, s.missing, s.weak], [7, 5, 2, 1]);
  assert.deepEqual([s.meanDegrees, s.within20, s.over90, s.withinTolerance], [58.8, 3, 1, 1]);
});

test('Losing labels, collapsing the projection or worsening angular error warns without dropping samples', () => {
  const ref = {
    samples: 3,
    marks: [
      [0, 0, 4],
      [1, 0, 4],
      [2, 0, 4],
    ],
  };
  const baseline = scoreBearings(ref, clip(0, 0, 0));
  ref.baseline = baseline;
  assert.deepEqual(scoreBearings(ref, clip(0, 0, 0)), baseline);
  const summary = scoreBearings(ref, clip([180, 0.01], 0), 1);
  assert.equal(summary.meanDegrees, 90);
  assert.equal(summary.warnings.length, 5);
  assert.match(summary.warnings.join(' '), /beyond/);
  assert.match(scoreBearings(ref, clip(1, 1, 1)).warnings.join(' '), /within/);
});

test('No scored marks gives a null mean, separate from zero degrees of error', () => {
  for (const marks of [[], [[0, 90, 3]]]) {
    const score = scoreBearings({ samples: 3, marks }, clip(90), 1);
    assert.equal(score.meanDegrees, null);
    assert.equal(score.meanToleranceDegrees, null);
    assert.equal(score.missing, marks.length);
  }
});

test('Reject malformed marks, non-unit axes, undefined bearings and invalid sample intervals', () => {
  const ref = { samples: 2, marks: [[0, 180, 4]] };
  for (const marks of [
    [[0, 181, 3]],
    [[0, NaN, 3]],
    [[0, 0, -1]],
    [
      [1, 0, 1],
      [1, 0, 1],
    ],
    [[2, 0, 1]],
  ])
    assert.throws(() => scoreBearings({ ...ref, marks }, clip(0, 0)), /mark/);
  for (const first of [-1, 0.5, 1]) assert.throws(() => scoreBearings(ref, clip(0, 0), first));
  for (const bad of [
    clip([0, 0]),
    clip(NaN),
    clip(),
    { count: 1, track: { positions: [0, 0, 0] } },
    { count: 1, track: { positions: [0, 1, 0, 1] } },
    { ...clip(0), rig: {} },
  ])
    assert.throws(() => scoreBearings(ref, bad));
});

test('The offline manifest contains ten distinct sources and preserves the original coverage', async () => {
  const file = new URL('../fixtures/video/bearings.json', import.meta.url);
  assert.equal(await referenceFor(file), undefined);
  const { revision, references } = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(revision, '7982001');
  assert.equal(references.length, 10);
  assert.equal(new Set(references.map((r) => r.sha256)).size, 10);
  for (const r of references) {
    assert.match(r.sha256, /^[a-f0-9]{64}$/);
    assert.equal(new URL(r.source).protocol, 'https:');
    assert.ok(r.seconds > 0);
    const s = scoreBearings(r, clip(...new Array(r.samples).fill(0)));
    assert.equal(s.scored, r.marks.length);
    assert.ok(r.baseline.scored <= s.scored);
  }
  assert.equal(references.find((r) => r.name === 'golfB').marks.length, 0);
  assert.equal(
    references.reduce((s, r) => s + r.marks.length, 0),
    267,
  );
  for (const [field, expected] of Object.entries({ scored: 266, weak: 2, over90: 65, within20: 109 }))
    assert.equal(
      references.reduce((s, r) => s + r.baseline[field], 0),
      expected,
    );
});
