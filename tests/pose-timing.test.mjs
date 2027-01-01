import assert from 'node:assert/strict';
import test from 'node:test';
import { poseSteps, previewTime, retimePoses } from '../apps/studio/pose-timing.js';
import { jumpMoments } from '../apps/studio/jump-phases.js';

const turn = (step, joint = 1) => ({ joint, step, degrees: [-5, 10, 20] });
const place = (step, joint, y) => ({ joint, step, degrees: [0, 0, 0], offset: [0.1, y, -0.2] });
const range = (steps, options) =>
  retimePoses({ keys: steps.map((i) => turn(i)), steps, last: 119, anchor: steps.at(-1), ...options });

test('Retiming preserves a complete falloff and detaches individually moved samples', () => {
  const keys = [
    { ...turn(0), pathCenter: 10 },
    { ...turn(10), falloff: 'smooth' },
    { ...turn(20), pathCenter: 10 },
  ];
  const copied = range([0, 10, 20], { keys, target: 70, copy: true });
  assert.deepEqual(copied.keys.slice(0, 3), keys);
  assert.deepEqual(
    copied.keys.slice(3).map((k) => k.pathCenter),
    [60, undefined, 60],
  );
  const moved = range([20], { keys, target: 25 });
  assert.equal(moved.keys[0].pathCenter, 10);
  assert.deepEqual(moved.keys[2], turn(25));
});

test('Preview uses the source clock and holds the last pose for one sample before wrapping', () => {
  const section = { first: 1, last: 3, elapsed: 0 };
  const time = (i) => [0, 1, 1.25, 1.375, 1.5][i];
  for (const [delta, expected] of [
    [0, 1],
    [0.25, 1.25],
    [0.1875, 1.375],
    [0.0625, 1],
    [1.125, 1.125],
    [-1, 1.125],
  ])
    assert.equal(previewTime(section, delta, time), expected);
});

test('Pose columns are sorted once across repeated joints and scattered key order', () => {
  const keys = [turn(48), turn(12), place(24, 0, 0), turn(24), turn(12, 2)];
  const before = structuredClone(keys);
  assert.deepEqual(poseSteps([]), []);
  const steps = poseSteps(keys);
  assert.deepEqual(steps, [12, 24, 48]);
  const same = range(steps, { keys, anchor: 24, target: 24 });
  assert.equal(same.changed, false);
  assert.equal(same.keys, keys);
  const moved = range(steps, { keys, anchor: 24, target: 12, capacity: keys.length });
  assert.equal(moved.changed, true);
  assert.deepEqual(moved.steps, [0, 12, 36]);
  assert.deepEqual(
    moved.keys,
    before.map((k) => ({ ...k, step: k.step - 12 })),
  );
  assert.deepEqual(keys, before);
  assert.deepEqual(steps, [12, 24, 48]);
});

test('A move may reuse vacated columns but cannot merge with another pose, even on disjoint bones', () => {
  const keys = [turn(0), turn(10), place(30, 0, 0)];
  const options = { keys, anchor: 0, target: 10 };
  const moved = range([0, 10], options);
  assert.deepEqual(moved.keys, [turn(10), turn(20), keys[2]]);
  assert.throws(() => range([0, 10], { ...options, copy: true }), /already occupies/);
  for (const copy of [true, false])
    assert.throws(() => range([0, 10], { ...options, target: 20, copy }), /already occupies/);
  assert.throws(
    () => range([0, 10, 30], { keys: [...keys, turn(20)], target: 60, stretch: true }),
    /already occupies/,
  );
  assert.deepEqual(keys, [turn(0), turn(10), place(30, 0, 0)]);
});

test('Copies count every channel, keep landing and flight metadata and detach new values', () => {
  const steps = [10, 15, 25];
  const keys = steps.flatMap((i) => [place(i, 0, 0), place(i, 6, 0), place(i, 15, 0)]);
  keys[3].flight = true;
  keys.push(turn(11, 9));
  const before = structuredClone(keys);
  const opts = { keys, copy: true, anchor: 15, target: 55 };
  assert.throws(() => range(steps, { ...opts, capacity: 18 }), /limit of 18 keys/);
  const result = range(steps, { ...opts, capacity: 19 });
  assert.deepEqual(result.steps, [50, 55, 65]);
  assert.deepEqual(result.keys.slice(0, keys.length), before);
  assert.deepEqual(
    result.keys.slice(keys.length),
    before.slice(0, -1).map((k) => ({ ...k, step: k.step + 40 })),
  );
  const joints = Array.from({ length: 16 }, (_, i) => ({ foot: i === 6 || i === 15 }));
  assert.deepEqual(jumpMoments(result.keys, joints, false), [
    { takeoff: 10, apex: 15, landing: 25 },
    { takeoff: 50, apex: 55, landing: 65 },
  ]);
  result.keys.at(-1).offset[0] = 1;
  result.keys.at(-1).degrees[1] = 99;
  assert.deepEqual(keys, before);
});

test('Stretch from either end keeps the opposite end fixed and the group in strict order', () => {
  const stretch = (steps, anchor, target) => range(steps, { stretch: true, anchor, target }).steps;
  assert.deepEqual(stretch([12, 24, 48], 48, 60), [12, 28, 60]);
  assert.deepEqual(stretch([12, 24, 48], 12, 0), [0, 16, 48]);
  assert.deepEqual(stretch([0, 8, 9, 10], 10, 6), [0, 4, 5, 6]);
  assert.deepEqual(stretch([0, 1, 2, 98, 99, 100], 100, 5), [0, 1, 2, 3, 4, 5]);
  assert.throws(() => stretch([0, 5, 10], 10, 1), /one frame/);
  assert.throws(() => stretch([0, 5, 10], 0, 11), /one frame/);
  assert.throws(() => stretch([0, 5, 10], 5, 6), /first or last/);
  assert.throws(() => stretch([5], 5, 6), /at least two/);
});

test('Uneven recordings scale elapsed seconds and snap each whole pose to a real sample', () => {
  const times = new Float64Array([0, 0.1, 0.2, 0.3, 0.4, 0.41, 0.42, 0.44, 0.84]);
  const options = { last: 8, stretch: true, times };
  // Half of the stretched 840 ms span lands at sample index 6.
  const keys = [turn(0), turn(2), place(2, 0, 0.2), turn(4)];
  const result = range([0, 2, 4], { ...options, keys, target: 8 });
  assert.deepEqual(result.steps, [0, 6, 8]);
  assert.deepEqual(result.keys, [turn(0), turn(6), place(6, 0, 0.2), turn(8)]);
  assert.deepEqual(range([2, 5, 8], { ...options, anchor: 2, target: 0 }).steps, [0, 3, 8]);
  assert.deepEqual(range([0, 2, 4], { ...options, target: 8, stretch: false }).steps, [4, 6, 8]);
  assert.deepEqual(range([0, 2, 4], { ...options, target: 3 }).steps, [0, 2, 3]);
});

test('No partial clamping or wrap at a draft seam or at the final sample of a long clip', () => {
  assert.deepEqual(range([0, 4, 100], { target: 119 }).steps, [19, 23, 119]);
  assert.deepEqual(range([119], { target: 0 }).steps, [0]);
  assert.throws(() => range([0, 119], { anchor: 0, target: 1 }), /inside the timeline/);
  assert.throws(() => range([0, 119], { target: 118 }), /inside the timeline/);
  const times = Float64Array.from({ length: 108001 }, (_, i) => i / 60);
  const result = range([90000, 90010, 90030], { last: 108000, target: 108000, stretch: true, times });
  assert.deepEqual(result.steps, [90000, 96000, 108000]);
  const expanded = range([100011, 100012, 100013], { last: 108000, target: 102012, stretch: true, times });
  assert.deepEqual(expanded.steps, [100011, 101012, 102012]);
});

test('Invalid or stale selections, malformed clocks and targets leave the snapshot intact', () => {
  const keys = [turn(1), turn(3), turn(5)];
  const before = structuredClone(keys);
  const options = { keys, last: 5, anchor: 5, target: 4 };
  for (const selected of [[], [1, 3], [1, 4, 5], [3, 1, 5], [5, 5]])
    assert.throws(() => range(selected, options), /Select keyed frames/);
  for (const target of [-1, 1.5, NaN, 6])
    assert.throws(() => range([1, 3, 5], { ...options, target }), /inside the timeline/);
  for (const times of [
    [0, 1],
    [0, 1, 2, 2, 4, 5],
    [0, 1, 2, 3, NaN, 5],
  ])
    assert.throws(() => range([1, 3, 5], { ...options, stretch: true, times }), /sample clock|Sample times/);
  assert.deepEqual(keys, before);
});
