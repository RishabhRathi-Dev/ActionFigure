import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { contactSource, createClipBalance, markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync('build/studio.wasm'));
const settings = { influence: 0.85, friction: 0.8, strength: 1 };

function walk(species, acting, custom) {
  const muscles = core.musclePresets(species).map((m) => ({
    ...m,
    excitation: 0.55,
    onset: 0.15,
    release: 0.73,
  }));
  const draft = { ...fresh(species), acting, muscles };
  if (custom) draft.design = { ...core.rigTemplate(species), name: 'Performer', size: 1.04 };
  const clip = newMotion(core, draft, 1);
  delete clip.selfAnimated;
  const { rig, count, times, track } = clip;
  const stride = track.positions.length / count;
  if (custom) clip.variableTime = true;
  clip.before = new Float32Array(track.positions.length);
  for (let i = 0; i < count; ++i) {
    if (custom && i % 2 && i < count - 1) times[i] += 0.000231;
    const phase = i / (count - 1);
    const pose = core.sample(phase);
    for (const [j, { p }] of pose.joints.entries()) {
      const offset = i * stride + 3 * j;
      // Preserve an independent in-place reference and edit the travelling walk.
      p.toArray(clip.before, offset);
      track.positions.set([p.x + pose.travel * phase, p.y, p.z], offset);
    }
    if (pose.prop)
      for (const bank of [track.positions, clip.before]) pose.prop.axis.toArray(bank, (i + 1) * stride - 3);
  }
  const joint = rig.prop?.joint ?? rig.joints.findIndex((j) => j.name === 'Head');
  clip.editorKeys = [{ joint: joint < 0 ? 1 : joint, step: 29, degrees: [5, 10, -22] }];
  return clip;
}

function solve(source, mute, keys = source.editorKeys) {
  return solveEditedClip(core, { source, keys, settings, mute });
}

function checkClock(bytes, times) {
  const length = new DataView(bytes.buffer).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
  const { input } = doc.animations[0].samplers[0];
  const accessor = doc.accessors[input];
  const start = 28 + length + doc.bufferViews[accessor.bufferView].byteOffset + (accessor.byteOffset ?? 0);
  assert.deepEqual(new Float32Array(bytes.buffer, start, accessor.count), new Float32Array(times));
}

test('all rigs solve edited walks, export once and reproduce a saved correction after mute and undo', async () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const source = walk(species, acting, custom);
        const { count, editorKeys: keys, times } = source;
        const initial = await saveVideoMotion(source, 'Walk').arrayBuffer();
        const original = source.track.positions.slice();
        const comparison = source.before.slice();
        const authored = compileClipKeys(source, keys);
        const edited = authored.bake();
        const { positions, stats } = solve(source);
        assert.notDeepEqual(edited.track.positions, original);
        assert.ok(stats.pulled > 0 && stats.peak.distance > 0 && stats.ticks > 0);
        assert.ok(stats.slipAfter <= stats.slipBefore);
        const stride = positions.length / count;
        const row = (bank, step) => bank.subarray(step * stride, (step + 1) * stride);
        for (const step of [0, keys[0].step, count - 1])
          assert.deepEqual(row(positions, step), row(edited.track.positions, step));
        for (let i = 0; i < count; ++i) {
          const expected = row(edited.track.positions, i);
          const actual = row(positions, i);
          assert.deepEqual(actual.subarray(0, 3), expected.subarray(0, 3));
          if (acting) assert.deepEqual(actual.subarray(-3), expected.subarray(-3));
        }
        const resolved = { ...settings, positions };
        const preview = withCorrection(source, authored, resolved);
        const exportClip = preview.bake();
        assert.equal(exportClip.editorKeys, undefined);
        assert.equal(exportClip.resolved, undefined);
        assert.deepEqual(exportClip.track.positions, positions);
        const { step, joint } = stats.peak;
        const displayed = preview.pose(step).joints[joint].p;
        assert.deepEqual(
          displayed.toArray(),
          Array.from(row(positions, step).slice(joint * 3, joint * 3 + 3)),
        );
        assert.ok(
          Math.abs(displayed.distanceTo(authored.pose(step).joints[joint].p) - stats.peak.distance) < 1e-6,
        );
        const bytes = bakeTracked(exportClip);
        checkClock(bytes, times);
        assert.notDeepEqual(bytes, bakeTracked(edited));

        const file = saveVideoMotion({ ...source, resolved }, 'Walk');
        const { sequence: loaded } = await openVideoMotion(core, file);
        assert.deepEqual(loaded.times, times);
        assert.deepEqual(loaded.track.positions, original);
        assert.deepEqual(loaded.before, comparison);
        const reopened = compileClipKeys(loaded, loaded.editorKeys);
        assert.deepEqual(bakeTracked(withCorrection(loaded, reopened, loaded.resolved).bake()), bytes);
        const muted = solve(loaded, 0);
        assert.notDeepEqual(muted.positions, positions);
        const moved = [{ ...loaded.editorKeys[0], step: keys[0].step + 5 }];
        assert.notDeepEqual(solve(loaded, undefined, moved).positions, positions);
        assert.deepEqual(solve(loaded).positions, positions);
        assert.deepEqual(loaded.resolved.positions, positions);
        // Removing the correction restores the keyed motion. Clearing the
        // keys as well restores the source. Neither action edits history.
        assert.deepEqual(withCorrection(loaded, reopened).bake().track.positions, edited.track.positions);
        assert.deepEqual(compileClipKeys(loaded, []).bake().track.positions, original);
        assert.deepEqual(
          await saveVideoMotion({ ...loaded, resolved: undefined }, 'Walk').arrayBuffer(),
          initial,
        );
        assert.deepEqual(await saveVideoMotion(source, 'Walk').arrayBuffer(), initial);
      }
});

test('muscles and contacts together preserve the entire jump, including the last and first ground samples', () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const source = walk(species, acting, custom);
        const { times, track, count, editorKeys } = source;
        const stride = track.positions.length / count;
        const first = 18,
          last = 41;
        for (let i = first + 1; i < last; ++i) {
          const height = 4.905 * (times[i] - times[first]) * (times[last] - times[i]);
          for (let j = 0; j < source.rig.joints.length; ++j)
            track.positions[i * stride + 3 * j + 1] += height;
        }
        const authored = compileClipKeys(source, editorKeys).bake().track.positions;
        const { positions, stats } = solve(source);
        assert.ok(stats.pulled > 0);
        assert.notDeepEqual(positions, authored);
        const arc = (p) => p.subarray(first * stride, (last + 1) * stride);
        assert.deepEqual(arc(positions), arc(authored));
      }
});

test('an invalid mute or stale correction cannot replace the source or contaminate the next solve', () => {
  const source = walk(0, true, true);
  const initial = source.track.positions.slice();
  const expected = solve(source).positions;
  source.resolved = { ...settings, positions: expected.slice().fill(NaN) };
  assert.equal(compileClipKeys(source, source.editorKeys).bake().resolved, undefined);
  for (const mute of [-1, 0.5, NaN, source.take.muscles.length]) assert.throws(() => solve(source, mute));
  assert.deepEqual(solve(source).positions, expected);
  assert.deepEqual(source.track.positions, initial);
});

test('Auto Pose sees corrected plants but a pose edit cannot invent support from flight', () => {
  // Exercise both small tracking noise and the larger alternating
  // displacement that exceeds the quiet-paw speed of shorter legs.
  for (const species of rigs.keys())
    for (const jitter of [0.003, 0.0012]) {
      const source = newMotion(core, { ...fresh(species), acting: true }, 1);
      const { rig, count, track } = source;
      delete source.selfAnimated;
      const stride = track.positions.length / count;
      const step = 15;
      for (let i = 1; i < count; i += 2)
        for (let j = 0; j < rig.joints.length; ++j) track.positions[stride * i + 3 * j + 2] += jitter;
      const resolved = solve(source, undefined, []);
      const evaluator = withCorrection(source, compileClipKeys(source, []), resolved);
      const contacts = contactSource({ source, resolved });
      const pose = markClipContacts(contacts, step, evaluator.pose(step));
      const feet = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
      assert.ok(resolved.stats.changed > 0);
      assert.deepEqual(createClipBalance(core, source, step, pose).pads, []);
      assert.deepEqual(createClipBalance(core, contacts, step, pose).pads, feet);
      assert.deepEqual(
        pose.joints.flatMap((j, i) => (j.planted ? [i] : [])),
        feet,
      );
      for (let j = 0; j < rig.joints.length; ++j) track.positions[stride * step + 3 * j + 1] += 0.1;
      assert.deepEqual(createClipBalance(core, contacts, step, pose).pads, []);
    }
});
