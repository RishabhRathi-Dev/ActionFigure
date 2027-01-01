import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sampledFlightAt } from '../apps/studio/auto-flight.js';
import { stabilizePlants } from '../apps/studio/auto-plants.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, restoreVectors, rigs } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes);
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
const warp = (source, step, target) =>
  retimePath(source, pathTiming({ times: source.times, stops: pathAnchors(source), step, target }));
const solve = (source, keys = []) => solveEditedClip(core, { source, keys, settings });
const row = (p, i, d) => p.subarray(d * i, d * (i + 1));

function translate(source, offset) {
  const { count, rig, track } = source;
  const d = track.positions.length / count;
  for (let i = 0; i < count; ++i) {
    const delta = offset(i);
    for (let j = 0; j < rig.joints.length; ++j)
      for (let c = 0; c < 3; ++c) if (delta[c]) track.positions[i * d + j * 3 + c] += delta[c];
  }
}

test('A speed ramp through a noisy stance keeps every planted heel and toe still on stock and custom rigs', () => {
  const keys = [{ joint: 0, step: 60, degrees: [0, 0, 0], offset: [0, -0.015, 0] }];
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const draft = custom ? newSkeleton(core, species, 'Performer', false) : fresh(species);
      if (custom) draft.design.size = 1.15;
      const source = newMotion(core, { ...draft, acting: true });
      translate(source, (i) => [0, 0, (i % 2) * 0.003]);
      source.pinSteps = [28, 94];
      const moved = warp(source, 60, 65);
      const before = compileClipKeys(moved, keys).bake().track.positions;
      const d = before.length / moved.count;
      const feet = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
      const { positions, stats } = solve(moved, keys);
      assert.equal(stats.plants, feet.length);
      assert.ok(stats.slipBefore > 0.25);
      assert.equal(stats.slipAfter, 0);
      assert.ok(stats.balanced > 0);
      for (const i of [0, 28, 60, 94, moved.count - 1])
        assert.deepEqual(row(positions, i, d), row(before, i, d));
      for (let i = 1; i < moved.count; ++i)
        for (const foot of feet) {
          const k = i * d + 3 * foot;
          assert.deepEqual(positions.subarray(k, k + 6), positions.subarray(3 * foot, 3 * foot + 6));
        }
    }
});

test('Faster holds and slower tracking glitches keep their original support classification', () => {
  for (const [last, target, planted] of [
    [50, 65, true],
    [48, 55, false],
  ]) {
    const source = newMotion(core, fresh());
    translate(source, (i) => [0, i < 44 || i > last ? 0.02 : 0, (i % 2) * 0.003]);
    const moved = warp(source, 60, target);
    assert.equal(source.times[last] - source.times[44] >= 0.08, planted);
    assert.equal(moved.times[last] - moved.times[44] >= 0.08, !planted);
    const before = stabilizePlants(source);
    const after = stabilizePlants(moved);
    assert.equal(after.stats.plants, planted ? 2 : 0);
    assert.deepEqual(after.stance, before.stance);
    assert.deepEqual(after.positions, before.positions);
    // A real slide remains a slide, even if its playback speed falls.
    translate(source, (i) => [0.001 * i, 0, 0]);
    const slide = stabilizePlants(warp(source, 60, 55));
    assert.equal(slide.stats.plants, 0);
    assert.deepEqual(slide.positions, source.track.positions);
  }
});

test('A live solve transfers weight toward the planted leg and reproduces the same result after worker cloning', () => {
  const source = newMotion(core, fresh());
  const keys = [20, 60, 100].map((step) => ({
    joint: 6,
    step,
    offset: [0, step === 60 ? 0.12 : 0, 0],
    degrees: [0, 0, 0],
  }));
  const moved = warp(source, 50, 55);
  const original = structuredClone(moved);
  const { positions, stats } = solve(moved, keys);
  const authored = compileClipKeys(moved, keys).bake().track.positions;
  const d = positions.length / moved.count;
  assert.ok(stats.weightShift > 0.01);
  for (const i of [40, 80]) assert.ok(positions[i * d + 2] > 0.01);
  const other = source.rig.joints.findIndex((j, i) => j.foot && i !== 6);
  for (let i = 0; i < moved.count; ++i) {
    const k = i * d + 3 * other;
    assert.deepEqual(positions.subarray(k, k + 6), authored.subarray(k, k + 6));
  }
  // The last preview may finish after a newer gesture. Its bank must
  // never become the input of the next pass.
  const previous = solve(warp(source, 50, 46), keys);
  assert.notDeepEqual(previous.positions, positions);
  const payload = structuredClone({
    source: { ...moved, resolved: { ...settings, positions: previous.positions } },
    keys,
    settings,
  });
  restoreVectors({ frames: [payload.source.rig] });
  assert.deepEqual(solveEditedClip(new Core(bytes), payload), { positions, stats });
  assert.deepEqual(structuredClone(moved), original);
});

function cut(source, at) {
  source.rig.duration += 0.1;
  for (let i = at; i < source.count; ++i) source.times[i] += 0.1;
  source.variableTime = true;
}

test('A translation beyond a playback cut creates no slip or impulse in the preceding shot', () => {
  const source = newMotion(core, fresh());
  cut(source, 60);
  const moved = warp(source, 32, 36);
  const keys = [{ joint: 0, step: 49, degrees: [0, 0, 0], offset: [0.03, -0.02, 0] }];
  const first = solve(moved, keys);
  assert.deepEqual(pathAnchors(moved), [0, 59, 60, 120]);
  const other = { ...moved, track: { positions: moved.track.positions.slice() } };
  translate(other, (i) => [0, 0, i < 60 ? 0 : 0.8]);
  const second = solve(other, keys);
  const d = first.positions.length / moved.count;
  assert.equal(second.stats.slipBefore, 0);
  assert.deepEqual(first.positions.subarray(0, 60 * d), second.positions.subarray(0, 60 * d));
  const authored = compileClipKeys(other, keys).bake().track.positions;
  for (const i of [59, 60]) assert.deepEqual(row(second.positions, i, d), row(authored, i, d));
});

test('A cut during a recorded jump cannot supply the opposite contact of a ballistic fit', () => {
  const jump = trialMotion(core, core.simulate(fresh(), { movement: 1 }), 0);
  const { apex } = jump.track.trialJump;
  assert.deepEqual(sampledFlightAt(jump, apex), jump.track.trialJump);
  cut(jump, apex);
  const moved = warp(jump, apex - 10, apex - 8);
  assert.equal(sampledFlightAt(moved, apex), undefined);
  assert.equal(solve(moved).stats.flights, 0);
});
