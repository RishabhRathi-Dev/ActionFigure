import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { beginAutoPose } from '../apps/studio/auto-pose.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { createPoseBalance } from '../apps/studio/pose-balance.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const hands = [11, 20];
const phase = 6 / steps;
const shift = (before, after, i) => after.joints[i].p.clone().sub(before.joints[i].p);

function checkGeometry(before, after) {
  for (const [i, { name, parent, p, foot }] of after.joints.entries()) {
    assert.ok(p.y >= Math.min(0, before.joints[i].p.y) - 1e-5, name + ' below ground');
    if (parent < 0) continue;
    const length = (pose) => pose.joints[i].p.distanceTo(pose.joints[parent].p);
    assert.ok(Math.abs(length(before) - length(after)) < 1e-6, name + ' stretched');
    if (foot) {
      for (const site of [parent, i, i + 1])
        assert.ok(shift(before, after, site).length() < 1e-6, name + ' slipped');
    }
  }
  if (before.prop) {
    assert.equal(after.prop.joint, before.prop.joint);
    assert.ok(Math.abs(after.prop.axis.length() - 1) < 1e-6);
  }
}

function checkGoals(before, after, edit, delta, indices = hands) {
  const { guide, take } = edit;
  assert.equal(guide.limited, false);
  assert.ok(guide.goal.distanceTo(before.joints[indices.at(-1)].p.clone().add(delta)) < 1e-9);
  assert.deepEqual(new Set(guide.goals.map((t) => t.i)), new Set(indices));
  for (const { i, goal } of guide.goals)
    assert.ok(goal.distanceTo(before.joints[i].p.clone().add(delta)) < 1e-9);
  assert.equal(new Set(take.keys.map((k) => [k.joint, k.step].join('/'))).size, take.keys.length);
  for (const i of indices) {
    const miss = shift(before, after, i).distanceTo(delta);
    assert.ok(miss < 0.0002, before.joints[i].name + ' missed by ' + miss + ' m');
  }
  assert.ok(shift(before, after, 0).length() > 0.001, 'pelvis did not participate');
}

function clipDrag(core, source, keys, step, indices = hands) {
  const evaluator = compileClipKeys(source, keys);
  return beginClipAutoPose(core, { source, keys, evaluator, step }, indices.at(-1), indices);
}

function checkTranslation(before, after, delta) {
  for (const [i, { name }] of before.joints.entries()) {
    const error = shift(before, after, i).distanceTo(delta);
    assert.ok(error < 1e-8, name + ' deviated by ' + error + ' m');
  }
  if (before.prop) assert.ok(after.prop.axis.distanceTo(before.prop.axis) < 1e-9);
}

function checkGuards(take, channels, times) {
  for (const joint of channels) {
    const keys = take.keys.filter((k) => k.joint === joint);
    assert.deepEqual(
      keys.map((k) => k.step).sort((a, b) => a - b),
      times,
    );
    assert.ok(keys.every((k) => k.offset?.every((x) => Number.isFinite(x) && Math.abs(x) <= 2)));
  }
}

test('Pelvis and all-foot drags lift every loaded rig together, including across the gait seam', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const delta = new Vector3(0.09, 0.35, -0.04);
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true, travel: true });
    const start = core.sample(phase);
    const pads = start.joints.flatMap((j, i) => (j.foot ? [i] : []));
    for (const handles of [[0], pads]) {
      const edit = beginAutoPose(core, scratch, take, 6, handles.at(-1), undefined, handles)(delta);
      assert.equal(edit.guide.flight, true);
      assert.equal(edit.guide.supported, false);
      scratch.load(edit.take);
      checkGoals(start, scratch.sample(phase), edit, delta, handles);
      const width = Math.round((Math.sqrt((2 * delta.y) / defaults.gravity) * steps) / start.duration);
      checkGuards(edit.take, [0, ...pads], [6, 6 + width, steps + 6 - width]);
      // Walk out from the apex in both directions at half-step precision.
      for (const sign of [-1, 1]) {
        let previous = Infinity;
        for (let n = 0; n <= steps; n++) {
          const t = ((6 + (sign * n) / 2 + steps) % steps) / steps;
          const before = core.sample(t),
            after = scratch.sample(t);
          const move = shift(before, after, 0);
          assert.ok(move.y <= previous + 1e-9);
          previous = move.y;
          if (n === width) {
            // Halfway between takeoff and apex, constant acceleration has
            // covered 75% of the height. Horizontal travel still eases.
            assert.ok(Math.abs(move.y - 0.75 * delta.y) < 1e-9);
            assert.ok(Math.abs(move.x - 0.5 * delta.x) < 1e-9);
            assert.ok(Math.abs(move.z - 0.5 * delta.z) < 1e-9);
          }
          const flying = n / 2 < width;
          if (flying) assert.ok(move.y > 0);
          else assert.ok(move.length() < 1e-9);
          for (const i of pads)
            assert.equal(after.joints[i].planted, flying ? false : before.joints[i].planted);
          checkTranslation(before, after, move);
        }
      }
      assert.deepEqual(scratch.sample(0), scratch.sample(1));
    }
  }
});

test('Only adjacent synchronized vertical offset keys on every pad and pelvis follow a parabola', () => {
  const core = new Core(bytes);
  const key = (joint, step, height) => ({
    joint,
    step,
    degrees: [0, 0, joint === 0 && step === 10 ? 2 : 0],
    offset: [0, height, 0],
  });
  const rise = 110 / steps,
    fall = 50 / steps;
  function verify(
    { height = 0.004, difference = 0, extra = [], pads = [6, 15], rotationOnly = false },
    up,
    down,
  ) {
    const keys = [0, ...pads].flatMap((i) => [
      key(i, 90, 0),
      key(i, 10, height + (i === 15 ? difference : 0)),
    ]);
    if (rotationOnly) delete keys[0].offset;
    core.load({ ...fresh(), keys: [...keys, ...extra] });
    for (const [t, fraction] of [
      [rise, up],
      [fall, down],
    ]) {
      assert.ok(Math.abs(core.offset(0, t)[1] - height * fraction) < 1e-10);
      assert.ok(Math.abs(core.angles(0, t)[2] - 1) < 1e-10);
    }
  }
  verify({}, 0.75, 0.75);
  verify({ difference: 0.5e-6 }, 0.75, 0.75);
  verify({ difference: 2e-6 }, 0.5, 0.5);
  verify({ height: 0.001 }, 0.5, 0.5);
  verify({ pads: [6] }, 0.5, 0.5);
  verify({ rotationOnly: true }, 0.5, 0.5);
  verify({ extra: [key(6, 95, 0)] }, 0.5, 0.75);
});

test('Draft jump timing follows height, gravity and the scaled gait clock, with finite offset limits', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  for (const size of [0.6, 1.7]) {
    const draft = newSkeleton(core, 0, 'Jumper', false);
    draft.design.size = size;
    for (const [speed, gravity, height] of [
      [0.5, 9.81, 0.05],
      [1, 9.81, 0.12],
      [1.2, 6, 0.25],
      [2, 9.81, 3.5],
    ]) {
      const take = core.load({ ...draft, speed, physics: { ...defaults, gravity } });
      const start = core.sample(0.5);
      const edit = beginAutoPose(core, scratch, take, 60, 0)(new Vector3(0, height, 0));
      const seconds = Math.max(0.12, Math.sqrt((2 * height) / gravity));
      const width = Math.min(steps / 2 - 1, Math.round((seconds * steps * speed) / start.duration));
      checkGuards(edit.take, [0, 6, 15], [60 - width, 60, 60 + width]);
      assert.equal(edit.guide.limited, height > 2);
      scratch.load(edit.take);
      checkTranslation(start, scratch.sample(0.5), new Vector3(0, Math.min(height, 2), 0));
    }
  }
});

test('Nearby pelvis and foot keys bound one jump, even when the live draft changes during a drag', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const keys = [
    { joint: 0, step: 117, degrees: [0, 0, 2], offset: [0, -0.04, 0] },
    { joint: 15, step: 20, degrees: [0, 0, 0], offset: [0, 0.04, 0] },
    { joint: 20, step: 6, degrees: [3, 1, 2] },
  ];
  const take = core.load({ ...fresh(), acting: true, plantFeet: true, keys });
  const start = core.sample(phase);
  const drag = beginAutoPose(core, scratch, take, 6, 0);
  const delta = new Vector3(0.01, 0.35, 0.02);
  const edit = drag(delta);
  checkGuards(edit.take, [0, 6, 15], [6, 20, 117]);
  for (const key of keys)
    assert.deepEqual(
      edit.take.keys.find((k) => k.step === key.step && k.joint === key.joint),
      key,
    );
  scratch.load(edit.take);
  checkTranslation(start, scratch.sample(phase), delta);
  for (const i of [117, 20])
    checkTranslation(core.sample(i / steps), scratch.sample(i / steps), new Vector3());
  core.load(drag(new Vector3(0, 0.045, 0)).take);
  assert.deepEqual(drag(delta), edit);
  assert.deepEqual(drag(new Vector3()).take, take);
});

test('A rotated ankle follows the pelvis in flight without conflicting foot position keys', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const ankle = { joint: 14, step: 6, degrees: [0, 0, 5] };
  const take = core.load({ ...fresh(), keys: [ankle] });
  const delta = new Vector3(0, 0.24, 0);
  const edit = beginAutoPose(core, scratch, take, 6, 0)(delta);
  assert.equal(
    edit.take.keys.some((k) => k.joint === 15),
    false,
  );
  assert.deepEqual(
    edit.take.keys.find((k) => k.joint === 14),
    ankle,
  );
  scratch.load(edit.take);
  checkTranslation(core.sample(phase), scratch.sample(phase), delta);
});

test('Landing by the feet stops at contact while the pelvis can continue down into a crouch', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load(fresh());
  const grounded = core.sample(phase);
  const jump = beginAutoPose(core, scratch, take, 6, 0)(new Vector3(0, 0.24, 0));
  const raised = core.load(jump.take);
  for (const index of [15, 0]) {
    const drag = beginAutoPose(core, scratch, raised, 6, index, undefined, index ? [6, 15] : [0]);
    const edit = drag(new Vector3(0, -0.3, 0));
    assert.equal(edit.guide.flight, false);
    assert.equal(edit.guide.limited, index === 15);
    scratch.load(edit.take);
    const landed = scratch.sample(phase);
    for (const i of [6, 15]) assert.ok(landed.joints[i].planted);
    checkGeometry(grounded, landed);
    const drop = index === 0 ? 0.06 : 0;
    assert.ok(Math.abs(shift(grounded, landed, 0).y + drop) < 1e-9);
  }
});

test('Both loaded biped hands move together with one balance target and unchanged walking contacts', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  for (const species of [0, 1]) {
    const take = core.load({
      ...fresh(species),
      acting: true,
      travel: true,
      physics: { ...defaults, load: 2 },
    });
    const before = core.sample(phase);
    const balance = createPoseBalance(core, before);
    const delta = new Vector3(0.025, 0.07, 0.015);
    // Select the connecting path as well. Its interior bones are not extra goals.
    const path = [11, 10, 9, 8, 2, 17, 18, 19, 20];
    const drag = beginAutoPose(core, scratch, take, 6, 20, undefined, path);
    const edit = drag(delta);
    assert.equal(edit.guide.supported, true);
    scratch.load(edit.take);
    const after = scratch.sample(phase);
    checkGoals(before, after, edit, delta);
    const target = balance.target(delta);
    assert.ok(balance.measure(after).setY(target.y).distanceTo(target) < 0.001);
    for (let n = 0; n <= 2 * steps; ++n) {
      const t = n / (2 * steps);
      checkGeometry(core.sample(t), scratch.sample(t));
    }
    assert.deepEqual(scratch.sample(0), scratch.sample(1));
    assert.deepEqual(core.sample(phase), before);
    const reverse = beginAutoPose(core, scratch, take, 6, 11, undefined, [20, 11])(delta);
    scratch.load(reverse.take);
    const swapped = scratch.sample(phase);
    checkGoals(before, swapped, reverse, delta, [20, 11]);
    for (const i of [0, ...hands]) assert.ok(shift(after, swapped, i).length() < 0.0002);
  }
});

test('An unreachable group goal shortens the shared displacement and preserves the hand spacing', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load({ ...fresh(), acting: true });
  const before = core.sample(phase);
  const drag = beginAutoPose(core, scratch, take, 6, 11, undefined, [20, 11]);
  const far = new Vector3(3, 0.25, 0);
  const edit = drag(far);
  assert.equal(edit.guide.limited, true);
  assert.ok(edit.guide.goal.distanceTo(before.joints[11].p.clone().add(far)) < 1e-9);
  scratch.load(edit.take);
  const after = scratch.sample(phase);
  const a = shift(before, after, 11),
    b = shift(before, after, 20);
  assert.ok(a.x > 0.01 && a.x < far.x);
  assert.ok(a.distanceTo(b) < 0.001, 'one hand left behind by ' + a.distanceTo(b) + ' m');
  checkGeometry(before, after);
  drag(new Vector3(0, 0.03, 0));
  assert.deepEqual(drag(far), edit);
  assert.deepEqual(drag(new Vector3()).take, take);
});

test('A long downward drag still finds the small shared reach left by an extended arm', () => {
  const core = new Core(bytes),
    scratch = new Core(bytes);
  const take = core.load({ ...fresh(), acting: true, travel: true, physics: { ...defaults, load: 2 } });
  const before = core.sample(0.5);
  const drag = beginAutoPose(core, scratch, take, steps / 2, 20, undefined, hands);
  const edit = drag(new Vector3(0.05, -3, 0.01));
  assert.equal(edit.guide.limited, true);
  scratch.load(edit.take);
  const after = scratch.sample(0.5);
  const left = shift(before, after, 11);
  assert.ok(left.y < -0.02);
  assert.ok(left.distanceTo(shift(before, after, 20)) < 0.001);
  checkGeometry(before, after);
});

test('Repeated poses of asymmetric renamed hands preserve existing hand keys and original clip data', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Gloves', false);
  draft.design.size = 1.25;
  const { bones } = draft.design;
  bones[9].scale = 0.85;
  bones[18].scale = 1.25;
  bones[11].name = 'Glove A';
  bones[20].name = 'Glove B';
  const source = newMotion(core, { ...draft, acting: true });
  const raw = source.track.positions.slice();
  const grip = { joint: 20, step: 60, degrees: [8, 5, -3] };
  let keys = [grip];
  for (const delta of [new Vector3(0.04, 0.08, 0.01), new Vector3(0.02, 0.025, -0.02)]) {
    const prior = structuredClone(keys);
    const before = compileClipKeys(source, keys).pose(60, true);
    const edit = clipDrag(core, source, keys, 60)(delta);
    assert.deepEqual(keys, prior);
    assert.ok(edit.take.keys.every((k) => k.step === 60));
    assert.deepEqual(
      edit.take.keys.find((k) => k.joint === grip.joint),
      grip,
    );
    const next = compileClipKeys(source, edit.take.keys);
    checkGoals(before, next.pose(60, true), edit, delta);
    for (let i = 0; i < source.count; ++i) checkGeometry(source.rig, next.pose(i, true));
    keys = edit.take.keys;
  }
  assert.deepEqual(source.track.positions, raw);
});

function addGripper(draft, parent, side) {
  const { bones } = draft.design;
  for (const offset of [
    [0.05, 0.08 * side, 0.16],
    [0.13, -0.04 * side, 0],
  ]) {
    bones.push({
      name: 'Link ' + bones.length,
      parent,
      source: -1,
      offset,
      radius: 0.02,
      mass: 0.15,
      scale: 1,
    });
    parent = bones.length - 1;
  }
  return parent;
}

test('Two independent custom tips sharing a chest keep the four supporting legs fixed', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 3, 'Grippers', true);
  const tips = [-1, 1].map((side) => addGripper(draft, 2, side));
  const source = newMotion(core, draft);
  const delta = new Vector3(-0.04, 0.01, 0.005);
  const before = compileClipKeys(source, []).pose(60);
  const edit = clipDrag(core, source, [], 60, tips)(delta);
  const next = compileClipKeys(source, edit.take.keys);
  checkGoals(before, next.pose(60, true), edit, delta, tips);
  for (let i = 0; i < source.count; ++i) checkGeometry(source.rig, next.pose(i, true));
});

test('Two custom tips sharing a single hinge cannot overwrite the same rotation key', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Fork', true);
  const first = addGripper(draft, 2, 1);
  const { bones } = draft.design;
  bones.push({ ...bones[first], name: 'Other tip', offset: [0.13, 0.04, 0] });
  const source = newMotion(core, draft);
  assert.throws(() => clipDrag(core, source, [], 60, [first, first + 1]), /hinge/);
});

test('A gripper mounted on the selected hand solves from the moving hand in either selection order', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Gripper glove', false);
  const tip = addGripper(draft, 11, 1);
  const source = newMotion(core, draft);
  const before = compileClipKeys(source, []).pose(60);
  const delta = new Vector3(0.01, 0.03, 0.01);
  for (const group of [
    [tip, 11],
    [11, tip],
  ]) {
    const edit = clipDrag(core, source, [], 60, group)(delta);
    const after = compileClipKeys(source, edit.take.keys).pose(60, true);
    checkGoals(before, after, edit, delta, group);
    checkGeometry(before, after);
  }
});

test('Two-hand corrections on a travelling clip return to the original motion on its actual clock', () => {
  const core = new Core(bytes);
  const take = core.load({ ...fresh(), travel: true, acting: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const source = trialMotion(core, { take, frames }, 60);
  // The first second has 60 samples, the second has two uneven segments.
  source.rig.duration = 2;
  source.times = Float64Array.from({ length: source.count }, (_, i) =>
    i <= 60 ? i / 60 : i <= 90 ? 1 + (i - 60) / 100 : 1.3 + (0.7 * (i - 90)) / 30,
  );
  const before = compileClipKeys(source, []);
  const delta = new Vector3(0.025, 0.07, 0.015);
  const edit = clipDrag(core, source, [], 60)(delta);
  const after = compileClipKeys(source, edit.take.keys);
  checkGoals(before.pose(60), after.pose(60, true), edit, delta);
  for (const joint of [0, 9, 10, 18, 19])
    assert.deepEqual(
      edit.take.keys
        .filter((k) => k.joint === joint)
        .map((k) => k.step)
        .sort((a, b) => a - b),
      [41, 60, 91],
    );
  for (let i = 0; i < source.count; ++i) {
    const start = before.pose(i),
      frame = after.pose(i, true);
    checkGeometry(start, frame);
    if (i <= 41 || i >= 91) assert.deepEqual(frame, start);
  }
});
