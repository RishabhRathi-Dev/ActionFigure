import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { autoController, beginAutoPose } from '../apps/studio/auto-pose.js';
import { Core, defaults, fresh, plantedJoint, rigs, steps } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { createPoseBalance } from '../apps/studio/pose-balance.js';
import { createReview } from '../apps/studio/review.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const phase = 6 / steps;

test('Loaded hand and paw targets keep the other supports on their original trajectories', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  for (let species = 0; species < rigs.length; ++species) {
    const take = core.load({ ...fresh(species), acting: true, travel: true });
    const start = core.sample(phase);
    const ids = start.joints.flatMap((j, i) => (autoController(start.joints, undefined, i) ? [i] : []));
    assert.equal(ids.length, 4);
    const original = Array.from({ length: steps * 2 + 1 }, (_, n) => core.sample(n / (2 * steps)));
    for (const id of ids) {
      const drag = beginAutoPose(core, scratch, take, 6, id);
      const delta = new Vector3(0.025, 0.07, 0.015);
      const edit = drag(delta);
      assert.equal(edit.guide.limited, false);
      scratch.load(JSON.parse(JSON.stringify(edit.take)));
      const result = scratch.sample(phase);
      const expected = start.joints[id].p.clone().add(delta);
      assert.ok(result.joints[id].p.distanceTo(expected) < 0.0002);
      assert.ok(start.joints[0].p.distanceTo(result.joints[0].p) > 0.001);
      assert.deepEqual(scratch.sample(0), scratch.sample(1));
      for (const [n, base] of original.entries()) {
        const pose = scratch.sample(n / (2 * steps));
        for (const [j, joint] of pose.joints.entries()) {
          assert.ok(joint.p.y >= -1e-7, joint.name);
          if (joint.foot && j !== id) {
            assert.equal(joint.planted, base.joints[j].planted);
            assert.ok(joint.p.distanceTo(base.joints[j].p) < 1e-9);
          }
          if (joint.parent < 0) continue;
          const length = (p) => p.joints[j].p.distanceTo(p.joints[joint.parent].p);
          assert.ok(Math.abs(length(base) - length(pose)) < 1e-9);
        }
      }
      assert.deepEqual(core.sample(phase), start);
    }
  }
});

test('Transfer follows the stance foot and respects grip and time available', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  function transfer(speed, friction) {
    const take = core.load({ ...fresh(), speed, physics: { ...defaults, friction } });
    const pose = core.sample(phase);
    const balance = createPoseBalance(core, pose, 15);
    const edit = beginAutoPose(core, scratch, take, 6, 15)(new Vector3(0, 0.08, 0));
    scratch.load(edit.take);
    const shift = balance.measure(scratch.sample(phase)).sub(balance.center).setY(0);
    const support = pose.joints[6].p.clone().sub(balance.center).setY(0);
    assert.ok(shift.angleTo(support) < 0.02);
    for (let n = 0; n < 2 * steps; n++)
      assert.ok(scratch.sample(n / (2 * steps)).joints.some((j) => j.foot && j.planted));
    return shift.length();
  }
  const normal = transfer(1, 0.8);
  assert.ok(normal > 0.1);
  assert.ok(transfer(2, 0.8) < 0.35 * normal);
  assert.ok(transfer(1, 0.2) < 0.35 * normal);
});

test('A level foot placement lifts in transit, lands on target and runs in a physics trial', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load(fresh());
  const edit = beginAutoPose(core, scratch, take, 6, 15)(new Vector3(0.1, 0, 0)).take;
  scratch.load(edit);
  assert.ok(scratch.sample(3 / steps).joints[15].p.y > 0.02);
  assert.ok(Math.abs(scratch.sample(phase).joints[15].p.y) < 1e-8);
  assert.ok(scratch.sample(10 / steps).joints[15].p.y > 0.01);
  assert.equal(scratch.simulate(edit).frames.length, steps + 1);
  const free = scratch.load({ ...edit, plantFeet: false });
  assert.ok(plantedJoint(free, core.sample(0).joints, 14));
  assert.equal(plantedJoint(free, core.sample(0).joints, 6), false);
});

test('Solver keeps its snapshot across events, protects FK leg keys and limits distant goals', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load(fresh());
  const solve = beginAutoPose(core, scratch, take, 6, 20);
  const delta = new Vector3(0.18, 0.12, -0.05);
  const final = solve(delta);
  core.load(solve(delta.clone().multiplyScalar(0.5)).take);
  assert.deepEqual(solve(delta), final);
  assert.deepEqual(solve(new Vector3()).take, take);
  const far = solve(new Vector3(10, 0, 0));
  assert.equal(far.guide.limited, true);
  scratch.load(far.take);
  const keyed = core.load({ ...fresh(), keys: [{ joint: 14, step: 6, degrees: [1, 0, 0] }] });
  assert.throws(() => beginAutoPose(core, scratch, keyed, 6, 15), /rotation keys/);
  assert.deepEqual(core.angles(14, phase), [1, 0, 0]);
});

test('Scaled custom hands follow driver roles even if display labels change', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const data = newSkeleton(core, 0, 'Custom', false);
  data.design.size = 1.3;
  const source = core.rigTemplate(0).bones;
  const roles = data.design.bones.map((b) => source[b.source]?.name ?? 'Custom');
  const hand = roles.indexOf('Right hand');
  data.design.bones[hand].name = 'Gripper';
  const take = core.load(data);
  const edit = beginAutoPose(core, scratch, take, 6, hand, roles)(new Vector3(0.1, 0.2, 0));
  scratch.load(edit.take);
  assert.ok(scratch.sample(phase).joints[hand].p.distanceTo(edit.guide.goal) < 0.0002);
});

test('A protected interval preserves translations even when all angles are identical', () => {
  const core = new Core(bytes);
  const review = createReview({ core, bytes, el: () => ({}), notify: () => {} });
  const key = (step, x) => ({ joint: 0, step, degrees: [0, 0, 0], offset: [x, 0, 0] });
  const locked = review.read({
    ...fresh(),
    keys: [key(0, 0), key(60, 0.01)],
    review: { lock: { start: 10, end: 20 } },
  });
  assert.throws(() => review.load({ ...locked, keys: [key(0, 0), key(60, 0.02)] }, locked), /protected/);
  assert.throws(
    () =>
      review.load({ ...locked, keys: [...locked.keys, key(70, 0), { ...key(80, 0), joint: 15 }] }, locked),
    /protected/,
  );
  assert.deepEqual(core.offset(0, 0.5), [0.01, 0, 0]);
});
