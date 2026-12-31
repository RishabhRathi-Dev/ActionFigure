import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverHandSweep } from '../apps/studio/video-hand-sweep.js';

const rad = Math.PI / 180;
const mark = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
const ray = (angle, score = 1.1) => ({ angle, score, clean: 14, offset: 1, background: 0.05 });
const at = (i) => 75 * i + 72;
const projected = (p, i) => Math.hypot(p[at(i)], p[at(i) + 1]);
const heading = (p, i) => Math.atan2(p[at(i) + 1], p[at(i)]) / rad;
function sample(i, angle, observed = angle, anchor = false) {
  return {
    angle,
    z: 0.55,
    time: i / 30,
    weapon: [observed, anchor ? 0.4 : 0.24],
    swing: { from: (i - 2) / 30, to: (i + 2) / 30, lines: [ray(observed, anchor ? 1.5 : 0.8)] },
  };
}
function run(frames, options = {}) {
  const { reverse = false, start = 0, end = frames.length, single = true } = options;
  const positions = new Float64Array(75 * frames.length);
  for (const [i, { angle, z }] of frames.entries()) {
    const sign = reverse ? -1 : 1,
      span = sign * Math.sqrt(1 - z * z);
    positions.set([span * Math.cos(angle * rad), span * Math.sin(angle * rad), sign * z], at(i));
  }
  const before = positions.slice(),
    copy = structuredClone(frames);
  recoverHandSweep({ frames, positions, start, end, stride: 75, rate: 30, reverse }, { single, aspect: 1 });
  assert.deepEqual(frames, copy);
  for (let i = 0; i < frames.length; i++) {
    const k = at(i);
    assert.deepEqual(positions.subarray(k - 72, k), before.subarray(k - 72, k));
    assert.ok(Math.abs(Math.hypot(...positions.subarray(k, k + 3)) - 1) < 1e-7);
    if (i < start || i >= end) assert.deepEqual(positions.subarray(k, k + 3), before.subarray(k, k + 3));
  }
  return { positions, before };
}
function checked(frames) {
  const { positions } = run(frames),
    reverse = run(frames, { reverse: true }).positions;
  assert.ok(positions.every((v, i) => Math.abs(v + reverse[i]) < 1e-10));
  for (let i = 1; i < frames.length; ++i) {
    const k = at(i);
    const dot = [0, 1, 2].reduce((s, n) => s + positions[k + n] * positions[k - 75 + n], 0);
    assert.ok(dot >= Math.cos(16 / 30) - 1e-6, 'angular budget at frame ' + i);
  }
  return positions;
}
function unchanged(frames, options) {
  const { positions, before } = run(frames, options);
  assert.deepEqual(positions, before);
}

function reversal() {
  return Array.from({ length: 20 }, (_, i) => {
    const weak = i > 5 && i < 9;
    const a = i >= 9 && i <= 11 ? -160 : 20;
    return sample(i, weak ? -100 : a, a, [4, 5, 9, 10, 12, 13].includes(i));
  });
}
test('A foreshortened return retains both swings and puts the shortest projection between sightings', () => {
  const p = checked(reversal());
  for (const i of [5, 6, 7, 8, 9, 10, 12, 13])
    assert.ok(Math.abs(heading(p, i) - (i === 9 || i === 10 ? -160 : 20)) < 1e-5);
  for (const i of [8, 11]) assert.ok(projected(p, i) < 0.1 && projected(p, i + 1) > 0.35);
});
test('A prior pin, cut, edited pose, dropped frame or ambiguous crossing protects the original swing', () => {
  for (const change of [
    (f) => (f[8].weaponAngle = 90),
    (f) => (f[7].poseEdited = true),
    (f) => (f[7].cut = true),
    (f) => (f[7].time += 0.1),
    (f) => delete f[8].swing,
    (f) => (f[8].swing.lines[0].angle = NaN),
    (f) => (f[8].swing.lines[0].angle = 150),
    (f) => (f[7].weapon[1] = 0.6),
    (f) => (f[4].weapon[1] = 0.1),
    (f) => f.forEach((x) => (x.z = 0)),
  ]) {
    const frames = reversal();
    change(frames);
    unchanged(frames);
  }
  unchanged(reversal(), { single: false });
  unchanged(reversal(), { start: 3 });
});

function behind() {
  return Array.from({ length: 26 }, (_, i) => {
    const a = 40 + Math.max(0, 6 - Math.abs(i - 12)) * 16;
    const f = sample(i, i > 6 && i < 18 ? -90 : 40, a, i === 6 || i === 18);
    f.world = { 11: mark(0.3, 0.3), 12: mark(0.7, 0.3), 16: mark(0.6, 0.5, 0.3), 24: mark(0.7, 0.8) };
    if (i > 6 && i < 18) {
      f.weapon = [-90, 0.25];
      f.swing.lines.unshift(ray(-90, 1.5));
    }
    return f;
  });
}
test('Repeated rays above a rear shoulder recover an arc despite a stronger offhand shaft', () => {
  const frames = behind();
  delete frames[11].swing;
  const p = checked(frames);
  assert.ok(Math.abs(heading(p, 12) - 136) < 1e-5 && Math.abs(heading(p, 11) - 120) < 1e-5);
  for (const change of [
    (f) => f.forEach((v) => (v.world[16].z = -0.3)),
    (f) => f.forEach((v) => (v.world[11].x = 0.9)),
    (f) => (f[12].weapon[1] = 0.45),
    (f) => (f[12].swing.lines[1].angle = 50),
    (f) => (f[12].poseEdited = true),
    (f) => (f[12].cut = true),
    (f) => f.slice(8, 15).forEach((v) => delete v.swing),
  ]) {
    const rows = behind();
    change(rows);
    unchanged(rows);
  }
});

function sleeve() {
  return Array.from({ length: 22 }, (_, i) => {
    const wrong = i >= 10 && i <= 12;
    const f = sample(i, wrong ? 0 : 180, wrong ? 0 : 180, i === 5 || i === 16);
    const x = 0.68 - 0.03 * i;
    f.image = { 14: mark(x + 0.15, 0.55), 16: mark(x, 0.55), 15: mark(0.88, 0.52) };
    f.swing.compact = wrong ? 0 : 180;
    if (i === 12 || i === 13) {
      f.swing.lines.unshift(ray(180, 1.4));
      f.weapon.push(180, 0.22);
      f.z = 0.97;
    }
    return f;
  });
}
test('A moving sleeve requires a separated hand and outward grip sightings on both sides', () => {
  const p = checked(sleeve());
  for (const i of [10, 11, 12, 13]) assert.ok(p[at(i)] < -0.6);
  for (const change of [
    (f) => delete f[9].swing.compact,
    (f) => (f[14].swing.compact = 0),
    (f) => (f[10].weapon[1] = 0.75),
    (f) => (f[10].image[15] = f[10].image[16]),
    (f) => (f[11].image[14].visibility = 0),
    (f) => (f[11].weaponAngle = 45),
    (f) => (f[12].poseEdited = true),
    (f) => f.forEach((v) => (v.image = f[9].image)),
  ]) {
    const frames = sleeve();
    change(frames);
    unchanged(frames);
  }
});

function crossingShafts(incomingDepth = -0.4) {
  return Array.from({ length: 26 }, (_, i) => {
    const heading = i <= 5 ? 38 : i < 15 ? 0 : -160;
    const f = sample(i, heading, heading, i === 8 || i === 17);
    if (i <= 5) f.z = incomingDepth;
    if (i >= 6 && i <= 8) {
      const alternate = i === 8 ? 23 : 35;
      f.weapon.push(alternate, 0.23);
      if (i < 8) f.swing.lines.push(ray(alternate));
    }
    const a = (i < 11 ? -15 : i === 11 ? -70 : -140) * rad;
    const joint = (d) => mark(0.5 + d * Math.cos(a), 0.5 - d * Math.sin(a));
    f.image = { 12: joint(-0.13), 14: joint(0), 16: joint(0.13) };
    if (i === 12 || i === 14) f.swing.compact = i === 12 ? -150 : -165;
    if (i === 15 || i === 16) f.swing.lines = [ray(-160)];
    return f;
  });
}
test('A moving hand passes a separate level shaft before the blade emerges on the other side', () => {
  const p = checked(crossingShafts());
  assert.ok(Math.abs(heading(p, 6) - 35) < 1e-5);
  assert.ok(Math.abs(heading(p, 11) + 70) < 1e-5);
  for (let i = 12; i <= 16; i++) {
    assert.ok(heading(p, i) < -130);
    assert.ok(projected(p, i) > projected(p, i - 1));
  }
  for (const change of [
    (f) => delete f[12].swing.compact,
    (f) => (f[14].swing.compact = 0),
    (f) => (f[11].image[14].visibility = 0),
    (f) => (f[11].weaponAngle = 20),
    (f) => (f[15].swing.lines[0].clean = 3),
    (f) => (f[11].z = -0.7),
  ]) {
    const frames = crossingShafts();
    change(frames);
    unchanged(frames);
  }
  const single = crossingShafts();
  single[6].swing.lines.pop();
  assert.ok(Math.abs(heading(run(single).positions, 7)) < 1e-5);
});

test('A deep incoming blade respects the angular budget on entry to a crossing', () => {
  const frames = crossingShafts(-0.95);
  const p = checked(frames);
  assert.ok(Math.abs(heading(p, 6) - 35) < 1e-5);
  assert.ok(Math.abs(heading(p, 11) + 70) < 1e-5);
  frames[4].weaponAngle = 38;
  unchanged(frames);
});

test('A fading motion ray can delay but never erase a confirmed half-turn', () => {
  function swing() {
    return Array.from({ length: 18 }, (_, i) => {
      const heading = i < 7 ? 0 : i === 7 ? -85 : -175;
      const f = sample(i, heading, heading, i === 6 || i === 10);
      if (i === 5 || i === 7) f.swing.lines = [ray(4)];
      if (i === 8 || i === 9) f.weapon[1] = 0.35;
      return f;
    });
  }
  const p = checked(swing());
  assert.ok(Math.abs(heading(p, 7) - 4) < 1e-5);
  assert.ok(Math.abs(heading(p, 8) + 175) < 1e-5);
  for (const change of [
    (f) => (f[7].weaponAngle = 10),
    (f) => (f[5].swing.lines[0].angle = 90),
    (f) => (f[8].weapon[1] = 0.22),
    (f) => (f[7].swing.lines[0].clean = 0),
  ]) {
    const frames = swing();
    change(frames);
    unchanged(frames);
  }
});
test('A late quarter-turn requires independent contrast along each moving ray', () => {
  const frames = Array.from({ length: 16 }, (_, i) => {
    const heading = i <= 6 ? 100 : i === 7 ? 70 : i === 8 ? 35 : 0;
    const f = sample(i, heading, heading, i === 6 || i === 9);
    if (i === 7 || i === 8) {
      const a = i === 7 ? 100 : 70;
      f.weapon[0] = a;
      f.swing.lines = [ray(a)];
    }
    return f;
  });
  const p = checked(frames);
  assert.ok(Math.abs(heading(p, 7) - 100) < 1e-5);
  assert.ok(Math.abs(heading(p, 8) - 70) < 1e-5);
  frames[8].weapon[0] = 35;
  unchanged(frames);
});
