import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import { fallbackLimb, recoverOcclusion } from '../apps/studio/video-occlusion.js';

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
