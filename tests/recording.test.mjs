import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateBytes } from 'gltf-validator';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bakeRecording } from '../apps/studio/glb.js';
import { assess, detectJumps, recordingPose } from '../apps/studio/recording.js';
import { recordMotion } from '../apps/studio/retarget.js';

const core = new Core(readFileSync('build/studio.wasm'));
const seconds = 3.5;

// MediaPipe world landmarks are hip-relative. The image also sees the
// whole body rise and land. End on a different pose and hold it for 0.5 s.
function person(t) {
  const world = Array.from({ length: 33 }, () => ({ visibility: 0 }));
  const reach = Math.min(1, t / 3);
  for (const i of [0, 1]) {
    const side = i ? -1 : 1;
    const set = (index, x, y, z = 0) => {
      world[index + i] = { x: side * x, y, z, visibility: 0.99 };
    };
    set(7, 0.06, -0.74, -0.06 * reach);
    set(11, 0.2, -0.51);
    set(13, 0.28, -0.21, -0.04 * side * reach);
    set(15, 0.28, 0.03, -0.15 - 0.07 * side * reach);
    set(23, 0.13, 0);
    set(25, 0.13, 0.43, -0.08 + 0.04 * side * reach);
    set(27, 0.13, 0.84, 0.05 * side * reach);
  }
  const rise = 0.12 * Math.max(0, 1 - ((t - 1.5) / 0.25) ** 2);
  const image = world.map((p) =>
    p.visibility ? { ...p, x: 0.5 + p.x * 0.4, y: 0.5 + p.y * 0.4 - rise } : p,
  );
  return { world, image };
}
const frames = Array.from({ length: 43 }, (_, i) => person(i / 12));
const options = { mode: 'body', relative: true, blend: 0.4, seconds };

function verifyPhysics(sequence, jumps) {
  const { samples, count, width, peaks, rig } = sequence;
  const [error, slip, peakForce, guide, stretch, peakTime, mass] = peaks;
  assert.equal(count, Math.ceil(rig.duration * 60) + 1);
  assert.equal(width, 8 + 7 * (rig.joints.length + Number(!!rig.prop)));
  assert.equal(samples.length, count * width);
  assert.ok(samples.every(Number.isFinite) && peaks.every(Number.isFinite));
  assert.equal(guide, 0);
  assert.ok(error < 0.003 && slip < 0.002 && stretch < 1e-7);
  assert.ok(mass > 0 && peakTime >= 0 && peakTime <= rig.duration + 1e-10);
  const report = assess(sequence, jumps);
  assert.equal(report.warning, false, report.message);
  assert.equal(report.landed, jumps.length);
  const dt = rig.duration / (count - 1);
  const height = (i) => samples[i * width + 1];
  const acceleration = (i) => (height(i - 1) + height(i + 1) - 2 * height(i)) / dt ** 2;
  for (let i = 0; i < count; ++i) {
    const force = samples[i * width + 3];
    assert.ok(force >= 0 && force <= peakForce);
    assert.equal(samples[i * width + 7], 0);
    if (!i || i === count - 1) {
      assert.ok(force > 0 && recordingPose(sequence, i).stats.contacts > 0);
      continue;
    }
    // The second difference averages several solver ticks. The required
    // upward reaction must fit between zero and the peak over all ticks.
    const reaction = (acceleration(i) + 9.81) * mass;
    assert.ok(reaction >= -1e-5 && reaction <= peakForce + 1e-5, 'Impossible floor force at frame ' + i);
  }
  for (const { apex } of jumps) {
    const i = Math.round(apex / dt);
    const air = recordingPose(sequence, i);
    assert.equal(air.stats.force, 0);
    assert.equal(air.stats.contacts, 0);
    assert.ok(!air.joints.some((j) => j.planted));
    assert.ok(height(i) > height(0) + 0.015);
    assert.ok(Math.abs(acceleration(i) + 9.81) < 1e-5);
  }
}

async function verifyExport(sequence) {
  const { take, count, rig, width, samples } = sequence;
  const bytes = bakeRecording(sequence);
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { asset, scene, animations } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  assert.deepEqual(asset.extras.actionFigureCapture, { version: 1, loop: false });
  assert.equal(animations.length, 1);
  const [clip] = animations;
  const times = clip.tracks[0].times;
  assert.equal(times.length, count);
  assert.equal(clip.duration, Math.fround(rig.duration));
  const nodes = new Map();
  scene.traverse((node) => nodes.set(node.userData.name, node));
  const prop = nodes.get('Prop ' + rigs[take.species][1]);
  assert.equal(!!prop, take.acting);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const actual = new Vector3();
  const checkPose = (i) => {
    const { joints } = recordingPose(sequence, i);
    scene.updateMatrixWorld(true);
    for (const { name, p } of joints) {
      actual.setFromMatrixPosition(nodes.get(name).matrixWorld);
      assert.ok(actual.distanceTo(p) < 3e-6, name + ' at ' + i);
    }
    if (prop) {
      const centre = new Vector3().fromArray(samples, i * width + 8 + joints.length * 7);
      actual.set(0, prop.userData.length / 2, 0).applyMatrix4(prop.matrixWorld);
      assert.ok(actual.distanceTo(centre) < 3e-6, 'Lost grip at ' + i);
    }
  };
  for (const [i, t] of times.entries()) {
    assert.equal(t, Math.fround((i * rig.duration) / (count - 1)));
    mixer.setTime(t);
    checkPose(i);
  }
  mixer.update(1);
  checkPose(count - 1);
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
}

for (const [species, [name, prop]] of rigs.entries()) {
  for (const acting of [false, true]) {
    test(
      name + (acting ? ' with ' + prop : ' bare') + ' plays a recorded jump and holds the landing',
      async () => {
        const source = { ...fresh(species), acting };
        core.load(source);
        const jumps = detectJumps(frames, seconds, core.stance().duration);
        assert.deepEqual(
          jumps.map((j) => j.apex),
          [1.5],
        );
        const { take, track } = recordMotion(core, source, frames, {
          ...options,
          blend: species === 0 ? 0.65 : 0.4,
          jumps,
        });
        assert.deepEqual(source, { ...fresh(species), acting });
        assert.equal(track.rotations.length, 4 * frames.length * track.joints.length);
        assert.equal(take.physics.assisted, false);
        assert.equal(take.physics.muscleOnly, true);
        const sequence = core.solveRecording(take, track);
        assert.equal(sequence.rig.duration, seconds);
        verifyPhysics(sequence, jumps);
        const head = sequence.rig.joints.findIndex((j) => j.name === 'Head');
        for (const target of [false, true]) {
          const first = recordingPose(sequence, 0, target);
          const last = recordingPose(sequence, sequence.count - 1, target);
          assert.ok(last.joints[head].p.distanceTo(first.joints[head].p) > 0.002);
        }
        await verifyExport(sequence);
      },
    );
  }
}

for (const acting of [false, true]) {
  test('Elephant ' + (acting ? 'with tree' : 'bare') + ' stays continuous across five recorded jumps', () => {
    const { take, base } = recordMotion(core, { ...fresh(5), acting }, frames, options);
    const head = base.joints.findIndex((j) => j.name === 'Head');
    const rotations = Array.from({ length: 149 }, (_, i) => {
      const r = 0.1 * Math.sin((2 * Math.PI * 6 * i) / 148);
      return [0, Math.sin(r), 0, Math.cos(r)];
    }).flat();
    const jumps = [
      [0.3, 0.8],
      [3.41, 1],
      [6.65, 1.1],
      [8.63, 0.5],
      [10.57, 1],
    ].map(([apex, lift]) => ({ apex, lift }));
    const sequence = core.solveRecording(take, { seconds: 12.375, joints: [head], rotations, jumps });
    assert.equal(sequence.rig.duration, 12.375);
    verifyPhysics(sequence, jumps);
    // The next launch enters the planner's look-ahead at the six-second boundary.
    const before = recordingPose(sequence, 360);
    const after = recordingPose(sequence, 361);
    assert.equal(before.stats.contacts, 4);
    assert.equal(after.stats.contacts, 4);
    for (const [i, joint] of after.joints.entries()) {
      assert.ok(joint.p.distanceTo(before.joints[i].p) < 0.03, joint.name + ' discontinuity');
    }
  });
}

test('Recording includes both endpoints at minimum, fractional and extended lengths', () => {
  for (const duration of [0.2, 0.201, 120, 130.125]) {
    const intervals = duration === 0.2 ? 1 : Math.round(duration * 30);
    const rows = Array.from({ length: intervals + 1 }, (_, i) => person((duration * i) / intervals));
    const { take, track } = recordMotion(core, fresh(), rows, { ...options, seconds: duration });
    const sequence = core.solveRecording(take, track);
    assert.equal(sequence.rig.duration, duration);
    verifyPhysics(sequence, []);
  }
});

test('Jump detection requires two visible lifted feet, multiple samples and a complete flight', () => {
  for (const change of [
    (f) => {
      f.image[27].visibility = 0;
    },
    (f) => {
      f.image[28].y = frames[0].image[28].y;
    },
    (f, i) => {
      if (i !== 18) f.image = frames[0].image;
    },
  ]) {
    const rows = structuredClone(frames);
    rows.forEach(change);
    assert.deepEqual(detectJumps(rows, seconds, 1.5), []);
  }
  assert.deepEqual(detectJumps(frames.slice(0, 19), 1.5, 1.5), []);
  assert.deepEqual(detectJumps(frames.slice(18), 2, 1.5), []);
});

test('A jump needs support before and after flight to count as a landing', () => {
  const jumps = [{ apex: 1.5, lift: 1 }];
  const { take, track } = recordMotion(core, fresh(), frames, { ...options, jumps });
  const sequence = core.solveRecording(take, track);
  const { width, count, samples } = sequence;
  assert.equal(assess(sequence, jumps).landed, 1);
  for (const [start, end] of [
    [0, 90],
    [90, count],
  ]) {
    const edited = samples.slice();
    for (let i = start; i < end; ++i) {
      edited[i * width + 3] = 0;
      edited[i * width + 4] = 0;
    }
    const report = assess({ ...sequence, samples: edited, supportedLandings: undefined }, jumps);
    assert.equal(report.landed, 0);
    assert.equal(report.warning, true);
  }
});

test('Reject malformed channels, timing and overlapping flights without damaging a solved recording', () => {
  const source = fresh();
  for (const duration of [NaN, 0.199, 86400.001, Infinity]) {
    assert.throws(() => recordMotion(core, source, frames, { ...options, seconds: duration }));
  }
  for (const rows of [[person(0)], [{}, {}], Array(108002).fill(person(0))]) {
    assert.throws(() => recordMotion(core, source, rows, options));
  }
  const { take, track } = recordMotion(core, source, frames, options);
  const previous = core.solveRecording(take, track);
  const saved = previous.samples.slice();
  const jump = { apex: 1.5, lift: 1 };
  for (const patch of [
    { seconds: NaN },
    { seconds: 86401 },
    { seconds: 0 },
    { joints: [] },
    { joints: track.joints.map(() => 1) },
    { rotations: track.rotations.slice(1) },
    { rotations: track.rotations.with(0, NaN) },
    { rotations: track.rotations.with(0, 5) },
    { jumps: [jump, jump] },
    { jumps: [{ ...jump, apex: 0.01 }] },
    { jumps: [{ ...jump, apex: seconds - 0.01 }] },
    { jumps: [{ ...jump, lift: 2 }] },
    { jumps: [{ ...jump, lift: Infinity }] },
  ]) {
    assert.throws(() => core.solveRecording(take, { ...track, ...patch }));
  }
  for (const i of [-1, NaN, 0.5, previous.count]) assert.throws(() => recordingPose(previous, i));
  assert.deepEqual(core.solveRecording(take, track).samples, saved);
  assert.deepEqual(previous.samples, saved);
});
