import assert from 'node:assert/strict';
import test from 'node:test';
import { canTrackTake, sampleTime, splitTake, trackedRange, trimTake } from '../apps/studio/video-takes.js';
import { shotCuts } from '../apps/studio/video-cuts.js';
import { detectJumps } from '../apps/studio/recording.js';
import { maxRecordingSamples } from '../apps/studio/recording-limits.js';

test('Split boundaries reuse samples and rebase jump times without changing the original', () => {
  const bank = Array.from({ length: 81 }, (_, i) => ({ time: 2 + i / 10 }));
  const take = {
    start: 2,
    end: 10,
    bank,
    edits: new Map([[3, { time: 3, corrected: true }]]),
    jumps: [
      { apex: 1, lift: 1 },
      { apex: 4.5, lift: 0.75 },
    ],
  };
  const at = sampleTime(take, 5.02);
  assert.equal(at, 5);
  const [left, right] = splitTake(take, [[at, at]]);
  assert.equal(left.end, right.start);
  assert.equal(trackedRange(left).at(-1), trackedRange(right)[0]);
  assert.equal(trackedRange(left)[10].corrected, true);
  assert.equal(right.edits.size, 0);
  assert.deepEqual(right.jumps, [{ apex: 1.5, lift: 0.75 }]);
  assert.equal(take.jumps[1].apex, 4.5);
  assert.equal(trackedRange(trimTake(take, 1, 4)).length, 0);
  assert.throws(() => splitTake(take, [[2.1, 2.1]]));
  assert.throws(() =>
    splitTake(take, [
      [8, 8],
      [7, 7],
    ]),
  );
  const parts = splitTake(take, [
    [3, 3.1],
    [7, 7.1],
  ]);
  assert.deepEqual(
    parts.map((p) => trackedRange(p).length),
    [11, 40, 30],
  );
  assert.ok(parts.every((p) => p.bank === bank));
});

test('Memory budget counts shared observations once', () => {
  const a = { bank: new Array(maxRecordingSamples) },
    b = { bank: a.bank },
    c = { bank: new Array(maxRecordingSamples) };
  assert.ok(canTrackTake([a, b, c], c, maxRecordingSamples));
  assert.ok(!canTrackTake([a, b, c], b, 10));
});

test('A persistent torso reset can split repeated takes against an unchanged background', () => {
  function sample(i, x, rise) {
    const image = [];
    for (const j of [11, 12, 23, 24, 27, 28])
      image[j] = { x, y: (j < 20 ? 0.3 : j < 25 ? 0.55 : 0.9) - rise, visibility: 1 };
    return { time: i / 12, image };
  }
  const frames = Array.from({ length: 25 }, (_, i) => sample(i, i < 12 ? 0.35 : 0.65, 0));
  assert.deepEqual(shotCuts(frames), [12]);
  frames[11] = { time: 11 / 12 };
  assert.deepEqual(shotCuts(frames), [11]);
  const jump = Array.from({ length: 25 }, (_, i) => sample(i, 0.5, i >= 10 && i < 15 ? 0.1 : 0));
  assert.equal(detectJumps(jump, 2, 1.5).length, 1);
  assert.deepEqual(shotCuts(jump), []);
  const change = Array.from({ length: 25 }, (_, i) =>
    i >= 10 && i < 15 ? sample(i, 0.56, 0.08) : sample(i, 0.5, 0),
  );
  assert.deepEqual(shotCuts(change), [10, 15]);
  assert.deepEqual(detectJumps(change, 2, 1.5), []);
  jump[10].cut = jump[15].cut = true;
  assert.deepEqual(detectJumps(jump, 2, 1.5), []);
  const glitch = Array.from({ length: 25 }, (_, i) => sample(i, i === 12 ? 0.2 : 0.4, 0));
  assert.deepEqual(shotCuts(glitch), []);
});
