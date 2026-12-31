import assert from 'node:assert/strict';
import test from 'node:test';
import { settleGripSign } from '../apps/studio/video-grip-sign.js';

const rad = Math.PI / 180;
const at = (i) => i * 75 + 72;
function shot({ reverse = false, roll = 0, mirror = 1, crossing = false } = {}) {
  const start = 3,
    end = 37,
    rate = 30;
  const positions = new Float32Array((end + 2) * 75);
  const frames = Array.from({ length: end + 2 }, (_, i) => {
    const t = i - start;
    const a = roll + mirror * (crossing ? (t < 16 ? 197 : 5) : 160 + 1.5 * t);
    const wrong = crossing ? t >= 13 && t < 16 : (t >= 7 && t <= 13) || (t >= 22 && t <= 27);
    const b = (a + (wrong ? 180 : 0)) * rad;
    const sign = reverse ? -1 : 1;
    positions.set([0.8 * sign * Math.cos(b), 0.8 * sign * Math.sin(b), 0.6 * sign], at(i));
    const time = i / rate;
    const line = { angle: a, score: 1.1, offset: 1, clean: 14, background: 0.05 };
    const image = { 16: { x: 0.42, y: 0.37, visibility: crossing ? 0.94 : 0.45 } };
    if (crossing && t === 16) return { image, time };
    return {
      image,
      time,
      expected: a,
      weapon: [a, 0.4],
      swing: { from: time - 1 / rate, to: time + 1 / rate, lines: [line] },
    };
  });
  return { frames, positions, stride: 75, start, end, rate, reverse };
}
const grip = { automatic: true, aspect: 1 };
function check(fit, before) {
  const { positions: p, frames, start, end, rate, reverse } = fit;
  for (let i = 0; i < frames.length; i++) {
    const k = at(i),
      sign = reverse ? -1 : 1;
    assert.deepEqual(p.slice(i * 75, k), before.slice(i * 75, k));
    if (i < start || i >= end) {
      assert.deepEqual(p.slice(k, k + 3), before.slice(k, k + 3));
      continue;
    }
    const [x, y, z] = p.slice(k, k + 3);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
    if (frames[i].expected !== undefined)
      assert.ok(
        Math.cos(Math.atan2(y * sign, x * sign) - frames[i].expected * rad) > 0.99999,
        'heading ' + i,
      );
    if (i > start)
      assert.ok(x * p[k - 75] + y * p[k - 74] + z * p[k - 73] >= Math.cos(16 / rate) - 1e-6, 'speed ' + i);
  }
}
test('an obscured paired grip keeps the observed end through alternating hand order', () => {
  for (const roll of [0, 67, 156])
    for (const mirror of [-1, 1])
      for (const reverse of [false, true]) {
        const fit = shot({ roll, mirror, reverse });
        const before = fit.positions.slice();
        // One competing contrast peak, independently disproved by motion.
        fit.frames[12].weapon = [roll + 90, 0.28];
        settleGripSign(fit, grip);
        check(fit, before);
      }
});
test('opposite directed runs separated by a brief lens crossing retain their real reversal', () => {
  for (const reverse of [false, true])
    for (const mirror of [-1, 1]) {
      const fit = shot({ crossing: true, reverse, mirror, roll: 53 });
      const before = fit.positions.slice();
      settleGripSign(fit, grip);
      check(fit, before);
      assert.ok(Math.abs(fit.positions[at(fit.start + 16) + 2]) > 0.9);
    }
});
test('manual pins, broken clocks, cuts, clear wrists and contradictory rays stay untouched', () => {
  for (const change of [
    (f) => (f[10].weaponAngle = 0),
    (f) => (f[10].poseEdited = true),
    (f) => (f[10].cut = true),
    (f) => (f[10].time += 0.2),
    (f) => f.forEach((r) => delete r.swing),
    (f) => f.forEach((r) => (r.image[16].visibility = 0.95)),
    (f) => f.forEach((r) => r.swing.lines.push({ ...r.swing.lines[0], angle: r.expected + 180 })),
  ]) {
    const fit = shot(),
      before = fit.positions.slice();
    change(fit.frames);
    settleGripSign(fit, grip);
    assert.deepEqual(fit.positions, before);
  }
  const fit = shot(),
    before = fit.positions.slice();
  settleGripSign(fit, { ...grip, automatic: false });
  assert.deepEqual(fit.positions, before);
});
test('a true observation gap or an edit prevents fitting a lens crossing', () => {
  for (const cause of ['missing', 'edited', 'manual']) {
    const fit = shot({ crossing: true }),
      before = fit.positions.slice();
    const f = fit.frames[fit.start + 16];
    if (cause === 'missing') delete f.image;
    if (cause === 'edited') f.poseEdited = true;
    if (cause === 'manual') f.weaponAngle = 120;
    settleGripSign(fit, grip);
    assert.deepEqual(fit.positions, before);
  }
});

test('a lens refit cannot force a depth jump into an untouched neighbouring sample', () => {
  const fit = shot({ crossing: true });
  // A conflicting depth estimate at the edge of the local trial would
  // propagate out through a fixed neighbour. Decline the whole refit.
  const k = at(fit.start + 5),
    a = 197 * rad,
    span = Math.sqrt(1 - 0.99 ** 2);
  fit.positions.set([span * Math.cos(a), span * Math.sin(a), -0.99], k);
  const before = fit.positions.slice();
  settleGripSign(fit, grip);
  assert.deepEqual(fit.positions, before);
});
