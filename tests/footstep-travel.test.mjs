import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstep } from '../apps/studio/footstep-plan.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
function solve(source, keys) {
  const authored = compileClipKeys(source, keys);
  const resolved = { ...settings, positions: solveEditedClip(core, { source, keys, settings }).positions };
  return { source, keys, authored, resolved, evaluator: withCorrection(source, authored, resolved) };
}

test('An editable route travels past two metres, survives reopening and retains later landings after deletion', async () => {
  const source = newMotion(core, fresh(), 10);
  const original = source.track.positions.slice();
  let clip = { source, keys: [] };
  for (let n = 1; n <= 16; ++n) {
    const step = n * 30;
    const edit = beginFootstep(clip, n % 2 ? 6 : 15, step, 'add').adjust({});
    assert.equal(edit.step, step);
    assert.equal(edit.limited, false);
    clip = solve(source, edit.keys);
  }
  const end = clip.evaluator.pose(600).joints;
  assert.ok(end[0].p.x > 2.2);
  assert.ok(end[6].p.x < end[0].p.x && end[0].p.x < end[15].p.x);
  assert.deepEqual(source.track.positions, original);
  const file = saveVideoMotion({ ...source, editorKeys: clip.keys, resolved: clip.resolved }, 'Sequence');
  const headerSize = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
  assert.equal(JSON.parse(await file.slice(8, 8 + headerSize).text()).version, 9);
  const { sequence } = await openVideoMotion(core, file);
  const reopened = solve(sequence, sequence.editorKeys);
  assert.deepEqual(reopened.keys, clip.keys);
  assert.deepEqual(reopened.resolved.positions, clip.resolved.positions);
  const next = solve(sequence, beginFootstep(reopened, 15, 240, 'remove').adjust({}).keys);
  const holds = footContacts(sequence, { joint: 15, pose: next.evaluator.pose });
  assert.ok(!holds.some((h) => h.first === 240));
  for (const i of [300, 360, 420, 480, 600]) {
    const joint = next.evaluator.pose(i).joints;
    for (const k of [15, 16]) assert.ok(joint[k].p.distanceTo(clip.evaluator.pose(i).joints[k].p) < 0.0005);
  }
  const placement = beginFootPlacement(next, holds.at(-1), 480)({ dz: 0.04, yaw: 0.2 });
  assert.ok(!placement.limited);
  const turned = solve(sequence, placement.keys);
  assert.ok(turned.evaluator.pose(600).joints[0].p.x > 2.2);
});

test('Manual pelvis offsets remain absolute on a moving route and invalid travel flags are rejected', () => {
  const source = newMotion(core, fresh(), 2);
  const { keys } = beginFootstep({ source }, 6, 46, 'add').adjust({});
  const pelvis = { joint: 0, step: 60, degrees: [0, 0, 0], offset: [0.09, -0.02, 0.01] };
  const curve = compileClipKeys(source, [...keys, pelvis]);
  const origin = compileClipKeys(source, []).pose(60).joints[0].p;
  const actual = curve.pose(60, true).joints[0].p.sub(origin);
  pelvis.offset.forEach((n, i) => assert.ok(Math.abs(n - actual.getComponent(i)) < 1e-6));
  assert.ok(curve.pose(120, true).joints[0].p.x > 0.05);
  assert.throws(() => compileClipKeys(source, [{ ...pelvis, footstep: true }]));
  assert.throws(() => compileClipKeys({ ...source, selfAnimated: false }, keys));
  assert.throws(() => saveVideoMotion({ ...source, selfAnimated: false, editorKeys: keys }, 'Invalid'));
  for (const offset of [
    [0, 3, 0],
    [101, 0, 0],
    [0, 0, NaN],
  ])
    assert.throws(() => compileClipKeys(source, [{ ...keys[0], offset }]));
  const { footstep, ...ordinary } = keys[0];
  assert.throws(() => compileClipKeys(source, [{ ...ordinary, offset: [3, 0, 0] }]));
});
