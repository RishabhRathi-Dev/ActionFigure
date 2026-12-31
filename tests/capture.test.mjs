import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh, rigs, defaults } from '../apps/studio/core.js';
import { retarget, captureStep } from '../apps/studio/retarget.js';
import { followPatch, markPatch } from '../apps/studio/point-track.js';
import { correctLandmark } from '../apps/studio/video-track.js';

const core = new Core(readFileSync('build/studio.wasm'));
const sine = (i) => Math.sin((i * Math.PI) / 8);
const marker = Array.from({ length: 16 }, (_, i) => ({
  pair: [
    { x: 30, y: 50 },
    { x: 90, y: 50 - 3 * sine(i) },
  ],
}));

function person(i) {
  const world = Array.from({ length: 33 }, () => ({ visibility: 0, x: 0, y: 0, z: 0 }));
  const set = (n, x, y, z) => {
    world[n] = { x, y, z, visibility: 0.98 };
  };
  for (const side of [0, 1]) {
    const s = side === 0 ? 1 : -1;
    set(7 + side, 0.06 * s, -0.74, 0);
    set(11 + side, 0.2 * s, -0.51, 0);
    set(13 + side, 0.28 * s, -0.21, -0.04 * s * sine(i));
    set(15 + side, 0.28 * s, 0.03, -0.15 - 0.07 * s * sine(i));
    set(23 + side, 0.13 * s, 0, 0);
    set(25 + side, 0.13 * s, 0.43, -0.08 + 0.04 * s * sine(i));
    set(27 + side, 0.13 * s, 0.84, 0.05 * s * sine(i));
  }
  return { world, image: world.map((p) => ({ ...p, x: 0.5 + p.x / 3, y: 0.5 + p.y / 2 })) };
}
const samples = Array.from({ length: 16 }, (_, i) => person(i));
const settings = { mode: 'body', blend: 0.35, seconds: 1.08 };
for (const [id, [name]] of rigs.entries())
  for (const acting of [false, true]) {
    test('Capture, retarget and replay ' + name + (acting ? ' loaded' : ' empty'), () => {
      const source = { ...fresh(id), acting };
      core.load(source);
      const seconds = core.sample(0).duration;
      const original = structuredClone(source);
      for (const [mode, frames] of [
        ['body', samples],
        ['side', marker],
      ]) {
        const joint = core.rigTemplate(id).bones.findIndex((b) => b.name === 'Head');
        const result = retarget(core, source, frames, {
          ...settings,
          mode,
          joint,
          relative: mode === 'side' || id !== 0,
          seconds,
        });
        if (mode === 'body') assert.equal(result.refits.length, id < 2 ? 2 : 4);
        assert.equal(result.added, result.channels.length * frames.length);
        assert.ok(result.take.keys.some((k) => Math.hypot(...k.degrees) > 0.1));
        assert.deepEqual(source, original);
        assert.equal(result.take.speed, 1);
        const solved = core.simulate(JSON.parse(JSON.stringify(result.take)));
        assert.equal(solved.frames.length, 121);
        for (const frame of solved.frames) {
          assert.equal(!!frame.prop, acting);
          assert.equal(frame.stats.guide, 0);
          assert.equal(frame.stats.motorWork, 0);
          assert.ok(frame.stats.stretch < 1e-7);
          assert.ok(Number.isFinite(frame.stats.error) && frame.stats.error < 0.1);
          assert.ok(frame.joints.every((j) => j.p.y >= -1e-7));
        }
      }
    });
  }

test('Side and front directions use model axes and remove the parent rotation', () => {
  const source = { ...fresh(), keys: [{ joint: 0, step: 0, degrees: [6, 3, 10] }] };
  for (const mode of ['side', 'front']) {
    const result = retarget(core, source, marker, {
      ...settings,
      mode,
      joint: 1,
      relative: false,
      smoothing: 0,
      blend: 1,
    });
    assert.deepEqual(result.take.keys[0], source.keys[0]);
    for (let i = 0; i < marker.length; i++) {
      const [parent, bone] = core.sample(captureStep(i, marker.length) / 120).joints;
      const actual = bone.p.clone().sub(parent.p).normalize();
      const expected = new Vector3(
        mode === 'side' ? 60 : 0,
        3 * sine(i),
        mode === 'front' ? -60 : 0,
      ).normalize();
      assert.ok(actual.distanceTo(expected) < 1e-9);
    }
  }
});

test('Renamed joints, manual corrections, missed parent and existing keys', () => {
  const design = core.rigTemplate(0);
  design.bones[10].name = 'Gauntlet';
  const source = {
    ...fresh(),
    design,
    physics: { ...defaults, movement: 2 },
    keys: [
      { joint: 10, step: 0, degrees: [0, 0, 4] },
      { joint: 11, step: 10, degrees: [0, 2, 0] },
    ],
  };
  const frames = structuredClone(samples);
  const p = frames[4].world[15];
  const old = p.x;
  assert.ok(correctLandmark(frames[4], 15, frames[4].image[15].x + 0.01, frames[4].image[15].y, 1.5));
  assert.ok(Math.abs(p.x - old - 0.03) < 1e-8);
  frames[0].world[11].visibility = 0;
  const result = retarget(core, source, frames, {
    ...settings,
    mode: 'upper',
    relative: false,
    blend: 1,
    smoothing: 0,
  });
  assert.equal(result.replaced, 1);
  assert.ok(result.channels.includes(10));
  assert.equal(result.take.physics.movement, 0);
  assert.equal(result.take.design.bones[10].name, 'Gauntlet');
  assert.deepEqual(result.take.keys[0], source.keys[1]);
  // The unmeasured elbow must have a deterministic fallback local key, so
  // the wrist still points along the visible forearm on the same sample.
  const { joints } = core.sample(0);
  const direction = joints[10].p.clone().sub(joints[9].p).normalize();
  assert.ok(direction.distanceTo(new Vector3(0.15, -0.24, 0).normalize()) < 1e-8);
});

test('Direct keys, support conflicts, sample budget, timing and unsafe rotations', () => {
  const source = fresh();
  const inputs = { mode: 'front', seconds: 10, joint: 4 };
  const direct = retarget(core, source, marker, { ...inputs, preserveFeet: false });
  assert.equal(direct.take.speed, 0.25);
  assert.deepEqual(direct.channels, [4]);
  assert.throws(() => retarget(core, direct.take, marker, inputs), /Left knee/);
  const fitted = retarget(core, source, marker, { ...inputs, seconds: 0.2 });
  assert.deepEqual(fitted.channels, [3]);
  assert.equal(fitted.take.speed, 2);
  assert.ok(fitted.take.keys.every((k) => Math.hypot(...k.degrees) < 6.1));
  assert.throws(
    () => retarget(core, { ...source, review: { lock: { start: 2, end: 20 } } }, marker, inputs),
    /Unlock/,
  );
  assert.throws(() => retarget(core, source, [{}, {}], settings), /shoulders/);
  assert.throws(() => retarget(core, source, [{}, {}], inputs), /reliable/);
  const keys = Array.from({ length: 250 }, (_, i) => ({
    joint: 18 + Math.floor(i / 120),
    step: i % 120,
    degrees: [0, 0, 0],
  }));
  assert.throws(() => retarget(core, { ...source, keys }, marker, inputs), /256 keys/);
  const flip = [0, 45, 90, 135, 174, 186, 140, 80].map((d) => ({
    pair: [
      { x: 0, y: 0 },
      { x: Math.sin((d * Math.PI) / 180), y: -Math.cos((d * Math.PI) / 180) },
    ],
  }));
  assert.throws(
    () =>
      retarget(core, source, flip, {
        mode: 'side',
        joint: 1,
        relative: true,
        blend: 1,
        smoothing: 0,
        seconds: 1,
      }),
    /flips/,
  );
  assert.deepEqual(core.angles(1, 0.5), [0, 0, 0], 'failed flip check must restore the source take');
});

test('Patch matching rejects flat colours and lost markers and tracks odd pixel shifts', () => {
  const image = (dx, flat = false) => {
    const data = new Uint8ClampedArray(80 * 60 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = 210;
    if (!flat)
      for (let y = 20; y < 40; y++)
        for (let x = 30; x < 50; x++) data[4 * (y * 80 + x + dx) + 1] = ((x * x + 7 * y) * 47) % 256;
    return { width: 80, height: 60, data };
  };
  const p = { x: 40, y: 30 };
  const patch = markPatch(image(0), p);
  assert.throws(() => markPatch(image(0, true), p), /textured/);
  assert.throws(() => markPatch(image(0), { x: 1, y: 4 }), /edge/);
  const hit = followPatch(image(5), patch);
  assert.equal(hit.x, 45);
  assert.equal(hit.y, 30);
  assert.throws(() => followPatch(image(0, true), hit), /lost/);
});
