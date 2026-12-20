import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh } from '../apps/studio/core.js';
import { detectJumps, assess } from '../apps/studio/recording.js';
import { landmark, packLandmarks, recordMotion } from '../apps/studio/retarget.js';
import { correctLandmark, recordingSampling } from '../apps/studio/video-track.js';

test('Full-length sampling retains both endpoints when a long timeline lowers the sample rate', () => {
  for (const [seconds, rate, count, reduced] of [
    [121, 12, 1453, false],
    [300, 30, 9001, false],
    [3600, 30, 108001, false],
    [7200, 30, 108001, true],
    [86400, 12, 108001, true],
  ]) {
    const plan = recordingSampling(seconds, rate);
    assert.equal(plan.count, count);
    assert.equal(plan.reduced, reduced);
    assert.equal((count - 1) / plan.effectiveRate, seconds);
  }
  for (const seconds of [NaN, Infinity, 0.19, 86400.001]) assert.throws(() => recordingSampling(seconds, 12));
});

test('Compact observations support manual corrections and retain both feet for jump detection', () => {
  const frames = Array.from({ length: 25 }, (_, i) => {
    const rise = i >= 10 && i <= 14 ? 0.1 : 0;
    const image = [],
      world = [];
    for (const [id, y] of [
      [11, 0.25],
      [12, 0.25],
      [23, 0.5],
      [24, 0.5],
      [27, 0.9],
      [28, 0.9],
    ]) {
      const x = id % 2 ? 0.6 : 0.4;
      image[id] = { x, y: y - rise, z: 0, visibility: 1 };
      world[id] = { x: 2 * x, y: 2 * y, z: 0.25, visibility: 1 };
    }
    return { image: packLandmarks(image), world: packLandmarks(world) };
  });
  assert.equal(detectJumps(frames, 2, 1.5).length, 1);
  const frame = frames[12];
  assert.ok(correctLandmark(frame, 11, 0.625, 0.15, 1));
  assert.ok(Math.abs(landmark(frame.world, 11).x - 1.25) < 1e-6);
  assert.equal(landmark(frame.world, 11).z, 0.25);
  assert.equal(landmark(frame.image, 11).x, 0.625);
});

test('Long marker recordings interpolate large gaps and preserve their last pose', () => {
  const core = new Core(readFileSync('build/studio.wasm'));
  const seconds = 600;
  const count = recordingSampling(seconds, 12).count;
  const frames = Array.from({ length: count }, (_, i) =>
    i > 2200 && i < 5000
      ? {}
      : {
          pair: [
            { x: 0, y: 0 },
            { x: 1, y: i / (count - 1) },
          ],
        },
  );
  const { track } = recordMotion(core, fresh(), frames, { seconds, relative: true, mode: 'side', joint: 9 });
  assert.equal(track.rotations.length, 4 * count);
  assert.ok(track.rotations.every(Number.isFinite));
  assert.ok(track.rotations[4 * 3600 + 3] < 1);
  assert.notEqual(track.rotations.at(-1), track.rotations[3]);
});

test('Sparse display samples use solver landing counts for long clips', () => {
  const sequence = {
    samples: [0, 0, 0, 10, 2, 0, 0, 0, 10, 2],
    width: 5,
    count: 2,
    rig: { duration: 3600 },
    peaks: [0, 0],
    supportedLandings: 1,
  };
  const jumps = [{ apex: 1.5, lift: 1 }];
  assert.equal(assess(sequence, jumps).landed, 1);
  assert.equal(assess({ ...sequence, supportedLandings: 0 }, jumps).warning, true);
});
