import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { packLandmarks } from '../apps/studio/retarget.js';
import { planContacts, stabilizeContacts } from '../apps/studio/video-contacts.js';

// Build two rigid legs with independent camera observations. Include an
// optional prop axis after the 24 joints to expose any stride mistakes.
const leg = 0.46;
function shot({
  count = 31,
  rate = 30,
  prop = false,
  lift = () => 0,
  drift = (i) => 0.04 * Math.sin(i),
} = {}) {
  const stride = prop ? 75 : 72;
  const positions = new Float32Array(count * stride);
  const length = Array(24).fill(leg);
  const frames = Array.from({ length: count }, (_, i) => {
    const image = [];
    for (const [j, id, x] of [
      [5, 27, -0.15],
      [14, 28, 0.15],
    ]) {
      image[id] = { x: 0.5 + x, y: 0.8, z: 0, visibility: 1 };
      const dx = drift(i),
        y = lift(i),
        z = dx * 0.5;
      const bend = Math.sqrt(leg ** 2 - (0.84 ** 2 + dx ** 2) / 4);
      positions.set(
        [
          x,
          y + 0.92,
          z,
          x + dx / 2,
          y + 0.5,
          z + bend,
          x + dx,
          y + 0.08,
          z,
          x + dx,
          y,
          z,
          x + dx,
          y + 0.01,
          z + 0.15,
        ],
        i * stride + (j - 2) * 3,
      );
    }
    if (prop) positions.set([1, 0, 0], i * stride + 72);
    return { image };
  });
  return { frames, aspect: 16 / 9, positions, stride, start: 0, end: count, rate, length };
}
const point = (s, i, j, p = s.positions) => new Vector3().fromArray(p, i * s.stride + 3 * j);
function unchanged(s, before, start, end) {
  const range = (p) => p.subarray(start * s.stride, end * s.stride);
  assert.deepEqual(range(s.positions), range(before));
}

test('a half turn through the angle wrap keeps a continuous unit toe heading', () => {
  const angles = [90, 90, 90, 90, 150, 210, 270, 270, 270, 270];
  const s = shot({ count: angles.length, drift: () => 0 });
  for (const [i, degrees] of angles.entries()) {
    const a = (degrees * Math.PI) / 180;
    const toe = point(s, i, 6).add(new Vector3(0.15 * Math.cos(a), 0.01, 0.15 * Math.sin(a)));
    toe.toArray(s.positions, i * s.stride + 21);
  }
  const anchors = planContacts(s);
  for (let i = 0; i < s.end; i++) {
    const k = i * 10;
    assert.equal(anchors[k + 4], 1);
    const x = anchors[k + 2],
      z = anchors[k + 3];
    assert.ok(Math.abs(Math.hypot(x, z) - 1) < 1e-10);
    // The symmetric hold has a mean heading of 180 degrees.
    assert.ok(x < -Math.cos((5 * Math.PI) / 180));
    if (i) assert.ok(x * anchors[k - 8] + z * anchors[k - 7] > Math.cos((2 * Math.PI) / 180));
  }
});

test('planning at explicit cuts is identical to solving each independent range', () => {
  for (const prop of [false, true]) {
    const s = shot({ prop, drift: (i) => (i < 13 ? 0 : 0.2) });
    s.start = 4;
    s.end = 28;
    s.frames[13].cut = true;
    s.frames[14].cut = true;
    const planned = planContacts(s);
    for (const [start, end] of [
      [4, 13],
      [13, 14],
      [14, 28],
    ]) {
      const part = planContacts({ ...s, start, end });
      assert.deepEqual(planned.subarray(10 * (start - s.start), 10 * (end - s.start)), part);
      if (end - start === 1) assert.ok(part.every((v) => v === 0));
      else assert.equal(part[4], 1);
    }
  }
});

test('a raised hidden foot cannot inherit a plant while the other foot supports the body', () => {
  const s = shot();
  const i = 8;
  for (const joint of [5, 6, 7]) s.positions[i * s.stride + joint * 3 + 1] += 0.28;
  s.frames[i].image[27].visibility = 0;
  const anchors = planContacts(s);
  assert.equal(anchors[(i - 1) * 10 + 4], 1);
  assert.equal(anchors[i * 10 + 4], 0);
  assert.equal(anchors[i * 10 + 9], 1);
  assert.equal(anchors[(i + 1) * 10 + 4], 1);
});

test('stationary ankles settle without stretching either leg or changing foot orientation, root or prop', () => {
  for (const rate of [6, 12, 30]) {
    const s = shot({ rate, prop: rate === 30, count: 4 * rate + 1 });
    for (const frame of s.frames) frame.image = packLandmarks(frame.image);
    const before = s.positions.slice();
    stabilizeContacts(s);
    assert.notDeepEqual(s.positions, before);
    for (let i = 0; i < s.end; i++) {
      for (const j of [5, 14]) {
        const hip = point(s, i, j - 2),
          knee = point(s, i, j - 1),
          ankle = point(s, i, j);
        assert.deepEqual(hip, point(s, i, j - 2, before));
        assert.ok(Math.abs(hip.distanceTo(knee) - leg) < 1e-6);
        assert.ok(Math.abs(knee.distanceTo(ankle) - leg) < 1e-6);
        assert.ok(ankle.distanceTo(point(s, 0, j)) < 1e-6);
        assert.equal(ankle.y, point(s, i, j, before).y);
        for (const k of [j + 1, j + 2]) {
          const original = point(s, i, k, before).sub(point(s, i, j, before));
          assert.ok(point(s, i, k).sub(ankle).distanceTo(original) < 1e-6);
        }
      }
      assert.deepEqual(point(s, i, 0), point(s, i, 0, before));
      if (s.stride === 75) assert.deepEqual(point(s, i, 24), point(s, i, 24, before));
    }
  }
});

test('fast steps, continuous slow steps, missing, occluded and cropped ankles are never planted', () => {
  for (const speed of [0.3, 0.075]) {
    const s = shot();
    for (const [i, frame] of s.frames.entries()) {
      frame.image[27].x += (speed * i) / (s.rate * s.aspect);
      if (i < 10) frame.image[28].visibility = 0.2;
      else if (i < 20) frame.image[28].y = 1.01;
      else delete frame.image[28];
    }
    const before = s.positions.slice();
    stabilizeContacts(s);
    unchanged(s, before, 0, s.end);
  }
});

test('supports release before flight and reacquire after landing with no cross-shot correction', () => {
  const s = shot({ count: 50, lift: (i) => (i >= 16 && i < 24 ? 0.25 : 0) });
  s.start = 4;
  s.end = 46;
  s.frames[34].cut = true;
  const before = s.positions.slice();
  stabilizeContacts(s);
  unchanged(s, before, 0, 4);
  unchanged(s, before, 15, 25);
  unchanged(s, before, 33, 35);
  unchanged(s, before, 46, 50);
  for (const i of [7, 28, 42]) assert.ok(point(s, i, 5).distanceTo(point(s, i, 5, before)) > 1e-3);
});

test('an unreachable anchor leaves a fully or nearly extended leg unchanged', () => {
  const s = shot({ drift: (i) => (i === 15 ? 0 : 0.1) });
  const offset = 15 * s.stride + 9;
  s.positions.set([-0.15, 1, 0, -0.15, 0.54, 0], offset);
  const half = Math.sqrt(leg ** 2 - 0.001 ** 2);
  s.positions.set([0.15, 0.08 + 2 * half, 0, 0.15, 0.08 + half, 0.001], offset + 27);
  const before = s.positions.slice();
  stabilizeContacts(s);
  assert.ok(s.positions.every(Number.isFinite));
  unchanged(s, before, 15, 16);
});

test('a small reachable shift cannot bend an almost straight knee backwards', () => {
  const s = shot({ drift: (i) => (i === 15 ? 0.14 : 0.07) });
  const hip = point(s, 15, 3),
    ankle = point(s, 15, 5);
  hip.y = ankle.y + Math.sqrt(4 * (leg ** 2 - 0.01 ** 2) - 0.14 ** 2);
  const axis = ankle.clone().sub(hip);
  const bend = new Vector3(axis.y, -axis.x, 0).setLength(0.01);
  const knee = hip.clone().lerp(ankle, 0.5).add(bend);
  hip.toArray(s.positions, 15 * s.stride + 9);
  knee.toArray(s.positions, 15 * s.stride + 12);
  stabilizeContacts(s);
  const newAxis = point(s, 15, 5).sub(hip);
  const newBend = point(s, 15, 4).sub(hip).projectOnPlane(newAxis);
  assert.ok(newBend.dot(bend) > 0);
});
