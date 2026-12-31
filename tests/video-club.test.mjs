import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recoverClub } from '../apps/studio/video-club.js';

const rad = Math.PI / 180;
const at = (i) => 75 * i + 72;
const axis = (p, i) => p.slice(at(i), at(i) + 3);
const bearing = (p, i) => Math.atan2(p[at(i) + 1], p[at(i)]);

function closeGrip({ rate = 30, roll = 0, sign = 1 } = {}) {
  return Array.from({ length: 2 * rate + 1 }, (_, i) => {
    const reference = roll + sign * (-45 - (80 * i) / (2 * rate));
    const image = {};
    for (const [j, x, y] of [
      [11, -0.1, -0.13],
      [12, 0.1, -0.13],
      [23, -0.06, 0.18],
      [24, 0.06, 0.18],
      [13, -0.12, -0.03],
      [14, 0.12, -0.03],
      [15, -0.02, 0.12],
      [16, 0.02, 0.12],
      [19, -0.01, 0.15],
      [20, 0.01, 0.15],
    ]) {
      const c = Math.cos(roll * rad),
        s = Math.sin(roll * rad);
      image[j] = {
        x: 0.5 + sign * x * c + y * s,
        y: 0.5 - sign * x * s + y * c,
        visibility: j === 15 ? 0.12 : 0.92,
      };
    }
    return {
      time: i / rate,
      reference,
      image,
      weapon: [roll + (i % 2 ? 180 : 0), 0.6],
      swing: {
        from: (i - 1) / rate,
        to: (i + 1) / rate,
        lines: [{ angle: reference, score: 1.35, clean: 20, background: 0.02, offset: 1 }],
      },
    };
  });
}

function fit(frames, { reverse = false, paired = false, rate = 30, start = 0, end = frames.length } = {}) {
  const positions = new Float32Array(frames.length * 75);
  const sign = reverse ? -1 : 1;
  frames.forEach((_, i) => positions.set([0.8 * sign, 0, 0.6 * sign], at(i)));
  const before = positions.slice(),
    copy = structuredClone(frames);
  recoverClub(
    { frames, start, end, stride: 75, positions, rate, reverse },
    { single: !paired, paired, aspect: 1 },
  );
  assert.deepEqual(frames, copy);
  for (let i = 0; i < frames.length; i++) {
    assert.deepEqual(positions.slice(i * 75, at(i)), before.slice(i * 75, at(i)));
    if (i < start || i >= end) assert.deepEqual(axis(positions, i), axis(before, i));
    assert.ok(Math.abs(Math.hypot(...axis(positions, i)) - 1) < 1e-6);
    if (i <= start || i >= end) continue;
    const prev = axis(positions, i - 1);
    const dot = axis(positions, i).reduce((sum, x, k) => sum + x * prev[k], 0);
    assert.ok(dot >= Math.cos(16 / rate) - 1e-6, 'over budget at ' + i);
  }
  return { positions, before };
}

test('A close overlapping grip follows the moving shaft across a recurring line and the angle seam', () => {
  for (const rate of [15, 24, 30])
    for (const roll of [0, 80, 197])
      for (const sign of [1, -1]) {
        const frames = closeGrip({ rate, roll, sign });
        const options = { rate, paired: sign < 0 };
        const { positions } = fit(frames, options);
        const reversed = fit(frames, { ...options, reverse: true }).positions;
        assert.ok(positions.every((x, i) => Math.abs(x + reversed[i]) < 1e-6));
        for (let i = 0; i < frames.length; i++) {
          assert.ok(Math.cos(bearing(positions, i) - frames[i].reference * rad) > 0.99);
          assert.ok(Math.abs(positions[at(i) + 2] - 0.6) < 1e-6);
        }
      }
});

test('Independent sightings, released hands and samples outside the shot remain fixed', () => {
  const frames = closeGrip();
  frames[22].weapon = [90, 0.8];
  for (let i = 49; i < frames.length; i++) frames[i].image[15].x = 0.15;
  const { positions, before } = fit(frames, { start: 4, end: frames.length - 2 });
  assert.notDeepEqual(axis(positions, 13), axis(before, 13));
  assert.deepEqual(axis(positions, 22), axis(before, 22));
  for (let i = 49; i < frames.length; i++) assert.deepEqual(axis(positions, i), axis(before, i));
});

test('A brief hold extends only through a stable arm and torso-relative grip', () => {
  const frames = closeGrip();
  for (let i = 0; i < 16; ++i) {
    delete frames[i].swing;
    if (i < 6) for (const k of [15, 16, 19, 20]) frames[i].image[k].y -= 0.1;
  }
  const { positions, before } = fit(frames);
  for (let i = 0; i < 6; ++i) assert.deepEqual(axis(positions, i), axis(before, i));
  assert.ok(Math.cos(bearing(positions, 12) - bearing(positions, 16)) > 0.999);
  assert.notDeepEqual(axis(positions, 12), axis(before, 12));
});

test('Close hands alone, a sleeve, a static ray, sparse evidence or an edit cannot drive a swing', () => {
  for (const alter of [
    (f) => f.forEach((x) => delete x.swing),
    (f) => f.forEach((x) => (x.swing.lines[0].score = 0.85)),
    (f) => f.forEach((x) => (x.swing.lines[0].angle = -80)),
    (f) => f.forEach((x) => (x.image[16].visibility = 0.2)),
    (f) => f.forEach((x) => (x.image[19].x = 0.09)),
    (f) => f.forEach((x) => (x.image[15].x = 0.11)),
    (f) =>
      f.forEach((x, i) => {
        if (i % 6 !== 0) delete x.swing;
      }),
    (f) =>
      f.forEach((x, i) => {
        x.swing.lines[0].angle = 130 + 18 * Math.sin(i / 8);
        x.swing.lines[0].clean = 14;
      }),
    (f) => delete f[30].image,
    (f) => (f[29].time += 0.1),
    (f) => (f[31].cut = true),
    (f) => (f[30].weaponAngle = 0),
    (f) => (f[30].poseEdited = true),
  ]) {
    const frames = closeGrip();
    alter(frames);
    const { positions, before } = fit(frames);
    assert.deepEqual(positions, before);
  }
});
