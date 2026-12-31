import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverSecondaryGrip } from '../apps/studio/video-secondary-grip.js';
import { applyWeaponTrack, weaponTracker } from '../apps/studio/video-weapon.js';

const rad = Math.PI / 180;
const offset = (i) => i * 75 + 72;
const point = (x, y, visibility = 1) => ({ x, y, visibility });

test('the second palm is a separate automatic cue and a rescan clears it', () => {
  const width = 180,
    height = 150;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 73; y <= 77; y++) data.fill(255, 4 * (y * width + 45), 4 * (y * width + 150));
  const ctx = { canvas: { width, height }, getImageData: () => ({ data }) };
  const track = weaponTracker(ctx, 'standard', 30);
  const image = {
    11: point(0.25, 0.25),
    12: point(0.45, 0.25),
    13: point(0.1, 0.5),
    15: point(0.25, 0.5),
    16: point(0.18, 0.2, 0.1),
    23: point(0.25, 0.72),
    24: point(0.45, 0.72),
  };
  const frame = { time: 0, image };
  assert.equal(track(image, frame), undefined);
  assert.ok(frame.otherPalm[1] > 0.35);
  assert.ok(Math.cos(frame.otherPalm[0] * rad) > 0.99);
  track(undefined, frame);
  assert.equal(frame.otherPalm, undefined);
  image[16] = point(0.25, 0.5, 0.31);
  assert.ok(track(image, frame)[1] > 0.35);
  assert.ok(frame.otherPalm[1] > 0.35);
  image[15] = point(0.03, 0.5);
  assert.ok(track(image, frame)[1] > 0.35);
  assert.equal(frame.otherPalm, undefined);
  image[15] = point(0.25, 0.5);
  image[16] = point(0.25, 0.5);
  assert.ok(track(image, frame)[1] > 0.35);
  assert.equal(frame.otherPalm, undefined);
});

function shot(reverse = false, sign = 1) {
  const start = 2,
    end = 44,
    rate = 30,
    positions = new Float32Array(46 * 75);
  const frames = Array.from({ length: 46 }, (_, i) => {
    const hidden = i >= 10 && i < 36;
    const expected = (360 + sign * (i - 20) * 2) % 360;
    const prior = (expected + (hidden ? 145 : 0)) * rad;
    const dir = reverse ? -1 : 1;
    positions.set([dir * Math.cos(prior), dir * Math.sin(prior), 0], offset(i));
    const image = { 15: point(0.2 + i * 0.01, 0.42), 16: point(0.5, 0.4, hidden ? 0.1 : 1) };
    const cue = Float32Array.of(expected, 0.5, 126, 0.3);
    const world = { 15: { x: -0.4, y: 0, z: 0 }, 16: { x: 0.4, y: 0, z: 0 } };
    return { image, world, time: i / rate, expected, ...(hidden ? { otherPalm: cue } : { weapon: cue }) };
  });
  return { frames, positions, stride: 75, start, end, rate, reverse, aspect: 1 };
}

test('a moving shaft crosses the angle seam while one wrist is hidden', () => {
  for (const reverse of [false, true])
    for (const sign of [1, -1]) {
      const input = shot(reverse, sign),
        { frames, positions: p } = input;
      const before = p.slice();
      // The stronger line at the crossing is inconsistent with the motion.
      frames[22].otherPalm = Float32Array.of(121, 0.7);
      assert.equal(recoverSecondaryGrip(input), 25);
      for (const [i, f] of frames.entries()) {
        const k = offset(i);
        assert.deepEqual(p.slice(i * 75, k), before.slice(i * 75, k));
        if (!f.otherPalm) {
          assert.deepEqual(p.slice(k, k + 3), before.slice(k, k + 3));
          continue;
        }
        assert.ok(Math.abs(Math.hypot(...p.slice(k, k + 3)) - 1) < 1e-6);
        const delta = Math.atan2(p[k + 1], p[k]) - f.expected * rad;
        assert.ok((reverse ? -1 : 1) * Math.cos(delta) > 0.9999);
      }
    }
});

test('the production tracker accepts the secondary path only in the measured gap', () => {
  const active = shot(),
    control = shot();
  for (const f of control.frames) delete f.otherPalm;
  const count = applyWeaponTrack(control);
  assert.equal(applyWeaponTrack(active), count + 26);
  for (const [i, f] of active.frames.entries()) {
    const k = offset(i),
      p = active.positions;
    if (!f.otherPalm) assert.deepEqual(p.slice(k, k + 3), control.positions.slice(k, k + 3));
    else assert.ok(Math.cos(Math.atan2(p[k + 1], p[k]) - f.expected * rad) > 0.9999);
  }
});

test('a weak primary flicker cannot interrupt a moving shaft or count the same sample twice', () => {
  const input = shot();
  for (let i = 16; i < 26; i++) {
    const f = input.frames[i];
    f.image[16].visibility = 0.31;
    f.weapon = Float32Array.of(120, 0.45);
  }
  assert.equal(recoverSecondaryGrip(input), 16);
  for (let i = 10; i < 36; i++) {
    const k = offset(i);
    const angle = Math.atan2(input.positions[k + 1], input.positions[k]);
    assert.ok(Math.cos(angle - input.frames[i].expected * rad) > 0.9999);
  }
});

test('a fixed rail, unconfirmed end, visible primary, edits and broken observations never authorize a rescue', () => {
  for (const edit of [
    (f) =>
      f.forEach((r) => {
        if (r.otherPalm) r.otherPalm = [0, 0.8];
      }),
    (f) =>
      f.forEach((r) => {
        if (r.weapon) r.weapon = [180, 0.8];
      }),
    (f) =>
      f.forEach((r) => {
        if (r.weapon) delete r.weapon;
      }),
    (f) => f.forEach((r) => (r.image[16].visibility = 1)),
    (f) => f.forEach((r) => (r.image[15].visibility = 0.1)),
    (f) => f.forEach((r) => (r.image[15].x = 0.03)),
    (f) => f.forEach((r) => (r.image[15].y = 0.96)),
    (f) =>
      f.forEach((r) => {
        if (r.otherPalm) r.weapon = [180, 0.8];
      }),
    (f) =>
      f.forEach((r) => {
        if (r.otherPalm) r.otherPalm[1] = 0.27;
      }),
    (f) => (f[32].weaponAngle = 0),
    (f) => (f[22].poseEdited = true),
    (f) => (f[23].cut = true),
    (f) => (f[25].time += 0.1),
    (f) => (f[22].otherPalm[1] = NaN),
    (_, p) => (p[offset(21)] = Infinity),
  ]) {
    const input = shot();
    edit(input.frames, input.positions);
    const before = input.positions.slice();
    assert.equal(recoverSecondaryGrip(input), 0);
    assert.deepEqual(before, input.positions);
  }
});
