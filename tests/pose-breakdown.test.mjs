import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion } from '../apps/studio/custom-motion.js';
import { jumpMoments } from '../apps/studio/jump-phases.js';
import { breakdownStep, poseBreakdown } from '../apps/studio/pose-breakdown.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const yaw = (step, angle, joint = 1) => ({ step, joint, degrees: [0, 0, angle] });
const draft = (keys, step, options) => poseBreakdown({ keys, step, last: steps - 1, ...options });
const turn = (degrees) => new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX'));

test('Breakdown picks an open adjacent interval and keeps a scrubbed playhead', () => {
  const keys = [yaw(45, 90), yaw(12, 30), yaw(12, 20, 2), yaw(2, 0)];
  const pick = (step) => breakdownStep({ keys, step, last: 119 });
  assert.equal(pick(3), 3);
  assert.equal(pick(2), 7);
  assert.equal(pick(12), 29);
  assert.equal(pick(45), 29);
  keys.push(yaw(13, 50));
  assert.equal(pick(12), 7);
  keys.push(yaw(11, 20));
  assert.equal(pick(12), undefined);
  assert.equal(breakdownStep({ keys: [keys[0]], step: 45, last: 119 }), undefined);
});

test('Only a cyclic draft can offer the seam when all adjacent in-sequence frames are occupied', () => {
  const keys = [yaw(2, 0), yaw(3, 40), yaw(4, 60)];
  const times = Float64Array.from({ length: 11 }, (_, i) => i / 10);
  for (const step of [2, 4]) {
    assert.equal(breakdownStep({ keys, step, last: 10 }), 9);
    assert.equal(breakdownStep({ keys, step, last: 10, times }), undefined);
  }
  assert.equal(breakdownStep({ keys: [yaw(0, 10), yaw(1, 20), yaw(10, 30)], step: 0, last: 10 }), undefined);
});

test('Breakdown targets the nearest real exposure to the midpoint on an irregular clip clock', () => {
  const times = Float64Array.of(0, 0.01, 0.04, 0.48, 1);
  for (const step of [0, 4]) {
    const keys = [yaw(0, 10), yaw(4, 45)];
    assert.equal(breakdownStep({ keys, step, times, last: 4 }), 3);
  }
});

test('Breakdown blends only shared, changing channels from the original pair on every slider move', () => {
  const keys = [
    yaw(40, 100),
    yaw(20, -30, 2),
    yaw(40, 10, 2),
    yaw(20, 0),
    yaw(20, 5, 3),
    yaw(40, 5 + 1e-10, 3),
    yaw(20, -1, 4),
    yaw(40, 60, 5),
  ];
  const saved = structuredClone(keys);
  const plan = draft(keys, 25);
  assert.deepEqual([plan.previous, plan.next, plan.fraction, plan.count], [20, 40, 0.25, 2]);
  const preview = plan.blend(0);
  assert.deepEqual(preview.slice(-2), [yaw(25, 0), yaw(25, -30, 2)]);
  preview.at(-1).degrees[2] = 99;
  assert.deepEqual(plan.blend(1).slice(-2), [yaw(25, 100), yaw(25, 10, 2)]);
  assert.deepEqual(plan.blend(0.25), [...keys, yaw(25, 25), yaw(25, -20, 2)]);
  assert.deepEqual(keys, saved);
  const selected = draft(keys, 25, { selected: [4, 2, 2], capacity: keys.length + 1 });
  assert.deepEqual(selected.blend(0.5), [...keys, yaw(25, -10, 2)]);
  assert.match(draft(keys, 25, { selected: [] }).reason, /Select/);
  assert.match(draft(keys, 25, { selected: [3, 4] }).reason, /shared/);
  assert.match(draft(keys, 25, { capacity: keys.length + 1 }).reason, /limit/);
});

test('Adjacent columns never overwrite existing keys, skip a pose, or bypass a lock', () => {
  const keys = [yaw(12, 0), yaw(30, 15, 2), yaw(42, 90)];
  assert.match(draft(keys, 30).reason, /empty/);
  assert.match(draft(keys, 18, { selected: [1] }).reason, /shared/);
  assert.match(draft(keys, 18, { protectedAt: (i) => i === 18 }).reason, /unprotected/);
  assert.match(draft(keys, -1).reason, /inside/);
  assert.match(draft([], 18).reason, /two keyed/);
  assert.match(draft(keys.slice(0, 1), 18).reason, /two keyed/);
  const plan = draft(keys, 0);
  for (const weight of [-0.1, 1.1, NaN, null, '0.5']) assert.throws(() => plan.blend(weight), /between/);
});

test('Draft timing wraps at the gait seam while preserving the authored signed Euler turn', () => {
  const keys = [yaw(8, 170), yaw(108, -170)];
  for (const [step, fraction] of [
    [113, 0.25],
    [3, 0.75],
  ]) {
    const plan = draft(keys, step);
    assert.deepEqual([plan.previous, plan.next, plan.fraction], [108, 8, fraction]);
    const core = new Core(bytes);
    core.load({ ...fresh(), keys: plan.blend(0.25) });
    assert.deepEqual(core.angles(1, step / steps), [0, 0, -85]);
  }
});

test('Recorded corrections use the real clock and the shortest arc across the 180 degree seam', () => {
  const times = new Float64Array([0, 0.2, 0.3, 0.6, 0.8]);
  const keys = [yaw(1, 170), yaw(3, -170)];
  const sample = (step) => poseBreakdown({ keys, step, times, last: 4 });
  assert.match(sample(0).reason, /between/);
  assert.match(sample(4).reason, /between/);
  const plan = sample(2);
  assert.ok(Math.abs(plan.fraction - 0.25) < 1e-10);
  assert.ok(Math.abs(plan.blend(0.25).at(-1).degrees[2] - 175) < 1e-10);
  assert.ok(Math.abs(plan.blend(0.75).at(-1).degrees[2] + 175) < 1e-10);
  assert.deepEqual(plan.blend(1).at(-1), yaw(2, -170));
  keys[0] = yaw(1, 180);
  keys[1] = yaw(3, -180);
  assert.match(sample(2).reason, /shared/);
  times[2] = times[3];
  assert.match(sample(2).reason, /clock/);
});

test('Quaternion breakdown keeps the intended rotation through both ZYX poles', () => {
  for (const pitch of [89.99, 90, 90.01, -89.99, -90, -90.01]) {
    const keys = [0, 2].map((step) => ({ step, joint: 1, degrees: [34, pitch + (step - 1) * 0.1, -72] }));
    const plan = poseBreakdown({ keys, step: 1, last: 2, times: [0, 0.1, 0.2] });
    const middle = plan.blend(0.5).at(-1).degrees;
    assert.ok(middle.every((v) => Math.abs(v) <= 180));
    const expected = turn([34, pitch, -72]);
    const result = turn(middle);
    const sign = expected.dot(result) < 0 ? -1 : 1;
    for (const k of ['x', 'y', 'z', 'w']) assert.ok(Math.abs(result[k] - sign * expected[k]) < 1e-10);
  }
});

test('Placement and mixed rotation/placement endpoints never become free rotation keys', () => {
  const keys = [
    yaw(2, 12, 0),
    { ...yaw(6, 21, 0), offset: [0, 0, 0] },
    { ...yaw(2, 0, 6), offset: [0, 0, 0] },
    { ...yaw(6, 0, 6), offset: [0.1, 0.2, 0] },
  ];
  assert.match(draft(keys, 5).reason, /shared/);
  assert.match(draft(keys, 7).reason, /shared/);
});

test('A breakdown inside a real jump changes the arm swing without splitting the trajectory or moving the feet', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const clip = { source, step: 60, keys: [], evaluator: compileClipKeys(source, []) };
  const {
    take: { keys },
  } = beginClipAutoPose(core, clip, 0, [0])(new Vector3(0.17, 0.24, 0.03));
  const { rig, times, count } = source;
  const moments = jumpMoments(keys, rig.joints, false);
  const [{ takeoff, apex }] = moments;
  const step = Math.floor((takeoff + apex) / 2);
  const plan = poseBreakdown({ keys, step, last: count - 1, times });
  const changed = plan.blend(0.9);
  assert.ok(plan.count >= 2);
  assert.deepEqual(jumpMoments(changed, rig.joints, false), moments);
  const old = compileClipKeys(source, keys),
    next = compileClipKeys(source, changed);
  next.validate();
  const elbow = rig.joints.findIndex((j) => j.name === 'Left elbow');
  assert.notDeepEqual(old.angles(elbow, step), next.angles(elbow, step));
  for (let i = 0; i < count; i++) {
    const a = old.pose(i, true),
      b = next.pose(i, true);
    for (const [j, joint] of rig.joints.entries())
      if (!j || joint.foot) assert.ok(a.joints[j].p.distanceTo(b.joints[j].p) < 1e-9);
  }
});
