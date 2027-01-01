import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { editableRecording } from '../apps/studio/clip-source.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { openGraph, saveGraph } from '../apps/studio/graph-file.js';
import { resizeMotion } from '../apps/studio/motion-length.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { playbackPose } from '../apps/studio/playback-pose.js';
import { composeGraph, emptyGraph } from '../apps/studio/state-graph.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const warp = (source, step, target) =>
  retimePath(source, pathTiming({ times: source.times, stops: pathAnchors(source), step, target }));
const evaluate = (source) => compileClipKeys(source, source.editorKeys);
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };

function crouch(draft) {
  const source = newMotion(core, { ...draft, acting: true });
  const drag = beginClipAutoPose(
    core,
    {
      source,
      step: 60,
      keys: [],
      evaluator: compileClipKeys(source, []),
    },
    0,
  );
  source.editorKeys = drag(new Vector3(0.02, -0.04, 0.008)).take.keys;
  return source;
}

test('Retiming a keyed crouch keeps every joint and prop sample, including the planted feet at subframes', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const draft = custom ? newSkeleton(core, species, 'Puppet', false) : fresh(species);
      if (custom) draft.design.bones[1].name = 'Custom torso';
      const input = crouch(draft);
      const snapshot = structuredClone(input);
      const original = evaluate(input).bake().track.positions;
      const earlier = warp(input, 52, 56);
      assert.equal(earlier.times[56], input.times[52]);
      const later = warp(earlier, 65, 62);
      assert.equal(later.times[62], earlier.times[65]);
      assert.equal(later.poseTimes, input.times);
      assert.equal(later.track, input.track);
      assert.equal(later.editorKeys, input.editorKeys);
      const curve = evaluate(later);
      assert.deepEqual(curve.bake().track.positions, original);
      assert.notDeepEqual(evaluate({ ...later, poseTimes: undefined }).bake().track.positions, original);
      for (let i = 43; i < 75; ++i) {
        const t = (later.times[i] + later.times[i + 1]) / 2;
        const pose = playbackPose(later, curve.pose, i, t);
        for (const [j, joint] of input.rig.joints.entries())
          if (joint.foot) assert.ok(pose.joints[j].p.distanceTo(joint.p) < 1e-6);
      }
      assert.deepEqual(structuredClone(input), snapshot);
    }
});

test('A copied draft respects protected samples and exports its new clock without changing GLB channels', () => {
  const take = core.load({ ...fresh(), acting: true, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const source = trialMotion(core, { take, frames }, 0, (i) => i === 41 || i === 65);
  assert.deepEqual(pathAnchors(source), [0, 41, 65, steps]);
  for (const i of pathAnchors(source)) assert.equal(warp(source, i, i + 1), source);
  const moved = warp(source, 55, 57);
  assert.notEqual(moved, source);
  for (let i = 0; i < source.count; ++i)
    if (i <= 41 || i >= 65) assert.equal(moved.times[i], source.times[i]);
  function channels(motion) {
    const glb = bakeTracked(motion);
    const offset = 28 + new DataView(glb.buffer).getUint32(12, true);
    const data = new Float32Array(glb.buffer, offset);
    assert.deepEqual(data.subarray(0, motion.count), Float32Array.from(motion.times));
    return data.subarray(motion.count);
  }
  assert.deepEqual(channels(moved), channels(source));
});

test('A captured jump can reach its apex earlier and still accept airborne hand edits after reopening', async () => {
  const jump = JSON.parse(readFileSync(new URL('../fixtures/video/Jump.afmotion.json', import.meta.url)));
  const source = editableRecording(core.solveRecording(jump.take, jump.track));
  const step = source.times.indexOf(jump.track.jumps[0].apex);
  const hand = 20;
  const drag = (clip, keys) =>
    beginClipAutoPose(core, { source: clip, step, keys, evaluator: compileClipKeys(clip, keys) }, hand);
  source.editorKeys = drag(source, [])(new Vector3(0.09, 0.125, 0.002)).take.keys;
  const moved = warp(source, step - 3, step);
  const { sequence } = await openVideoMotion(core, saveVideoMotion(moved, 'Jump'));
  assert.equal(sequence.times[step], source.times[step - 3]);
  assert.deepEqual(evaluate(sequence).bake().track.positions, evaluate(source).bake().track.positions);
  const next = drag(sequence, sequence.editorKeys)(new Vector3(0.03, 0.012, 0.01));
  assert.equal(next.guide.supported, false);
  const pose = compileClipKeys(sequence, next.take.keys).pose(step, true);
  assert.ok(pose.joints[hand].p.distanceTo(next.guide.goal) < 0.0002);
});

test('AFVM retains both clocks, the comparison, editable keys and applied physics across a library round trip', async () => {
  const source = crouch(fresh());
  source.before = source.track.positions.slice();
  source.pinSteps = [50];
  const keys = source.editorKeys;
  // This hand key protects the whole pose while the hips are still
  // interpolating. Replaying the hip curve on the wrong clock breaks it.
  keys.push({ joint: 19, step: 56, degrees: [0, 14, 0] });
  const { positions } = solveEditedClip(core, { source, keys, settings });
  source.resolved = { ...settings, positions };
  const moved = warp(source, 60, 63);
  assert.equal(moved.resolved, source.resolved);
  assert.notEqual(moved.times[60], source.times[60]);
  const graph = {
    ...emptyGraph(),
    auto: false,
    clips: [{ id: 'c', name: 'Crouch', source: moved }],
    nodes: [{ id: 'n', clip: 'c', x: 30, y: 40, first: 0, last: moved.count - 1 }],
    start: 'n',
  };
  const reopened = await openGraph(core, saveGraph(graph));
  const asset = reopened.clips[0].source;
  for (const field of ['editorKeys', 'pinSteps', 'times', 'poseTimes', 'before', 'resolved'])
    assert.deepEqual(asset[field], moved[field]);
  const route = composeGraph(core, reopened).source;
  assert.deepEqual(route.times, moved.times);
  assert.deepEqual(route.track.positions, positions);
  const updated = solveEditedClip(core, { source: asset, keys, settings });
  assert.ok(updated.positions.every(Number.isFinite));
  const stride = positions.length / moved.count;
  for (const i of [...asset.pinSteps, ...keys.map((k) => k.step)]) {
    const row = (bank) => bank.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(updated.positions), row(positions));
  }
});

test('Trimming within a warp and then extending retains both clocks without stretching earlier poses', async () => {
  const source = crouch(fresh());
  const moved = warp(source, 66, 69);
  const trimmed = resizeMotion(moved, 77);
  assert.notEqual(trimmed.poseTimes.at(-1), trimmed.rig.duration);
  const file = saveVideoMotion(trimmed, 'Trimmed');
  const { sequence } = await openVideoMotion(core, file);
  const longer = resizeMotion(sequence, 157);
  for (const field of ['times', 'poseTimes']) {
    assert.equal(longer[field].length, longer.count);
    assert.deepEqual(longer[field].subarray(0, trimmed.count), moved[field].subarray(0, trimmed.count));
  }
  const prefix = (clip) => evaluate(clip).bake().track.positions.subarray(0, trimmed.track.positions.length);
  assert.deepEqual(prefix(longer), prefix(source));
});

test('Irregular captures keep both sides of cuts and reject invalid timing edits and pose clocks', async () => {
  const source = newMotion(core, fresh());
  source.variableTime = true;
  source.times[20] = source.times[19] + 0.0009;
  for (let i = 57; i < source.count; ++i) source.times[i] += 0.11;
  source.rig.duration = source.times.at(-1);
  assert.deepEqual(pathAnchors(source), [0, 19, 20, 56, 57, 120]);
  const moved = warp(source, 49, 50);
  assert.equal(moved.times[50], source.times[49]);
  assert.deepEqual(moved.times.subarray(56), source.times.subarray(56));
  const invalid = (step, t) => ({
    first: step - 1,
    last: step + 1,
    time: () => t,
  });
  assert.throws(() => retimePath(source, invalid(56, source.times[56] + 0.01)), /protected/);
  assert.throws(() => retimePath(source, invalid(35, source.times[34] + 0.0003)), /smaller/);
  assert.throws(() => saveVideoMotion({ ...moved, variableTime: false }, 'Invalid'));
  const file = saveVideoMotion(moved, 'Capture');
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  const size = view.getUint32(4, true);
  assert.equal(JSON.parse(await file.slice(8, 8 + size).text()).version, 6);
  const offset = 8 + 4 * Math.ceil(size / 4) + moved.times.byteLength;
  view.setFloat64(offset + 8, 0, true);
  await assert.rejects(openVideoMotion(core, new Blob([bytes])), /increasing/);
});
