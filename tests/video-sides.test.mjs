import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { repairBodyCrossings } from '../apps/studio/video-sides.js';
import { elbowChains, refineElbows } from '../apps/studio/video-elbows.js';

function pose(angle = 0, scale = 1, arms = angle, face = angle) {
  const world = [];
  function put(id, x, y, z, t) {
    world[id] = {
      x: x * Math.cos(t) + z * Math.sin(t),
      y,
      z: z * Math.cos(t) - x * Math.sin(t),
      visibility: 0.98,
    };
  }
  put(0, 0, -0.66, -0.12, face);
  for (const j of [0, 1]) {
    const s = j ? -1 : 1;
    put(7 + j, 0.07 * s, -0.65, 0, angle);
    put(11 + j, 0.18 * s * scale, -0.45, 0, angle);
    put(13 + j, 0.32 * s, -0.21, 0, arms);
    put(15 + j, 0.48 * s, -0.07, 0, arms);
    put(23 + j, 0.11 * s * scale, 0, 0, angle);
    put(25 + j, 0.12 * s, 0.36, 0, angle);
    put(27 + j, 0.15 * s, 0.78, 0, angle);
  }
  const image = world.map((p) => ({ ...p, x: 0.5 + 0.4 * p.x, y: 0.5 + 0.4 * p.y }));
  return { world: packLandmarks(world), image: packLandmarks(image) };
}
const repair = (frames, tracking = false, edges = [0, frames.length]) =>
  repairBodyCrossings(frames, edges, 30, 1, tracking);
function noisy(scale = 1) {
  return Array.from({ length: 24 }, (_, i) => (i === 10 ? pose(Math.PI, scale) : pose(0, scale)));
}

test('a brief full-body exchange preserves depth and the source landmark bank', () => {
  const f = noisy();
  f[10].weapon = [60, 0.9];
  const copy = structuredClone(f);
  const out = repair(f);
  assert.deepEqual(f, copy);
  assert.equal(out[9], f[9]);
  assert.equal(out[10].weapon, undefined);
  for (const id of [11, 13, 15, 23, 25, 27]) {
    assert.equal(landmark(out[10].image, id).x, landmark(f[9].image, id).x);
    assert.equal(landmark(out[10].world, id).z, landmark(f[10].world, id).z);
  }
  assert.equal(landmark(out[10].world, 0).z, landmark(f[9].world, 0).z);
  f[9] = pose(Math.PI);
  f[11] = pose(Math.PI);
  f[10] = pose(Math.PI, 1, 0, 0);
  const mixed = repair(f);
  assert.equal(landmark(mixed[10].image, 11).x, landmark(f[8].image, 11).x);
  assert.equal(landmark(mixed[10].image, 15).x, landmark(f[10].image, 15).x);
  assert.equal(landmark(mixed[10].world, 0).z, landmark(f[10].world, 0).z);
});
test('relabeling respects cuts, manual marks and weak evidence', () => {
  const f = noisy();
  assert.equal(repair(f, false, [0, 10, f.length]), f);
  f[10].weaponAngle = 77;
  assert.equal(repair(f, true), f);
  assert.notEqual(repair(f), f);
  f[10].poseEdited = true;
  assert.equal(repair(f), f);
  const weak = noisy(0.8);
  assert.equal(repair(weak), weak);
  for (const speed of [5, 10, 16, 20, 24]) {
    const spin = Array.from({ length: 50 }, (_, i) => pose((i * speed) / 30));
    assert.equal(repair(spin), spin);
  }
});

test('refit only swivels a visible elbow, leaving wrists, bone lengths and edited poses intact', () => {
  const frames = Array.from({ length: 8 }, () => pose());
  const positions = new Float32Array(72 * frames.length);
  const read = (i, j, p = positions) => new Vector3().fromArray(p, 72 * i + 3 * j);
  for (const [i, frame] of frames.entries()) {
    for (const side of [0, 1]) {
      for (const [k, v] of [
        [0, [0, 1, 0]],
        [1, [0.15, 0.79, 0.15]],
        [2, [0.3, 0.62, 0]],
      ])
        positions.set(v, i * 72 + 3 * (8 + side * 9 + k));
      const sh = landmark(frame.image, 11 + side);
      const arm = new Vector3(0.15, -0.21, 0.15).applyAxisAngle(new Vector3(0.3, -0.38, 0).normalize(), 0.25);
      const image = frame.image;
      for (const [j, p] of [
        [13, arm],
        [15, new Vector3(0.3, -0.38, 0)],
      ]) {
        const point = landmark(image, j + side);
        setLandmark(image, j + side, { ...point, x: sh.x + 0.55 * p.x, y: sh.y - 0.55 * p.y });
      }
    }
  }
  frames[1].poseEdited = true;
  frames[5] = {};
  const copy = positions.slice();
  refineElbows({
    frames,
    aspect: 1,
    positions,
    stride: 72,
    start: 0,
    end: 8,
    rate: 30,
    chains: [{ side: 0, shoulder: 8, elbow: 9, wrist: 10 }],
  });
  assert.ok(read(3, 9).distanceTo(read(3, 9, copy)) > 0.005);
  for (let i = 0; i < frames.length; i++)
    for (let j = 0; j < 24; j++) {
      if (j !== 9 || i === 1 || i === 5) assert.deepEqual(read(i, j), read(i, j, copy));
      if (j === 9)
        for (const k of [8, 10])
          assert.ok(
            Math.abs(read(i, j).distanceTo(read(i, k)) - read(i, j, copy).distanceTo(read(i, k, copy))) <
              1e-6,
          );
    }
});

test('elbows use mapped roles and leave forearm grips and custom branches alone', () => {
  const roles = ['Base', 'Right shoulder', 'Extra', 'Right elbow', 'Right wrist'];
  const rig = { joints: [-1, 0, 0, 1, 3].map((parent) => ({ parent, name: 'Renamed' })), prop: { joint: 4 } };
  assert.deepEqual(elbowChains(rig, roles, 'rig'), [{ side: 1, shoulder: 1, elbow: 3, wrist: 4 }]);
  assert.deepEqual(elbowChains(rig, roles, 'forearm'), []);
  rig.prop.joint = 3;
  assert.deepEqual(elbowChains(rig, roles, 'rig'), []);
  rig.prop.joint = 4;
  rig.joints.push({ parent: 4, foot: true });
  assert.deepEqual(elbowChains(rig, roles, 'rig'), []);
  rig.joints.pop();
  rig.joints.push({ parent: 3 });
  assert.deepEqual(elbowChains(rig, roles, 'rig'), []);
});
