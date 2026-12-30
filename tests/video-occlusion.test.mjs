import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import {
  fallbackLimb,
  recoverOcclusion,
  repairCrossings,
  repairArmCrossings,
} from '../apps/studio/video-occlusion.js';

const down = new Vector3(0, -1, 0);
const sweep = (angle) => new Vector3(Math.sin(angle), -Math.cos(angle), 0);

function clip(count, rate = 30) {
  const stride = 75;
  const axisData = new Float32Array(stride * count);
  const frames = Array.from({ length: count }, (_, i) => {
    const markers = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
    for (let j = 0; j < 25; j++) down.toArray(axisData, i * stride + 3 * j);
    return { image: packLandmarks(markers), world: packLandmarks(markers), time: i / rate };
  });
  const valid = new Uint8Array(count).fill(1);
  const length = Array(24).fill(0.3);
  length[19] = 0.27;
  function mark(i, id, changes) {
    const points = frames[i].image;
    setLandmark(points, id, { ...landmark(points, id), ...changes });
  }
  const set = (i, j, p) => p.toArray(axisData, i * stride + 3 * j);
  const get = (i, j) => new Vector3().fromArray(axisData, i * stride + 3 * j);
  const run = (start = 0, end = count) =>
    recoverOcclusion({ frames, axisData, stride, start, end, rate, valid, length });
  return { get, set, frames, mark, valid, length, run };
}

test('A missing limb can be seeded without substituting the rest of the pose', () => {
  const dir = Array.from({ length: 24 }, () => new Vector3());
  assert.ok(fallbackLimb(dir, 9, new Vector3(-2, 0, 1)));
  assert.ok(fallbackLimb(dir, 10, null));
  assert.deepEqual(dir[10], new Vector3(-1, 0, 0));
  assert.ok(fallbackLimb(dir, 4, new Vector3(Infinity, 0, 1)));
  assert.deepEqual(dir[4], down);
  assert.equal(fallbackLimb(dir, 3, null), false);
});

test('A missing elbow and ankle cannot erase a simultaneous fast strike in the other arm', () => {
  const frames = Array.from({ length: 16 }, (_, i) => {
    const world = [];
    const hidden = i >= 5 && i <= 10;
    const add = (id, x, y, missing = false) => {
      world[id] = { x, y, z: 0, visibility: missing ? 0 : 1 };
    };
    for (const side of [0, 1]) {
      const s = side ? -1 : 1;
      add(11 + side, s * 0.206, -0.46);
      add(13 + side, s * 0.4, -0.22, hidden && !side);
      add(15 + side, s * 0.67, -0.22);
      add(23 + side, s * 0.106, 0);
      add(25 + side, s * 0.106, 0.46);
      add(27 + side, s * 0.106, 0.92, hidden && side);
    }
    const angle = (Math.max(0, 1 - Math.abs(i - 8) / 3) * Math.PI) / 2;
    add(16, -0.4 - 0.273 * Math.cos(angle), -0.22 - 0.273 * Math.sin(angle));
    const image = world.map((p) => ({ ...p, x: 0.5 + 0.4 * p.x, y: 0.5 + 0.4 * p.y }));
    return { time: i / 30, world: packLandmarks(world), image: packLandmarks(image) };
  });
  const core = new Core(readFileSync('build/studio.wasm'));
  const seq = videoMotion(core, fresh(), frames, { seconds: 0.5, aspect: 1, smoothing: 0, physics: false });
  const wristRise = (i) =>
    seq.track.positions[i * 72 + 19 * 3 + 1] - seq.track.positions[i * 72 + 18 * 3 + 1];
  assert.equal(seq.quality.missed, 0);
  assert.ok(wristRise(8) > 0.25);
  assert.ok(Math.abs(wristRise(4)) < 0.02);
  assert.ok(Math.abs(wristRise(12)) < 0.02);
});

test('Interpolate obscured strokes on the sphere without filtering the reliable side or editing markers', () => {
  for (const rate of [12, 30]) {
    const s = clip(16, rate);
    const gap = Math.floor(0.25 * rate);
    for (let i = 0; i < 16; i++) {
      const hidden = i > 2 && i <= 2 + gap;
      s.set(i, 19, hidden ? new Vector3(0, 0, -1) : sweep(0.15 * i));
      s.set(i, 10, sweep(i % 2 === 0 ? -1.5 : 1.5));
      if (hidden) s.mark(i, 16, { visibility: 0.05 });
    }
    const observations = structuredClone(s.frames);
    assert.equal(s.run(), gap);
    assert.deepEqual(s.frames, observations);
    for (let i = 0; i < 16; i++) {
      assert.ok(s.get(i, 19).distanceTo(sweep(0.15 * i)) < 1e-6);
      assert.ok(s.get(i, 10).distanceTo(sweep(i % 2 === 0 ? -1.5 : 1.5)) < 1e-6);
      assert.deepEqual(s.get(i, 24), down);
    }
  }
});

test('Visibility selects the depth branch only for uncertain measurements', () => {
  const s = clip(16);
  for (let i = 0; i < 16; i++) {
    const axis = new Vector3(0.6, 0, i === 8 ? -0.8 : 0.8);
    s.set(i, 5, axis);
    s.set(i, 14, axis);
  }
  s.mark(8, 27, { visibility: 0.5 });
  s.run();
  assert.ok(s.get(8, 5).distanceTo(new Vector3(0.6, 0, 0.8)) < 1e-6);
  assert.ok(s.get(8, 14).distanceTo(new Vector3(0.6, 0, -0.8)) < 1e-6);
});

test('A completely hidden elbow follows the visible wrist and preserves the estimated bend angle', () => {
  const s = clip(15);
  for (let i = 0; i < 15; i++) {
    s.set(i, 18, sweep(-0.5));
    s.set(i, 19, sweep(0.5));
  }
  s.mark(6, 14, { visibility: 0 });
  const w = s.frames[6].world;
  setLandmark(w, 16, { ...landmark(w, 16), x: 0.9 });
  const endpoint = () =>
    s.get(6, 18).multiplyScalar(s.length[18]).addScaledVector(s.get(6, 19), s.length[19]);
  const desired = new Vector3(1, 0, 0);
  const before = endpoint().angleTo(desired);
  s.run();
  assert.ok(endpoint().angleTo(desired) < 0.3 * before);
  assert.ok(Math.abs(s.get(6, 18).angleTo(s.get(6, 19)) - 1) < 1e-6);
});

test('An uncertain elbow can move around a visible wrist with two different length links', () => {
  const s = clip(16);
  for (let i = 0; i < 16; i++) {
    s.set(i, 18, sweep(-0.7));
    s.set(i, 19, sweep(0.5));
  }
  s.mark(6, 14, { visibility: 0.25 });
  s.set(6, 18, new Vector3(0, -0.8, 0.6));
  s.set(6, 19, new Vector3(0, -0.8, -0.6));
  const endpoint = () =>
    s.get(6, 18).multiplyScalar(s.length[18]).addScaledVector(s.get(6, 19), s.length[19]);
  const tip = endpoint();
  const old = s.get(6, 18);
  s.run();
  assert.ok(s.get(6, 18).distanceTo(old) > 0.1);
  assert.ok(endpoint().distanceTo(tip) < 1e-6);
  assert.ok(Math.abs(s.get(6, 18).length() - 1) < 1e-6);
  assert.ok(Math.abs(s.get(6, 19).length() - 1) < 1e-6);
});

test('Long crops follow local leg motion without borrowing from a cut or pinning the foot', () => {
  const s = clip(64);
  for (let i = 0; i < 64; i++) {
    s.set(i, 5, sweep(i < 32 ? -0.5 - 0.02 * i : 0.5 + 0.02 * (i - 32)));
    if (i > 1 && i < 62) s.mark(i, 27, { y: 1.2 });
  }
  s.frames[32].cut = true;
  const first = s.get(1, 5),
    last = s.get(63, 5);
  assert.equal(s.run(2, 62), 60);
  assert.deepEqual(s.get(1, 5), first);
  assert.deepEqual(s.get(63, 5), last);
  assert.ok(s.get(31, 5).distanceTo(sweep(-1.12)) < 0.06);
  assert.ok(s.get(32, 5).distanceTo(sweep(0.5)) < 0.06);
  assert.ok(s.get(51, 5).angleTo(s.get(36, 5)) > 0.25);
});

test('Degenerate measurements and opposite directions retain unit length through a short gap', () => {
  const s = clip(10);
  for (let i = 0; i < 10; i++) s.set(i, 19, sweep(i < 5 ? 0 : Math.PI));
  s.valid[4] = 0;
  s.set(4, 19, new Vector3());
  s.mark(5, 16, { visibility: NaN });
  s.run();
  for (let i = 0; i < 10; i++) assert.ok(Math.abs(s.get(i, 19).length() - 1) < 1e-6);
});

test('A lost arm follows a body turn across a long dropout without straightening the elbow', () => {
  const s = clip(22);
  const up = new Vector3(0, 1, 0);
  const expected = (i, j) => sweep(j === 18 ? 0.45 : 1.6).applyAxisAngle(up, i * 0.18);
  for (let i = 0; i < 22; i++) {
    s.set(i, 8, new Vector3(1, 0, 0).applyAxisAngle(up, i * 0.18));
    if (i >= 2 && i < 20) {
      s.mark(i, 14, { visibility: 0 });
      s.mark(i, 16, { visibility: 0 });
    } else {
      for (const j of [18, 19]) s.set(i, j, expected(i, j));
    }
  }
  assert.equal(s.run(), 18);
  for (let i = 0; i < 22; ++i)
    for (const j of [18, 19]) assert.ok(s.get(i, j).distanceTo(expected(i, j)) < 1e-6);
});

test('Long complete losses stay on their own side of a cut, even with no usable yaw', () => {
  const s = clip(35);
  s.frames[17].cut = true;
  s.set(0, 5, sweep(-1));
  s.set(34, 5, sweep(1));
  for (let i = 1; i < 34; ++i) s.mark(i, 27, { visibility: 0 });
  s.run();
  for (let i = 0; i < 35; ++i) assert.ok(s.get(i, 5).distanceTo(sweep(i < 17 ? -1 : 1)) < 1e-6);
});

function crossing(offsets, packed = true) {
  return offsets.map((offset, index) => {
    const points = Array.from({ length: 33 }, (_, j) => ({
      x: j < 25 ? 0.5 : 0.5 + (j % 2 ? offset : -offset),
      y: j === 11 ? 0.2 : j < 25 ? 0.5 : 0.9,
      z: 0,
      visibility: 0.99,
    }));
    const copy = () => (packed ? packLandmarks(points) : structuredClone(points));
    return { time: index / 30, image: copy(), world: copy(), weaponAngle: 0.4 };
  });
}

test('A bilateral identity swap bridges collapsed and exchanged legs without changing observations', () => {
  for (const packed of [true, false]) {
    const frames = crossing([0.22, 0.22, -0.01, -0.23, -0.21, 0.22, 0.22], packed);
    const original = structuredClone(frames);
    const repaired = repairCrossings(frames, [0, frames.length], 30, 1);
    assert.deepEqual(frames, original);
    for (let i = 0; i < frames.length; ++i) {
      const frame = repaired[i];
      if (i < 2 || i > 4) assert.equal(frame, frames[i]);
      for (const key of ['image', 'world']) {
        for (const id of [25, 27, 29, 31]) {
          assert.ok(landmark(frame[key], id).x > 0.7);
          assert.ok(landmark(frame[key], id + 1).x < 0.3);
        }
        assert.deepEqual(landmark(frame[key], 16), landmark(frames[i][key], 16));
      }
      assert.equal(frame.weaponAngle, 0.4);
    }
  }
});

test('Real crossings, slow captures, edits, narrow stances and cuts forbid automatic leg exchanges', () => {
  const verify = (frames, rate = 30, edges = [0, frames.length]) =>
    assert.equal(repairCrossings(frames, edges, rate, 1), frames);
  const frames = crossing([0.22, 0.22, -0.22, 0.22, 0.22]);
  verify(crossing([0.22, 0.22, 0.1, -0.02, -0.12, -0.22, -0.22]));
  verify(crossing([0.22, 0.22, -0.22, -0.22, -0.22, -0.22, -0.22, -0.22, 0.22, 0.22]));
  verify(crossing([0.04, 0.04, -0.04, 0.04, 0.04]));
  verify(frames, 6);
  verify(frames, 30, [0, 3, 5]);
  frames[2].cut = true;
  verify(frames);
  delete frames[2].cut;
  setLandmark(frames[2].image, 25, { ...landmark(frames[2].image, 25), visibility: 1 });
  verify(frames);
});

test('Overlapping arms can recover a brief wrist and elbow swap without replacing manual corrections', () => {
  for (const packed of [true, false]) {
    const frames = crossing([0, 0, 0, 0, 0, 0], packed);
    for (const [i, f] of frames.entries()) {
      f.weapon = [10, 0.6];
      for (const key of ['image', 'world'])
        for (let j = 13; j <= 22; j++) {
          const sign = (j % 2 ? 1 : -1) * (i < 2 ? 0 : i < 4 ? -1 : 1);
          setLandmark(f[key], j, {
            x: 0.5,
            y: 0.5 + sign * (j < 15 ? 0.1 : 0.32),
            z: j % 2 ? 0.3 : -0.3,
            visibility: 0.95,
          });
        }
    }
    const original = structuredClone(frames);
    const repaired = repairArmCrossings(frames, [0, 6], 30, 1);
    assert.deepEqual(frames, original);
    for (const j of [13, 14, 15, 16, 19, 20])
      for (const key of ['image', 'world']) {
        assert.deepEqual(landmark(repaired[2][key], j), landmark(frames[4][key], j));
      }
    assert.equal(repaired[3].weapon, undefined);
    assert.equal(repaired[3].weaponAngle, 0.4);
    assert.equal(repaired[4], frames[4]);
    assert.equal(repairArmCrossings(frames, [0, 4, 6], 30, 1), frames);
    assert.equal(repairArmCrossings(frames, [0, 6], 12, 1), frames);
    for (const i of [1, 4]) {
      const absent = structuredClone(frames);
      for (const j of [15, 16]) setLandmark(absent[i].image, j, { x: 0, y: 0, z: 0, visibility: 0 });
      assert.equal(repairArmCrossings(absent, [0, 6], 30, 1), absent);
    }
    const reach = structuredClone(frames);
    setLandmark(reach[3].image, 13, landmark(frames[4].image, 13));
    assert.equal(repairArmCrossings(reach, [0, 6], 30, 1), reach);
    setLandmark(frames[2].image, 16, { ...landmark(frames[2].image, 16), visibility: 1 });
    assert.equal(repairArmCrossings(frames, [0, 6], 30, 1), frames);
  }
});
