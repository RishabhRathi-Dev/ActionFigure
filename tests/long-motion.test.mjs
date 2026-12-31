import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotionFrames } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { maxRecordingSamples } from '../apps/studio/recording-limits.js';
import { composeGraph, connect, emptyGraph } from '../apps/studio/state-graph.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);

function jump(core, source, step, handles, height) {
  const clip = { source, step, keys: [], evaluator: compileClipKeys(source, []) };
  const drag = beginClipAutoPose(core, clip, handles[0], handles);
  const { take, guide } = drag(new Vector3(0, height, 0));
  assert.ok(guide.flight && !guide.limited);
  return take.keys;
}

test('The longest authored timeline accepts a jump in its final second without wrapping', () => {
  const core = new Core(bytes);
  const source = newMotionFrames(core, fresh(), maxRecordingSamples);
  assert.equal(source.count, maxRecordingSamples);
  assert.equal(source.rig.duration, (source.count - 1) / 60);
  assert.ok(source.times.every((time, i) => Math.abs(time - i / 60) < 1e-12));
  const step = source.count - 31;
  const keys = jump(core, source, step, [0], 0.2);
  assert.ok(keys.every((k) => k.step >= source.count - 65 && k.step < source.count));
  const evaluator = compileClipKeys(source, keys);
  const root = (i) => evaluator.pose(i, true).joints[0].p.y;
  close(root(step) - root(0), 0.2);
  close(root(source.count - 1), root(0));
});

test('A late two-foot jump survives Auto Physics, editable save, graph transitions and GLB export', async () => {
  const core = new Core(bytes);
  const draft = newSkeleton(core, 0, 'Jumper', false);
  draft.design.size = 1.1;
  // A fractional final second catches rounding to whole seconds. The apex
  // falls on the boundary between two native contact solver batches.
  const source = newMotionFrames(core, draft, 1202);
  assert.equal(source.count, 1202);
  assert.equal(source.times.at(-1), 1201 / 60);
  const apex = 1024;
  const feet = source.rig.joints.flatMap((joint, i) => (joint.foot ? [i] : []));
  const keys = jump(core, source, apex, feet, 0.3);
  const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 1 };
  const { positions, stats } = solveEditedClip(core, { source, keys, settings });
  assert.equal(stats.skipped, 0);
  const stride = positions.length / source.count;
  const rise = (i, joint) => {
    const y = i * stride + joint * 3 + 1;
    return positions[y] - source.track.positions[y];
  };
  const [launch, landing] = keys
    .filter((k) => k.joint === feet[0] && k.step !== apex)
    .map((k) => k.step)
    .sort((a, b) => a - b);
  assert.ok(launch < apex && apex < landing);
  assert.ok(rise(apex, 0) > 0.15 && rise(apex, 0) < 0.3);
  assert.ok(rise(launch - 1, 0) < 0 && rise(landing + 1, 0) < 0);
  for (const foot of feet) {
    close(rise(apex, foot), 0.3);
    for (let i = 0; i < source.count; ++i) {
      for (const j of [foot, foot + 1]) {
        if (i > launch && i < landing) assert.ok(rise(i, j) > 0);
        else close(rise(i, j), 0);
      }
    }
  }

  const file = saveVideoMotion({ ...source, editorKeys: keys, resolved: { ...settings, positions } }, 'Jump');
  const { sequence } = await openVideoMotion(core, file);
  assert.equal(sequence.selfAnimated, true);
  assert.deepEqual(sequence.times, source.times);
  // The AFVM JSON header serializes a signed zero as zero.
  assert.deepEqual(sequence.editorKeys, JSON.parse(JSON.stringify(keys)));
  assert.deepEqual(sequence.resolved.positions, positions);
  const graph = {
    ...emptyGraph(),
    clips: [{ id: 'clip', name: 'Jump', source: sequence }],
    nodes: [
      { id: 'wait', clip: 'clip', first: 0, last: 900, x: 0, y: 0 },
      { id: 'leap', clip: 'clip', first: 900, last: 1201, x: 80, y: 0 },
    ],
    start: 'wait',
  };
  connect(graph, 'wait', 'leap').seconds = 0.35;
  const { source: path } = composeGraph(core, graph);
  const bridge = 21;
  assert.equal(path.count, source.count + bridge);
  assert.ok(path.pinSteps.includes(apex + bridge));
  close(path.times[apex + bridge], source.times[apex] + 0.35);
  const hip = (apex + bridge) * stride + 1;
  close(path.track.positions[hip], positions[apex * stride + 1]);

  const glb = bakeTracked(path);
  const size = new DataView(glb.buffer).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + size)));
  const { input, output } = doc.animations[0].samplers[0];
  const data = (id, width) => {
    const accessor = doc.accessors[id];
    const start = 28 + size + doc.bufferViews[accessor.bufferView].byteOffset + (accessor.byteOffset ?? 0);
    return new Float32Array(glb.buffer, start, accessor.count * width);
  };
  assert.deepEqual(data(input, 1), new Float32Array(path.times));
  close(data(output, 3)[3 * (apex + bridge) + 1], path.track.positions[hip]);
});
