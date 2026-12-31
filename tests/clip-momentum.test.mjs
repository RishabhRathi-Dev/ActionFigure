import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const smooth = (source, keys) => compileClipKeys(source, keys, { momentum: true });
const yaw = (step, z, joint = 19) => ({ joint, step, degrees: [0, 0, z] });
const offset = (step, x, y = -0.01, z = 0, joint = 0) => ({ ...yaw(step, 0, joint), offset: [x, y, z] });

function sparse() {
  const s = newMotion(new Core(bytes), fresh());
  const times = Float64Array.of(
    0,
    0.1,
    0.25,
    0.39,
    0.3999,
    0.4,
    0.4001,
    0.42,
    0.6,
    0.8,
    1.2,
    1.35,
    1.6,
    1.8,
    2,
  );
  const count = times.length;
  return {
    ...s,
    count,
    times,
    variableTime: true,
    track: { positions: s.track.positions.slice(0, count * 3 * s.rig.joints.length) },
  };
}

test('Momentum strength scales angular and positional corrections without shifting the authored curve', () => {
  const source = sparse();
  const keys = [yaw(1, 0), yaw(5, 30), yaw(10, 70), offset(1, 0), offset(5, 0.03), offset(10, 0.07)];
  const legacy = compileClipKeys(source, keys);
  const full = smooth(source, keys);
  const scaled = (strength) => compileClipKeys(source, keys, { momentum: true, strength });
  assert.deepEqual(scaled(0).bake().track.positions, legacy.bake().track.positions);
  assert.deepEqual(scaled(1).bake().track.positions, full.bake().track.positions);
  for (const strength of [0.1, 0.4, 0.85]) {
    const edit = scaled(strength);
    for (const i of [1, 5, 10]) assert.deepEqual(edit.pose(i, true), legacy.pose(i, true));
    for (const i of [2, 8]) {
      for (const read of [(e) => e.angles(19, i)[2], (e) => e.offset(0, i)[0]]) {
        const change = read(full) - read(legacy);
        assert.ok(Math.abs(change) > 1e-4);
        assert.ok(Math.abs(read(edit) - read(legacy) - strength * change) < 1e-10);
      }
    }
  }
  for (const strength of [-0.01, 1.01, NaN]) assert.throws(() => scaled(strength), /strength/);
});

test('Passing velocities use the actual sample clock through a wrapped turn and a pelvis translation', () => {
  const source = sparse();
  const keys = [yaw(1, 155), yaw(5, -175), yaw(10, -135), offset(1, 0), offset(5, 0.03), offset(10, 0.07)];
  const original = compileClipKeys(source, keys);
  const edit = smooth(source, keys);
  // Three keys 0.3 and 0.8 seconds apart. The angular secants are
  // 100 and 50 degrees/sec, the positional ones 0.1 and 0.05 metres/sec.
  const w = (0.3 + 2 * 0.8) / (3 * 1.1);
  const rate = 1 / (w / 100 + (1 - w) / 50);
  for (const sign of [-1, 1]) {
    const sample = 5 + sign;
    const dt = source.times[sample] - source.times[5];
    assert.ok(Math.abs((original.angles(19, sample)[2] + 175) / dt) < 0.2);
    assert.ok(Math.abs((edit.angles(19, sample)[2] + 175) / dt - rate) < 0.06);
    assert.ok(Math.abs((edit.offset(0, sample)[0] - 0.03) / dt - rate / 1000) < 0.00006);
  }
  let angle = 155,
    x = 0;
  for (let i = 1; i <= 10; ++i) {
    const [rx, ry, z] = edit.angles(19, i);
    const next = z < 0 ? z + 360 : z;
    assert.ok(next >= angle && next <= 225 && !rx && !ry);
    angle = next;
    assert.ok(edit.offset(0, i)[0] >= x && edit.offset(0, i)[0] <= 0.07);
    x = edit.offset(0, i)[0];
  }
});

test('A multi-axis gesture has continuous local angular velocity and a stationary sibling branch', () => {
  const source = sparse();
  const keys = [
    [0, 0, 0],
    [5, -12, 30],
    [16, -21, 70],
  ].map((degrees, i) => ({ joint: 19, step: [1, 5, 10][i], degrees }));
  const edit = smooth(source, keys);
  const q = (i) =>
    new Quaternion().setFromEuler(new Euler(...edit.angles(19, i).map(MathUtils.degToRad), 'ZYX'));
  const speed = (i) => {
    const delta = q(i)
      .conjugate()
      .multiply(q(i + 1));
    return new Vector3(delta.x, delta.y, delta.z).multiplyScalar(
      (2 * Math.sign(delta.w)) / (source.times[i + 1] - source.times[i]),
    );
  };
  assert.ok(speed(4).length() > 1);
  assert.ok(speed(4).distanceTo(speed(5)) < 0.002);
  const raw = compileClipKeys(source, []);
  for (let i = 0; i < source.count; ++i) assert.deepEqual(edit.pose(i).joints[11], raw.pose(i).joints[11]);
});

test('Holds, reversals, half turns, FK boundaries and isolated corrections keep the original interpolation', () => {
  const source = { ...newMotion(new Core(bytes), fresh()), loop: true };
  for (const keys of [
    [yaw(15, 20), yaw(45, 40), yaw(75, 40), yaw(105, 75)],
    [yaw(0, 10), yaw(60, 45), yaw(120, 5)],
    [yaw(15, 0), yaw(60, 180), yaw(105, -120)],
    [yaw(0, -45), yaw(55, 90)],
    [offset(15, -0.01), offset(45, 0.02), offset(75, 0.02), offset(105, -0.03)],
    [
      yaw(20, -5, 0),
      { ...offset(60, 0.01), degrees: [0, 0, 2] },
      { ...offset(100, 0.03), degrees: [0, 0, 8] },
    ],
  ]) {
    const baseline = compileClipKeys(source, keys).bake().track.positions;
    assert.deepEqual(smooth(source, keys).bake().track.positions, baseline);
  }
});

test('Uneven passing keys stay monotone and respect capture fades, foreign keys and additional pins', () => {
  const source = { ...newMotion(new Core(bytes), fresh()), loop: true, pinSteps: [93, 28, 93] };
  const keys = [yaw(15, 4), yaw(42, 5), yaw(53, 55), yaw(84, 61), yaw(105, 62), yaw(70, -9, 1)];
  const edit = smooth(source, keys),
    original = compileClipKeys(source, keys);
  let previous = 4;
  for (let i = 0; i < source.count; ++i) {
    if (i <= 28 || i === 70 || i >= 93) assert.deepEqual(edit.pose(i), original.pose(i));
    if (i < 15 || i > 105) continue;
    const z = edit.angles(19, i)[2];
    assert.ok(z >= previous && z <= 62, 'unexpected overshoot at frame ' + i);
    previous = z;
  }
  assert.notDeepEqual(edit.angles(19, 51), original.angles(19, 51));
});

test('All rigs keep complete keyed poses, planted supports and link lengths through momentum placement', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const draft = custom ? newSkeleton(core, species, 'Momentum', false) : fresh(species);
      const source = newMotion(core, { ...draft, acting: true });
      const pad = source.rig.joints.findIndex((j) => j.foot);
      const keys = [
        offset(90, 0.02),
        offset(30, -0.02),
        offset(60, 0, -0.02),
        offset(30, 0, 0, 0, pad),
        offset(60, 0.025, 0.035, -0.01, pad),
        offset(90, 0.06, 0.04, -0.03, pad),
        yaw(48, 2, 1),
        yaw(81, -1, 1),
      ];
      const edit = smooth(source, keys),
        legacy = compileClipKeys(source, keys);
      edit.validate();
      const baked = edit.bake().track.positions,
        baseline = legacy.bake().track.positions;
      const stride = baked.length / source.count;
      for (const step of [0, 30, 48, 60, 81, 90, 120]) {
        assert.deepEqual(edit.pose(step, true), legacy.pose(step, true));
        assert.deepEqual(
          baked.subarray(step * stride, (step + 1) * stride),
          baseline.subarray(step * stride, (step + 1) * stride),
        );
      }
      const raw = compileClipKeys(source, []);
      assert.ok(edit.pose(62, true).joints[pad].p.distanceTo(legacy.pose(62, true).joints[pad].p) > 0.001);
      for (let i = 0; i < source.count; ++i) {
        const frame = edit.pose(i, true),
          original = raw.pose(i);
        assert.ok(Math.abs(frame.prop.axis.length() - 1) < 1e-6);
        for (const [j, { parent, p, foot }] of frame.joints.entries()) {
          if (parent < 0) continue;
          if (foot && j !== pad) assert.ok(p.distanceTo(original.joints[j].p) < 1e-6);
          const length = (pose) => pose.joints[j].p.distanceTo(pose.joints[parent].p);
          assert.ok(Math.abs(length(frame) - length(original)) < 1e-6);
        }
      }
    }
});
