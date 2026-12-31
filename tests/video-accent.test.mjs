import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accents, followAccent } from '../apps/studio/video-accent.js';

const point = (x, y) => ({ x, y, visibility: 1 });
function landmarks() {
  return {
    11: point(0.3, 0.24),
    12: point(0.45, 0.24),
    23: point(0.3, 0.52),
    24: point(0.45, 0.52),
    14: point(0.3, 0.5),
    16: point(0.5, 0.5),
  };
}
test('A small colored patch yields a bearing independent of hue and raster size', () => {
  for (const side of [128, 256, 512]) {
    const image = landmarks(),
      pixels = new Uint8ClampedArray(side * side * 4);
    assert.equal(accents(image, pixels, side, side), undefined);
    assert.equal(accents(image, pixels.subarray(1), side, side), undefined);
    for (const color of [
      [220, 30, 20, 255],
      [20, 200, 30, 255],
      [50, 30, 220, 255],
    ]) {
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++)
          if (Math.hypot(x / side - 0.625, y / side - 0.375) < 0.025) pixels.set(color, (side * y + x) * 4);
      const row = accents(image, pixels, side, side);
      assert.ok(row instanceof Float32Array && row.length <= 12);
      assert.ok(Math.abs(row[1] - Math.PI / 4) < 0.02);
    }
  }
});

function setup(reverse = false) {
  const count = 90,
    rate = 30,
    stride = 75;
  const frames = Array.from({ length: count }, (_, i) => {
    const angle = 1.85 * Math.sin(i / 12);
    return {
      image: landmarks(),
      time: i / rate,
      accent: new Float32Array([12, angle, 220, 0.8]),
      swing: {
        from: (i - 1) / rate,
        to: (i + 1) / rate,
        lines: [{ angle: (angle * 180) / Math.PI, score: 1.1, clean: 13, background: 0.03, offset: 0 }],
      },
    };
  });
  const positions = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) positions[i * stride + 72] = reverse ? -1 : 1;
  return { start: 0, end: count, stride, positions, frames, reverse, rate, aspect: 1 };
}
test('A moving patch needs a consistent shaft and keeps reversed grips symmetric', () => {
  const fit = setup(),
    reverse = setup(true);
  followAccent(fit);
  followAccent(reverse);
  assert.ok(fit.positions.every((x, i) => Math.abs(x + reverse.positions[i]) < 1e-5));
  assert.ok(fit.positions[18 * 75 + 73] > 0.9);
  for (const change of [
    (f) => f.forEach((x) => delete x.swing),
    (f) => (f[31].weaponAngle = 0),
    (f) => (f[32].cut = true),
    (f) => (f[33].poseEdited = true),
    (f) => f.forEach((x) => (x.accent[1] = 1)),
  ]) {
    const input = setup(),
      before = input.positions.slice();
    change(input.frames);
    followAccent(input);
    assert.deepEqual(input.positions, before);
  }
});
test('An unrelated patch near the other hand or a distant adjacent hue cannot take over the grip', () => {
  const input = setup();
  for (const [i, f] of input.frames.entries()) {
    if (i > 60) {
      f.accent[0] = 13;
      delete f.swing;
    } else {
      const a = f.accent[1];
      if (i >= 20 && i <= 40)
        f.image[19] = point(0.5 + 0.28 * 0.8 * Math.cos(a), 0.5 - 0.28 * 0.8 * Math.sin(a));
    }
  }
  followAccent(input);
  assert.ok(input.positions[12 * 75 + 73] > 0.9);
  for (const i of [26, 31, 36, 78, 84]) assert.equal(input.positions[75 * i + 72], 1);
});

test('The same color cannot restart a track on its own after a dropout', () => {
  const fit = setup();
  fit.frames.forEach((f, i) => {
    if (i >= 50 && i < 72) {
      delete f.image;
      delete f.accent;
      delete f.swing;
    }
    if (i >= 72) {
      f.accent[1] = 2.25;
      delete f.swing;
    }
  });
  followAccent(fit);
  assert.ok(fit.positions[18 * 75 + 73] > 0.9);
  for (let i = 50; i < 90; i++) assert.equal(fit.positions[75 * i + 72], 1);
});
