import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { validateBytes } from 'gltf-validator';
import { packLandmarks } from '../apps/studio/retarget.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import { composeGraph, emptyGraph } from '../apps/studio/state-graph.js';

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
const ground = (pose) =>
  Math.min(...pose.joints.flatMap((j, i) => (j.foot ? [j.p.y, pose.joints[i + 1].p.y] : [])));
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

  test('Default physics balances a turning flight and leaves the source overlay intact ' + label, () => {
    const frames = clip((t) =>
      actor({
        lift: Math.max(0, 0.31 - 4.905 * (t - 1) ** 2),
        yaw: 0.25 * Math.sin(10 * t),
        x: 0.25 * Math.sin(12 * t),
      }),
    );
    const raw = capture(frames, acting, { physics: false });
    const solved = capture(frames, acting);
    assert.deepEqual(solved.before, raw.track.positions);
    assert.deepEqual(solved.times, raw.times);
    assert.equal(solved.correction.flights, 1);
    assert.equal(solved.correction.spins, 1);
    assert.match(solved.quality.message, /Flight balanced/);
    checkBones(solved);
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

test('A saved video take drives a renamed custom rig and a four-legged target without another tracking pass', async () => {
  const frames = clip((t) =>
    actor({
      arm: 1.25 * Math.cos(t * Math.PI),
      step: Math.sin((t * Math.PI) / 2),
      x: 0.25 * t,
    }),
  );
  const motion = capture(frames, true, { grip: 'forearm' });
  const { sequence } = await openVideoMotion(core, saveVideoMotion(motion, 'Step and reach'));
  const graph = {
    ...emptyGraph(),
    clips: [{ id: 'video', name: 'Step and reach', source: sequence }],
    nodes: [{ id: 'step', clip: 'video', x: 0, y: 0, first: 0, last: sequence.count - 1 }],
    start: 'step',
  };
  const custom = newSkeleton(core, 0, 'Dancer', false);
  custom.design.size = 0.85;
  custom.design.bones[19].name = 'Wrist control';
  custom.design.bones[19].scale = 1.2;
  for (const target of [{ ...custom, acting: true }, fresh(3)]) {
    const { source } = composeGraph(core, { ...graph, target });
    assert.deepEqual(source.times, motion.times);
    assert.equal(source.take.species, target.species);
    checkBones(source);
    const middle = trackedPose(source, 30);
    const pads = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
    assert.ok(middle.joints[pads[0]].p.y > 0.08, 'The advancing hind foot lost its lift');
    if (target.design) {
      assert.equal(middle.joints[19].name, 'Wrist control');
      const measured = vector(trackedPose(motion, 30), 18, 19);
      assert.ok(vector(middle, 18, 19).angleTo(measured) < 1e-4);
      assert.ok(middle.prop.axis.angleTo(measured) < 1e-4);
    } else {
      assert.equal(pads.length, 4);
      assert.ok(middle.joints[pads[3]].p.y > 0.08, 'The opposite forepaw did not follow the lifted foot');
    }
    assert.deepEqual(sequence.track.positions, motion.track.positions);
    assert.deepEqual(sequence.before, motion.before);
  }
});

test('A bad late contact never replaces the first corrected samples or poisons a retry', () => {
  const raw = capture(
    clip(() => actor()),
    false,
    { physics: false },
  );
  const positions = raw.track.positions.slice();
  const anchors = new Float64Array(raw.count * 10);
  anchors[anchors.length - 1] = NaN;
  assert.throws(() => core.guideMocap(positions, anchors), /sample 61/);
  assert.throws(() => core.correctMocap(positions, anchors, 1 / rate), /sample 61/);
  assert.deepEqual(positions, raw.track.positions);
  anchors.fill(0);
  const guide = core.guideMocap(positions, anchors);
  assert.ok(guide.every(Number.isFinite));
  assert.deepEqual(positions, raw.track.positions);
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

test('Reject insufficient evidence, invalid settings and corrupt designs', () => {
  const frames = clip(() => actor());
  assert.throws(() => capture(clip(() => ({}))), /missing poses/);
  assert.throws(() => capture([]), /settings/);
  for (const options of [
    { aspect: 0 },
    { seconds: NaN },
    { smoothing: 1.1 },
    { grip: 'unknown' },
    { forelegs: 'none' },
    { depth: 'yes' },
  ])
    assert.throws(() => capture(frames, false, options), /settings/);
  assert.throws(
    () => videoMotion(core, { ...fresh(), design: {} }, frames, { aspect, seconds: 2 }),
    /Invalid rig/,
  );
});

// Every new performer feature must survive a change of destination,
// including driver renumbering, an unrelated branch and a moved socket.
for (const [species, [name]] of rigs.entries()) {
  for (const custom of [false, true]) {
    test(
      name +
        (custom ? ' custom' : ' stock') +
        ' transfers travel, occlusion, jumps and optional weapon direction',
      async () => {
        const source = custom ? newSkeleton(core, species, 'Custom ' + name, true) : fresh(species);
        if (custom) {
          const { bones } = source.design;
          bones.forEach((b, i) => (b.name = 'Part ' + i));
          source.design.size = 1.15;
          source.design.grip = bones.length;
          bones.push({
            name: 'Carried socket',
            parent: 2,
            source: -1,
            offset: [0.16, 0.08, 0.12],
            scale: 1,
            radius: 0.02,
            mass: 0.2,
          });
        }
        const frames = clip((t, i) => {
          const { image, world } = actor({
            yaw: t * 0.48,
            x: 0.41 * t,
            arm: 1.2 - t,
            step: Math.sin(Math.PI * t) * 0.55,
            lift: Math.max(0, 0.31 - 4.905 * (t - 1) ** 2),
          });
          if (i > 11 && i < 17) for (const id of [14, 25]) image[id].visibility = world[id].visibility = 0.02;
          return {
            image: packLandmarks(image),
            world: packLandmarks(world),
            weapon: [45, 0.88],
            weaponAngle: i === 30 ? 60 : undefined,
          };
        });
        const run = (acting, options = {}) =>
          videoMotion(core, { ...source, acting }, frames, { aspect, seconds: 2, ...options });
        for (const acting of [false, true]) {
          const seq = run(acting);
          assert.equal(seq.weaponFrames, 0);
          assert.equal(seq.take.species, species);
          assert.equal(!!seq.rig.prop, acting);
          if (custom) {
            assert.equal(seq.rig.joints.at(-1).name, 'Carried socket');
            if (acting) assert.equal(seq.rig.prop.joint, source.design.grip);
          }
          assert.ok(seq.recovered > 0);
          assert.ok(seq.correction.ticks >= 240 && seq.correction.normalImpulse > 0);
          assert.deepEqual(seq.before, run(acting, { physics: false }).track.positions);
          assert.ok(ground(trackedPose(seq, 30)) > 0.2);
          assert.ok(ground(trackedPose(seq, 60)) < 1e-5);
          assert.ok(trackedPose(seq, 60).joints[0].p.x - trackedPose(seq, 0).joints[0].p.x > 0.15);
          checkBones(seq);
          const g = await validateBytes(new Uint8Array(bakeTracked(seq)));
          assert.equal(g.issues.numErrors, 0);
        }
        const off = run(true);
        const on = run(true, { grip: 'track' });
        assert.equal(on.weaponFrames, frames.length);
        assert.equal(on.rig.prop.joint, off.rig.prop.joint);
        assert.ok(trackedPose(on, 30).prop.axis.angleTo(new Vector3(0.5, Math.sqrt(0.75), 0)) < 1.2);
        const axis = trackedPose(on, 30).prop.axis;
        assert.ok(Math.abs(Math.atan2(axis.y, axis.x) - Math.PI / 3) < 0.001);
        for (let i = 0; i < frames.length; i++) {
          const stride = (on.rig.joints.length + 1) * 3;
          assert.deepEqual(
            on.before.subarray(i * stride, (i + 1) * stride - 3),
            off.before.subarray(i * stride, (i + 1) * stride - 3),
          );
        }
        if (species >= 2) {
          const arm = run(true, { forelegs: 'arms', grip: 'track' });
          checkBones(arm);
          assert.notDeepEqual(arm.track.positions, on.track.positions);
        }
      },
    );
  }
}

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

test('Video files keep travel, corrections and prop axes independently of in-place targets', async () => {
  const frames = clip((t) => actor({ x: 0.52 * t, arm: t * 1.9, step: Math.sin(5 * t) }));
  for (const physics of [false, true]) {
    const source = capture(frames, true, { physics });
    const bytes = saveVideoMotion(source, 'Turning strike');
    const { name, sequence } = await openVideoMotion(core, bytes);
    assert.equal(name, 'Turning strike');
    assert.equal(sequence.sourceMotion, true);
    assert.deepEqual(sequence.track.positions, source.track.positions);
    assert.deepEqual(sequence.before, source.before);
    assert.deepEqual(sequence.times, source.times);
    assert.deepEqual(bakeTracked(sequence), bakeTracked(source));
    assert.ok(
      Math.abs(trackedPose(sequence, 60).joints[0].p.x - trackedPose(sequence, 0).joints[0].p.x) > 0.5,
    );
  }
});

test('Video file validation checks both pose banks, layout and timeline before playback', async () => {
  const seq = capture(
    clip((t) => actor({ arm: t })),
    true,
  );
  const file = saveVideoMotion(seq, 'Strike');
  const buffer = await file.arrayBuffer();
  const n = new DataView(buffer).getUint32(4, true);
  const start = 8 + 4 * Math.ceil(n / 4);
  const invalid = (x) => assert.rejects(openVideoMotion(core, x));
  await invalid(new Blob());
  await invalid(file.slice(0, -1));
  await invalid(new Blob([file, '!']));
  for (const [offset, value] of [
    [0, 0],
    [4, Infinity],
    [start, NaN],
    [start + 12, 30],
    [start + seq.track.positions.byteLength, Infinity],
  ]) {
    const b = buffer.slice(0);
    new DataView(b).setFloat32(offset, value, true);
    await invalid(new Blob([b]));
  }
  const bytes = buffer.slice(0);
  new Float32Array(bytes, bytes.byteLength - 12, 3).fill(0);
  await invalid(new Blob([bytes]));
  const times = seq.times.slice();
  times[1] *= 0.95;
  assert.throws(() => saveVideoMotion({ ...seq, times }));
  seq.before.fill(NaN, 0, 1);
  assert.throws(() => saveVideoMotion(seq));
});

test('End-on foot reversals keep a continuous heading, preserve pitch and respect cuts', () => {
  const frames = clip((t, i) => {
    const f = actor();
    const direction = i < 30 ? 1 : -1;
    for (const side of [0, 1]) {
      const heel = 29 + side;
      for (const [points, scale] of [
        [f.world, 1],
        [f.image, 0.37],
      ]) {
        points[heel] = { ...points[27 + side] };
        points[heel + 2] = { ...points[heel], z: points[heel].z + direction * 0.16 * scale };
      }
    }
    return f;
  });
  const toe = (motion, i) => vector(trackedPose(motion, i), 6, 7).normalize();
  const motion = capture(frames, false, { physics: false });
  assert.ok(toe(motion, 0).z < -0.9 && toe(motion, 60).z > 0.9);
  for (let i = 1; i < motion.count; i++) {
    assert.ok(toe(motion, i).angleTo(toe(motion, i - 1)) < 0.8, 'Toe turned too quickly at ' + i);
    assert.ok(toe(motion, i).y >= -0.351 && toe(motion, i).y <= 0.451);
  }
  frames[30].cut = true;
  const split = capture(frames, false, { physics: false });
  assert.ok(toe(split, 29).z < -0.9 && toe(split, 30).z > 0.9);
});

test('A visible swing follows the image through a misleading forearm depth estimate', () => {
  const frames = clip((t) => {
    const frame = actor({ arm: 1.4 * Math.cos(Math.PI * t), x: 0.1 * t });
    // The foreshortened 3D estimate tucks the wrist behind the elbow.
    frame.world[16].z += 0.32;
    frame.world[16].x = 0.5 * (frame.world[16].x + frame.world[14].x);
    return frame;
  });
  for (const acting of [false, true]) {
    const motion = capture(frames, acting);
    let peak = 0;
    const errors = frames
      .map(({ image }, i) => {
        const wrist = vector(trackedPose(motion, i), 0, 19);
        const x = ((image[16].x - (image[23].x + image[24].x) / 2) * aspect) / 0.37;
        const y = (image[23].y - image[16].y) / 0.37;
        if (wrist.y < vector(trackedPose(motion, peak), 0, 19).y) peak = i;
        return Math.hypot(wrist.x - x, wrist.y - y);
      })
      .sort((a, b) => a - b);
    assert.ok(Math.abs(peak - 30) <= 1);
    assert.ok(errors[30] < 0.04, 'Median projected error ' + errors[30] + ' peak ' + errors[60]);
  }
});

test('unmarked rapid reversals are limited before clearance without changing the pose', () => {
  const frames = clip((time, i) => ({ ...actor(), weapon: [i % 10 < 5 ? 75 : -62, 0.95] }));
  const solve = (smoothing) => capture(frames, true, { grip: 'track', smoothing });
  const free = solve(0),
    smoothed = solve(0.35);
  function peak(seq) {
    let high = 0,
      prev;
    for (let i = 0; i < seq.count; i++) {
      const axis = new Vector3().fromArray(seq.before, i * 75 + 72);
      if (prev) high = Math.max(high, axis.angleTo(prev) * rate);
      prev = axis;
    }
    return high;
  }
  assert.ok(peak(free) > 16);
  assert.ok(peak(smoothed) <= 16.00001);
  checkBones(smoothed);
});
