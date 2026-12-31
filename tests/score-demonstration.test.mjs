import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { scoreDemonstration } from '../scripts/score-demonstration.mjs';

const read = async (name) =>
  JSON.parse(await readFile(new URL('../fixtures/video/' + name + '.json', import.meta.url), 'utf8'));
const flip = await read('flip'),
  dance = await read('dance');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-10, `expected ${x} near ${y}`);

// Synthetic projected actor. Unscored samples, including the duplicate
// end, contain unrelated poses to catch a one-exposure timing error.
function actor(tag, edit = () => {}) {
  const dancing = tag === 'dance',
    fixture = dancing ? dance : flip;
  const joints = dancing ? [0, 8, 17, 10, 19, 5, 14] : [3, 8, 10, 4, 5];
  const count = dancing ? 67 : 59,
    duration = dancing ? 2.17 : 1.933333;
  const times = Float64Array.from({ length: count }, (_, i) => (duration * i) / (count - 1));
  const positions = new Float64Array(72 * count).fill(999);
  for (const [i, [observed]] of fixture.frames.entries()) {
    const index = dancing ? Math.round(((i + 0.5) * 66) / 31) : i;
    const points = observed.slice();
    edit(points, i);
    for (const [j, id] of joints.entries()) {
      // Camera coordinates use Y up, while labels use Y down.
      positions.set([(points[2 * j] - 137) / 200, (161 - points[2 * j + 1]) / 200, 0], 72 * index + 3 * id);
    }
  }
  return { count, times, track: { positions } };
}

test('a uniformly translated and scaled performer matches every scored exposure', () => {
  for (const tag of ['dance', 'flip']) {
    const input = actor(tag),
      copy = structuredClone(input);
    const { studio, counts } = scoreDemonstration(tag, input);
    for (const metric of ['pose', 'global', 'travel', 'change', 'angle']) near(studio[metric], 0);
    assert.deepEqual(input, copy);
    if (tag === 'dance') {
      assert.deepEqual(counts, { pose: 120, global: 124, travel: 30, change: 120, angle: 122 });
      for (const value of Object.values(studio.sensitivity)) near(value, 0);
    } else {
      assert.deepEqual(counts, { pose: 232, global: 232, travel: 58, change: 228, angle: 58 });
      assert.ok(!('plant' in studio));
    }
  }
});

test('a hidden pelvis contributes neither hip error nor a scale measurement', () => {
  const shifted = actor('dance', (row, i) => {
    if (i === 9) {
      row[0] += 350;
      row[1] -= 610;
    }
  });
  assert.deepEqual(scoreDemonstration('dance', shifted), scoreDemonstration('dance', actor('dance')));
});

test('foot hold RMS uses separate centroids and one whole-clip scale', () => {
  const { cascadeur, studio } = scoreDemonstration('dance', actor('dance'));
  const scale = dance.frames
    .filter(([, b]) => b[0] !== null)
    .map(([p]) => {
      const torso = Math.hypot((p[2] + p[4]) / 2 - p[0], (p[3] + p[5]) / 2 - p[1]);
      return torso + Math.max(Math.hypot(p[10] - p[0], p[11] - p[1]), Math.hypot(p[12] - p[0], p[13] - p[1]));
    })
    .sort((a, b) => a - b);
  function spread(a, b, j) {
    const visible = dance.frames.slice(a, b).map(([f]) => f);
    const mean = (fn) => visible.reduce((sum, f) => sum + fn(f), 0) / visible.length;
    const variance = (k) => mean((f) => f[k] ** 2) - mean((f) => f[k]) ** 2;
    return Math.sqrt(variance(j) + variance(j + 1));
  }
  near(studio.plant, (spread(0, 20, 12) + spread(18, 31, 10)) / (scale[14] + scale[15]));
  near(cascadeur.plant, 0.02343280967108199);
  near(cascadeur.pose, 0.09077570789146744);
  near(cascadeur.sensitivity.pose, 0.28567161017838305);
});

test('constant per-exposure travel affects the global and motion scores without moving relative joints', () => {
  const { studio } = scoreDemonstration(
    'flip',
    actor('flip', (row, i) => {
      for (let k = 0; k < row.length; k += 2) {
        row[k] += 3 * i;
        row[k + 1] -= 4 * i;
      }
    }),
  );
  const sizes = flip.frames
    .map(
      ([[x, y, s, t, , , k, l, a, b]]) =>
        Math.hypot(x - s, y - t) + Math.hypot(x - k, y - l) + Math.hypot(a - k, b - l),
    )
    .sort((a, b) => a - b);
  const step = 5 / ((sizes[28] + sizes[29]) / 2);
  near(studio.pose, 0);
  near(studio.angle, 0);
  near(studio.change, step);
  near(studio.global, (step * 57) / 2);
  near(studio.travel, (step * 57) / 2);
});

test('headings are directed circular errors, including reverse and branch crossings', () => {
  for (const angle of [0.5, 180, 358]) {
    const input = actor('flip', (row, i) => {
      if (i !== 24) return;
      const a = (angle * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      const x = row[2] - row[0],
        y = row[3] - row[1];
      row[2] = row[0] + c * x - s * y;
      row[3] = row[1] + s * x + c * y;
    });
    near(scoreDemonstration('flip', input).studio.angle, Math.min(angle, 360 - angle) / 58);
  }
});

test('invalid clocks, layouts, coordinates, scale and headings fail visibly', () => {
  assert.throws(() => scoreDemonstration('other', actor('flip')), /Unknown/);
  for (const edit of [
    (seq) => seq.count--,
    (seq) => (seq.times[8] += 0.01),
    (seq) => (seq.times[1] = NaN),
    (seq) => (seq.times[58] += 0.1),
    (seq) => (seq.track.positions[4] = Infinity),
    (seq) => seq.track.positions.fill(0),
    (seq) => (seq.track.positions = seq.track.positions.subarray(3)),
    (seq) => (seq.take = { species: 0, acting: true }),
    (seq) => (seq.take = { species: 1 }),
    (seq) => (seq.take = { species: 0, design: {} }),
    (seq) => (seq.rig = { prop: {} }),
    (seq) => seq.track.positions.copyWithin(3 * 8, 3 * 3, 3 * 3 + 3),
  ]) {
    const seq = actor('flip');
    edit(seq);
    assert.throws(() => scoreDemonstration('flip', seq));
  }
});

test('the tuck keeps both repeated exposures and shares the initial hip and scale with flight', () => {
  const { studio } = scoreDemonstration(
    'flip',
    actor('flip', (p, i) => {
      if (i === 28 || i === 29) for (let j = 0; j < p.length; j += 2) p[j] += 35;
    }),
  );
  assert.ok(studio.tuck > 0);
  near(studio.tuck * 7, studio.air * 16);
  near(studio.tuck * 7, studio.global * 58);
  near(studio.flexion, 0);
  const outside = scoreDemonstration(
    'flip',
    actor('flip', (p, i) => {
      if (i === 24 || i === 32) p[4] += 10;
    }),
  ).studio;
  assert.ok(outside.air > 0);
  near(outside.tuck, 0);
  near(outside.flexion, 0);
});
