import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const yaw = (step, z, joint = 19) => ({ step, joint, degrees: [0, 0, z] });
const move = (step, x) => ({ ...yaw(step, 0, 0), offset: [x, -0.025, 0] });
const warp = (source, step, target) =>
  retimePath(source, pathTiming({ times: source.times, stops: pathAnchors(source), step, target }));
const carry = (source, keys, strength = 1) => compileClipKeys(source, keys, { momentum: true, strength });

test('Retimed passing keys carry constant linear and angular speed on the playback clock', () => {
  const input = newMotion(core, fresh());
  for (const target of [46, 58]) {
    const source = warp(input, 52, target);
    const { times } = source;
    const keys = [0, 30, 60, 90, 120].flatMap((step) => [
      yaw(step, 60 * (times[step] - 1)),
      move(step, 0.04 * (times[step] - 1)),
    ]);
    const authored = compileClipKeys(source, keys);
    const full = carry(source, keys);
    const half = carry(source, keys, 0.5);
    assert.deepEqual(authored.bake().track.positions, compileClipKeys(input, keys).bake().track.positions);
    assert.deepEqual(carry(source, keys, 0).bake().track.positions, authored.bake().track.positions);
    const dt = (i) => times[i] - times[i - 1];
    for (const [read, speed] of [
      [(edit, i) => edit.angles(19, i)[2], 60],
      [(edit, i) => edit.offset(0, i)[0], 0.04],
    ]) {
      // Between two passing keys the Hermite curve reproduces linear
      // motion exactly, even while the frame intervals expand and shrink.
      const velocity = (i) => (read(full, i) - read(full, i - 1)) / dt(i);
      for (let i = 31; i <= 90; ++i) {
        assert.ok(Math.abs(velocity(i) - speed) < 1e-10 * speed);
        if (i < 90) {
          const acceleration = (2 * (velocity(i + 1) - velocity(i))) / (dt(i) + dt(i + 1));
          assert.ok(Math.abs(acceleration) < 1e-8 * speed);
        }
        assert.ok(Math.abs(read(half, i) - (read(full, i) + read(authored, i)) / 2) < 1e-10);
      }
    }
  }
});

test('A retimed turn keeps the eased pose at foreign keys and pins without overshoot', () => {
  const source = warp({ ...newMotion(core, fresh()), pinSteps: [74] }, 55, 62);
  const turn = [yaw(15, -40), yaw(40, -5), yaw(50, 10, 20), yaw(60, 2), yaw(85, 65)];
  for (const falloff of [undefined, 'smooth', 'broad', 'focused']) {
    const keys = turn.map((k) => ({ ...k, falloff }));
    const baseline = compileClipKeys(source, keys);
    const curve = carry(source, keys);
    for (const step of [15, 40, 50, 60, 74, 85]) assert.deepEqual(curve.pose(step), baseline.pose(step));
    for (let i = 16; i <= 85; ++i) assert.ok(curve.angles(19, i)[2] >= curve.angles(19, i - 1)[2]);
    assert.notDeepEqual(curve.angles(19, 57), baseline.angles(19, 57));
  }
});

test('Generated hand and hip knots blend from their authored tangents and keep a foreign pose fixed', () => {
  const source = warp(newMotion(core, fresh()), 52, 58);
  const keys = [20, 40, 60, 80, 100].flatMap((step, i) => {
    const angle = [0, 15, 45, 10, 0][i];
    const shape = step === 60 ? { falloff: 'smooth' } : { pathCenter: 60 };
    return [
      { ...yaw(step, angle), ...shape },
      { ...move(step, angle / 1000), ...shape },
    ];
  });
  keys.push(yaw(50, 5, 20));
  const authored = compileClipKeys(source, keys);
  const full = carry(source, keys);
  const half = carry(source, keys, 0.5);
  assert.ok(Math.abs(authored.angles(19, 50)[2] - 32.5) < 1e-10);
  for (const curve of [half, full]) assert.deepEqual(curve.pose(50), authored.pose(50));
  for (const read of [(e, i) => e.angles(19, i)[2], (e, i) => e.offset(0, i)[0]]) {
    for (let i = 21; i < 60; ++i) {
      assert.ok(read(full, i) >= read(full, i - 1));
      assert.ok(Math.abs(read(half, i) - (read(full, i) + read(authored, i)) / 2) < 1e-9);
    }
  }
});

test('Retimed Auto Physics pins both sides of a cut and a sub-millisecond gap while shifting weight', () => {
  const original = newMotion(core, fresh());
  const times = original.times.slice();
  times[34] = times[33] + 0.0005;
  for (let i = 71; i < times.length; ++i) times[i] += 0.2;
  const rig = { ...original.rig, duration: times.at(-1) };
  const source = warp({ ...original, times, rig, variableTime: true }, 52, 56);
  const keys = [10, 45, 90, 110].flatMap((step, i) => [
    yaw(step, [-50, -25, 10, 50][i]),
    move(step, [-0.034, -0.012, 0.02, 0.035][i]),
  ]);
  const plain = compileClipKeys(source, keys).bake().track.positions;
  const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
  const { positions, stats } = solveEditedClip(core, { source, keys, settings });
  const stride = plain.length / source.count;
  assert.ok(stats.weightShift > 0 && stats.plants > 0);
  for (const i of [0, 10, 33, 34, 45, 70, 71, 90, 110, 120]) {
    const row = (p) => p.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(positions), row(plain));
  }
  for (const [j, joint] of rig.joints.entries()) {
    if (!joint.foot) continue;
    for (let k = 3 * j; k < positions.length; k += stride) {
      for (let d = 0; d < 6; ++d) assert.ok(Math.abs(positions[k + d] - plain[k + d]) < 1e-6);
    }
  }
});
