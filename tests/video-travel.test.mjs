import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { packLandmarks } from '../apps/studio/retarget.js';
import { floorFlow } from '../apps/studio/video-pan.js';
import { cameraTravel } from '../apps/studio/video-travel.js';

test('horizontal floor tracking rejects ambiguous texture and ignores the moving performer', () => {
  let seed = 151;
  const image = Uint8Array.from(
    { length: 320 * 180 },
    () => (seed = Math.imul(seed, 1664525) + 1013904223) >>> 24,
  );
  for (const dx of [-4, 0, 7]) {
    const next = image.map((_, i) => (i % 320 > 96 && i % 320 < 224 ? 255 : image[i - dx + 320]));
    const d = floorFlow(image, next, 0.3, 0.7, 0.84);
    assert.ok(Math.abs(d * 320 - dx) < 0.05, d);
  }
  const zoom = image.map((_, i) => image[i + (i % 320 < 160 ? 3 : -3)]);
  assert.equal(floorFlow(image, zoom, 0.33, 0.67, 0.84), undefined);
  const blank = new Uint8Array(320 * 180);
  assert.equal(floorFlow(blank, blank, 0.35, 0.65, 0.8), undefined);
  const tiles = blank.map((_, i) => (i % 8) * 25);
  assert.equal(floorFlow(tiles, tiles, 0.35, 0.65, 0.8), 0);
  assert.equal(
    floorFlow(
      tiles,
      tiles.map((_, i) => tiles[i + 2]),
      0.35,
      0.65,
      0.8,
    ),
    undefined,
  );
});

function track(direction = 1, rate = 30) {
  const n = rate + 1;
  const joints = Array.from({ length: 10 }, (_, i) => ({
    p: new Vector3(0, i / 2, 0),
    foot: i === 3 || i === 8,
  }));
  const stride = 3 * (joints.length + 1);
  const positions = new Float64Array(n * stride);
  const frames = Array.from({ length: n }, (_, i) => {
    const p = [];
    for (let j = 27; j <= 32; j++) {
      p[j] = { x: 0.65 - (direction * 0.18 * i) / rate, y: 0.75, z: 0, visibility: 1 };
    }
    const k = i * stride;
    positions[k + 9] = positions[k + 12] = (-direction * i) / rate;
    positions[k + 25] = positions[k + 28] = 0.2;
    positions[k + stride - 3] = 1; // direction, never translated
    return { pan: (-direction * 0.18) / rate, image: packLandmarks(p) };
  });
  return { start: 0, end: n, rig: { joints, prop: {} }, frames, positions, rate, stride };
}
test('pan travel uses stance in target metres and leaves the prop axis, airborne leg height and timeline intact', () => {
  for (const sign of [-1, 1])
    for (const rate of [12, 30]) {
      const ctx = track(sign, rate);
      const { positions, stride, end } = ctx;
      const result = cameraTravel(ctx, 'auto');
      assert.ok(Math.abs(result.distance - sign) < 1e-6);
      for (let i = 0; i < end; i++) {
        assert.ok(Math.abs(positions[stride * i + 9]) < 1e-6);
        assert.equal(positions[stride * i + 25], 0.2);
        assert.equal(positions[stride * (i + 1) - 3], 1);
        assert.equal(result.steps[1][i], 0);
      }
    }
});

test('no auto correction without matching ground, consistent foot motion and support', () => {
  for (const reason of [
    'fixed',
    'static',
    'missing',
    'opposite',
    'flight',
    'invalid',
    'crowded',
    'short',
    'limit',
  ]) {
    const ctx = track();
    for (const [i, frame] of ctx.frames.entries()) {
      if (reason === 'static') frame.pan = 0;
      if (reason === 'missing') delete frame.pan;
      if (reason === 'opposite') frame.pan *= -1;
      if (reason === 'invalid') frame.pan = Infinity;
      if (reason === 'flight') ctx.positions[ctx.stride * i + 10] = ctx.positions[ctx.stride * i + 13] = 0.3;
      if (reason === 'crowded') frame.image = null;
      if (reason === 'limit' && i === ctx.end - 1) ctx.positions[ctx.stride * i] = 900;
    }
    if (reason === 'short') ctx.end = 7;
    const snapshot = ctx.positions.slice();
    const out = cameraTravel(ctx, reason === 'fixed' ? 'fixed' : 'auto');
    assert.deepEqual(out, reason === 'limit' ? { limited: true } : undefined, reason);
    assert.deepEqual(ctx.positions, snapshot);
    if (reason === 'missing') assert.ok(cameraTravel(ctx, 'follow').distance > 0.99);
  }
});

test('each shot starts in its own local frame', () => {
  const data = track();
  const k = data.stride * 7;
  const snapshot = data.positions.slice(0, k + data.stride);
  cameraTravel({ ...data, start: 7 }, 'auto');
  assert.deepEqual(data.positions.slice(0, k + data.stride), snapshot);
  assert.ok(Math.abs(data.positions[data.stride * 30] - 23 / 30) < 1e-6);
});
