import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MathUtils, Vector3 } from 'three';
import { autoController } from '../apps/studio/auto-pose.js';
import { markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { editableRecording } from '../apps/studio/clip-source.js';
import { Core, defaults, fresh, PoseFitError } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const jump = JSON.parse(readFileSync(new URL('../fixtures/video/Jump.afmotion.json', import.meta.url)));
const zero = [0, 0, 0];

function gesture(core, source, keys, step, index) {
  return beginClipAutoPose(core, { source, keys, evaluator: compileClipKeys(source, keys), step }, index);
}

function checkPose(base, frame, moved = -1) {
  for (const [i, { p, parent, foot, name }] of frame.joints.entries()) {
    if (parent < 0) continue;
    const length = (pose) => pose.joints[i].p.distanceTo(pose.joints[parent].p);
    assert.ok(Math.abs(length(base) - length(frame)) < 1e-6, name + ' changed length');
    if (foot && i !== moved)
      for (const j of [i - 1, i, i + 1])
        assert.ok(frame.joints[j].p.distanceTo(base.joints[j].p) < 1e-6, name + ' slipped');
    assert.ok(p.y >= Math.min(0, base.joints[i].p.y) - 1e-5, name + ' crossed the ground');
  }
}

test('New motion snapshots a loaded neutral stance and leaves the walking draft alone', () => {
  const core = new Core(bytes);
  const draft = {
    ...fresh(),
    acting: true,
    physics: { ...defaults, load: 2 },
    speed: 1.5,
    travel: true,
    plantFeet: true,
    keys: [{ joint: 19, step: 12, degrees: [5, 0, 0] }],
  };
  const prior = structuredClone(draft);
  for (const seconds of [0, 1.5, 1801, NaN]) assert.throws(() => newMotion(core, draft, seconds), /duration/);
  for (const seconds of [1, 60]) {
    const source = newMotion(core, draft, seconds);
    assert.equal(source.selfAnimated, true);
    assert.equal(source.loop, false);
    assert.equal(source.take.speed, 1);
    assert.equal(source.take.travel, false);
    assert.ok(!source.take.plantFeet);
    assert.deepEqual(source.take.keys, []);
    assert.equal(source.count, 60 * seconds + 1);
    assert.equal(source.times.at(-1), seconds);
    const { joints, prop } = core.stance(2);
    const row = Float32Array.from([...joints.flatMap(({ p }) => p.toArray()), ...prop.axis.toArray()]);
    const { positions } = source.track;
    assert.equal(positions.length, source.count * row.length);
    for (let i = 0; i < source.count; ++i) {
      assert.ok(Math.abs(source.times[i] - i / 60) < 1e-12);
      assert.deepEqual(positions.subarray(i * row.length, (i + 1) * row.length), row);
    }
  }
  assert.deepEqual(draft, prior);
});

test('A renamed custom hand can be refined, saved and interpolated between distant authored poses', async () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Gloved puppet', false);
  draft.design.size = 1.3;
  const hand = draft.design.bones.findIndex((b) => b.name === 'Right hand');
  draft.design.bones[hand].name = 'Glove';
  const source = newMotion(core, { ...draft, acting: true, physics: { ...defaults, load: 2 } });
  const raw = source.track.positions.slice();
  const drag = gesture(core, source, [], 30, hand);
  const delta = new Vector3(0.1, 0.1, 0);
  const first = drag(delta);
  assert.equal(first.guide.supported, true);
  drag(delta.clone().multiplyScalar(0.5));
  assert.deepEqual(drag(delta), first);
  assert.deepEqual(drag(new Vector3()).take.keys, []);
  assert.ok(first.take.keys.every((k) => k.step === 30));
  const file = saveVideoMotion({ ...source, editorKeys: first.take.keys }, 'Glove');
  const { sequence } = await openVideoMotion(core, file);
  assert.equal(sequence.selfAnimated, true);
  assert.equal(sequence.roles[hand], 'Right hand');
  const next = gesture(core, sequence, sequence.editorKeys, 90, hand)(new Vector3(0.1, 0.12, 0.01));
  const refine = gesture(core, sequence, next.take.keys, 90, hand)(new Vector3(0.02, 0.03, 0.01));
  assert.equal(refine.take.keys.length, next.take.keys.length);
  const edit = compileClipKeys(sequence, refine.take.keys);
  for (const [step, { guide }] of [
    [30, first],
    [90, refine],
  ]) {
    const frame = edit.pose(step, true);
    assert.ok(frame.joints[hand].p.distanceTo(guide.goal) < 0.0002);
    assert.ok(Math.abs(frame.prop.axis.length() - 1) < 1e-6);
    checkPose(sequence.rig, frame);
  }
  const root = (i) => new Vector3().fromArray(edit.offset(0, i));
  assert.ok(root(60).length() > 0.001);
  assert.ok(root(60).distanceTo(root(30).lerp(root(90), 0.5)) < 1e-9);
  edit.bake();
  assert.deepEqual(source.track.positions, raw);
  assert.deepEqual(sequence.track.positions, raw);
});

test('A free two-link tip poses a minimal custom rig and keeps every foot and paw in place', () => {
  const core = new Core(bytes);
  for (const species of [0, 3]) {
    const draft = newSkeleton(core, species, 'Custom reach', true);
    let tip = 2;
    for (const offset of [
      [0.05, 0, 0.16],
      [0.13, -0.08, 0],
    ]) {
      const bones = draft.design.bones;
      bones.push({
        name: 'Link ' + tip,
        parent: tip,
        source: -1,
        offset,
        radius: 0.02,
        mass: 0.15,
        scale: 1,
      });
      tip = bones.length - 1;
    }
    const source = newMotion(core, draft);
    const { rig, roles } = source;
    assert.equal(autoController(rig.joints, roles, tip - 1), false);
    assert.equal(autoController(rig.joints, roles, tip), true);
    const { take, guide } = gesture(core, source, [], 60, tip)(new Vector3(-0.04, 0.01, 0));
    const edit = compileClipKeys(source, take.keys);
    const frame = edit.pose(60, true);
    assert.ok(frame.joints[tip].p.distanceTo(guide.goal) < 0.0002);
    assert.ok(frame.joints[0].p.distanceTo(rig.joints[0].p) > 0.001);
    for (let i = 0; i < source.count; ++i) checkPose(rig, edit.pose(i, true));
  }
});

test('A level step transfers weight, clears the ground, then respects the floor on a repeated edit', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const drag = gesture(core, source, [], 60, 15);
  assert.throws(() => drag(new Vector3(NaN, 0, 0)), /Invalid drag/);
  const step = drag(new Vector3(0.1, 0, 0));
  const edit = compileClipKeys(source, step.take.keys);
  assert.ok(edit.pose(60, true).joints[0].p.z < -0.05);
  for (const i of [55, 65]) assert.ok(edit.pose(i, true).joints[15].p.y > 0.01);
  for (const i of [50, 70]) {
    assert.deepEqual(edit.offset(15, i), zero);
    assert.equal(markClipContacts(source, i, edit.pose(i, true)).joints[15].planted, true);
  }
  const up = gesture(core, source, step.take.keys, 60, 15)(new Vector3(0, 0.05, 0));
  const down = gesture(core, source, up.take.keys, 60, 15)(new Vector3(0, -0.2, 0));
  assert.equal(down.guide.limited, true);
  const final = compileClipKeys(source, down.take.keys);
  assert.ok(final.pose(60, true).joints[15].p.distanceTo(step.guide.goal) < 1e-6);
  for (let i = 0; i < source.count; ++i) checkPose(source.rig, final.pose(i, true), 15);
  const rotation = { joint: 14, step: 45, degrees: [1, 0, 0] };
  assert.throws(() => gesture(core, source, [rotation], 60, 15), /rotation keys/);
  const pad = (offset) => ({ joint: 15, step: 60, degrees: zero, offset });
  assert.throws(() => compileClipKeys(source, [pad([0, Infinity, 0])]), /position key/);
  assert.throws(() => compileClipKeys(source, [pad([0, -0.05, 0])]).bake(), PoseFitError);
  assert.throws(() => compileClipKeys(source, [pad([2, 0, 0])]).bake(), PoseFitError);
});

test('Authored toe pivots survive both hand placement and foot translation', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const keys = [{ joint: 16, step: 60, degrees: [0, -25, 0] }];
  const before = compileClipKeys(source, keys);
  const toe = (edit, i) => {
    const { joints } = edit.pose(i, true);
    return joints[16].p.clone().sub(joints[15].p);
  };
  assert.ok(toe(before, 60).y > 0.07);
  for (const joint of [15, 20]) {
    const { take } = gesture(core, source, keys, 60, joint)(new Vector3(0.04, 0.06, 0.02));
    const after = compileClipKeys(source, take.keys);
    for (let i = 45; i <= 75; ++i) assert.ok(toe(before, i).distanceTo(toe(after, i)) < 1e-8);
  }
});

test('Rotation-only pelvis keys ease the feet into placement from either side without changing the keyed stance', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const { positions } = source.track;
  const stride = 3 * source.rig.joints.length;
  // A travelling root makes it possible to distinguish a local turn from
  // incorrectly rotating the capture about the world origin.
  for (let i = 0; i < source.count; i++) {
    for (let j = i * stride; j < (i + 1) * stride; j += 3) positions[j] += 4 + i * 0.01;
  }
  const step = 60;
  const raw = compileClipKeys(source, []);
  const up = new Vector3(0, 1, 0);
  for (const guard of [50, 70]) {
    const keys = [{ joint: 0, step: guard, degrees: [0, 0, 10] }];
    const original = compileClipKeys(source, keys);
    const { take } = gesture(core, source, keys, step, 20)(new Vector3(0.05, 0.1, 0.01));
    const edit = compileClipKeys(source, take.keys);
    edit.validate();
    const fk = compileClipKeys(
      source,
      take.keys.map(({ offset, ...key }) => key),
    );
    const guarded = edit.pose(guard, true);
    assert.deepEqual(guarded, fk.pose(guard));
    const before = original.pose(guard);
    for (const i of [0, 3, 4, 5, 6, 7, 12, 13, 14, 15, 16])
      assert.deepEqual(guarded.joints[i], before.joints[i]);
    const sign = Math.sign(guard - step);
    for (let n = 0; n <= 10; ++n) {
      const i = step + n * sign;
      const expected = raw.pose(i);
      const root = expected.joints[0].p.clone();
      const angle = MathUtils.degToRad(10) * MathUtils.smoothstep(n, 0, 10);
      for (const { p } of expected.joints) p.sub(root).applyAxisAngle(up, angle).add(root);
      checkPose(expected, edit.pose(i, true));
    }
  }
});

test('Foot drags start at the turned sole and keep its stored displacement relative to the capture', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const keys = [{ joint: 0, step: 55, degrees: [0, 0, 10] }];
  const before = compileClipKeys(source, keys);
  const capture = compileClipKeys(source, []).pose(60).joints[15].p;
  const delta = new Vector3(0.03, 0.06, 0.01);
  const target = before.pose(60).joints[15].p.add(delta);
  const { take, guide } = gesture(core, source, keys, 60, 15)(delta);
  const edit = compileClipKeys(source, take.keys);
  edit.validate();
  assert.equal(guide.limited, false);
  assert.ok(edit.pose(60, true).joints[15].p.distanceTo(target) < 1e-6);
  assert.ok(new Vector3().fromArray(edit.offset(15, 60)).add(capture).distanceTo(target) < 1e-6);
  // The foot arc starts before the pelvis takes over. The opposite toe
  // should still follow the existing turn throughout that overlap.
  for (let i = 50; i <= 55; i++) assert.deepEqual(edit.pose(i, true).joints[7].p, before.pose(i).joints[7].p);
  const again = gesture(core, source, take.keys, 60, 15)(delta);
  const refined = compileClipKeys(source, again.take.keys);
  assert.ok(refined.pose(60, true).joints[15].p.distanceTo(target.add(delta)) < 1e-6);
});

test('Sparse validation catches an invalid intermediate sample inside the final placement fade', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  const { count, times, track } = source;
  const stride = 3 * source.rig.joints.length;
  // Both edited samples are feasible. Within the last edit's implicit
  // return, the measured foot touches down for one frame.
  for (let i = 0; i < count; ++i) {
    times[i] = 2 * (i / (count - 1)) ** 2;
    if (i !== 110) for (let j = i * stride + 1; j < (i + 1) * stride; j += 3) track.positions[j] += 0.08;
  }
  const edit = compileClipKeys(source, [
    { joint: 15, step: 107, degrees: zero, offset: [0, -0.02, 0] },
    { joint: 0, step: 15, degrees: zero, offset: [0, -0.01, 0] },
  ]);
  for (let i = 0; i < count; ++i) if (i !== 110) edit.pose(i, true);
  assert.throws(() => edit.pose(110, true), PoseFitError);
  assert.throws(() => edit.validate(), PoseFitError);
  assert.throws(() => edit.bake(), PoseFitError);
});

test('Distant hand corrections preserve both sides of an existing recorded fade', () => {
  const core = new Core(bytes);
  const source = editableRecording(core.solveRecording(jump.take, jump.track));
  for (const [step, prior] of [
    [40, 180],
    [180, 40],
  ]) {
    const keys = [
      { joint: 0, step: prior, degrees: [1, 0, 0], offset: [0.02, -0.016, 0] },
      { joint: 19, step: prior, degrees: [0, 12, 0] },
    ];
    const before = compileClipKeys(source, keys).bake().track.positions;
    const { take } = gesture(core, source, keys, step, 20)(new Vector3(0.1, 0.1, 0.02));
    const after = compileClipKeys(source, take.keys).bake().track.positions;
    const stride = before.length / source.count;
    const guard = Math.round(0.32 * 60);
    const left = (step - guard + 1) * stride,
      right = (step + guard) * stride;
    assert.deepEqual(after.subarray(0, left), before.subarray(0, left));
    assert.deepEqual(after.subarray(right), before.subarray(right));
    assert.notDeepEqual(
      after.subarray(step * stride, (step + 1) * stride),
      before.subarray(step * stride, (step + 1) * stride),
    );
  }
});

test('A custom rig on a recorded jump distinguishes flight from support and respects the loop cut', () => {
  const core = new Core(bytes);
  const { design } = newSkeleton(core, 0, 'Jumper', false);
  design.size = 1.2;
  design.bones[20].name = 'Glove';
  const source = editableRecording(core.solveRecording({ ...jump.take, design, acting: true }, jump.track));
  assert.equal(source.rig.joints[20].name, 'Glove');
  assert.equal(source.roles[20], 'Right hand');
  source.loop = true;
  const raw = compileClipKeys(source, []);
  const last = source.count - 1;
  const apex = source.times.indexOf(jump.track.jumps[0].apex);
  assert.ok(apex > 0);
  for (const step of [0, apex, last]) {
    const { take, guide } = gesture(core, source, [], step, 20)(new Vector3(0.06, 0.1, 0.04));
    assert.equal(guide.supported, step !== apex);
    const edit = compileClipKeys(source, take.keys);
    assert.ok(edit.pose(step, true).joints[20].p.distanceTo(guide.goal) < 0.0002);
    assert.ok(take.keys.every((k) => Math.abs(source.times[k.step] - source.times[step]) <= 0.32));
    for (let i = 0; i < source.count; ++i) {
      const frame = edit.pose(i, true);
      const base = raw.pose(i);
      checkPose(base, frame);
      if (Math.abs(source.times[i] - source.times[step]) > 0.32) assert.deepEqual(frame, base);
    }
  }
});

test('Sparse solver timestamps set the step arc and preserve closer authored returns', async () => {
  const core = new Core(bytes);
  const solved = core.solveRecording(jump.take, jump.track);
  const { width } = solved;
  // Decimate unevenly, retaining the original times and solved world points.
  const rows = [0, 10, 20, 21, 22, 23, 24, 25, 29, 30, 31, 32, 33, 35, 37, 40, 50, 69, 90, 95, 110, 150, 210];
  const times = Float64Array.from(rows, (i) => solved.times[i]);
  const samples = new Float64Array(width * rows.length);
  rows.forEach((row, i) => samples.set(solved.samples.subarray(row * width, (row + 1) * width), i * width));
  const sparse = editableRecording({ ...solved, count: rows.length, times, samples });
  const { sequence } = await openVideoMotion(core, saveVideoMotion(sparse, 'Sparse jump'));
  assert.deepEqual(sequence.times, times);
  const step = rows.indexOf(30);
  const drag = gesture(core, sequence, [], step, 15);
  const { take } = drag(new Vector3(0.08, 0, 0));
  const at = (keys, joint, row) => keys.find((k) => k.joint === joint && rows[k.step] === row);
  for (const row of [10, 50]) assert.deepEqual(at(take.keys, 0, row).offset, zero);
  for (const row of [20, 40]) assert.deepEqual(at(take.keys, 15, row).offset, zero);
  for (const row of [25, 35]) assert.ok(at(take.keys, 15, row).offset[1] > 0.01);
  const existing = [
    { joint: 0, step: rows.indexOf(29), degrees: [0, 1, 0], offset: [0.01, -0.02, 0] },
    { joint: 15, step: rows.indexOf(32), degrees: zero, offset: [0, 0.01, 0.02] },
    { joint: 9, step: rows.indexOf(35), degrees: [0, 13, 0] },
  ];
  const before = compileClipKeys(sequence, existing);
  const next = gesture(core, sequence, existing, step, 15)(new Vector3(0.04, 0.07, 0.01));
  for (const key of existing) assert.deepEqual(at(next.take.keys, key.joint, rows[key.step]), key);
  assert.deepEqual(at(next.take.keys, 15, 20).offset, before.offset(15, rows.indexOf(20)));
  const edit = compileClipKeys(sequence, next.take.keys);
  assert.ok(edit.pose(step, true).joints[15].p.distanceTo(next.guide.goal) < 1e-6);
  assert.deepEqual(edit.bake().times, times);
});
