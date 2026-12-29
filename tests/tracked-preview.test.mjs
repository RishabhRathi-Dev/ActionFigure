import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateBytes } from 'gltf-validator';
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { bakeRecording, bakeTracked } from '../apps/studio/glb.js';
import { recordingIndex } from '../apps/studio/recording.js';
import {
  isTrackedPreview,
  recordingStem,
  trackedPose,
  trackedPreview,
} from '../apps/studio/tracked-preview.js';

const core = new Core(readFileSync('build/studio.wasm'));

// Each take includes overlapping jump markers. The observed rotations remain
// valid even when the physical launch and landing schedule cannot be planned.
function strike(species = 0, acting = false) {
  const take = { ...fresh(species), acting, physics: { ...defaults, movement: 1 } };
  core.load({ ...take, acting: true });
  const joint = core.stance().prop.joint;
  const rotations = [0, 0.16, 0.33, 0.1].flatMap((a) => [Math.sin(a), 0, 0, Math.cos(a)]);
  const jumps = [0.6, 0.61].map((apex) => ({ apex, lift: 1 }));
  return { take, track: { seconds: 1.375, joints: [joint], rotations, jumps } };
}

for (const [species, [name, prop]] of rigs.entries()) {
  for (const acting of [false, true]) {
    test(name + (acting ? ' with ' + prop : ' bare') + ' exports unsolved tracked poses', async () => {
      const candidate = strike(species, acting);
      const { take, track } = candidate;
      assert.throws(() => core.solveRecording(take, track), /takeoff and landing/);
      const preview = trackedPreview(core, candidate);
      assert.equal(preview.count, 4);
      assert.equal(preview.times.at(-1), track.seconds);
      assert.equal(recordingIndex(preview, track.seconds / 2, false), 1);
      assert.equal(preview.samples, undefined);
      assert.equal(preview.peaks, undefined);
      assert.throws(() => bakeRecording(preview));
      const bytes = bakeTracked(preview);
      const { issues } = await validateBytes(bytes, { format: 'glb' });
      assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
      const {
        scene,
        animations: [clip],
        asset,
      } = await new GLTFLoader().parseAsync(bytes.buffer, '');
      assert.match(clip.name, /Tracked poses/);
      assert.deepEqual(asset.extras.actionFigureCapture, { version: 1, loop: false });
      assert.equal(clip.duration, track.seconds);
      const nodes = new Map();
      scene.traverse((node) => nodes.set(node.userData.name, node));
      const item = nodes.get('Prop ' + prop);
      assert.equal(!!item, acting);
      const mixer = new AnimationMixer(scene);
      const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      for (let i = 0; i < preview.count; ++i) {
        const pose = trackedPose(preview, i);
        assert.equal(pose.stats, undefined);
        assert.ok(pose.joints.every((j) => !j.planted));
        const time = Math.fround(preview.times[i]);
        assert.equal(clip.tracks[0].times[i], time);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        for (const joint of pose.joints)
          assert.ok(nodes.get(joint.name).getWorldPosition(new Vector3()).distanceTo(joint.p) < 3e-6);
        if (acting) {
          const axis = new Vector3(0, 1, 0).applyQuaternion(item.getWorldQuaternion(new Quaternion()));
          const expected = preview.rig.prop.axis
            .clone()
            .applyQuaternion(new Quaternion().fromArray(track.rotations, i * 4));
          assert.ok(axis.distanceTo(expected) < 3e-6, 'Tracked prop orientation');
          assert.ok(item.getWorldPosition(new Vector3()).distanceTo(pose.joints[pose.prop.joint].p) < 3e-6);
        }
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
    });
  }
}

test('Tracked previews preserve custom rendering roles and validate motion data', () => {
  const { take, track } = strike();
  const design = core.rigTemplate(0);
  const hand = track.joints[0];
  design.bones[hand].name = 'Grip';
  const preview = trackedPreview(core, { take: { ...take, design }, track });
  assert.equal(preview.rig.joints[hand].name, 'Grip');
  assert.equal(preview.roles[hand], 'Right hand');
  for (const patch of [
    { action: '1' },
    { speed: 2 },
    { travel: true },
    { physics: undefined },
    { physics: { ...take.physics, movement: 0 } },
    { physics: { ...take.physics, movement: 'jump' } },
  ])
    assert.throws(() => trackedPreview(core, { take: { ...take, ...patch }, track }));
  for (const i of [-1, 0.4, NaN, preview.count]) assert.throws(() => trackedPose(preview, i));
  for (const patch of [
    { joints: [] },
    { joints: [0] },
    { joints: [80] },
    { joints: [hand, hand] },
    { seconds: Infinity },
    { seconds: 0.19 },
    { seconds: 86401 },
    { rotations: track.rotations.slice(1) },
    { rotations: track.rotations.with(0, NaN) },
    { rotations: track.rotations.with(0, 1) },
    { rotations: Array(4 * 108002).fill(0) },
  ])
    assert.throws(() => trackedPreview(core, { take, track: { ...track, ...patch } }));
  assert.throws(() => bakeTracked({ ...preview, times: [0, 0.1, 0.1, track.seconds] }));
});

test('Only an explicit local preview request bypasses the solver', () => {
  const motion = JSON.parse(readFileSync('fixtures/video/Jump.afmotion.json'));
  assert.equal(isTrackedPreview(motion), false);
  assert.equal(isTrackedPreview({ ...motion, preview: true }), false);
  assert.equal(isTrackedPreview({ ...strike(), preview: 'true' }), false);
  assert.equal(isTrackedPreview({ ...strike(), preview: true }), true);
  assert.equal(core.solveRecording(motion.take, motion.track).supportedLandings, 1);
});

test('Tracked downloads use distinct, bounded filenames without paths or device names', () => {
  assert.equal(recordingStem(1), 'Dinosaur-Capture');
  assert.equal(recordingStem(0, 'Take 01'), 'Take 01');
  assert.equal(recordingStem(0, 'Take 01', true), 'Take 01-Raw');
  assert.equal(recordingStem(0, '../Take>/<02\x00'), 'Take 02');
  for (const value of ['..', '   ', 'COM¹', 'nUL.', 'LPT1', {}, false])
    assert.equal(recordingStem(0, value, true), 'Human-Capture-Raw');
  assert.equal(recordingStem(0, 'A'.repeat(200)).length, 48);
});
