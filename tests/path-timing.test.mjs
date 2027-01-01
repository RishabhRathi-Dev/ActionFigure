import assert from 'node:assert/strict';
import test from 'node:test';
import { pathTiming, projectPathTime } from '../apps/studio/path-timing.js';

const p = (x, y = 0) => ({ x, y });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, actual + ' vs ' + expected);

test('Timing projection uses absolute sample numbers on sparse and dense projected segments', () => {
  const screen = [p(0), p(40, 30), null, p(100), p(110)];
  const options = { step: 81, first: 80, radius: 5 };
  const hit = projectPathTime(screen, 7, 11.5, options);
  near(hit.x, 10);
  near(hit.y, 7.5);
  near(hit.distance, 5);
  near(hit.frame, 80.25);
  assert.equal(hit.step, 80);
  assert.equal(projectPathTime(screen, 70, 15, options), null);
  assert.equal(projectPathTime(screen, 109, 0, { ...options, after: 2 }), null);
  assert.equal(projectPathTime(screen, 109, 0, options).step, 84);
  const dense = Array.from({ length: 100 }, (_, i) => p(i / 10));
  near(projectPathTime(dense, 4.35, 0, { step: 2 }).frame, 43.5);
});

test('A narrow crossing and an extended plant retain the current branch', () => {
  const crossing = [p(0, 0), p(20, 20), p(20, 0), p(0, 20)];
  const hit = (previous) => projectPathTime(crossing, 10.2, 10.1, { step: 1, previous });
  near(hit(0.5).frame, 0.5075);
  near(hit(2.6).frame, 2.4975);
  assert.ok(projectPathTime(crossing, 17, 3, { step: 1, previous: 0.5 }).frame > 2);
  const planted = [p(0), p(10), p(10), p(10), p(20)];
  near(projectPathTime(planted, 10, 0, { step: 1, previous: 2.3 }).frame, 2.3);
  assert.equal(projectPathTime([null, p(12), p(NaN)], 12, 3, { step: 0 }).step, 1);
});

test('A closed loop unwraps near the original frame without connecting a travelling seam', () => {
  const loop = [p(0), p(10), p(10, 10), p(0, 10), p(0)];
  const back = projectPathTime(loop, 0, 7.5, { step: 0, period: 4 });
  near(back.frame, -0.75);
  assert.equal(back.step, 3);
  const forward = projectPathTime(loop, 3, 0, { step: 3, period: 4, previous: 0.2 });
  near(forward.frame, 4.3);
  assert.equal(forward.step, 0);
  const travelling = [p(0), p(0, 10), p(20, 10), p(20)];
  assert.equal(projectPathTime(travelling, 10, 0, { step: 2, period: 3, radius: 3 }), null);
});

function verify(times, step, warp) {
  const { first, last, target } = warp;
  near(warp.source(step), target);
  near(warp.time(target), times[step]);
  const stamp = (i) => {
    const at = Math.floor(i);
    return at === i ? times[i] : times[at] + (times[at + 1] - times[at]) * (i - at);
  };
  for (let i = 0; i < times.length; i++) {
    if (i <= first || i >= last) {
      assert.equal(warp.time(i), times[i]);
      assert.equal(warp.source(i), i);
    }
    if (i === 0) continue;
    const delta = warp.time(i) - warp.time(i - 1);
    const source = times[i] - times[i - 1];
    assert.ok(delta >= source / 3 && delta <= source * 3);
    if (delta !== source) assert.ok(delta >= 0.001 - 1e-10 && delta <= 0.1);
    assert.ok(Math.fround(warp.time(i)) - Math.fround(warp.time(i - 1)) >= 0.0001);
    for (const sample of [i - 0.37, i]) near(warp.time(warp.source(sample)), stamp(sample));
  }
}

test('An irregular timestamp warp reaches the requested fractional pose and keeps both stops fixed', () => {
  const times = Float64Array.from({ length: 171 }, (_, i) => i / 60 + (i % 4) * 0.001);
  const copy = times.slice();
  for (const target of [76.25, 80, 83.75]) {
    for (const shape of ['smooth', 'focused', 'broad']) {
      const warp = pathTiming({ step: 80, target, times, shape, radius: 0.5, stops: [99, 65, 54] });
      assert.deepEqual([warp.first, warp.last, warp.target], [65, 99, target]);
      verify(times, 80, warp);
      assert.equal(warp.weight(65), 0);
      assert.equal(warp.weight(99), 0);
      near(warp.weight(target), 1);
    }
  }
  assert.deepEqual(times, copy);
});

test('Brush width controls the acceleration and release without moving the anchor', () => {
  const times = Float64Array.from({ length: 121 }, (_, i) => i / 100);
  const shift = (radius) => pathTiming({ times, step: 60, target: 64, radius });
  const small = shift(0.12),
    large = shift(0.32);
  verify(times, 60, small);
  verify(times, 60, large);
  near(small.time(64), large.time(64));
  near(small.time(75), times[75]);
  assert.ok(large.time(75) < times[75] - 0.01);
  const speed = (i) => 100 * (large.time(i) - large.time(i - 1));
  for (const i of [large.first + 1, 64, 65, large.last]) assert.ok(Math.abs(speed(i) - 1) < 0.003);
});

test('Extreme pulls keep positive bounded spacing, including tiny intervals at large clock values', () => {
  for (const dt of [0.0011, 0.02, 0.091]) {
    const times = Float64Array.from({ length: 61 }, (_, i) => 3590 + i * dt);
    for (const target of [-100, 300]) {
      const warp = pathTiming({ step: 30, target, times, radius: 1.2 });
      verify(times, 30, warp);
      assert.ok(warp.target > warp.first && warp.target < warp.last);
      assert.equal(Math.sign(warp.target - 30), Math.sign(target - 30));
    }
  }
});

test('Cuts, pinned frames, and clip endpoints cannot be dragged through one another', () => {
  const times = Float64Array.of(0, 0.02, 0.15, 0.17, 0.19, 0.21, 0.23, 0.2305, 0.25);
  const warp = pathTiming({ step: 4, target: 8, times });
  assert.deepEqual([warp.first, warp.last], [2, 6]);
  verify(times, 4, warp);
  for (const step of [0, 1, 2, 4, 6, 7, 8]) {
    const frozen = pathTiming({ step, times, target: step + 1, stops: new Set([4]) });
    assert.equal(frozen.target, step);
    for (const i of times.keys()) assert.equal(frozen.time(i), times[i]);
  }
});
