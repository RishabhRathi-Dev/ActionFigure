import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverHandSweep } from '../apps/studio/video-hand-sweep.js';

function sample(i, heading, z, sight, strength) {
  return {
    heading,
    z,
    time: i / 30,
    weapon: [sight, strength],
    swing: {
      from: (i - 1) / 30,
      to: (i + 1) / 30,
      lines: [{ angle: sight, clean: 15, score: 0.88, offset: 0, background: 0 }],
    },
  };
}
function fit(frames, { reverse = false, single = true, rate = 30 } = {}) {
  const stride = 75,
    count = frames.length;
  const positions = new Float32Array(count * stride);
  const direction = (i) => positions.subarray(i * stride + 72, (i + 1) * stride);
  frames.forEach(({ heading, z }, i) => {
    const r = Math.sqrt(1 - z ** 2),
      a = (heading * Math.PI) / 180;
    direction(i).set([r * Math.cos(a), r * Math.sin(a), z].map((x) => (reverse ? -x : x)));
  });
  const before = positions.slice();
  recoverHandSweep({ frames, positions, start: 0, end: count, stride, rate, reverse }, { single, aspect: 1 });
  for (let i = 0; i < count; i++) {
    assert.ok(Math.abs(Math.hypot(...direction(i)) - 1) < 1e-6);
    assert.deepEqual(positions.subarray(i * stride, i * stride + 72), new Float32Array(72));
  }
  return { direction, positions, before };
}
const dip = () =>
  Array.from({ length: 15 }, (_, i) => sample(i, i === 6 ? -110 : -174, 0.78, i % 2 ? -179 : 179, 0.2));

test('An uninterrupted shaft across the angle seam outvotes one false downward key', () => {
  const { direction, positions } = fit(dip());
  assert.ok(direction(6)[0] < -0.9);
  const rev = fit(dip(), { reverse: true });
  assert.ok(rev.positions.every((x, i) => Math.abs(x + positions[i]) < 1e-6));
});

test('A dip needs continuous motion evidence from a single uninterrupted grip', () => {
  for (const edit of [
    (f) => (f[7].weapon = [70, 0.95]),
    (f) => delete f[8].swing,
    (f) => (f[5].poseEdited = true),
    (f) => (f[7].cut = true),
    (f) => (f[9].weaponAngle = 0),
    (f) => (f[6].time += 0.03),
    (f) => (f[9].swing.lines[0].angle = 12),
  ]) {
    const frames = dip();
    edit(frames);
    const { positions, before } = fit(frames);
    assert.deepEqual(positions, before);
  }
  for (const options of [{ single: false }, { rate: 10 }]) {
    const { positions, before } = fit(dip(), options);
    assert.deepEqual(positions, before);
  }
});

function cropped() {
  const point = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
  return Array.from({ length: 32 }, (_, i) => {
    const high = i >= 13 && i < 19;
    const angle = i < 10 ? 180 : i < 19 ? -20 : 45;
    const f = sample(i, angle, 0.7, angle, i >= 10 && i < 19 ? 0.2 : 0.4);
    f.world = { 16: point(0, 0), 18: point(0, 0, 0.1), 20: point(0, 0, 0.1), 22: point(0.04, 0, 0.1) };
    f.image = { 14: point(0.4, 0.3), 15: point(0.35, 0.14), 16: point(0.5, high ? 0.04 : 0.2) };
    return f;
  });
}
test('A cropped pass uses a calibrated hand and foreshortens on its way to the visible forearm', () => {
  const { direction, positions } = fit(cropped());
  assert.ok(direction(14)[0] < -0.1 && direction(14)[2] > 0.95);
  const [x, y] = direction(19);
  assert.ok(x > 0 && Math.abs(Math.atan2(y, x) - Math.PI / 4) < 1e-6);
  const rev = fit(cropped(), { reverse: true });
  assert.ok(rev.positions.every((x, i) => Math.abs(x + positions[i]) < 1e-6));
});
test('Missing calibration, invisible hands, a splice or an unreliable exit leave the shot intact', () => {
  for (const edit of [
    (f) => delete f[8].world,
    (f) => {
      for (const i of [14, 15]) f[i].swing.lines[0].score = 1.5;
    },
    (f) => {
      for (let i = 5; i < 10; i++) f[i].z = 0.01;
    },
    (f) => (f[14].world[18].visibility = 0),
    (f) => (f[13].cut = true),
    (f) => delete f[19].image[14],
    (f) => (f[12].weaponAngle = -80),
    (f) => (f[16].poseEdited = true),
    (f) => (f[17].world[22].x = -0.04),
    (f) => (f[17].weapon[1] = 0.5),
  ]) {
    const frames = cropped();
    edit(frames);
    const { positions, before } = fit(frames);
    assert.deepEqual(positions, before);
  }
});

test('A cropped grip approaching along the lens axis also respects the angular budget on entry and exit', () => {
  for (const z of [0.8, 0.95]) {
    const f = cropped();
    for (const frame of f) frame.z = z;
    const { direction } = fit(f);
    assert.ok(direction(14)[0] < -0.1);
    for (let i = 1; i < f.length; i++) {
      const prev = direction(i - 1);
      const dot = direction(i).reduce((s, x, j) => s + x * prev[j], 0);
      assert.ok(dot >= Math.cos(16 / 30) - 1e-6, 'angular budget at ' + i);
    }
  }
});
