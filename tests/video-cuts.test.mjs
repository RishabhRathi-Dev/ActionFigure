import assert from 'node:assert/strict';
import test from 'node:test';
import { cutDetector, isShotBoundary, possibleSubjectChange, shotCuts } from '../apps/studio/video-cuts.js';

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

test('An edit can preserve mean colour in every region and change the texture', () => {
  const a = (x, y) => ((x + y) % 2 ? 100 : 140);
  const b = (x, y) => 240 - a(x, y);
  assert.deepEqual(track([a, a, b, b, b, b], 30), [2]);
  assert.deepEqual(track([a, a, b, b, a, a, a], 30), []);
  const pan = Array.from({ length: 14 }, (_, i) => (x, y) => a(x + i, y));
  assert.deepEqual(track(pan, 30), []);
});

function torsoTrack(position) {
  return Array.from({ length: 30 }, (_, i) => {
    const image = [];
    for (const j of [11, 12, 23, 24]) {
      const shoulder = j < 20;
      const [dx, dy] = position(i, shoulder);
      image[j] = { x: 0.4 + dx, y: (shoulder ? 0.3 : 0.5) + dy };
    }
    return { time: i / 30, image };
  });
}

test('Repeated takes can reset by a small step or a change of upper-body pose', () => {
  const step = torsoTrack((i) => (i < 12 ? [0, 0] : [0.03, 0.02]));
  assert.deepEqual(shotCuts(step), [12]);
  assert.equal(step[12].cut, undefined);
  const reset = torsoTrack((i, shoulder) => (i < 12 ? [0, 0] : [shoulder ? -0.07 : -0.025, -0.1]));
  assert.deepEqual(shotCuts(reset), [12]);
  reset[12].image[23].visibility = 0.2;
  assert.deepEqual(shotCuts(reset), []);
});

test('Keep a continuous lunge, jump and turn within the same shot', () => {
  const lunge = torsoTrack((i) => [Math.min(0.18, Math.max(0, i - 10) * 0.03), 0]);
  const sprint = torsoTrack((i) => [Math.min(0.42, Math.max(0, i - 10) * 0.06), 0]);
  const jump = torsoTrack((i) => (i >= 10 && i < 16 ? [0.025, -0.14] : [0, 0]));
  const turn = torsoTrack((i, shoulder) => [i < 12 ? 0 : shoulder ? -0.05 : 0.04, 0]);
  for (const frames of [lunge, sprint, jump, turn]) assert.deepEqual(shotCuts(frames), []);
});

test('Prefer the observed edit over an adjacent early or late tracker reset', () => {
  for (const offset of [-1, 1]) {
    const frames = torsoTrack((i) => [i < 12 ? 0 : 0.14, 0]);
    frames[12 + offset].cut = true;
    assert.deepEqual(shotCuts(frames), [12 + offset]);
    assert.equal(isShotBoundary(frames, 12), false);
  }
});

test('Take boundaries exclude crossing intervals and short fragments on either side', () => {
  const frames = Array.from({ length: 12 }, (_, i) => ({ time: 67500 + i / 10 }));
  for (const i of [0, 2, 3, 5, 6, 9, 10, 11]) frames[i].cut = true;
  assert.deepEqual(shotCuts(frames), [3, 6, 9]);
  assert.deepEqual(shotCuts(frames, 0.4), [5]);
  assert.deepEqual(shotCuts([0, 0.2, 0.4, 0.7].map((time, i) => ({ time, cut: i === 2 }))), [2]);
  assert.deepEqual(shotCuts([]), []);
});

test('a sustained torso relocation after lost poses warns and separates performers', () => {
  const frames = torsoTrack((i) => (i < 12 ? [0, 0] : [0, 0.45]));
  frames[12].image = frames[13].image = undefined;
  assert.ok(possibleSubjectChange(frames, 12));
  assert.deepEqual(shotCuts(frames), [12]);
  frames[14].cut = true;
  assert.equal(possibleSubjectChange(frames, 12), false);
  assert.deepEqual(shotCuts(frames), [14]);
  const end = torsoTrack((i) => (i < 23 ? [0, 0] : [0, 0.45]));
  for (let i = 23; i < 28; i++) end[i].image = undefined;
  assert.ok(possibleSubjectChange(end, 23));
  assert.deepEqual(shotCuts(end), []);
  const jump = torsoTrack((i) => (i < 12 ? [0, 0] : [0, 0.12]));
  jump[12].image = undefined;
  assert.deepEqual(shotCuts(jump), []);
  const spike = torsoTrack((i) => (i === 13 ? [0, 0.45] : [0, 0]));
  spike[12].image = undefined;
  assert.deepEqual(shotCuts(spike), []);
});
