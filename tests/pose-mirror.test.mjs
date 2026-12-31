import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { mirrorPoseKeys } from '../apps/studio/pose-mirror.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const key = (joint, step = 6, degrees = [23, -14, 67]) => ({ joint, step, degrees });
const pose = [
  { ...key(0, 6, [1, 2, 3]), offset: [0.015, -0.03, 0.01] },
  { ...key(0, 46, [0, 0, 0]), offset: [0, -0.02, 0] },
  { ...key(6, 6, [0, 0, 0]), offset: [0.02, 0.04, -0.012] },
  { ...key(6, 36, [0, 0, 0]), offset: [0, 0, 0] },
  key(1, 6, [8, -12, 18]),
  key(9),
  key(9, 24, [-19, 14, 50]),
  key(10, 21, [40, 90, -120]),
  key(18, 10, [-23, 7, -90]),
  key(11, 16, [180, -75, 7]),
];

function checkReflection(source, target, mates) {
  for (const [i, j] of mates.entries()) {
    const a = source.joints[i].p,
      b = target.joints[j].p;
    assert.ok(
      Math.hypot(a.x - b.x, a.y - b.y, a.z + b.z) < 1e-8,
      source.joints[i].name + ' failed reflection',
    );
  }
}

const human = [0, 1, 2, 12, 13, 14, 15, 16, 17, 18, 19, 20, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22, 23];

test('Sparse reflection preserves key times, signed extremes, placement guards and independent storage', () => {
  const joints = new Core(bytes).rigTemplate(0).bones;
  const input = structuredClone(pose);
  const result = mirrorPoseKeys(input, joints);
  assert.deepEqual(input, pose);
  assert.deepEqual(result[0], { ...key(0, 6, [-1, 2, -3]), offset: [0.015, -0.03, -0.01] });
  assert.deepEqual(result[2], { ...key(15, 6, [0, 0, 0]), offset: [0.02, 0.04, 0.012] });
  assert.deepEqual(result[3], { ...key(15, 36, [0, 0, 0]), offset: [0, 0, 0] });
  assert.deepEqual(result.at(-1), key(20, 16, [-180, -75, -7]));
  assert.deepEqual(mirrorPoseKeys(result, joints), pose);
  result[0].offset[0] = 1;
  result[0].degrees[0] = 17;
  assert.deepEqual(input, pose);
  assert.deepEqual(mirrorPoseKeys([key(9)], joints), [key(18, 6, [-23, -14, -67])]);
  assert.deepEqual(mirrorPoseKeys([key(90), key(-1)], joints), []);
});

test('Every stock role maps across paired limbs or remains on the centreline after a rename', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    const joints = core.rigTemplate(species).bones;
    const roles = joints.map((j) => j.name);
    const renamed = joints.map((j, i) => ({ ...j, name: 'Attachment ' + i }));
    const keys = joints.map((_, i) => key(i));
    const result = mirrorPoseKeys(keys, renamed, roles);
    assert.deepEqual(result, mirrorPoseKeys(keys, joints));
    assert.deepEqual(mirrorPoseKeys(result, renamed, roles), keys);
    assert.equal(result.length, joints.length);
    for (const [i, k] of result.entries()) {
      const opposite = roles[i].replace(/^(Left|Right) /, (s) => (s === 'Left ' ? 'Right ' : 'Left '));
      assert.equal(roles[k.joint], opposite);
    }
  }
});

test('The native gait reflects in world space at matching left and right stride phases', () => {
  const a = new Core(bytes),
    b = new Core(bytes);
  const take = a.load({ ...fresh(), plantFeet: true, keys: pose });
  const mirrored = mirrorPoseKeys(take.keys, a.sample(0).joints);
  // Only this comparison shifts phases. The opposite side of the unedited
  // walking source is half a cycle ahead, independent of the mirrored keys.
  b.load({ ...take, keys: mirrored.map((k) => ({ ...k, step: (k.step + steps / 2) % steps })) });
  for (let i = 0; i < 2 * steps; i++) {
    const phase = i / (2 * steps);
    checkReflection(a.sample(phase), b.sample((phase + 0.5) % 1), human);
  }
});

function append(bones, name, parent, offset) {
  return bones.push({ name, parent, offset, source: -1, radius: 0.012, mass: 0.1, scale: 1 }) - 1;
}

test('A sampled custom pose mirrors renamed drivers and named child chains after frame 120', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Gloves', false);
  const { bones } = draft.design;
  bones[9].name = 'Hinge';
  bones[11].name = 'Grab A';
  bones[20].name = 'Grab B';
  // A free bone may even use the original name of a renamed driver.
  const left = append(bones, 'Left hand', 11, [0.1, 0.03, 0]);
  const right = append(bones, 'Right hand', 20, [0.1, -0.03, 0]);
  const ltip = append(bones, 'Finger.L', left, [0.06, 0.02, 0.01]);
  const rtip = append(bones, 'Finger.R', right, [0.06, -0.02, 0.01]);
  const source = newMotion(core, draft, 4);
  const keys = [...pose, key(left), key(rtip, 10, [-4, 6, 18])].map((k) => ({ ...k, step: k.step + 120 }));
  const mirrored = mirrorPoseKeys(keys, source.rig.joints, source.roles, bones);
  assert.deepEqual(
    mirrored.slice(-2).map((k) => k.joint),
    [right, ltip],
  );
  assert.deepEqual(mirrorPoseKeys(mirrored, source.rig.joints, source.roles, bones), keys);
  const a = compileClipKeys(source, keys),
    b = compileClipKeys(source, mirrored);
  const mates = [...human, right, left, rtip, ltip];
  for (let i = 0; i < source.count; i++) checkReflection(a.pose(i, true), b.pose(i, true), mates);
});

test('Designer copies use unique reflected rest offsets under mirrored parents, independent of numbering', () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Fins', false);
  const { bones } = draft.design;
  const left = append(bones, 'Bone 5', 2, [0.03, 0.12, 0.02]);
  const right = append(bones, 'Mirror 2', 2, [0.03, -0.12, 0.02]);
  const ltip = append(bones, 'Leaf', left, [0.06, 0.04, 0]);
  const rtip = append(bones, 'Mirror 1', right, [0.06, -0.04, 0]);
  const source = newMotion(core, draft);
  const keys = [key(left), key(ltip, 6, [4, -5, 6])];
  const mirror = () => mirrorPoseKeys(keys, source.rig.joints, source.roles, bones);
  assert.deepEqual(
    mirror().map((k) => k.joint),
    [right, rtip],
  );
  assert.deepEqual(mirrorPoseKeys(keys, source.rig.joints, source.roles), []);
  checkReflection(
    compileClipKeys(source, keys).pose(6, true),
    compileClipKeys(source, mirror()).pose(6, true),
    [...human, right, left, rtip, ltip],
  );
  bones[right].offset[0] += 0.01;
  assert.deepEqual(mirror(), []);
});

test('Ambiguous, unpaired and differently attached custom branches stay out of the result', () => {
  const bones = new Core(bytes).rigTemplate(0).bones;
  const start = bones.length;
  const a = [0.01, 0.05, 0.02],
    b = [0.01, -0.05, 0.02];
  append(bones, 'LeftWing', 1, a);
  append(bones, 'RightWing', 2, b);
  append(bones, 'Pendant', 2, a);
  append(bones, 'Other', 2, a);
  append(bones, 'Mirror 1', 2, b);
  append(bones, 'Left ribbon', 2, a);
  append(bones, 'L_fin', 8, a);
  append(bones, 'R_fin', 8, b);
  const roles = bones.map((j) => (j.source < 0 ? 'Custom' : j.name));
  const keys = bones.slice(start).map((_, i) => key(start + i));
  assert.deepEqual(mirrorPoseKeys([...keys, key(12)], bones, roles, bones), [key(3, 6, [-23, -14, -67])]);
});

test('Nested side labels work when the second branch is added after the first branch is complete', () => {
  const bones = new Core(bytes).rigTemplate(0).bones;
  const a = [0.15, 0.02, 0.04],
    b = [0.15, -0.02, 0.04];
  const wing = append(bones, 'LeftWing', 2, a);
  const fin = append(bones, 'L_fin', wing, a);
  const otherWing = append(bones, 'RightWing', 2, b);
  const otherFin = append(bones, 'R_fin', otherWing, b);
  const input = [key(fin), key(otherWing)];
  const result = mirrorPoseKeys(input, bones);
  assert.deepEqual(
    result.map((k) => k.joint),
    [otherFin, wing],
  );
  assert.deepEqual(mirrorPoseKeys(result, bones), input);
});
