import assert from 'node:assert/strict';
import test from 'node:test';
import { copyPoseKeys, pastePoseKeys } from '../apps/studio/pose-clipboard.js';

const joints = [
  { name: 'Pelvis', parent: -1 },
  { name: 'Hip', parent: 0 },
  { name: 'Knee', parent: 1 },
  { name: 'Ankle', parent: 2 },
  { name: 'Sole', parent: 3, foot: true },
  { name: 'Toe', parent: 4 },
  { name: 'Custom tip', parent: 0 },
];
const turn = (joint, step) => ({ joint, step, degrees: [0, 10, -15] });
const place = (joint, step) => ({ joint, step, degrees: [0, 0, 0], offset: [0, 0.2, -0.05] });

test('Pasting keeps the curve shape and makes a copied falloff sample independent', () => {
  const keys = [
    { ...place(0, 10), pathCenter: 20 },
    { ...turn(6, 10), pathCenter: 20 },
    { ...place(0, 20), falloff: 'focused' },
  ];
  const pose = copyPoseKeys(keys, 20, [], joints);
  const pasted = pastePoseKeys(pose, keys, 10, joints, 256);
  assert.equal(pasted[0].falloff, 'focused');
  assert.equal(pasted[0].pathCenter, undefined);
  assert.deepEqual(pasted[1], keys[1]);
  const sample = copyPoseKeys(keys, 10, [], joints);
  assert.deepEqual(sample.keys, [place(0, 10), turn(6, 10)]);
});

test('Copy takes only exact keys in selection order and whole pose includes all channels', () => {
  const frame = [place(0, 5), turn(6, 5), place(4, 5)];
  const keys = [turn(6, 4), ...frame, turn(6, 6)];
  assert.deepEqual(copyPoseKeys(keys, 5, [4, 1, 6, 4], joints).keys, [frame[2], frame[1]]);
  assert.deepEqual(copyPoseKeys(keys, 5, [], joints).keys, frame);
  assert.deepEqual(copyPoseKeys(keys, 5, [6], joints, true).keys, frame);
  assert.throws(() => copyPoseKeys(keys, 5, [2], joints), /selected bones/);
  assert.throws(() => copyPoseKeys(keys, 7, [], joints), /No pose keys/);
  assert.throws(() => pastePoseKeys(null, keys, 3, joints, 256), /Copy a pose/);
});

test('Paste replaces matching keys at capacity and repeated pastes are independent snapshots', () => {
  const original = [{ ...turn(0, 3), offset: [0.2, 0.3, -0.4] }, place(4, 3)];
  const clipboard = copyPoseKeys(original, 3, [], joints);
  original[0].degrees[1] = 60;
  original[1].offset[1] = 1;
  const keys = [turn(0, 1000), turn(6, 1000), place(0, 3)];
  const before = structuredClone(keys);
  const pasted = pastePoseKeys(clipboard, keys, 1000, joints, 4);
  assert.deepEqual(pasted, [
    { ...turn(0, 1000), offset: [0.2, 0.3, -0.4] },
    turn(6, 1000),
    place(0, 3),
    place(4, 1000),
  ]);
  assert.throws(() => pastePoseKeys(clipboard, keys, 1000, joints, 3), /limit of 3 keys/);
  pasted[0].degrees[1] = 90;
  pasted[1].degrees[1] = -90;
  pasted[2].offset[0] = -1;
  pasted[3].offset[1] = 0;
  assert.deepEqual(keys, before);
  const next = pastePoseKeys(clipboard, [], 108000, joints, 2);
  assert.deepEqual(next, [{ ...turn(0, 108000), offset: [0.2, 0.3, -0.4] }, place(4, 108000)]);
  assert.ok(clipboard.keys.every((key) => key.step === 3));
});

test('Rig compatibility checks the saved names, parents and support layout, independent of pose', () => {
  const source = structuredClone(joints);
  const clipboard = copyPoseKeys([turn(6, 1)], 1, [], source);
  source[6].name = 'New tip';
  const posed = joints.map((joint) => ({ ...joint, planted: true, radius: 0.2 }));
  assert.deepEqual(pastePoseKeys(clipboard, [], 2, posed, 1), [turn(6, 2)]);
  for (const target of [
    source,
    joints.slice(0, -1),
    joints.map((joint, i) => (i === 6 ? { ...joint, parent: 5 } : joint)),
    joints.map((joint) => ({ ...joint, foot: false })),
  ])
    assert.throws(() => pastePoseKeys(clipboard, [], 2, target, 1), /different rig/);
});

test('Only surviving FK keys on a fitted leg block support placement, in either paste direction', () => {
  const sole = copyPoseKeys([place(4, 5)], 5, [], joints);
  for (const joint of [2, 3, 4]) {
    const fk = copyPoseKeys([turn(joint, 6)], 6, [], joints);
    assert.throws(() => pastePoseKeys(sole, fk.keys, 7, joints, 2), /leg rotation keys/);
    assert.throws(() => pastePoseKeys(fk, sole.keys, 7, joints, 2), /leg rotation keys/);
  }
  const keys = [turn(1, 4), turn(4, 8), turn(5, 8)];
  assert.deepEqual(pastePoseKeys(sole, keys, 8, joints, 3), [turn(1, 4), place(4, 8), turn(5, 8)]);
  const rotatePad = copyPoseKeys([turn(4, 3)], 3, [], joints);
  assert.deepEqual(pastePoseKeys(rotatePad, sole.keys, 5, joints, 1), [turn(4, 5)]);
});
