import assert from 'node:assert/strict';
import test from 'node:test';
import { falloffWeight, pathFalloff } from '../apps/studio/path-falloff.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b);
const steps = (points) => points.map((p) => p.step);
const loop = { period: 120, duration: 1.2 };

test('All brush profiles are compact and monotone with flat velocity and acceleration at the joins', () => {
  for (const [shape, midpoint] of [
    ['focused', 0.34375],
    ['smooth', 0.5],
    ['broad', 0.65625],
  ]) {
    const w = (x) => falloffWeight(x, shape);
    assert.equal(w(0), 1);
    assert.equal(w(0.5), midpoint);
    assert.equal(w(1), 0);
    assert.equal(w(-1.2), 0);
    let previous = 1;
    for (let i = 1; i <= 500; ++i) {
      const x = i / 500;
      assert.equal(w(-x), w(x));
      assert.ok(w(x) >= 0 && w(x) < previous);
      previous = w(x);
    }
    // A flat second derivative makes the departure from rest at most cubic.
    const h = 0.0001;
    assert.ok(1 - w(h) < 21 * h ** 3);
    assert.ok(w(1 - h) < 21 * h ** 3);
  }
});

test('Loop falloff crosses the seam and samples real frames in chronological order', () => {
  const f = pathFalloff({ ...loop, step: 4, radius: 0.24 });
  assert.deepEqual([f.first, f.last, f.before, f.after], [100, 28, 24, 24]);
  near(f.seconds, 0.24);
  assert.equal(f.weight(4), 1);
  assert.equal(f.weight(100), 0);
  assert.equal(f.weight(28), 0);
  assert.equal(f.weight(93), 0);
  near(f.weight(120), f.weight(0));
  near(f.weight(-2), f.weight(10));
  assert.deepEqual(steps(f.samples(2)), [112, 16]);
  assert.deepEqual(steps(f.samples()), [108, 116, 12, 20]);
  for (const p of f.samples()) near(p.weight, f.weight(p.step));
  const fast = pathFalloff({ ...loop, step: 4, duration: 0.6, radius: 0.24 });
  assert.equal(fast.after, 48);
  near(fast.weight(28), f.weight(16));
});

test('Earlier and later stops, contact limits and the opposite loop seam bound the edit independently', () => {
  const f = pathFalloff({ ...loop, step: 2, radius: 2, stops: new Set([2, 99, 118, 40]), after: 8 });
  assert.deepEqual([f.first, f.last, f.before, f.after], [118, 10, 4, 8]);
  near(f.seconds, 0.04);
  near(f.weight(0), f.weight(6));
  for (let i = 10; i <= 118; i++) assert.equal(f.weight(i), 0);
  const wide = pathFalloff({ ...loop, step: 70, radius: 2 });
  assert.notEqual(wide.first, wide.last);
  assert.equal(wide.weight(10), 0);
});

test('Irregular clips ease and choose sparse points by time rather than by index', () => {
  const times = Float64Array.of(0, 0.05, 0.12, 0.2, 0.3, 0.37, 0.4, 0.5, 0.7, 0.85, 1);
  const f = pathFalloff({ times, step: 6, radius: 0.4, shape: 'broad', stops: [9] });
  assert.deepEqual([f.first, f.last], [0, 9]);
  near(f.seconds, 0.4);
  near(f.weight(3), 0.65625);
  near(f.weight(7), falloffWeight(0.1 / 0.45, 'broad'));
  assert.deepEqual(steps(f.samples(2)), [3, 8]);
  assert.equal(f.weight(10), 0);
  const edge = pathFalloff({ times, step: 0 });
  assert.deepEqual([edge.first, edge.last], [0, 4]);
  near(edge.seconds, 0.3);
  assert.equal(edge.weight(0), 1);
  assert.equal(edge.weight(-1), 0);
});

test('Subframe radii and exact half frames are consistent on both sides of the brush', () => {
  const times = Float64Array.from({ length: 121 }, (_, i) => i / 60);
  for (let step = 10; step < 110; ++step) {
    const f = pathFalloff({ times, step, radius: 0.125 });
    assert.deepEqual([f.before, f.after], [8, 8]);
  }
  const tiny = pathFalloff({ times, step: 45, radius: 0.001 });
  assert.deepEqual([tiny.first, tiny.last], [44, 46]);
  assert.deepEqual(tiny.samples(), []);
});

test('Crowded samples cannot consume extra keys, overwrite guards or duplicate the center', () => {
  const times = [0, 0.01, 0.02, 0.03, 0.14, 0.15, 0.16, 0.17, 0.18];
  const f = pathFalloff({ times, step: 3 });
  for (let budget = 0; budget <= 10; ++budget) {
    const ids = steps(f.samples(budget));
    assert.ok(ids.length <= budget);
    assert.deepEqual(
      ids,
      [...new Set(ids)].sort((a, b) => a - b),
    );
    assert.ok(ids.every((i) => i > 0 && i < 8 && i !== 3));
  }
  assert.deepEqual(steps(f.samples(8)), [1, 2, 4, 5, 6, 7]);
});
