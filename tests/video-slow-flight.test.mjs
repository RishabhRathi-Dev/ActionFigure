import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { fitSlowFlight } from '../apps/studio/video-slow-flight.js';

const core = new Core(readFileSync('build/studio.wasm'));
const first = 13,
  last = 43;
const peak = 0.46 * 0.4;

function replay(species = 0, custom = false, acting = false) {
  const source = custom ? newSkeleton(core, species, 'Slow jump', true) : fresh(species);
  core.load({ ...source, acting });
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const positions = new Float32Array(60 * stride);
  const frames = Array.from({ length: 60 }, (_, i) => {
    const p = [];
    const t = Math.max(0, Math.min(1, (i - first) / (last - first)));
    const arc = 4 * t * (1 - t);
    const bend = Math.min(4, Math.max(first - i, i - last, 0)) * 0.007;
    for (const side of [0, 1]) {
      const put = (j, y) => (p[j + side] = { x: 0.47 + 0.06 * side, y, z: 0, visibility: 1 });
      put(11, 0.25 + bend - 0.08 * arc);
      put(23, 0.45 + bend - 0.08 * arc);
      // Take off from both feet and land on just one.
      const floor = 0.82 - 0.08 * arc - side * 0.16 * t;
      put(27, floor - 0.025);
      put(29, floor - 0.005);
      put(31, floor);
    }
    const row = i * stride;
    for (const [j, b] of rig.joints.entries()) {
      b.p.toArray(positions, row + 3 * j);
      positions[row + 3 * j] += 0.003 * i;
      positions[row + 3 * j + 2] += 0.07 * arc ** 2;
    }
    if (rig.prop) rig.prop.axis.toArray(positions, row + stride - 3);
    return { image: packLandmarks(p) };
  });
  return {
    frames,
    start: 4,
    end: 56,
    positions,
    stride,
    masses,
    rig,
    aspect: 1,
    rate: 30,
    mode: 'body',
    depth: true,
  };
}

for (const [species, [name]] of rigs.entries())
  test(name + ' recovers a time-dilated one-foot landing across rig and prop variants', () => {
    for (const custom of [false, true])
      for (const armed of [false, true]) {
        const input = replay(species, custom, armed);
        const { positions: p, stride: s, rig } = input;
        const before = p.slice();
        assert.equal(fitSlowFlight(input), 1);
        for (let i = 0; i < p.length / s; ++i) {
          const row = i * s;
          if (i <= first || i >= last) {
            assert.deepEqual(p.subarray(row, row + s), before.subarray(row, row + s));
            continue;
          }
          const t = (i - first) / (last - first);
          const lift = peak * 4 * t * (1 - t);
          const centre = massCenter(input, i);
          for (let j = 0; j < 3; j++) {
            const residual = massCenter(input, i - 1)[j] + massCenter(input, i + 1)[j] - 2 * centre[j];
            const expected = j === 1 ? (-8 * peak) / (last - first) ** 2 : 0;
            assert.ok(Math.abs(residual - expected) < 1e-6);
          }
          for (let j = row; j < row + rig.joints.length * 3; j += 3) {
            assert.equal(p[j], before[j]);
            assert.ok(Math.abs(p[j + 1] - before[j + 1] - lift) < 1e-6);
            assert.ok(p[j + 1] > 0.0005);
            assert.ok(Math.abs(p[j + 2] - before[j + 2] - (p[row + 2] - before[row + 2])) < 1e-6);
          }
          if (rig.prop) {
            assert.deepEqual(p.subarray(row + s - 3, row + s), before.subarray(row + s - 3, row + s));
            assert.ok(p[row + 3 * rig.prop.joint + 1] + p[row + s - 2] * rig.prop.length > 0.0005);
          }
        }
        const complete = p.slice();
        assert.equal(fitSlowFlight(input), 0);
        assert.deepEqual(p, complete);
      }
  });

test('repeated slow jumps keep separate contacts and respect the depth switch', () => {
  const input = replay();
  const copies = 8,
    { frames, positions, stride } = input;
  input.frames = Array.from({ length: copies }, () => frames).flat();
  input.end += frames.length * (copies - 1);
  input.positions = new Float32Array(positions.length * copies);
  for (let i = 0; i < copies; i++) input.positions.set(positions, positions.length * i);
  input.depth = false;
  assert.equal(fitSlowFlight(input), copies);
  for (let i = 0; i < input.frames.length; i++) {
    const local = i % frames.length;
    const y = input.positions[i * stride + 1] - positions[local * stride + 1];
    assert.equal(y > 0, local > first && local < last);
    for (let j = 2; j < stride; j += 3)
      assert.equal(input.positions[i * stride + j], positions[local * stride + j]);
  }
});

test('reject incomplete evidence, camera motion, edits and pre-existing flights atomically', () => {
  for (const why of [
    'cut',
    'edit',
    'gap',
    'weak heel',
    'planted toe',
    'planted ankle',
    'planted heel',
    'no torso rise',
    'camera translation',
    'moving camera',
    'clipped launch',
    'clipped landing',
    'existing flight',
    'unsafe tip',
    'bad range',
    'ordinary speed',
    'upper body',
  ]) {
    const input = replay(0, false, true);
    const { frames, positions: p, stride: s, rig } = input;
    const mid = 28;
    const change = (i, j, patch) =>
      setLandmark(frames[i].image, j, { ...landmark(frames[i].image, j), ...patch });
    if (why === 'cut') frames[mid].cut = true;
    if (why === 'edit') frames[mid].poseEdited = true;
    if (why === 'gap') frames[mid].image = undefined;
    if (why === 'weak heel') change(mid, 30, { visibility: 0.35 });
    if (why === 'moving camera') input.travel = { speed: new Float64Array(frames.length).fill(0.2) };
    if (why === 'clipped launch') input.start = first;
    if (why === 'clipped landing') input.end = last + 1;
    if (why === 'existing flight')
      for (let k = mid * s + 1; k < mid * s + 3 * rig.joints.length; k += 3) p[k] += 0.03;
    if (why === 'unsafe tip') {
      rig.prop.length = 12;
      p.set([0, -1, 0], (mid + 1) * s - 3);
    }
    if (why === 'bad range') p[mid * s + 3] = 1000;
    if (why === 'ordinary speed') input.rate = 60;
    if (why === 'upper body') input.mode = 'upper';
    for (let i = 0; i < frames.length; i++) {
      if (why === 'planted toe') change(i, 31, { y: 0.82 });
      if (why === 'planted ankle') change(i, 27, { y: 0.795 });
      if (why === 'planted heel') change(i, 29, { y: 0.815 });
      if (why === 'camera translation' || (why === 'no torso rise' && i >= first && i <= last)) {
        const shift = why === 'camera translation' ? landmark(frames[i].image, 31).y - 0.82 : 0;
        for (const j of [11, 12, 23, 24]) change(i, j, { y: (j <= 12 ? 0.25 : 0.45) + shift });
      }
    }
    const original = p.slice();
    assert.equal(fitSlowFlight(input), 0, why);
    assert.deepEqual(p, original, why);
  }
});
