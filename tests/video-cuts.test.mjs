import assert from 'node:assert/strict';
import test from 'node:test';
import { cutDetector, shotCuts } from '../apps/studio/video-cuts.js';

// Reuse the same buffer for every observation, as a decoder may do.
function track(colours, rate = 12) {
  const pixels = new Uint8ClampedArray(32 * 18 * 4);
  const detector = cutDetector();
  const cuts = [];
  for (const [i, colour] of colours.entries()) {
    for (let y = 0; y < 18; y++) {
      for (let x = 0; x < 32; x++) {
        const tile = typeof colour === 'function' ? colour(x, y) : colour;
        const rgb = Array.isArray(tile) ? tile : [tile, tile, tile];
        pixels.set([...rgb, 255], (y * 32 + x) * 4);
      }
    }
    const index = detector(pixels, i / rate);
    if (index >= 0) cuts.push(index);
  }
  return cuts;
}

test('Hard colour and layout changes identify the first sample of each new shot', () => {
  for (const rate of [1, 12, 30]) {
    const a = (x) => (x < 16 ? 40 : 170);
    const b = (x) => (x < 16 ? 170 : 40);
    const c = [80, 90, 140];
    const d = [140, 90, 80];
    const frames = [a, b, c, d].flatMap((scene) => Array(8).fill(scene));
    assert.deepEqual(track(frames, rate), [8, 16, 24]);
  }
});

test('Ignore flashes, brief blackouts, gradual exposure changes and local movement', () => {
  assert.deepEqual(track([40, 40, 255, 40, 40, 40, 40]), []);
  assert.deepEqual(track([150, 150, 0, 0, 150, 150, 150, 150], 30), []);
  assert.deepEqual(track([10, 40, 70, 100, 130, 160, 190, 220, 220, 220]), []);
  const arm = Array.from({ length: 20 }, (_, i) => (x) => (x >= i && x < i + 6 ? 250 : 20));
  assert.deepEqual(track([20, ...arm, 20, 20]), []);
  assert.deepEqual(track([20, 20, 20, 190]), [], 'No confirmation after the last sample');
});

test('Take boundaries exclude crossing intervals and short fragments on either side', () => {
  const frames = Array.from({ length: 12 }, (_, i) => ({ time: 67500 + i / 10 }));
  for (const i of [0, 2, 3, 5, 6, 9, 10, 11]) frames[i].cut = true;
  assert.deepEqual(shotCuts(frames), [3, 6, 9]);
  assert.deepEqual(shotCuts(frames, 0.4), [5]);
  assert.deepEqual(shotCuts([0, 0.2, 0.4, 0.7].map((time, i) => ({ time, cut: i === 2 }))), [2]);
  assert.deepEqual(shotCuts([]), []);
});
