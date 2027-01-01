import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { massMotion, pressureGuide } from '../apps/studio/weight-guide.js';

const point = (x, y = 0, z = 0) => new Vector3(x, y, z);
function near(a, b) {
  assert.ok(a.distanceTo(b) < 1e-9, JSON.stringify({ a, b }));
}

test('World speed and acceleration use the actual timestamps in a windowed clip', () => {
  const times = [0, 0.4, 0.42, 0.45, 0.462, 0.493, 0.504, 0.6, 0.63];
  const clock = { times, duration: 0.63, first: 1, count: times.length };
  const points = times.slice(1, 7).map((t) => point(1 + 3 * t + 2 * t * t, 1 - 4 * t * t, -t));
  const { velocity, acceleration } = massMotion(points, 2, clock);
  near(velocity, point(4.8, -3.6, -1));
  near(acceleration, point(4, -8, 0));
});

test('Travelling and stationary cameras agree through the gait seam', () => {
  const stride = { count: 121, duration: 2, cyclic: true, travel: 3 };
  const still = Array.from({ length: 121 }, () => point(0, 1));
  const moving = still.map((p, i) => point(i / 40, 1));
  for (const i of [0, 1, 59, 119, 120]) {
    for (const { velocity, acceleration } of [
      massMotion(still, i, { ...stride, inPlace: true }),
      massMotion(moving, i, stride),
    ]) {
      near(velocity, point(1.5));
      near(acceleration, point(0));
    }
  }
});

test('A cut or clip endpoint cannot create a pressure spike', () => {
  const times = [0, 0.05, 0.4, 0.45];
  const poses = [0, 0.1, 20, 20.1].map((x) => point(x));
  for (let i = 0; i < 4; i++) {
    const estimate = massMotion(poses, i, { count: 4, times, duration: 0.45 });
    near(estimate.velocity, point(2));
    assert.equal(estimate.acceleration, undefined);
  }
  assert.equal(massMotion(poses.slice(0, 2), 0, { count: 2, duration: 0.4 }), undefined);
});

test('Pressure offsets have the right sign, support projection and Follow invariance', () => {
  const center = point(5, 1.3);
  const support = [point(4.9, 0.3), point(5.1, 0.3)];
  const acceleration = point(3, 0, -4);
  const expected = pressureGuide(center, acceleration, support, 0, 10);
  near(expected.target, point(4.7, 0.3, 0.4));
  near(expected.nearest, point(4.9, 0.3, 0));
  const follow = pressureGuide(point(0, 1.3), acceleration, support, -5, 10);
  near(follow.target, point(-0.3, 0.3, 0.4));
  near(follow.nearest, point(-0.1, 0.3, 0));
  assert.ok(Math.abs(follow.gap - expected.gap) < 1e-9);
  near(center, point(5, 1.3));
  near(support[0], point(4.9, 0.3));
});

test('Pressure estimate disappears in free space, between levels and at zero gravity', () => {
  const center = point(1, 1);
  const foot = point(1);
  assert.equal(pressureGuide(center, point(0), [foot], 0, 9.81).gap, 0);
  for (const region of [[], [foot, point(2, 0.2)], [point(1, 1.2)]])
    assert.equal(pressureGuide(center, point(1), region, 0, 9.81), undefined);
  assert.equal(pressureGuide(center, point(0), [foot], 0, 0), undefined);
});

test('Ground pressure follows vertical loading at impact and fades out before liftoff', () => {
  const center = point(0, 1);
  const measured = { force: 1500, mass: 75 };
  const reaction = (a, stats) => pressureGuide(center, point(2, a), [point(0)], 0, 10, stats);
  near(reaction(10).target, point(-0.1));
  near(reaction(0).target, point(-0.2));
  near(reaction(-2, measured).target, point(-0.1));
  assert.equal(reaction(-9.9), undefined);
  assert.equal(reaction(0, { ...measured, force: 0 }), undefined);
});
