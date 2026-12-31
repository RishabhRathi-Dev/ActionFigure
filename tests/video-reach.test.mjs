import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { recoverRearReach, aimRearReach } from '../apps/studio/video-reach.js';

function overlap(mirror = false) {
  const frames = [],
    stride = 75,
    end = 36;
  const axisData = new Float64Array(end * stride);
  const length = Array(24).fill(0.15);
  length[1] = length[2] = 0.25;
  const moving = mirror ? 15 : 16,
    first = mirror ? 9 : 18;
  length[first] = length[first + 1] = 0.31;
  const reflect = (x) => (mirror ? 1 - x : x);
  const mark = (x, y, z = 0, visibility = 1) => ({ x: reflect(x), y, z, visibility });
  for (let i = 0; i < end; i++) {
    const image = {
      [moving - 4]: mark(0.44, 0.3),
      [27 - moving]: mark(0.56, 0.3),
      [moving - 2]: mark(0.4, 0.43, 0.1),
      [29 - moving]: mark(0.67, 0.3),
      [31 - moving]: mark(0.74, 0.5),
      23: mark(0.55, 0.6),
      24: mark(0.45, 0.6),
    };
    const hidden = i >= 10 && i < 25;
    image[moving] = hidden ? mark(0.56 - 0.014 * Math.abs(17 - i), 0.43, 0.3, 0.55) : mark(0.21, 0.4);
    const swing = {
      from: (i - 5) / 30,
      to: (i + 5) / 30,
      lines: [{ angle: 32, score: 1.1, offset: 2, clean: 15, background: 0.04 }],
    };
    frames.push({ image, world: structuredClone(image), time: i / 30, swing });
    axisData.set([0, 1, 0], i * stride + 3);
    axisData.set([1, 0, 0], i * stride + 24);
    for (let j = first; j <= first + 2; j++) axisData.set([mirror ? 1 : -1, 0, 0], i * stride + 3 * j);
  }
  return { frames, axisData, stride, length, start: 0, end, rate: 30, aspect: 1 };
}
test('A sustained rear crossing takes the hidden arm behind the shoulders and leaves the other chains intact', () => {
  for (const mirror of [false, true]) {
    const fit = overlap(mirror),
      { axisData: data, frames, end, stride } = fit;
    const original = data.slice(),
      prior = structuredClone(frames);
    const reaches = recoverRearReach(fit);
    assert.equal(reaches.length, 1);
    const [{ a, b, peak, first }] = reaches;
    assert.deepEqual([a, b, peak, first], [9, 25, 17, mirror ? 9 : 18]);
    const axis = (i, j) => new Vector3().fromArray(data, i * stride + j * 3);
    for (let i = 0; i < end; i++) {
      for (let j = 0; j < 25; j++) {
        if (j >= first && j <= first + 2) assert.ok(Math.abs(axis(i, j).length() - 1) < 1e-7);
        if (j < first || j > first + 2 || i <= a - 3 || i >= b) {
          const k = i * stride + j * 3;
          assert.deepEqual(data.subarray(k, k + 3), original.subarray(k, k + 3));
        }
      }
      if (i >= a + 1 && i <= b - 3) {
        const elbow = axis(i, first),
          wrist = axis(i, first + 1).add(elbow);
        assert.ok(elbow.z < 0 && wrist.z < -0.4);
      }
    }
    assert.deepEqual(frames, prior);
  }
});
test('Do not invent a reach through a cut, an edit, front-facing depth or a hidden second hand', () => {
  for (const change of [
    (f) => (f[17].cut = true),
    (f) => (f[17].poseEdited = true),
    (f) => (f[15].image[15].visibility = 0),
    (f) => f.forEach((row) => (row.world[16].z = -0.4)),
    (f) => f.forEach((row) => (row.image[16].visibility = 0.99)),
  ]) {
    const fit = overlap();
    change(fit.frames);
    const original = fit.axisData.slice();
    assert.deepEqual(recoverRearReach(fit), []);
    assert.deepEqual(fit.axisData, original);
  }
});
test('Rear shoulder sightings keep the intended weapon end and yield to artist directions', () => {
  const fit = overlap(),
    reaches = recoverRearReach(fit);
  const run = (reverse) => {
    const positions = new Float64Array(fit.axisData.length),
      sign = reverse ? -1 : 1;
    fit.frames.forEach((_, i) => (positions[i * 75 + 72] = -sign));
    aimRearReach({ ...fit, positions, reaches, reverse });
    return positions;
  };
  const a = run(false),
    b = run(true),
    k = 17 * 75 + 72;
  assert.ok(Math.abs((Math.atan2(a[k + 1], a[k]) * 180) / Math.PI - 32) < 1e-5);
  assert.ok(a.every((v, i) => Math.abs(v + b[i]) < 1e-7));
  fit.frames[16].weaponAngle = 122;
  assert.equal(run(false)[k], -1);
});
