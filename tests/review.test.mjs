import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, steps } from '../apps/studio/core.js';
import { retimePoses } from '../apps/studio/pose-timing.js';
import { createReview } from '../apps/studio/review.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const joints = [0, 6, 15];

function lockedJump(frames, start, end = start) {
  const core = new Core(bytes);
  const review = createReview({ core, bytes, el: () => ({}), notify: () => {} });
  const keys = joints.flatMap((joint) =>
    frames.map((step) => ({
      joint,
      step,
      degrees: [0, 0, 0],
      offset: [0, step === frames[1] ? (joint ? 0.45 : 0.3) : 0, 0],
    })),
  );
  const old = review.read({ ...fresh(0), plantFeet: true, keys, review: { lock: { start, end } } });
  const move = (selected, target) => {
    const { keys } = retimePoses({
      keys: old.keys,
      steps: selected,
      anchor: selected[0],
      target,
      last: steps - 1,
    });
    return { ...old, keys };
  };
  return { core, move, apply: (next) => review.load(next, old) };
}

test('A retimed jump cannot move a locked pose even when every local channel is unchanged', () => {
  const frames = [40, 70, 100];
  const { core, move, apply } = lockedJump(frames, 55);
  const phase = 55 / steps;
  const before = core.sample(phase);
  // The same offset halfway up and halfway down can ride on different
  // world trajectories because the gait has different endpoint heights.
  const next = move(frames, 10);
  const preview = new Core(bytes);
  preview.load(next);
  for (const i of joints) assert.deepEqual(preview.offset(i, phase), core.offset(i, phase));
  assert.ok(before.joints[0].p.distanceTo(preview.sample(phase).joints[0].p) > 0.03);
  assert.throws(() => apply(next), /would move protected step 55/);
  assert.deepEqual(core.sample(phase), before);
});

test('Automatic boundary pins cannot replace a protected airborne pose with the local offset alone', () => {
  const { core, move, apply } = lockedJump([10, 40, 70], 25);
  const before = core.sample(25 / steps);
  assert.throws(() => apply(move([40], 45)), /would move protected step 25/);
  assert.deepEqual(core.sample(25 / steps), before);
});

test('A landing can move independently of a protected ascent', () => {
  const { core, move, apply } = lockedJump([10, 40, 70], 17, 35);
  const samples = () => Array.from({ length: 37 }, (_, i) => core.sample((17 + i / 2) / steps));
  const before = samples();
  const next = apply(move([70], 80));
  assert.equal(next.keys.filter((k) => k.step === 80).length, joints.length);
  assert.deepEqual(samples(), before);
});
