import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotionFrames, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstepRoute } from '../apps/studio/footstep-route.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { beginFootstepReshape } from '../apps/studio/footstep-reshape.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes);
const settings = {
  autoPhysics: true,
  strength: 1,
  friction: 0.8,
  influence: 0,
  secondary: defaultSecondary(),
};
const solve = (source, keys, previewAt) => solveEditedClip(core, { source, keys, settings, previewAt });

function custom(species) {
  const draft = newSkeleton(core, species, 'Carrier', false);
  draft.design.size = 1.1;
  draft.design.bones[6].name = 'Support';
  return { ...draft, acting: true, travel: true };
}
function recorded(species) {
  const take = core.load(custom(species));
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0, () => false);
}

function feet(pose) {
  return pose.joints.flatMap((j, i) => (j.foot ? [i] : []));
}

function draw(source, step = 0) {
  const route = beginFootstepRoute({ source }, 6, step);
  const points = [
    [0.32, -0.01],
    [0.63, -0.12],
    [0.82, -0.35],
  ].map(([x, z]) => route.origin.clone().add(new Vector3(x, 0, z)));
  return route.adjust(points);
}
function distance(a, b, k) {
  return Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1], a[k + 2] - b[k + 2]);
}

test('Fine adjustments to the last routed landing preserve the settling motion', () => {
  for (const species of rigs.keys()) {
    const source = newMotionFrames(core, custom(species), 301);
    const { keys, landings } = draw(source);
    const { joint, step } = landings.at(-1);
    const interval = footContacts({ ...source, editorKeys: keys }, { joint }).find((h) => h.first === step);
    const edit = beginFootPlacement({ source, keys }, interval, step)({ dz: 0.0001 });
    const a = solve(source, keys).positions;
    const b = solve(source, edit.keys).positions;
    const stride = a.length / source.count;
    assert.ok(distance(a, b, step * stride + 3 * joint) > 0.00009);
    // Crossing zero residual load used to abruptly pin the end of the
    // stance and change the pelvis by up to 6 mm for a 0.1 mm edit.
    for (let i = 0; i < source.count; i++) assert.ok(distance(a, b, i * stride) < 0.00015);
  }
});

function verify(source, previous, edit) {
  const { keys } = edit;
  const { positions, stats } = solve(source, keys);
  const authored = compileClipKeys(source, keys).bake().track.positions;
  const stride = positions.length / source.count;
  const sync = ({ joint, first, last }) => [joint, first, last];
  const before = footContacts({ ...source, editorKeys: previous.keys });
  const approved = footContacts({ ...source, track: { ...source.track, positions } });
  assert.deepEqual(approved.map(sync), before.map(sync));
  const point = (i, j) => new Vector3().fromArray(positions, i * stride + 3 * j);
  const pads = feet(source.rig);
  for (let i = 0; i < source.count; i++) {
    for (const j of pads) {
      for (const p of [j, j + 1]) assert.ok(distance(positions, authored, i * stride + p * 3) < 0.00002);
    }
    for (const [j, bone] of source.rig.joints.entries()) {
      if (!j) continue;
      const length = bone.p.distanceTo(source.rig.joints[bone.parent].p);
      assert.ok(Math.abs(point(i, j).distanceTo(point(i, bone.parent)) - length) < 0.00002);
    }
  }
  assert.ok(stats.weightShift > 0.001);
  return { positions, stride, stats };
}

test('Reshaping a bend preserves touchdown times, planted heels and toes on custom rigs and captured walks', () => {
  for (const species of rigs.keys())
    for (const source of [newMotionFrames(core, custom(species), 301), recorded(species)]) {
      const original = draw(source);
      const before = structuredClone(original.keys);
      const drag = beginFootstepReshape({ source, keys: original.keys }, 6, 0);
      const at = drag.handles[Math.floor((drag.handles.length - 1) / 2)];
      const edit = drag.adjust(at.index, { dx: 0.015, dz: -0.025, radius: 1.4 });
      const { positions, stride, stats } = verify(source, original, edit);
      const baseline = solve(source, original.keys);
      assert.ok(stats.slipAfter <= baseline.stats.slipAfter + 0.00005);
      let max = 0;
      for (let i = 0; i < source.count; i++)
        max = Math.max(max, distance(positions, baseline.positions, i * stride));
      assert.ok(max > 0.0001);
      assert.deepEqual(original.keys, before);
    }
});

test('An elephant knee swivels continuously as opposing legs pass through a tight turn', () => {
  const source = newMotionFrames(core, custom(5), 241);
  const route = beginFootstepRoute({ source }, 6, 0);
  const points = [
    [0.45, 0],
    [0.47, -0.32],
    [0.39, -0.51],
  ].map(([x, z]) => route.origin.clone().add(new Vector3(x, 0, z)));
  const { keys } = route.adjust(points);
  const drag = beginFootstepReshape({ source, keys }, 6, 0);
  const move = (dz) => solve(source, drag.adjust(drag.handles[0].index, { dx: 0.015, dz, radius: 1.3 }).keys);
  const a = move(0.085),
    b = move(0.0851);
  const stride = a.positions.length / source.count;
  assert.ok(a.stats.selfCorrections > 0 && b.stats.selfCorrections > 0);
  for (const pad of feet(source.rig)) {
    const ankle = source.rig.joints[pad].parent;
    const bend = source.rig.joints[ankle].parent;
    for (let i = 0; i < source.count; i++)
      assert.ok(distance(a.positions, b.positions, i * stride + 3 * bend) < 0.001);
  }
});

test('A retimed route reacts continuously to small handle movements in a cropped preview', () => {
  const raw = newMotionFrames(core, { ...fresh(), acting: true }, 921);
  raw.pinSteps = [389, 402];
  const source = retimePath(raw, pathTiming({ times: raw.times, step: 447, target: 451 }));
  const original = draw(source, 402);
  const drag = beginFootstepReshape({ source, keys: original.keys }, 6, 402);
  const handle = drag.handles[Math.floor((drag.handles.length - 1) / 2)];
  const change = (d) => drag.adjust(handle.index, { dx: 0.02, dz: d, radius: 1.7 });
  const first = change(0.04);
  const second = change(0.0401);
  const a = solve(source, first.keys);
  const b = solve(source, second.keys);
  const preview = solve(source, second.keys, second.step);
  const stride = b.positions.length / source.count;
  assert.equal(preview.first, second.step - 270);
  assert.equal(b.stats.slipAfter, 0);
  for (const i of source.pinSteps) {
    const row = (p) => p.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(b.positions), row(source.track.positions));
  }
  for (let i = 0; i < source.count; i++) assert.ok(distance(a.positions, b.positions, i * stride) < 0.0005);
  for (let k = (second.step - 90) * stride; k < (second.step + 91) * stride; k++)
    assert.ok(Math.abs(b.positions[k] - preview.positions[k - preview.first * stride]) < 0.0005);
});
