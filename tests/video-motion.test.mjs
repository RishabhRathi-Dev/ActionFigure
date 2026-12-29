import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { packLandmarks } from '../apps/studio/retarget.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { videoMotion } from '../apps/studio/video-motion.js';

const core = new Core(readFileSync('build/studio.wasm'));
const aspect = 16 / 9;
const rate = 30;
const up = new Vector3(0, 1, 0);

// An independent actor in metres, facing the camera. Anatomical left is
// screen right. Rotate the shoulders independently of the hips and project
// the same landmarks onto a wide image with a moving pelvis.
function actor({ yaw = 0, arm = 0, step = 0, x = 0, lift = 0, scale = 0.37 } = {}) {
  const points = [];
  for (const side of [0, 1]) {
    const s = side ? -1 : 1;
    const shoulder = new Vector3(s * 0.206, 0.46, 0).applyAxisAngle(up, yaw);
    const elbow = shoulder.clone().add(new Vector3(s * 0.24, -0.19, 0));
    const angle = side ? arm : -0.7;
    points[11 + side] = shoulder;
    points[13 + side] = elbow;
    points[15 + side] = elbow
      .clone()
      .add(new Vector3(s * 0.273 * Math.cos(angle), 0.273 * Math.sin(angle), 0));
    const hip = new Vector3(s * 0.106, 0, 0);
    const thigh = 0.15 + (side ? 0 : step);
    const knee = hip.clone().add(new Vector3(0, -0.466 * Math.cos(thigh), 0.466 * Math.sin(thigh)));
    points[23 + side] = hip;
    points[25 + side] = knee;
    points[27 + side] = knee.clone().add(new Vector3(0, -0.456, -0.069));
    points[7 + side] = new Vector3(s * 0.075, 0.71, 0).applyAxisAngle(up, yaw);
  }
  points[0] = new Vector3(0, 0.69, 0.105).applyAxisAngle(up, yaw);
  const world = points.map((p) => ({ x: p.x, y: -p.y, z: -p.z, visibility: 1 }));
  const image = world.map((p) => ({
    x: 0.5 + ((x + p.x) * scale) / aspect,
    y: 0.5 + (p.y - lift) * scale,
    z: (p.z * scale) / aspect,
    visibility: 1,
  }));
  return { world, image };
}

function clip(at) {
  return Array.from({ length: 61 }, (_, i) => ({ time: 12 + i / rate, ...at(i / rate, i) }));
}

function capture(frames, acting = false, options = {}) {
  // Exercise the exact packed layout retained by the browser.
  const packed = frames.map(({ world, image, ...info }) => ({
    ...info,
    world: packLandmarks(world),
    image: packLandmarks(image),
  }));
  return videoMotion(core, { ...fresh(), acting }, packed, { aspect, seconds: 2, ...options });
}

const vector = (pose, a, b) => pose.joints[b].p.clone().sub(pose.joints[a].p);
const ground = (pose) => Math.min(...[6, 7, 15, 16].map((i) => pose.joints[i].p.y));
function checkBones(sequence) {
  const rest = sequence.rig.joints;
  for (let i = 0; i < sequence.count; i++) {
    const pose = trackedPose(sequence, i);
    for (let j = 1; j < rest.length; j++) {
      const parent = rest[j].parent;
      const length = rest[j].p.distanceTo(rest[parent].p);
      assert.ok(Math.abs(vector(pose, parent, j).length() - length) < 1e-6, rest[j].name + ' at sample ' + i);
    }
    assert.ok(ground(pose) >= -1e-6);
    if (pose.prop) assert.ok(Math.abs(pose.prop.axis.length() - 1) < 1e-6);
  }
}

for (const acting of [false, true]) {
  const label = acting ? 'with a sword' : 'unarmed';
  test('Guided contacts keep an independent original and preserve the strike ' + label, () => {
    const frames = clip((t) => actor({ arm: 1.1 * Math.cos(t * Math.PI), x: 0.012 * Math.sin(t * 4) }));
    frames[18].world[16].z = NaN;
    const raw = capture(frames, acting, { physics: false });
    const result = capture(frames, acting);
    assert.equal(raw.before, undefined);
    assert.equal(raw.correction, undefined);
    assert.deepEqual(result.before, raw.track.positions);
    assert.deepEqual(result.times, raw.times);
    assert.notEqual(result.before.buffer, result.track.positions.buffer);
    assert.ok(result.correction.ticks >= 240);
    assert.ok(result.correction.normalImpulse > 0);
    assert.ok(result.correction.plants > 0);
    for (let i = 0; i < result.count; i++) {
      const a = trackedPose(result, i);
      const b = trackedPose(raw, i);
      assert.ok(vector(a, 18, 19).angleTo(vector(b, 18, 19)) < 1e-5);
    }
    checkBones(result);
  });
  test('Video motion follows the opening guard, strike, half turn and advancing step ' + label, () => {
    const frames = clip((t) =>
      actor({
        x: 0.4 * (t - 1),
        yaw: (Math.PI * t) / 2,
        arm: 1.3 - 1.2 * t,
        step: Math.sin((Math.PI * t) / 2),
      }),
    );
    const motion = capture(frames, acting, { grip: 'forearm' });
    assert.equal(motion.quality.warning, false, motion.quality.message);
    const first = trackedPose(motion, 0),
      middle = trackedPose(motion, 30),
      last = trackedPose(motion, 60);
    assert.equal(Boolean(first.prop), acting);
    assert.ok(Math.abs(last.joints[0].p.x - first.joints[0].p.x - 0.8) < 0.05);
    assert.ok(middle.joints[5].p.y - middle.joints[14].p.y > 0.2, 'The raised leg was planted');
    assert.ok(
      vector(first, 17, 8).x > 0.38 && vector(middle, 17, 8).z < -0.38 && vector(last, 17, 8).x < -0.38,
    );
    assert.ok(vector(middle, 12, 3).x > 0.2, 'Hip rotation should not mirror the shoulder turn');
    for (const [i, frame] of frames.entries()) {
      const pose = trackedPose(motion, i);
      const arm = vector(pose, 18, 19);
      const elbow = frame.image[14],
        wrist = frame.image[16];
      const measured = new Vector3((wrist.x - elbow.x) * aspect, elbow.y - wrist.y, 0);
      if (acting) {
        assert.equal(pose.prop.joint, 20);
        assert.ok(arm.angleTo(pose.prop.axis) < 1e-5);
      }
      assert.ok(arm.setZ(0).angleTo(measured) < 0.1, 'Wrong projected forearm at sample ' + i);
    }
    checkBones(motion);
  });

  test('Video motion recovers flight height, timing and landing ' + label, () => {
    const frames = clip((t) => actor({ lift: Math.max(0, 0.31 - 4.905 * (t - 1) ** 2) }));
    const motion = capture(frames, acting);
    const heights = frames.map((_, i) => ground(trackedPose(motion, i)));
    assert.equal(heights.indexOf(Math.max(...heights)), 30);
    assert.ok(Math.abs(heights[30] - 0.31) < 0.04);
    assert.ok(heights[20] < 1e-6 && heights[40] < 1e-6 && heights.at(-1) < 1e-6);
    checkBones(motion);
  });
}

test('A bad late contact never replaces the first corrected samples or poisons a retry', () => {
  const raw = capture(
    clip(() => actor()),
    false,
    { physics: false },
  );
  const positions = raw.track.positions.slice();
  const anchors = new Float64Array(raw.count * 10);
  anchors[anchors.length - 1] = NaN;
  assert.throws(() => core.correctMocap(positions, anchors, 1 / rate), /sample 61/);
  assert.deepEqual(positions, raw.track.positions);
  anchors.fill(0);
  assert.throws(() => core.correctMocap(positions, anchors, Infinity), /Invalid/);
  assert.throws(() => core.correctMocap(positions, anchors.subarray(1), 1 / rate), /Invalid/);
  assert.ok(core.correctMocap(positions, anchors, 1 / rate).ticks > 0);
  assert.ok(positions.every(Number.isFinite));
});

test('A scale increase advances the rig in depth only when enabled', () => {
  const frames = clip((t) => actor({ scale: 0.3 + 0.07 * t }));
  const moving = capture(frames),
    fixed = capture(frames, false, { depth: false });
  assert.ok(trackedPose(moving, 60).joints[0].p.z > 0.6);
  assert.equal(fixed.before[60 * 72 + 2], 0);
  assert.ok(Math.abs(trackedPose(fixed, 60).joints[0].p.z) < 1e-6);
});

test('Cropped limbs warn even at full confidence, and sparse missing poses are filled within each shot', () => {
  const frames = clip((_, i) => actor(i < 30 ? { arm: 1.2 } : { arm: -1.2, x: 0.6 }));
  frames[5].image[27].y = 1.1;
  frames[8].image[16].x = -0.1;
  for (const i of [0, 21, 29, 30, 60]) frames[i] = { time: frames[i].time };
  frames[30].cut = true;
  const motion = capture(frames, true, { smoothing: 1, grip: 'both' });
  assert.equal(motion.quality.missed, 5);
  assert.equal(motion.quality.cropped, 1);
  assert.equal(motion.quality.hands, 1);
  assert.ok(motion.quality.warning);
  assert.match(motion.quality.message, /Split at cuts/);
  assert.ok(vector(trackedPose(motion, 29), 18, 19).y > 0.24);
  assert.ok(vector(trackedPose(motion, 30), 18, 19).y < -0.24);
  const next = trackedPose(motion, 30);
  assert.equal(next.joints[0].p.x, 0);
  assert.ok(vector(next, 20, 11).angleTo(next.prop.axis) < 1e-5);
  checkBones(motion);
});

test('A missing frame between opposite wrist directions cannot collapse the hand or sword', () => {
  const frames = clip((_, i) => actor({ arm: i < 30 ? Math.PI / 2 : -Math.PI / 2 }));
  frames[30] = { time: frames[30].time };
  for (const smoothing of [0, 1]) {
    const motion = capture(frames, true, { smoothing });
    assert.equal(motion.quality.missed, 1);
    assert.ok(vector(trackedPose(motion, 0), 19, 20).y > 0);
    assert.ok(vector(trackedPose(motion, 60), 19, 20).y < 0);
    checkBones(motion);
  }
});

test('Reject insufficient evidence, invalid settings and incompatible rigs', () => {
  const frames = clip(() => actor());
  assert.throws(() => capture(clip(() => ({}))), /missing poses/);
  assert.throws(() => capture([]), /settings/);
  for (const options of [{ aspect: 0 }, { seconds: NaN }, { smoothing: 1.1 }, { grip: 'unknown' }])
    assert.throws(() => capture(frames, false, options), /settings/);
  for (const source of [fresh(1), { ...fresh(), design: {} }])
    assert.throws(() => videoMotion(core, source, frames, { aspect, seconds: 2 }), /stock Human/);
});

test('One tucked ankle can be uncertain, but two uncertain ankles cannot trigger flight', () => {
  const frames = clip((t) => actor({ lift: Math.max(0, 0.31 - 4.905 * (t - 1) ** 2) }));
  for (const frame of frames) frame.image[27].visibility = 0.52;
  assert.ok(ground(trackedPose(capture(frames), 30)) > 0.24);
  for (const frame of frames) frame.image[28].visibility = 0.52;
  assert.ok(ground(trackedPose(capture(frames), 30)) < 1e-6);
});

test('Tall jumps use sufficient support time and a manual lift respects clipped boundaries', () => {
  const frames = clip((t) => actor({ lift: Math.max(0, 0.7 - 4.905 * (t - 1) ** 2) }));
  const tall = capture(frames);
  assert.ok(Math.abs(ground(trackedPose(tall, 30)) - 0.7) < 0.05);
  const manual = capture(frames, false, { jumps: [{ apex: 1, lift: 0.5 }] });
  assert.ok(Math.abs(ground(trackedPose(manual, 30)) - 0.35) < 0.04);
  const clipped = capture(frames, false, { jumps: [{ apex: 0.1, lift: 1.5 }] });
  assert.ok(ground(trackedPose(clipped, 0)) < 1e-6);
  assert.ok(ground(trackedPose(clipped, 3)) < 0.05);
});

test('Isolated detector snaps and a stale first pose cannot displace the whole shot', () => {
  const frames = clip((_, i) => actor({ arm: i === 27 ? Math.PI : 0, x: i === 0 ? -0.7 : 0 }));
  frames[1] = { time: frames[1].time };
  const seq = capture(frames, true, { smoothing: 0.1 });
  assert.equal(seq.quality.missed, 2);
  assert.ok(Math.abs(trackedPose(seq, 0).joints[0].p.x - trackedPose(seq, 60).joints[0].p.x) < 1e-4);
  assert.ok(vector(trackedPose(seq, 27), 18, 19).x < -0.25);
  checkBones(seq);
});

test('Adaptive grip uses the thumb side of the palm when the other hand is out of reach', () => {
  const frames = clip(() => actor());
  for (const { world, image } of frames) {
    for (const [id, y] of [
      [18, 0.03],
      [20, -0.03],
      [22, -0.04],
    ]) {
      world[id] = { ...world[16], x: world[16].x - 0.08, y: world[16].y + y };
      image[id] = { ...image[16], x: image[16].x - (0.08 * 0.37) / aspect, y: image[16].y + y * 0.37 };
    }
  }
  for (const grip of ['hand', 'adaptive']) {
    const seq = capture(frames, true, { grip });
    assert.ok(trackedPose(seq, 30).prop.axis.y > 0.99);
    checkBones(seq);
  }
});
