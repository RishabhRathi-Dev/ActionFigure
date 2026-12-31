import assert from 'node:assert/strict';
import test from 'node:test';
import { boneKeyState, editBoneKeys } from '../apps/studio/bone-keys.js';
import { createBoneSelection, modifiesSelection } from '../apps/studio/bone-selection.js';
import { plantedJoint } from '../apps/studio/core.js';

// Two arms branch from the chest (1), plus a detached root at 8.
const joints = Object.freeze([-1, 0, 1, 2, 3, 1, 5, 6, -1].map((parent) => Object.freeze({ parent })));
const shift = { shiftKey: true };
const ctrl = { ctrlKey: true };
const cmd = { metaKey: true };

function check(selection, indices) {
  assert.deepEqual(selection.indices, indices);
  assert.equal(selection.size, indices.length);
  assert.equal(selection.active, indices.at(-1) ?? -1);
  for (const i of joints.keys()) assert.equal(selection.has(i), indices.includes(i));
}

test('Plain clicks and resets replace selection, including root zero and clear', () => {
  const selection = createBoneSelection();
  check(selection, []);
  assert.equal(selection.pick(joints, 0), 0);
  check(selection, [0]);
  selection.pick(joints, 5, shift);
  selection.pick(joints, 3);
  check(selection, [3]);
  selection.reset(4);
  selection.indices.push(7);
  check(selection, [4]);
  selection.reset();
  check(selection, []);
});

test('Shift toggles individual bones and restores the last remaining primary', () => {
  const selection = createBoneSelection();
  for (const i of [4, 7, 2]) assert.equal(selection.pick(joints, i, shift), i);
  assert.equal(selection.pick(joints, 7, shift), 2);
  check(selection, [4, 2]);
  assert.equal(selection.pick(joints, 2, shift), 4);
  assert.equal(selection.pick(joints, 4, shift), -1);
  check(selection, []);
});

test('Control and Command select the ordered inclusive path across branches and toward either endpoint', () => {
  for (const event of [ctrl, cmd]) {
    const selection = createBoneSelection();
    selection.pick(joints, 4, event);
    check(selection, [4]);
    assert.equal(selection.pick(joints, 7, event), 7);
    check(selection, [4, 3, 2, 1, 5, 6, 7]);
    selection.pick(joints, 0, event);
    check(selection, [7, 6, 5, 1, 0]);
    selection.pick(joints, 3, event);
    check(selection, [0, 1, 2, 3]);
    selection.pick(joints, 3, event);
    check(selection, [3]);
  }
});

test('Shift plus a path modifier extends selection without duplicates and promotes a selected endpoint', () => {
  const selection = createBoneSelection();
  selection.reset(7);
  selection.pick(joints, 0, shift);
  selection.pick(joints, 4, shift);
  assert.equal(selection.pick(joints, 7, { ...cmd, ...shift }), 7);
  check(selection, [0, 4, 3, 2, 1, 5, 6, 7]);
  selection.pick(joints, 8, { ...ctrl, ...shift });
  check(selection, [0, 4, 3, 2, 1, 5, 6, 7, 8]);
  selection.pick(joints, 4, ctrl);
  check(selection, [4]);
});

test('A smaller rig drops stale indices and disconnected or cyclic branches terminate', () => {
  const selection = createBoneSelection();
  selection.reset(7);
  selection.pick(joints.slice(0, 5), 2, shift);
  check(selection, [2]);
  selection.pick([{ parent: 1 }, { parent: 0 }, { parent: -1 }], 0, cmd);
  check(selection, [0]);
  selection.pick(joints, -1);
  check(selection, []);
});

test('Only the selection modifiers intercept plain clicks', () => {
  for (const event of [shift, ctrl, cmd, { ...shift, ...cmd }]) assert.equal(modifiesSelection(event), true);
  for (const event of [undefined, null, {}, { altKey: true }]) assert.equal(modifiesSelection(event), false);
});

test('Restore filters stale and duplicate indices while preserving group order across rig changes', () => {
  const selection = createBoneSelection();
  const saved = [4, 0, 4, -1, 7, '1', 2.5, 9];
  assert.equal(selection.restore(joints, saved), 7);
  saved.length = 0;
  check(selection, [4, 0, 7]);
  assert.equal(selection.restore(joints.slice(0, 5), selection.indices), 0);
  check(selection, [4, 0]);
  assert.equal(selection.restore(joints, []), -1);
  check(selection, []);
});

test('Promoting a selected member changes the active end of the next path without dropping peers', () => {
  const selection = createBoneSelection();
  assert.equal(selection.promote(0), -1);
  selection.restore(joints, [4, 0, 7, 3]);
  assert.equal(selection.promote(0), 0);
  assert.equal(selection.promote(0), 0);
  assert.equal(selection.promote(5), 0);
  check(selection, [4, 7, 3, 0]);
  selection.pick(joints, 6, ctrl);
  check(selection, [0, 1, 5, 6]);
});

test('Stepping grows toward the root and shrinks the same chain without dropping unrelated picks', () => {
  const selection = createBoneSelection();
  selection.pick(joints, 7);
  selection.pick(joints, 4, shift);
  const path = [7, 4, 3, 2, 1, 0];
  for (let size = 3; size <= path.length; ++size) {
    assert.equal(selection.step(joints, true), true);
    check(selection, path.slice(0, size));
  }
  assert.equal(selection.step(joints, true), false);
  for (let size = path.length - 1; size >= 2; --size) {
    assert.equal(selection.step(joints, false), true);
    check(selection, path.slice(0, size));
  }
  assert.equal(selection.step(joints, false), false);
  check(selection, [7, 4]);
});

test('Growth skips selected ancestors and one shrink restores the previous active tip', () => {
  const selection = createBoneSelection();
  selection.restore(joints, [2, 7, 3, 4]);
  assert.equal(selection.step(joints, true), true);
  check(selection, [2, 7, 3, 4, 1]);
  assert.equal(selection.step(joints, false), true);
  check(selection, [2, 7, 3, 4]);
  assert.equal(selection.step(joints, false), true);
  check(selection, [2, 7, 3]);
});

test('An ineligible link blocks growth even if it was selected separately', () => {
  const selection = createBoneSelection();
  const eligible = (i) => i !== 2;
  selection.reset(4);
  assert.equal(selection.step(joints, true, eligible), true);
  assert.equal(selection.step(joints, true, eligible), false);
  check(selection, [4, 3]);
  selection.restore(joints, [2, 3, 4]);
  assert.equal(selection.step(joints, true, eligible), false);
  check(selection, [2, 3, 4]);
});

test('Stepping stops safely for empty selections, singletons, invalid parents and cycles', () => {
  const selection = createBoneSelection();
  for (const grow of [true, false]) assert.equal(selection.step(joints, grow), false);
  selection.reset(0);
  assert.equal(selection.step(joints, false), false);
  assert.equal(selection.step([{ parent: 9 }], true), false);
  assert.equal(selection.step([], true), false);
  check(selection, [0]);
  const cycle = [{ parent: 1 }, { parent: 0 }];
  assert.equal(selection.step(cycle, true), true);
  assert.equal(selection.step(cycle, true), false);
  check(selection, [0, 1]);
});

// A root, two free bones and a leg ending in a pad (6) and toe (7).
const rig = [-1, 0, 1, 0, 3, 4, 5, 6].map((parent, i) => ({ parent, foot: i === 6 }));
const step = 20;
const pad = { joint: 6, step, degrees: [0, 0, 0], offset: [0, 0, 0] };
const elbow = { joint: 2, step, degrees: [12, -3, 15] };
const earlier = { joint: 1, step: 10, degrees: [19, 20, 21] };
const root = { joint: 0, step, degrees: [167, -175, 7], offset: [0.02, 0.07, -0.1] };

function pose(indices, keys, plantFeet = false) {
  const selection = createBoneSelection();
  selection.restore(rig, indices);
  const constrained = (joint) => plantedJoint({ keys, plantFeet }, rig, joint);
  const angles = (joint) => {
    assert.equal(constrained(joint), false, 'a planted bone must not get a rotation key');
    return keys.find((k) => k.joint === joint && k.step === step)?.degrees ?? [-170, 9, 30];
  };
  return { keys, step, selection, constrained, angles };
}

test('Key state separates adding free members from changing the pose of a planted active bone', () => {
  const edit = pose([1, 4, 5, 6, 7], [earlier, pad, elbow]);
  const { keys, selection, constrained } = edit;
  const state = () => boneKeyState(keys, step, selection, constrained);
  assert.deepEqual(state(), { keyed: true, canAdd: true, locked: true });
  assert.equal(editBoneKeys(edit, { axis: 1, angle: 12 }), undefined);
  assert.deepEqual(editBoneKeys(edit), [...keys, { joint: 1, step, degrees: [-170, 9, 30] }]);
  selection.promote(1);
  assert.deepEqual(state(), { keyed: true, canAdd: true, locked: false });
  selection.reset(1);
  assert.deepEqual(state(), { keyed: false, canAdd: true, locked: false });
  selection.reset();
  assert.deepEqual(state(), { keyed: false, canAdd: false, locked: true });
  assert.equal(editBoneKeys(edit), undefined);
});

test('Plant feet protects the whole leg and adding keys leaves already keyed members alone', () => {
  const edit = pose([4, 5, 6, 7, 2], [earlier, elbow], true);
  assert.deepEqual(boneKeyState(edit.keys, step, edit.selection, edit.constrained), {
    keyed: true,
    canAdd: false,
    locked: false,
  });
  assert.equal(editBoneKeys(edit), undefined);
  assert.deepEqual(editBoneKeys(edit, { axis: 2, angle: 34 }), [
    earlier,
    { ...elbow, degrees: [12, -3, 34] },
  ]);
});

test('Keying the root samples its translation only when that channel exists, including zero guards', () => {
  const guard = { ...root, step: 10, offset: [0, 0, 0] };
  for (const keys of [
    [elbow, pad],
    [guard, elbow, pad],
  ]) {
    const edit = pose([2, 0], keys);
    const expected = { joint: 0, step, degrees: [-170, 9, 30] };
    if (keys.includes(guard)) {
      edit.offset = () => root.offset;
      expected.offset = root.offset;
    }
    assert.deepEqual(editBoneKeys(edit), [...keys, expected]);
  }
});

test('Single-axis group rotation wraps peer angles, preserves root translation and carries unrelated keys', () => {
  const keys = [root, elbow, earlier, pad];
  const before = structuredClone(keys);
  const edit = pose([0, 6, 1], keys);
  edit.offset = () => root.offset;
  // The active joint moves from -170 to -150. The root crosses +180.
  assert.deepEqual(editBoneKeys(edit, { axis: 0, angle: -150 }), [
    elbow,
    earlier,
    pad,
    { ...root, degrees: [-173, -175, 7] },
    { joint: 1, step, degrees: [-150, 9, 30] },
  ]);
  assert.deepEqual(keys, before);
});

test('A promoted active bone sets all three angles and peers follow the same wrapped deltas', () => {
  const keys = [root, earlier, elbow, pad];
  const before = structuredClone(keys);
  const edit = pose([2, 0, 4, 1], keys);
  edit.selection.promote(2);
  edit.offset = () => root.offset;
  // Elbow [12, -3, 15] moves by [20, -12, 25]. The root wraps in both directions.
  const degrees = Object.freeze([32, -15, 40]);
  assert.deepEqual(editBoneKeys(edit, { degrees }), [
    earlier,
    pad,
    { ...root, degrees: [-173, 173, 32] },
    { joint: 1, step, degrees: [-150, -3, 55] },
    { ...elbow, degrees },
  ]);
  assert.deepEqual(keys, before);
});
