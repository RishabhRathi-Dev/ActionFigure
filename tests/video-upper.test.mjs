import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { detectJumps } from '../apps/studio/recording.js';
import { landmark, packLandmarks } from '../apps/studio/retarget.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import { upperFrames } from '../apps/studio/video-upper.js';

const core = new Core(readFileSync('build/studio.wasm'));
const aspect = 16 / 9;
const options = { mode: 'upper', aspect, seconds: 1 };

// Project only what a close-up records. The hips, if present, are
// optional observations independent of the actor's striking arm.
function actor(
  i,
  { hips = false, shouldersOnly = false, yaw = 0, ratio = aspect, scale = 0.62, lift = 0 } = {},
) {
  const world = [];
  const image = [];
  function point(id, x, y, z) {
    world[id] = { x, y, z, visibility: 1 };
    image[id] = {
      x: 0.48 + ((x + 0.01 * i) * scale) / ratio,
      y: 0.35 + (y - lift) * scale,
      z: (z * scale) / ratio,
      visibility: 1,
    };
  }
  for (const side of [0, 1]) {
    const sign = side ? -1 : 1;
    const x = sign * 0.206 * Math.cos(yaw),
      z = sign * 0.206 * Math.sin(yaw);
    point(11 + side, x, 0, z);
    if (shouldersOnly) continue;
    const elbow = x + sign * 0.24;
    point(13 + side, elbow, 0.19, z);
    const swing = side ? -1 + (2 * i) / 30 : 0.6;
    point(15 + side, elbow + sign * 0.273 * Math.cos(swing), 0.19 + 0.273 * Math.sin(swing), z);
    if (hips) point(23 + side, sign * 0.106, 0.46, 0);
  }
  return { time: 4 + i / 30, image, world };
}
const clip = (options) => Array.from({ length: 31 }, (_, i) => actor(i, options));
const packed = ({ image, world, ...fields }) => ({
  ...fields,
  image: packLandmarks(image),
  world: packLandmarks(world),
});
const clearance = (pose) =>
  Math.min(...pose.joints.flatMap((b, i) => (b.foot ? [b.p.y, pose.joints[i + 1].p.y] : [])));

test('upper-body evidence keeps edits, time, cuts and weapons without changing the detector bank', () => {
  const frame = {
    ...actor(4, { hips: true }),
    cut: true,
    weaponAngle: 117,
    weapon: new Float32Array([117, 0.8]),
  };
  const original = structuredClone(frame);
  const [plain, stored, missing, empty] = upperFrames(
    [frame, packed(frame), { time: 5, cut: true }, null],
    aspect,
  );
  assert.deepEqual(plain, stored);
  assert.deepEqual(frame, original);
  assert.equal(plain.cut, true);
  assert.equal(plain.time, frame.time);
  assert.equal(plain.weaponAngle, 117);
  assert.deepEqual(plain.weapon, frame.weapon);
  assert.equal(missing.cut, true);
  assert.equal(missing.time, 5);
  assert.equal(missing.world, undefined);
  assert.equal(empty.image, undefined);
  for (const bank of ['image', 'world']) {
    const from = packLandmarks(frame[bank]);
    assert.ok(plain[bank] instanceof Float32Array);
    for (const id of [11, 12, 13, 14, 15, 16, 23, 24])
      assert.deepEqual(landmark(plain[bank], id), landmark(from, id));
  }
  assert.throws(() => upperFrames([frame], Infinity), /upper-body/);
});

test('a missing hip uses the visible side, and cropped hips use shoulder orientation and screen scale', () => {
  for (const ratio of [9 / 16, 16 / 9]) {
    const frame = actor(0, { hips: true, ratio });
    frame.image[24].y = 1.2;
    frame.world[24].x = 5;
    const [one] = upperFrames([frame], ratio);
    assert.equal(landmark(one.world, 23).visibility, 1);
    assert.ok(Math.abs(landmark(one.world, 24).x + 0.106) < 1e-6);
    assert.ok(Math.abs(landmark(one.image, 24).x - (0.48 - (0.106 * 0.62) / ratio)) < 1e-6);
    const profile = actor(0, { ratio, yaw: Math.PI / 2 });
    const [turned] = upperFrames([profile], ratio);
    assert.ok(Math.abs(landmark(turned.world, 23).z - 0.106) < 1e-6);
    assert.ok(Math.abs(landmark(turned.image, 23).y - (0.35 + 0.46 * 0.62)) < 1e-6);
    assert.ok(landmark(turned.world, 25).x > landmark(turned.world, 23).x);
  }
});

test('moving knees and already marked feet never become measured evidence in upper-body mode', () => {
  const frames = clip({ hips: true });
  const original = structuredClone(frames);
  for (const [i, f] of frames.entries())
    for (let j = 25; j <= 32; ++j) {
      f.image[j] = { x: 0.45, y: 0.92, z: 0, visibility: 1 };
      f.world[j] = { x: Math.sin(i + j), y: Math.cos(i - j), z: 1, visibility: 1 };
    }
  const filtered = upperFrames(frames, aspect);
  assert.deepEqual(filtered, upperFrames(original, aspect));
  assert.deepEqual(detectJumps(filtered, 1, 1), []);
  for (let j = 25; j <= 32; ++j) assert.equal(landmark(filtered[0].image, j).visibility, 0);
  const measured = videoMotion(core, fresh(), frames, options);
  assert.deepEqual(measured.track.positions, videoMotion(core, fresh(), original, options).track.positions);
  assert.equal(measured.correction.plants, 0);
});

test('shoulders alone support playback through a missing frame, and only manual marks add flight', () => {
  const frames = Array.from({ length: 31 }, (_, i) =>
    actor(i, {
      shouldersOnly: true,
      lift: Math.max(0, 0.22 - 4.905 * (i / 30 - 0.5) ** 2),
    }),
  );
  frames[5] = { time: frames[5].time };
  for (const species of rigs.keys())
    for (const acting of [false, true]) {
      const take = { ...fresh(species), acting };
      const standing = videoMotion(core, take, frames, options);
      assert.equal(standing.quality.missed, 1);
      assert.ok(Math.abs(clearance(trackedPose(standing, 15))) < 1e-5);
      const jump = videoMotion(core, take, frames, { ...options, jumps: [{ apex: 0.5, lift: 1 }] });
      assert.ok(clearance(trackedPose(jump, 15)) > 0.1);
      assert.ok(Math.abs(clearance(trackedPose(jump, 30))) < 1e-5);
    }
});

test('the default base holds every pad and toe through strong shoulder turns and resets at cuts', () => {
  // Turning a quadruped's whole trunk can carry the foreleg mount beyond
  // its reach. Check drift and speed even when both hind feet stay put.
  const frames = Array.from({ length: 62 }, (_, i) => {
    const k = i % 31;
    const yaw = (i < 31 ? 1 : -1) * Math.PI * (k / 30 - 0.5);
    return { ...actor(k, { yaw }), time: i / 30, cut: i === 31 };
  });
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const take = custom ? newSkeleton(core, species, 'Turning', true) : fresh(species);
        if (custom) take.design.size = 2;
        const seq = videoMotion(core, { ...take, acting }, frames, { ...options, seconds: 61 / 30 });
        const pads = seq.rig.joints.flatMap((joint, j) => (joint.foot ? [j, j + 1] : []));
        const distance = (a, b, j) =>
          Math.hypot(a.joints[j].p.x - b.joints[j].p.x, a.joints[j].p.z - b.joints[j].p.z);
        for (const start of [0, 31]) {
          const first = trackedPose(seq, start);
          let last = first;
          for (let i = start + 1; i <= start + 30; ++i) {
            const p = trackedPose(seq, i);
            for (const j of pads) {
              assert.ok(distance(p, first, j) < 0.001, rigs[species][0] + ' pad drift');
              assert.ok(30 * distance(p, last, j) < 0.01, rigs[species][0] + ' pad speed');
            }
            last = p;
          }
          if (!custom) {
            const joint = seq.rig.joints.findIndex(
              (b) => b.name === (species < 2 ? 'Left shoulder' : 'Head'),
            );
            assert.ok(distance(first, last, joint) > 0.01, rigs[species][0] + ' lost the upper turn');
          }
        }
        assert.ok(distance(trackedPose(seq, 0), trackedPose(seq, 31), pads[0]) > 0.02);
      }
});

test('a cropped strike retargets to all stock and pruned rigs with and without props', () => {
  const frames = clip().map(packed);
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const take = custom ? newSkeleton(core, species, 'Shoulder capture', true) : fresh(species);
        const seq = videoMotion(core, { ...take, acting }, frames, { ...options, partialTravel: true });
        assert.equal(seq.count, frames.length);
        assert.match(seq.quality.message, /Legs estimated/i);
        assert.equal(seq.correction.plants, 0);
        assert.ok(seq.track.positions.every(Number.isFinite));
        for (let i = 0; i < seq.count; i++) {
          const p = trackedPose(seq, i);
          assert.equal(!!p.prop, acting);
          if (acting) assert.ok(Math.abs(p.prop.axis.length() - 1) < 1e-6);
          assert.ok(Math.abs(clearance(p)) < 1e-4);
          for (const [j, b] of p.joints.entries()) {
            if (!j) continue;
            const distance = (joints) => joints[j].p.distanceTo(joints[b.parent].p);
            assert.ok(Math.abs(distance(seq.rig.joints) - distance(p.joints)) < 2e-6);
          }
        }
        const first = trackedPose(seq, 0),
          last = trackedPose(seq, seq.count - 1);
        assert.ok(last.joints[0].p.x - first.joints[0].p.x > 0.04);
        if (!species && !custom) {
          const arm = (p) => p.joints[19].p.y - p.joints[18].p.y;
          assert.ok(arm(first) - arm(last) > 0.35);
        }
      }
});
