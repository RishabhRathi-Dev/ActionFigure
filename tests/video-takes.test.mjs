import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canTrackTake,
  sampleTime,
  splitTake,
  trackedRange,
  trimTake,
  visibleRange,
} from '../apps/studio/video-takes.js';
import { shotCuts } from '../apps/studio/video-cuts.js';
import { detectJumps } from '../apps/studio/recording.js';
import { jumpSample, maxRecordingSamples } from '../apps/studio/recording-limits.js';

test('Empty ends keep absolute source timing, interior gaps and independent jump edits', () => {
  const frames = Array.from({ length: 51 }, (_, i) => ({ time: 8 + i / 10 }));
  for (const i of [10, 11, 18, 19, 30]) Object.assign(frames[i], { image: [], world: [] });
  frames[5].world = [];
  const jumps = [{ apex: 1.8, lift: 0.75 }];
  const range = visibleRange(frames, jumps);
  assert.deepEqual(range, {
    first: 10,
    last: 30,
    partialShot: false,
    start: 9,
    end: 11,
    jumps: [{ apex: 0.8, lift: 0.75 }],
  });
  assert.equal(jumps[0].apex, 1.8);
  assert.equal(frames.length, 51);
  assert.equal(visibleRange(frames, []).jumps.length, 0);
  assert.equal(visibleRange(frames, [{ apex: 1 }]).first, 0);
  assert.equal(visibleRange(frames, [{ apex: 3 }]).last, 50);
  frames[4].weaponAngle = 0;
  assert.equal(visibleRange(frames).first, 4);
});

test('Do not shorten empty, sparse or briefly obscured takes', () => {
  const frames = Array.from({ length: 31 }, (_, i) => ({ time: i / 30 }));
  assert.equal(visibleRange([]), undefined);
  assert.equal(visibleRange(frames), undefined);
  const pose = { world: [], image: [] };
  Object.assign(frames[12], pose);
  Object.assign(frames[14], pose);
  assert.equal(visibleRange(frames), undefined);
  Object.assign(frames[7], pose);
  Object.assign(frames[24], pose);
  assert.equal(visibleRange(frames), undefined);
  assert.equal(
    visibleRange([{ time: 0 }, { ...pose, time: 1 }, { ...pose, time: 2 }, { time: 3 }]),
    undefined,
  );
});

test('Preserve jump supports and never blend a sub-minimum edge shot across a cut', () => {
  const frames = Array.from({ length: 61 }, (_, i) => ({
    time: i / 30,
    ...(i >= 12 && i <= 47 ? { image: [], world: [] } : {}),
  }));
  const a = visibleRange(frames, [{ apex: 0.405 }]);
  assert.equal(a.first, 0);
  assert.equal(a.last, 47);
  const b = visibleRange(frames, [{ apex: 1.55 }]);
  assert.equal(b.first, 12);
  assert.equal(b.last, 60);
  assert.ok(Math.abs(b.jumps[0].apex - 1.15) < 1e-9);
  frames[15].cut = frames[44].cut = true;
  const cuts = shotCuts(frames);
  assert.deepEqual(cuts, [15, 44]);
  const r = visibleRange(frames, [], cuts);
  assert.ok(r.partialShot);
  assert.equal(r.first, 15);
  assert.equal(r.last, 43);
  frames[46].poseEdited = true;
  assert.equal(visibleRange(frames, [], cuts).last, 60);
  delete frames[46].poseEdited;
  frames[14].weaponAngle = 0;
  assert.equal(visibleRange(frames, [], cuts).first, 0);
});

test('Half-sample jump ties and the minimum duration survive a source offset', () => {
  const take = Array.from({ length: 121 }, (_, i) => ({
    time: i / 30,
    ...(i >= 14 && i <= 96 ? { image: [], world: [] } : {}),
  }));
  const range = visibleRange(take, [{ apex: 0.95 }]);
  assert.equal(range.first, 14);
  assert.equal(
    range.first + jumpSample(range.jumps[0].apex, (range.end - range.start) / (range.last - range.first)),
    29,
  );
  const near = Array.from({ length: 61 }, (_, i) => ({
    time: 10 + i / 30,
    ...(i >= 12 && i <= 18 ? { image: [], world: [] } : {}),
  }));
  const short = visibleRange(near);
  assert.equal(short.first, 12);
  assert.equal(short.last, 18);
  near[9].weaponAngle = 0;
  assert.equal(visibleRange(near).first, 9);
  delete near[9].weaponAngle;
  assert.equal(visibleRange(near).first, 12);
});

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
