import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { assess, detectJumps, rawPose } from '../apps/studio/recording.js';
import { recordMotion } from '../apps/studio/retarget.js';

const core = new Core(readFileSync('build/studio.wasm'));
const elbow = core.rigTemplate(0).bones.findIndex((bone) => bone.name === 'Left elbow');
const blend = 0.65;
const radians = MathUtils.degToRad;

// The human upper arm points down in the recording stance. Check the
// reconstructed arm in viewer coordinates and the local quaternion. A smooth
// elbow direction alone could still hide a forearm twist at the half-turn.
function sweep(frames, mode, relative) {
  const motion = recordMotion(core, fresh(), frames, {
    mode,
    relative,
    joint: elbow,
    smoothing: 0,
    blend,
    seconds: (frames.length - 1) / 12,
  });
  assert.deepEqual(motion.track.joints, [elbow]);
  return frames.map((_, i) => {
    const q = new Quaternion().fromArray(motion.track.rotations, i * 4);
    assert.ok(Math.abs(q.length() - 1) < 1e-10);
    const { joints } = rawPose(motion, i);
    const arm = joints[elbow];
    const direction = arm.p.clone().sub(joints[arm.parent].p).normalize();
    return { q, direction };
  });
}

function checkSweep(samples, start, step, forward, left) {
  for (const [i, { q, direction }] of samples.entries()) {
    const angle = radians(blend * (start + i * step));
    const expected = new Vector3(forward * Math.sin(angle), -Math.cos(angle), -left * Math.sin(angle));
    assert.ok(direction.distanceTo(expected) < 1e-6, 'Arm direction at sample ' + i);
    if (i) {
      const distance = q.angleTo(samples[i - 1].q);
      assert.ok(Math.abs(distance - radians(blend * Math.abs(step))) < 1e-6, 'Twist at sample ' + i);
    }
  }
}

test('Millimetres of noise near the antipode cannot flip the arm', () => {
  const frames = Array.from({ length: 61 }, (_, i) => {
    const angle = (i * 216) / 60;
    const frame = person(angle, 1, 0);
    frame.world[13].x += 0.003 * Math.sin(radians(angle) / 2);
    return frame;
  });
  const poses = sweep(frames, 'upper', true);
  for (let i = 1; i < poses.length; ++i) assert.ok(poses[i].q.angleTo(poses[i - 1].q) < radians(12));
});

for (const mode of ['side', 'front']) {
  test(mode + ' marker keeps its signed sweep through a half-turn at partial influence', () => {
    const step = mode === 'side' ? 10 : -10;
    const frames = Array.from({ length: 23 }, (_, i) => {
      const angle = radians(step * i);
      return {
        pair: [
          { x: 200, y: 160 },
          { x: 200 + 90 * Math.sin(angle), y: 160 + 90 * Math.cos(angle) },
        ],
      };
    });
    checkSweep(sweep(frames, mode, true), 0, step, Number(mode === 'side'), Number(mode === 'front'));
  });
}

// Fixed shoulder line calibrates model forward to camera -Z and model
// left to camera +X. The arm sweeps in an oblique vertical plane.
function person(degrees, forward = 0.8, left = 0.6) {
  const angle = radians(degrees);
  const world = [];
  world[11] = { x: 0.2, y: -0.5, z: 0 };
  world[12] = { x: -0.2, y: -0.5, z: 0 };
  world[13] = {
    x: 0.2 + 0.3 * left * Math.sin(angle),
    y: -0.5 + 0.3 * Math.cos(angle),
    z: -0.3 * forward * Math.sin(angle),
  };
  return { world };
}

for (const relative of [false, true]) {
  test(
    (relative ? 'Relative' : 'Absolute') + ' 3D arm swing retains direction at and beyond 180 degrees',
    () => {
      const frames = Array.from({ length: 23 }, (_, i) => person(20 + 10 * i));
      checkSweep(sweep(frames, 'upper', relative), relative ? 0 : 20, 10, 0.8, 0.6);
    },
  );
}

test('Seven missing elbow samples across a half-turn recover without a snap to rest', () => {
  const frames = Array.from({ length: 41 }, (_, i) => person(120 + 3 * i));
  for (let i = 17; i <= 23; ++i) frames[i].world[13].visibility = 0;
  const samples = sweep(frames, 'upper', false);
  for (let i = 1; i < samples.length; ++i) {
    assert.ok(samples[i].q.angleTo(samples[i - 1].q) < radians(6), 'Discontinuous arm at sample ' + i);
  }
  checkSweep(samples.slice(24), 192, 3, 0.8, 0.6);
});

test('Partial influence keeps a constant arm angle on a cone and returns to the starting pose', () => {
  // Composing scaled incremental rotations around different axes can leave
  // drift even when the final measurement exactly matches the first.
  const raise = Array.from({ length: 10 }, (_, i) => person(6 * i, 1, 0));
  const circle = Array.from({ length: 37 }, (_, i) => {
    const angle = radians(10 * i);
    return person(60, Math.cos(angle), Math.sin(angle));
  });
  const frames = [...raise, ...circle, ...raise.toReversed()];
  const samples = sweep(frames, 'upper', true);
  const start = samples[0].direction;
  for (const sample of samples.slice(raise.length, raise.length + circle.length)) {
    assert.ok(Math.abs(start.angleTo(sample.direction) - radians(60 * blend)) < 1e-6);
  }
  assert.ok(samples.at(-1).direction.distanceTo(start) < 1e-6);
});

test('Recording display roles follow the custom rig bindings when two labels are swapped', () => {
  const design = core.rigTemplate(0);
  const face = design.bones.findIndex((bone) => bone.name === 'Face');
  design.bones[elbow].name = 'Face';
  design.bones[face].name = 'Left elbow';
  const frames = Array.from({ length: 3 }, (_, i) => ({
    pair: [
      { x: 15, y: 10 },
      { x: 15 + 4 * i, y: 50 },
    ],
  }));
  const { take, track } = recordMotion(core, { ...fresh(), design }, frames, {
    mode: 'side',
    joint: elbow,
    seconds: 0.5,
  });
  const { rig, roles } = core.solveRecording(take, track);
  assert.equal(rig.joints[elbow].name, 'Face');
  assert.equal(rig.joints[face].name, 'Left elbow');
  assert.equal(roles[elbow], 'Left elbow');
  assert.equal(roles[face], 'Face');
});

test('A stationary foot higher in the image rules out a jump during a high step', () => {
  const frames = Array.from({ length: 25 }, (_, i) => {
    const rise = i >= 10 && i <= 14 ? 0.08 : 0;
    const image = [];
    image[11] = image[12] = { y: 0.25 - rise };
    image[23] = image[24] = { y: 0.55 - rise };
    image[27] = { y: rise ? 0.6 : 0.95 };
    image[28] = { y: 0.87 };
    return { image };
  });
  assert.deepEqual(detectJumps(frames, 2, 1.5), []);
  for (const frame of frames.slice(10, 15)) frame.image[28].y -= 0.12;
  assert.deepEqual(
    detectJumps(frames, 2, 1.5).map(({ apex }) => apex),
    [1],
  );
});

test('Floor force from a prop or torso cannot stand in for foot support', () => {
  const count = 31,
    width = 8;
  const samples = new Float64Array(width * count);
  const recording = { samples, width, count, rig: { duration: 0.5 }, peaks: [0, 0] };
  const jumps = [{ apex: 0.25, lift: 1 }];
  for (let i = 0; i < count; ++i) {
    if (i > 5 && i < 25) continue;
    samples[i * width + 3] = 700;
    samples[i * width + 4] = 2;
  }
  assert.equal(assess(recording, jumps).landed, 1);
  for (const [start, end] of [
    [0, 6],
    [25, count],
    [0, count],
  ]) {
    const edited = samples.slice();
    for (let i = start; i < end; ++i) edited[i * width + 4] = 0;
    const result = assess({ ...recording, samples: edited }, jumps);
    assert.equal(result.landed, 0);
    assert.equal(result.warning, true);
  }
});
