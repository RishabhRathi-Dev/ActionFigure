import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverMovingGrip } from '../apps/studio/video-moving-grip.js';

const rad = Math.PI / 180;
const axis = (p, i) => p.slice(75 * i + 72, 75 * i + 75);
function court(rotation = 0) {
  const r = rotation * rad;
  return Array.from({ length: 60 }, (_, i) => {
    const a = rotation + 65 * Math.sin(i / 10) + 90;
    const x = 0.5 + 0.2 * Math.sin(r) * Math.sin(i / 10),
      y = 0.5 + 0.2 * Math.cos(r) * Math.sin(i / 10);
    return {
      image: { 16: { x, y }, 20: { x: x + 0.04 * Math.cos(a * rad), y: y - 0.04 * Math.sin(a * rad) } },
      time: i / 30,
      weapon: [rotation + (i % 2 ? 180 : 0), 0.45],
      swing: {
        from: (i - 1) / 30,
        to: (i + 1) / 30,
        lines: [{ angle: a, clean: 11, score: 0.86, offset: 0, background: 0.1 }],
      },
      reference: a,
    };
  });
}
function fit(frames, { reverse = false, single = true, depth = 0.6 } = {}) {
  const positions = new Float32Array(frames.length * 75);
  const sign = reverse ? -1 : 1;
  frames.forEach((_, i) =>
    positions.set([Math.sqrt(1 - depth * depth) * sign, 0, depth * sign], 75 * i + 72),
  );
  const before = positions.slice();
  recoverMovingGrip(
    { frames, start: 0, end: frames.length, positions, stride: 75, rate: 30, reverse },
    { single, aspect: 1 },
  );
  return { before, positions };
}
test('Repeating background detail yields to a rotating, moving hand supported by motion', () => {
  for (const roll of [0, 90, 174, -39]) {
    const frames = court(roll);
    const { positions } = fit(frames);
    const reverse = fit(frames, { reverse: true }).positions;
    for (let i = 0; i < frames.length; i++) {
      const [x, y, z] = axis(positions, i);
      const angle = frames[i].reference * rad;
      assert.ok(x * Math.cos(angle) + y * Math.sin(angle) > 0.799);
      assert.ok(Math.abs(z - 0.6) < 1e-6);
    }
    assert.ok(positions.every((x, i) => Math.abs(x + reverse[i]) < 1e-6));
  }
});
test('No backdrop correction crosses an edit, cut or lost sample, or replaces a two-hand grip', () => {
  for (const mutate of [
    (f) => (f[30].cut = true),
    (f) => (f[30].time += 0.1),
    (f) => (f[29].poseEdited = true),
    (f) => (f[25].weaponAngle = 0),
    (f) => f.forEach((p) => delete p.swing),
    (f) => f.forEach((p) => delete p.image[20]),
    (f) => f.forEach((p, i) => (p.weapon = [i * 11, 0.42])),
    (f) =>
      f.forEach((p) => {
        p.image[20].y -= p.image[16].y - 0.5;
        p.image[16].y = 0.5;
      }),
    (f) =>
      f.forEach((p) => {
        p.image[20] = { x: p.image[16].x, y: p.image[16].y - 0.04 };
        p.swing.lines[0].angle = 90;
      }),
  ]) {
    const frames = court();
    mutate(frames);
    const { positions, before } = fit(frames);
    assert.deepEqual(positions, before);
  }
  const { before, positions } = fit(court(), { single: false });
  assert.deepEqual(positions, before);
});
test('An independent strong sighting and missing hand observations retain their original fits', () => {
  const frames = court();
  frames[10].weapon = [88, 0.8];
  delete frames[24].image;
  const { positions, before } = fit(frames);
  assert.notDeepEqual(positions, before);
  for (const i of [10, 24]) assert.deepEqual(axis(positions, i), axis(before, i));
  checkMotion(frames);
});

function checkMotion(frames, depth = 0.6) {
  const { positions } = fit(frames, { depth });
  const reverse = fit(frames, { depth, reverse: true }).positions;
  assert.ok(positions.every((x, i) => Math.abs(x + reverse[i]) < 1e-6));
  for (let i = 0; i < frames.length; i++) {
    const direction = axis(positions, i);
    assert.ok(Math.abs(Math.hypot(...direction) - 1) < 1e-6);
    if (!i) continue;
    const previous = axis(positions, i - 1);
    const dot = direction.reduce((s, x, k) => s + x * previous[k], 0);
    assert.ok(dot >= Math.cos(16 / 30) - 1e-6, 'angular budget at frame ' + i);
  }
}

test('A supported stationary hold inside a longer swing stays fixed', () => {
  const frames = court();
  for (let i = 40; i <= 48; i++) frames[i].swing.lines[0].angle = 0;
  const { positions, before } = fit(frames);
  assert.notDeepEqual(axis(positions, 12), axis(before, 12));
  for (let i = 40; i <= 48; i++) assert.deepEqual(axis(positions, i), axis(before, i));
  checkMotion(frames);
});

test('Rolling or reflecting the footage keeps near-parallel rays on the backdrop', () => {
  // Only the second half clears the backdrop and its hand angle is constant.
  // Rounding the background to a six-degree bin edge can admit the first half.
  for (const roll of [0, 3, 65, 68, 115, 174]) {
    for (const sign of [-1, 1]) {
      const frames = court(roll);
      frames.forEach((f, i) => {
        const a = roll + sign * (i < 30 ? 17 : 87);
        const { x, y } = f.image[16];
        f.image[20] = { x: x + 0.04 * Math.cos(a * rad), y: y - 0.04 * Math.sin(a * rad) };
        f.swing.lines[0].angle = a;
      });
      const { positions, before } = fit(frames);
      assert.deepEqual(positions, before);
    }
  }
});

test('An antipodal approach to a fixed direction respects the speed budget in either grip', () => {
  const frames = court(90);
  frames[1].weapon = [150, 0.8];
  const { before, positions } = fit(frames, { depth: 0 });
  assert.deepEqual(axis(positions, 1), axis(before, 1));
  assert.notDeepEqual(axis(positions, 12), axis(before, 12));
  checkMotion(frames, 0);
});

test('An intermittent background yields only sustained off-axis motion, away from a lens crossing', () => {
  for (const roll of [0, 180]) {
    const frames = court(roll);
    frames.forEach((f, i) => {
      if (i % 3) delete f.weapon;
    });
    const { positions, before } = fit(frames);
    assert.notDeepEqual(positions, before);
    checkMotion(frames);
    const pole = fit(frames, { depth: 0.97 });
    assert.deepEqual(pole.positions, pole.before);
    const paired = fit(frames, { single: false });
    assert.deepEqual(paired.positions, paired.before);
    // Two observations between dropouts cannot direct a sustained swing.
    frames.forEach((f, i) => {
      if (i % 3 === 1) delete f.image;
    });
    assert.deepEqual(fit(frames).positions, before);
  }
});

test('Sparse, contradictory or oblique background sightings cannot override an existing swing', () => {
  for (const change of [
    (f, i) => {
      if (i % 8) delete f.weapon;
    },
    (f, i) => {
      if (i % 3) delete f.weapon;
      else if (i % 2) f.weapon[0] += 50;
    },
    (f, i) => {
      if (i % 3) delete f.weapon;
      else f.weapon[0] += 90;
    },
  ]) {
    const frames = court();
    frames.forEach(change);
    const { before, positions } = fit(frames);
    assert.deepEqual(positions, before);
  }
});

function crossingLine(sense = 1) {
  return court().map((f, i) => {
    const a = 180 + sense * (i - 30) * 0.5,
      c = Math.cos(a * rad),
      s = Math.sin(a * rad);
    const x = 0.5 + 0.15 * Math.sin(i / 10),
      y = 0.45 + 0.1 * Math.cos(i / 10);
    const mark = (span) => ({ x: x + c * span, y: y - s * span });
    f.image = { 14: mark(-0.1), 16: mark(0), 18: mark(0.015), 20: mark(0.035), 15: mark(0.14) };
    f.swing.lines[0].angle = a;
    f.reference = a;
    return f;
  });
}
test('A moving grip can distinguish the two ends of a shaft crossing a repeating line', () => {
  for (const sense of [-1, 1]) {
    const frames = crossingLine(sense);
    const { positions } = fit(frames);
    checkMotion(frames);
    for (const [i, frame] of frames.entries()) {
      const [x, y] = axis(positions, i);
      const h = frame.reference * rad;
      assert.ok(x * Math.cos(h) + y * Math.sin(h) > 0.799);
    }
  }
});
test('Aligned hands alone cannot reverse a fixed prop, cross a long dropout, or change a manual pin', () => {
  for (const change of [
    (f) => f.forEach((p) => (p.swing.lines[0].angle = 180)),
    (f) => f.forEach((p) => (p.image[18] = p.image[15])),
    (f) => f.forEach((p) => (p.image[14] = p.image[15])),
    (f) => f.forEach((p) => (p.swing.lines[0].angle += 180)),
    (f) => f.forEach((p) => (p.image = f[0].image)),
    (f) => (f[25].weaponAngle = 0),
    (f) => (f[24].poseEdited = true),
    (f) => (f[20].cut = true),
  ]) {
    const frames = crossingLine();
    change(frames);
    const { positions, before } = fit(frames);
    assert.deepEqual(positions, before);
  }
  const frames = crossingLine();
  for (let i = 18; i <= 42; i++) delete frames[i].swing;
  const { positions, before } = fit(frames);
  assert.notDeepEqual(positions, before);
  assert.deepEqual(axis(positions, 30), axis(before, 30));
  checkMotion(frames);
});
