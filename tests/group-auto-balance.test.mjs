import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { beginAutoPose } from '../apps/studio/auto-pose.js';
import { clipSupportHull, createClipBalance } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { createPoseBalance, supportHull } from '../apps/studio/pose-balance.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const step = 6,
  phase = step / steps;
const flat = (p) => p.clone().setY(0);
const lift = new Vector3(0, 0.065, 0);
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(actual.distanceTo(expected) < tolerance, actual.toArray() + ' vs ' + expected.toArray());
const pads = (pose) => pose.joints.flatMap((j, i) => (j.foot ? [i] : []));

test('Releasing a group counts each loaded contact once and never credits a swinging paw', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    core.load({ ...fresh(species), acting: true });
    const pose = core.sample(phase);
    const stance = createPoseBalance(core, pose);
    const handShift = new Vector3(0.095, 0.04, -0.01);
    near(createPoseBalance(core, pose, new Set()).target(handShift), stance.target(handShift));
    const all = new Set(pads(pose));
    assert.deepEqual(supportHull(pose, all), []);
    const airborne = createPoseBalance(core, pose, all);
    assert.deepEqual(airborne.pads, []);
    assert.equal(airborne.target(lift), null);
    assert.equal(createPoseBalance(core, pose, new Set([...all, 0])), null);
    if (all.size === 2) continue;
    const [rearA, swing, rearB, planted] = all;
    assert.ok(!pose.joints[swing].planted && pose.joints[planted].planted);
    const single = createPoseBalance(core, pose, planted);
    assert.ok(single.target(lift).x < single.center.x);
    for (const moving of [new Set([swing, planted]), new Set([planted, swing])]) {
      const group = createPoseBalance(core, pose, moving);
      assert.deepEqual(group.pads, [rearA, rearB]);
      near(group.target(lift), single.target(lift));
      assert.deepEqual(supportHull(pose, moving), supportHull(pose, planted));
    }
  }
});

test('A quiet toe pivot contributes to weight transfer even if the other selected paw is airborne', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh(3));
  const [rearA, air, rearB, pivot] = pads(source.rig);
  const moving = new Set([air, pivot]);
  const stride = source.track.positions.length / source.count;
  for (let i = 0; i < source.count; i++) {
    const y = (j) => i * stride + 3 * j + 1;
    source.track.positions[y(air)] = 0.08;
    source.track.positions[y(air + 1)] = 0.08;
    source.track.positions[y(pivot)] = 0.02;
    source.track.positions[y(pivot + 1)] = 0;
  }
  const pose = compileClipKeys(source, []).pose(step);
  assert.deepEqual(createClipBalance(core, source, step, pose).pads, [rearA, rearB, pivot]);
  const group = createClipBalance(core, source, step, pose, moving);
  assert.deepEqual(group.pads, [rearA, rearB]);
  assert.ok(group.target(lift).x < group.center.x - 0.01);
  assert.deepEqual(clipSupportHull(source, step, pose, moving), clipSupportHull(source, step, pose, pivot));
  pose.joints[pivot + 1].p.y = 0.04;
  const unloaded = createClipBalance(core, source, step, pose, moving);
  near(unloaded.target(lift), unloaded.center);
});

test('Both hands with a prop share one traction budget as grip or pose time decreases', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const delta = new Vector3(0.095, 0.09, 0);
  function transfer(speed, friction) {
    const take = core.load({ ...fresh(), acting: true, speed, physics: { ...defaults, friction, load: 2 } });
    const start = core.sample(phase);
    const balance = createPoseBalance(core, start);
    const hands = [11, 20];
    const { take: edit, guide } = beginAutoPose(core, scratch, take, step, hands[0], undefined, hands)(delta);
    assert.equal(guide.supported, true);
    scratch.load(edit);
    const result = scratch.sample(phase);
    for (const i of hands) near(result.joints[i].p, start.joints[i].p.clone().add(delta), 0.001);
    for (const pad of balance.pads) near(result.joints[pad].p, start.joints[pad].p);
    const shift = flat(balance.measure(result).sub(balance.center));
    const seconds = (0.25 * start.duration) / speed;
    const budget = (friction * defaults.gravity * seconds ** 2) / 6;
    near(shift, balance.target(delta).sub(balance.center).clampLength(0, budget), 0.001);
    return shift.length();
  }
  const full = transfer(1, 0.8);
  assert.ok(full > 0.01);
  const slow = transfer(1, 0.1);
  assert.ok(slow < full * 0.7);
  assert.ok(transfer(2, 0.1) < slow * 0.4);
});

test('A mixed hand and foot drag loads the opposite pad and is independent of which handle leads', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const delta = new Vector3(0.025, 0.065, 0.01);
  for (const species of [0, 1]) {
    const take = core.load({ ...fresh(species), acting: true, physics: { ...defaults, load: 2 } });
    const start = core.sample(phase);
    const balance = createPoseBalance(core, start, 15);
    const hand = beginAutoPose(core, scratch, take, step, 11, undefined, [11, 15])(delta);
    const foot = beginAutoPose(core, scratch, take, step, 15, undefined, [15, 11])(delta);
    assert.deepEqual(foot.take, hand.take);
    scratch.load(hand.take);
    const pose = scratch.sample(phase);
    for (const i of [11, 15]) near(pose.joints[i].p, start.joints[i].p.clone().add(delta), 0.0002);
    near(pose.joints[6].p, start.joints[6].p);
    const shift = flat(balance.measure(pose).sub(balance.center));
    assert.ok(shift.length() > 0.05);
    assert.ok(shift.angleTo(balance.target(delta).sub(balance.center)) < 0.02);
  }
});

test('Lifting both feet raises the pelvis, and an FK key on either leg prevents the group edit', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load(fresh());
  const initial = core.sample(phase);
  const feet = pads(initial);
  const result = beginAutoPose(core, scratch, take, step, feet[0], undefined, feet)(lift);
  assert.equal(result.guide.supported, false);
  scratch.load(result.take);
  const pose = scratch.sample(phase);
  assert.ok(pose.joints[0].p.y > initial.joints[0].p.y + 0.02);
  for (const pad of feet) near(pose.joints[pad].p, initial.joints[pad].p.clone().add(lift));
  const keyed = core.load({ ...fresh(), keys: [{ step, joint: feet[1] - 1, degrees: [1, 0, 0] }] });
  assert.throws(() => beginAutoPose(core, scratch, keyed, step, feet[0], undefined, feet), /rotation keys/);
  assert.deepEqual(core.angles(feet[1] - 1, phase), [1, 0, 0]);
});

const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 1 };
const sample = (source, positions, i, j) =>
  new Vector3().fromArray(positions, (i * positions.length) / source.count + 3 * j);

test('Pelvis and all-pad jumps on blank clips release every contact before landing, including after Auto Physics', () => {
  const core = new Core(bytes),
    solver = new Core(bytes);
  const at = 60;
  for (const species of rigs.keys()) {
    const draft = newSkeleton(core, species, 'Jumper', false);
    draft.design.size = 1.1;
    const source = newMotion(core, draft);
    const original = source.track.positions.slice();
    const feet = pads(source.rig);
    const clip = { source, evaluator: compileClipKeys(source, []), keys: [], step: at };
    let previousDuration = Infinity;
    for (const [leader, selection, height] of [
      [0, [0], 0.2],
      [feet[0], feet, 0.12],
    ]) {
      const { take, guide } = beginClipAutoPose(core, clip, leader, selection)(new Vector3(0, height, 0));
      assert.equal(guide.flight, true);
      assert.equal(guide.supported, false);
      const keys = take.keys;
      const authored = compileClipKeys(source, keys).bake().track.positions;
      const { positions } = solveEditedClip(solver, { source, keys, settings });
      const stride = positions.length / source.count;
      for (const step of new Set(keys.map((k) => k.step))) {
        assert.deepEqual(
          positions.subarray(step * stride, (step + 1) * stride),
          authored.subarray(step * stride, (step + 1) * stride),
        );
      }
      const rise = (i, j) => sample(source, positions, i, j).y - sample(source, original, i, j).y;
      assert.ok(rise(at, 0) > height * 0.5, rigs[species][0] + ' pelvis stayed down');
      assert.ok(Math.abs(rise(at, leader) - height) < 0.001);
      for (const pad of feet) assert.ok(rise(at, pad) > height * 0.5, rigs[species][0] + ' stayed planted');
      // The flight should have one contiguous airborne span. Both pads and
      // toes must leave the floor. Exact contact guards bound it on each side.
      const air = [];
      const soles = feet.flatMap((j) => [j, j + 1]);
      for (let i = 0; i < source.count; i++) {
        const low = Math.min(...soles.map((j) => sample(source, positions, i, j).y));
        assert.ok(low >= -1e-6);
        if (low > 0.0005) air.push(i);
      }
      const first = air[0],
        last = air.at(-1);
      assert.ok(first > 0 && first < at - 1 && last > at + 1 && last < source.count - 1);
      assert.equal(air.length, last - first + 1);
      const duration = source.times[last + 1] - source.times[first - 1];
      const peak = rise(at, 0);
      for (const pad of feet) assert.ok(rise(at, pad) - peak > 0.01);
      for (const i of air) {
        const side = i < at ? first - 1 : last + 1;
        const t = (source.times[i] - source.times[at]) / (source.times[side] - source.times[at]);
        for (const j of [0, ...feet]) {
          const actual = sample(source, authored, i, j).y - sample(source, original, i, j).y;
          const u = 1 - Math.abs(t);
          const tuck = (rise(at, j) - peak) * (10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5);
          assert.ok(Math.abs(actual - peak * (1 - t * t) - tuck) < 1e-6, 'ballistic rise plus knee tuck');
        }
      }
      assert.ok(duration < previousDuration, 'A smaller jump should land sooner');
      previousDuration = duration;
      for (const i of [first - 1, last + 1]) {
        for (const joint of [0, ...feet])
          assert.ok(keys.some((k) => k.step === i && k.joint === joint && k.offset));
        for (const pad of feet) assert.ok(Math.abs(rise(i, pad)) < 0.00051);
      }
      const dips = keys
        .filter((k) => !k.joint && k.offset[1] < 0)
        .map((k) => k.step)
        .sort((a, b) => a - b);
      assert.equal(dips.length, 2);
      assert.ok(dips[0] < first - 1 && dips[1] > last + 1);
      for (const i of [dips[0], at, dips[1]]) {
        if (i !== at) assert.ok(rise(i, 0) < -0.01);
        for (const pad of feet) {
          const span = (data) =>
            sample(source, data, i, pad - 3).distanceTo(sample(source, data, i, pad - 1));
          assert.ok(span(positions) < span(original) - 0.005, 'knee did not flex');
        }
      }
      for (let i = 0; i < source.count; ++i) {
        if (i >= first && i <= last) continue;
        for (const j of soles) near(sample(source, positions, i, j), sample(source, original, i, j));
      }
      assert.ok(Math.abs(rise(source.count - 1, 0)) < 1e-6);
      assert.deepEqual(source.track.positions, original);
    }
  }
});

test('A downward pelvis drag crouches without lifting or sliding the planted soles', () => {
  const core = new Core(bytes),
    solver = new Core(bytes);
  const source = newMotion(core, fresh());
  const clip = { source, step: 60, evaluator: compileClipKeys(source, []), keys: [] };
  const { take, guide } = beginClipAutoPose(core, clip, 0, [0])(new Vector3(0, -0.055, 0));
  assert.equal(guide.flight, false);
  assert.equal(guide.supported, true);
  const { positions } = solveEditedClip(solver, { source, keys: take.keys, settings });
  const start = clip.evaluator.pose(clip.step);
  const root = sample(source, positions, clip.step, 0);
  assert.ok(root.y < start.joints[0].p.y - 0.03);
  for (const pad of pads(start))
    for (let i = 0; i < source.count; i++)
      for (const j of [pad, pad + 1]) near(sample(source, positions, i, j), start.joints[j].p);
});

test('Lifting both forepaws on scaled custom clips moves weight back and holds the rear contacts', () => {
  const core = new Core(bytes);
  const at = 60;
  for (const species of [2, 3, 4, 5]) {
    const draft = newSkeleton(core, species, 'Scaled animal', true);
    draft.design.size = 1.15;
    const [a, left, b, right] = draft.design.bones.flatMap((bone, i) =>
      / (foot|paw)$/.test(bone.name) ? [i] : [],
    );
    draft.design.bones[left].name = 'Front A';
    draft.design.bones[right].name = 'Front B';
    const source = newMotion(core, draft);
    const evaluator = compileClipKeys(source, []);
    const clip = { source, evaluator, keys: [], step: at };
    const start = evaluator.pose(at);
    const balance = createClipBalance(core, source, at, start, new Set([left, right]));
    assert.deepEqual(balance.pads, [a, b]);
    const { take, guide } = beginClipAutoPose(core, clip, left, [left, right])(lift);
    assert.equal(guide.supported, true);
    const edit = compileClipKeys(source, take.keys);
    const final = edit.pose(at, true);
    const advance = balance.measure(final).x - balance.center.x;
    assert.ok(advance < -0.005, rigs[species][0] + ' transfer ' + advance);
    for (const pad of [left, right]) near(final.joints[pad].p, start.joints[pad].p.clone().add(lift));
    for (let i = 0; i < source.count; ++i) {
      const pose = edit.pose(i, true);
      for (const pad of [a, b]) {
        for (const joint of [pad - 1, pad, pad + 1]) near(pose.joints[joint].p, start.joints[joint].p);
      }
    }
  }
});
