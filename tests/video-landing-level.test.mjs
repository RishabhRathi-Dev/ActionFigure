import assert from 'node:assert/strict';
import test from 'node:test';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { fitLandingLevel, landingRise } from '../apps/studio/video-landing-level.js';

const first = 13,
  last = 31,
  count = 48,
  rate = 30,
  height = 0.18;
const arc = { first, last };
const phase = (i) => Math.min(1, Math.max(0, (i - first) / (last - first)));
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `expected ${actual} near ${expected}`);

// The image shows a shoulder-to-ankle span of half a frame height.
// Use that scale independently of the target rig and its flight time.
function observations(direction, rise = height) {
  return Array.from({ length: count }, (_, i) => {
    const points = [];
    const t = phase(i);
    const floor = 0.89 - (0.5 * rise * t) / 1.37 - 0.13 * 4 * t * (1 - t);
    for (const side of [0, 1]) {
      const x = 0.5 + direction * (0.46 * (t - 0.5) + 0.03 * (side - 0.5));
      for (const [j, offset] of [
        [11, 0.54],
        [23, 0.36],
        [25, 0.2],
        [27, 0.04],
        [31, 0],
      ]) {
        points[j + side] = { x, y: floor - offset, z: 0, visibility: side ? 0.75 : 0.95 };
      }
    }
    return { image: packLandmarks(points), time: i / rate };
  });
}
const detect = (frames) => landingRise(frames, 1, rate, first, last);

test('both contact levels agree with stable setup and recovery in either direction', () => {
  for (const direction of [-1, 1]) {
    const frames = observations(direction);
    const original = structuredClone(frames);
    close(detect(frames), height);
    assert.deepEqual(frames, original);
    assert.equal(detect(observations(direction, 0)), 0);
    assert.equal(detect(observations(direction, -height)), 0);
  }
});

test('a delayed step, camera movement or unreliable feet cannot create a landing level', () => {
  for (const why of [
    'pan',
    'drift',
    'zoom',
    'cut',
    'gap',
    'edit',
    'marker',
    'hidden foot',
    'missing knee',
    'recovery only',
    'one foot',
    'no travel',
  ]) {
    const frames = observations(1);
    for (const [i, f] of frames.entries()) {
      if (why === 'pan' && i === 19) f.pan = 0.025;
      if (why === 'drift') f.pan = 0.001;
      if (why === 'cut' && i === 19) f.cut = true;
      if (why === 'gap' && i === 19) f.image = undefined;
      if (why === 'edit' && i === 19) f.poseEdited = true;
      if (why === 'marker' && i === 19) f.weaponAngle = 0;
      if (i < last) continue;
      const change = (j, patch) => setLandmark(f.image, j, { ...landmark(f.image, j), ...patch });
      if (why === 'zoom') for (const j of [11, 12]) change(j, { y: landmark(f.image, j).y - 0.1 });
      if (why === 'hidden foot') change(32, { visibility: 0.1 });
      if (why === 'missing knee') change(25, { visibility: 0.1 });
      if (why === 'recovery only' && i < last + 5) {
        for (const j of [27, 28, 31, 32]) change(j, { y: j < 31 ? 0.85 : 0.89 });
      }
      if (why === 'one foot') {
        change(28, { y: 0.85 });
        change(32, { y: 0.89 });
      }
      if (why === 'no travel')
        for (const j of [11, 12, 23, 24, 25, 26, 27, 28, 31, 32])
          change(j, { x: landmark(frames[0].image, j).x });
    }
    assert.equal(detect(frames), 0, why);
  }
});

// A ballistic bank with a pad, toe, prop socket and extra custom branch.
function solved(direction = 1) {
  const joints = [{ parent: -1 }, { parent: 0, foot: true }, { parent: 1 }, { parent: 0 }, { parent: 0 }];
  const rig = { joints, prop: { joint: 3, length: 0.5 } };
  const masses = new Float64Array([7, 1, 1, 1, 1, 1]);
  const stride = 3 * masses.length;
  const positions = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    const x = direction * 0.9 * (phase(i) - 0.5);
    const y = (4.905 * Math.max(0, (i - first) * (last - i))) / rate ** 2;
    positions.set(
      [x, y + 1, 0, x - 0.06, y, 0, x + 0.06, y, 0, x + 0.08, y + 0.58, 0.1, x + 0.18, y + 0.22, 0, 0, 0, 1],
      i * stride,
    );
  }
  return { rig, masses, positions, stride, rate, friction: 0.8 };
}

test('elevation preserves travel, prop axis, shape, gravity and contact timing after mirroring', () => {
  for (const direction of [-1, 1]) {
    const input = solved(direction);
    const { positions: p, stride: s } = input;
    const original = p.slice();
    const level = fitLandingLevel(input, arc, height);
    assert.equal(level.direction, direction);
    assert.equal(level.first, first);
    assert.equal(level.last, last);
    close(level.height, height);
    close(level.edge, 0);
    for (let i = 0; i < count; i++) {
      const row = i * s;
      for (let j = 0; j < s; j++) {
        const lift = j < s - 3 && j % 3 === 1 ? height * phase(i) : 0;
        close(p[row + j] - original[row + j], lift);
      }
      if (i <= first) close(p[row + 4], 0);
      if (i >= last) close(p[row + 4], height);
      if (i < first || i > last) continue;
      const a = massCenter(input, i - 1),
        b = massCenter(input, i),
        c = massCenter(input, i + 1);
      const impulse = Array.from(b, (v, j) => (a[j] + c[j] - 2 * v) * rate + (j === 1 ? 9.81 / rate : 0));
      if (i === first || i === last) {
        const [x, y, z] = impulse;
        assert.ok(y > 0 && y <= 8 && Math.hypot(x, z) <= input.friction * y);
      } else assert.ok(Math.hypot(...impulse) < 1e-5);
    }
  }
});

test('reject insufficient impulse, lip crossings and blocked branches without changing any sample', () => {
  for (const why of [
    'friction',
    'negative reaction',
    'impact speed',
    'footprint overlap',
    'prop tip',
    'shaft',
    'branch',
    'link',
    'swept joint',
    'range',
  ]) {
    const input = solved();
    const { stride: s, positions: p, rig } = input;
    // Both supports on level ground are feasible at 0.5 friction.
    // Elevation reduces the landing impulse below the required budget.
    if (why === 'friction') input.friction = 0.5;
    if (why === 'negative reaction') p[(last + 1) * s + 1] -= 0.17;
    if (why === 'impact speed') p[(first - 1) * s + 1] += 0.3;
    if (why === 'footprint overlap') p[4 * s + 3] = 0.42;
    if (why === 'prop tip') {
      p[2 * s + 10] = 0.12;
      p.set([1, 0, 0], 2 * s + 15);
    }
    if (why === 'shaft') {
      p.set([-0.15, 0.06, 0], 2 * s + 9);
      p.set([0.8, 0.6, 0], 2 * s + 15);
    }
    if (why === 'branch') p.set([0.3, 0.15, 0], 2 * s + 12);
    if (why === 'link') {
      rig.joints[4].parent = 2;
      p.set([0.25, 0.24, 0], 2 * s + 12);
    }
    if (why === 'swept joint') {
      p.set([-0.1, 0.09, 0], 2 * s + 12);
      p.set([0.3, 0.21, 0], 3 * s + 12);
    }
    if (why === 'range') p[(last + 2) * s + 13] = 999.9;
    const original = p.slice();
    assert.equal(fitLandingLevel(input, arc, height), undefined, why);
    assert.deepEqual(p, original, why);
  }
});

test('below-floor toe, lower-side grip tip and missing mass cannot publish a raised bank', () => {
  for (const change of [
    (s) => (s.positions[s.stride + 7] = -0.001),
    (s) => {
      s.positions[s.stride + 10] = 0.08;
      s.positions.set([0, -1, 0], s.stride + 15);
    },
    (s) => (s.masses[0] = NaN),
  ]) {
    const s = solved();
    change(s);
    const original = s.positions.slice();
    assert.equal(fitLandingLevel(s, arc, height), undefined);
    assert.deepEqual(s.positions, original);
  }
});
