import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { isolatedInversions, recoverCroppedStance } from '../apps/studio/video-crop.js';

test('An isolated inverted pose after a long dropout cannot steer the missing interval', () => {
  const pose = (y) => ({ world: { 11: { y }, 12: { y }, 23: { y: 0 }, 24: { y: 0 } }, image: {} });
  const f = [pose(-0.2), ...Array.from({ length: 22 }, () => ({})), pose(0.3), pose(0.25), {}, pose(-0.2)];
  const check = (frames, start = 0, end = frames.length) =>
    Array.from(isolatedInversions(frames, start, end, 30)).flatMap((v, i) => (v ? [i + start] : []));
  assert.deepEqual(check(f), [23, 24]);
  assert.deepEqual(check(f, 10), []);
  assert.deepEqual(check(f, 0, 26), []);
  assert.deepEqual(check([...f.slice(0, 25), pose(-0.2)]), []);
  assert.deepEqual(check([...f.slice(0, 25), pose(0.25), pose(0.2), pose(0.22), {}, pose(-0.2)]), []);
  f[24].poseEdited = true;
  assert.deepEqual(check(f), [23]);
});

function cropped() {
  const core = new Core(readFileSync('build/studio.wasm'));
  core.load(fresh());
  const bones = core.stance().joints,
    stride = 3 * bones.length;
  const frames = Array.from({ length: 45 }, () => ({
    image: {
      23: { x: 0.5, y: 0.85 },
      24: { x: 0.4, y: 0.84 },
      27: { x: 0.45, y: 1.05 },
      28: { x: 0.52, y: 1.03 },
    },
  }));
  const positions = new Float32Array(stride * frames.length);
  for (let i = 0; i < frames.length; i++) {
    for (let j = 1; j < bones.length; j++) {
      const axis = bones[j].p.clone().sub(bones[bones[j].parent].p).normalize();
      if (i >= 15 && i <= 24 && [4, 5, 13, 14].includes(j)) axis.set(0.6, 0.8, 0);
      axis.toArray(positions, i * stride + 3 * j);
    }
  }
  return { frames, positions, bones, stride, start: 0, end: frames.length, rate: 30 };
}
test('A sustained bottom crop uses a tapered leg estimate without changing hands or torso', () => {
  const args = cropped(),
    { positions, stride, bones } = args,
    before = positions.slice();
  const n = recoverCroppedStance(args);
  assert.ok(n >= 10 && n < args.frames.length);
  for (let i = 0; i < args.frames.length; i++)
    for (let j = 1; j < bones.length; j++) {
      const key = i * stride + 3 * j;
      const d = new Vector3().fromArray(positions, key);
      assert.ok(Math.abs(d.length() - 1) < 1e-5);
      if (![4, 5, 7, 13, 14, 16].includes(j) || i === 0 || i === 44)
        assert.deepEqual(d, new Vector3().fromArray(before, key));
      if (i === 20 && [4, 5, 13, 14].includes(j)) assert.ok(d.y < -0.6);
    }
});
test('Visible ankles, authored poses and short crops keep the measured motion', () => {
  for (const edit of [
    (p) => p.frames.forEach((f) => (f.image[27].y = 0.96)),
    (p) => p.frames.forEach((f) => (f.image[27].y = 0.42)),
    (p) => p.frames.forEach((f) => (f.poseEdited = true)),
    (p) => {
      p.start = 15;
      p.end = 19;
    },
  ]) {
    const args = cropped();
    edit(args);
    const before = args.positions.slice();
    assert.equal(recoverCroppedStance(args), 0);
    assert.deepEqual(args.positions, before);
  }
});

test('An actor leaving the frame is not replaced by a detached, inverted tail', () => {
  const image = (x, y) => ({
    11: { y },
    12: { y },
    23: { x, y: 0.65 },
    24: { x, y: 0.65 },
    27: { visibility: 0.1 },
    28: { visibility: 0.1 },
  });
  const actor = {
    world: { 11: { y: -0.3 }, 12: { y: -0.3 }, 23: { y: 0 }, 24: { y: 0 } },
    image: image(0.04, 0.35),
  };
  const frames = [
    actor,
    actor,
    {},
    {},
    {},
    ...Array.from({ length: 5 }, () => ({ world: {}, image: image(0.7, 0.68) })),
  ];
  const ignored = () => isolatedInversions(frames, 0, frames.length, 30).reduce((a, b) => a + b);
  assert.equal(ignored(), 5);
  frames[7].poseEdited = true;
  assert.equal(ignored(), 0);
  delete frames[7].poseEdited;
  frames[8].image = image(0.7, 0.35);
  assert.equal(ignored(), 0);
});
