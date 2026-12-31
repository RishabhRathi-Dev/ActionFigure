import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWeaponTrack, weaponEvidence } from '../apps/studio/video-weapon.js';

function solve(frames, reverse = false, rate = 30) {
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) {
    positions.set([0.4, 0, 0], 75 * i + 33);
    positions.set([-0.8, 0, 0.6], 75 * i + 72);
  }
  const before = positions.slice();
  const hits = applyWeaponTrack({
    frames,
    positions,
    reverse,
    rate,
    start: 0,
    end: frames.length,
    stride: 75,
  });
  const headings = frames.map((_, i) => {
    const k = i * 75;
    assert.deepEqual(positions.subarray(k, k + 72), before.subarray(k, k + 72));
    const [x, y, z] = positions.subarray(k + 72, k + 75);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
    assert.equal(z, (reverse ? -1 : 1) * before[k + 74]);
    return (Math.atan2(y, x) * 180) / Math.PI;
  });
  return { hits, headings };
}

function crossing() {
  return Array.from({ length: 14 }, (_, i) => {
    const image = [],
      world = [];
    image[14] = { x: i < 11 ? 0.3 : 0.7, y: 0.5, visibility: 1 };
    image[15] = { x: 0.8, y: 0.5, visibility: 1 };
    image[16] = { x: 0.5, y: 0.5, visibility: 1 };
    world[15] = { x: 0.4, y: 0, z: 0 };
    world[16] = { x: 0, y: 0, z: 0 };
    return { image, world, weapon: i < 7 ? [0, 0.6] : [0, 0.2] };
  });
}
test('At a crossed grip, faint sightings on both sides can guide an unobserved sample', () => {
  const frames = crossing();
  delete frames[10].weapon;
  for (const reverse of [false, true]) {
    const { hits, headings } = solve(frames, reverse);
    assert.equal(hits, 7);
    assert.equal(Math.round(Math.abs(headings[10])), reverse ? 180 : 0);
    assert.equal(Math.round(Math.abs(headings[11])), reverse ? 0 : 180);
  }
});
test('A crossing cannot borrow from a cut, a manual pin, a hidden arm or one side only', () => {
  for (const change of [
    (f) => {
      f[11].cut = true;
    },
    (f) => {
      f[12].weaponAngle = 30;
    },
    (f) => {
      f[10].image[16].visibility = 0.2;
    },
    (f) => {
      for (let i = 11; i < 14; i++) delete f[i].weapon;
    },
    (f) => {
      for (let i = 11; i < 14; i++) f[i].image[14].x = 0.3;
    },
  ]) {
    const frames = crossing();
    change(frames);
    const { headings } = solve(frames);
    assert.equal(Math.round(Math.abs(headings[10])), 180);
    if (frames[12].weaponAngle) assert.ok(Math.abs(headings[12] - 30) < 0.001);
  }
  const frames = crossing();
  frames[10].weapon = [90, 0.61];
  assert.equal(Math.round(Math.abs(solve(frames).headings[10])), 90);
  assert.equal(Math.round(Math.abs(solve(crossing(), false, 8).headings[10])), 180);
});

function textured() {
  const image = [];
  const w = 320,
    h = 240;
  for (const [i, x, y] of [
    [11, 185, 65],
    [12, 135, 65],
    [23, 180, 145],
    [24, 140, 145],
    [14, 125, 160],
    [16, 160, 120],
  ])
    image[i] = { x: x / w, y: y / h, visibility: 1 };
  const pixels = new Uint8Array(w * h).fill(185);
  for (let y = 118; y <= 122; y++)
    for (let x = 165; x < 270; x++) pixels[y * w + x] = Math.floor(x / 4) % 2 ? 5 : 145;
  return { pixels, w, h, image };
}

test('Alternating contrast along a shaft needs repeated support before becoming an observation', () => {
  const { pixels, w, h, image } = textured();
  for (const light of [false, true]) {
    if (light) for (let i = 0; i < pixels.length; i++) pixels[i] = 255 - pixels[i];
    const weapon = weaponEvidence(pixels, w, h, image);
    assert.ok(weapon?.[1] > 0.2 && weapon[1] < 0.25);
    assert.equal(solve([{ weapon }]).hits, 0);
    const result = solve([{ weapon }, { weapon }, { weapon }]);
    assert.equal(result.hits, 1);
    assert.ok(Math.abs(result.headings[1]) <= 2);
    assert.equal(solve([{ weapon }, { weapon }, { weapon, cut: true }]).hits, 0);
  }
});

test('Bands aimed directly at the shoulder or unsupported near the grip are rejected', () => {
  const { pixels, w, h, image } = textured();
  image[12] = { x: 225 / w, y: 120 / h, visibility: 1 };
  image[11] = { x: 95 / w, y: 10 / h, visibility: 1 };
  assert.equal(weaponEvidence(pixels, w, h, image), undefined);
  for (let y = 118; y <= 122; y++) pixels.fill(185, y * w + 160, y * w + 218);
  assert.equal(weaponEvidence(pixels, w, h, textured().image), undefined);
});

test('weak observations on opposite ends cannot confirm a single reversed ray', () => {
  const frames = [180, 0, 180].map((a) => ({ weapon: [a, 0.248] }));
  assert.equal(solve(frames).hits, 0);
  frames[1].weaponAngle = 0;
  assert.equal(solve(frames).headings[1], 0);
});
