import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys, validateClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstep } from '../apps/studio/footstep-plan.js';
import { beginFootstepRoute } from '../apps/studio/footstep-route.js';
import { beginFootstepReshape, listFootstepRoutes } from '../apps/studio/footstep-reshape.js';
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

test('Reopened walks keep body headings independent of footprint turns and later landings after removal', async () => {
  const source = newMotion(core, fresh(), 6);
  const plan = beginFootstepRoute({ source }, 6, 0);
  const points = [
    [0.35, 0],
    [0.64, 0.08],
    [0.9, 0.28],
    [1.02, 0.62],
    [1, 0.9],
  ];
  const edit = plan.adjust(points.map(([x, z]) => plan.origin.clone().add({ x, y: 0, z })));
  const clip = solve(source, edit.keys);
  const file = saveVideoMotion({ ...source, editorKeys: clip.keys, resolved: clip.resolved }, 'Bend');
  const size = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
  assert.equal(JSON.parse(await file.slice(8, 8 + size).text()).version, 11);
  const { sequence } = await openVideoMotion(core, file);
  const opened = solve(sequence, sequence.editorKeys);
  assert.deepEqual(opened.keys.find((k) => k.route).route, clip.keys.find((k) => k.route).route);
  assert.deepEqual(opened.resolved.positions, clip.resolved.positions);
  const hold = footContacts(sequence, { pose: opened.evaluator.pose })[5];
  const moved = beginFootPlacement(opened, hold, hold.first)({ yaw: 0.12, dz: 0.012 });
  assert.equal(moved.limited, false);
  const curve = compileClipKeys(sequence, moved.keys);
  for (let i = 0; i < source.count; ++i)
    assert.ok(Math.abs(curve.route(i).heading - clip.authored.route(i).heading) < 1e-6);
  const removed = beginFootstep(opened, hold.joint, hold.first, 'remove', hold).adjust({});
  const after = solve(sequence, removed.keys);
  const holds = footContacts(sequence, { pose: after.evaluator.pose });
  assert.ok(!holds.some((h) => h.first === hold.first && h.joint === hold.joint));
  for (const { joint, step } of edit.landings.filter((h) => h.first > hold.last)) {
    for (const j of [joint, joint + 1])
      assert.ok(
        after.evaluator.pose(step).joints[j].p.distanceTo(clip.evaluator.pose(step).joints[j].p) < 0.0005,
      );
  }
});

test('Footstep headings require planned feet and cannot be dropped from a redirected capture', () => {
  const source = newMotion(core, fresh(), 2);
  const foot = { joint: 6, step: 0, degrees: [0, 0, 0], contact: true, offset: [0, 0, 0], footstep: true };
  for (const heading of [Infinity, NaN, Math.PI + 0.01, null, '0'])
    assert.throws(() => compileClipKeys(source, [{ ...foot, heading }]), /heading/);
  const { footstep, ...ordinary } = foot;
  assert.throws(() => compileClipKeys(source, [{ ...ordinary, heading: 0 }]), /heading/);
  const capture = { ...source, selfAnimated: false };
  const mixed = [
    { ...foot, heading: 0 },
    { ...foot, step: 5 },
  ];
  assert.throws(() => compileClipKeys(capture, mixed), /heading/);
  assert.throws(() => saveVideoMotion({ ...capture, editorKeys: mixed }, 'Invalid'));
});

test('Path anchors are bounded, checked and copied separately from pose corrections', () => {
  const source = newMotion(core, fresh(), 3);
  const anchor = {
    joint: 6,
    step: 0,
    degrees: [0, 0, 0],
    offset: [0, 0, 0],
    footstep: true,
    contact: true,
    heading: 0,
  };
  const route = {
    points: [
      [0, 0],
      [0.4, 0.1],
    ],
    end: 34,
    stride: 1,
  };
  const clean = validateClipKeys(
    [{ ...anchor, route }],
    source.rig.joints.length,
    source.count,
    source.rig.joints,
  );
  assert.deepEqual(clean[0].route, route);
  clean[0].route.points[1][0] = 5;
  assert.equal(route.points[1][0], 0.4);
  for (const invalid of [
    null,
    {},
    { ...route, points: [[0, 0]] },
    {
      ...route,
      points: [
        [0, 0],
        [0, 0],
      ],
    },
    {
      ...route,
      points: [
        [0, 0],
        [NaN, 0],
      ],
    },
    {
      ...route,
      points: [
        [0, 0],
        [0, Infinity],
      ],
    },
    {
      ...route,
      points: [
        [0, 0],
        [0, 1, 2],
      ],
    },
    { ...route, points: Array.from({ length: 130 }, (_, i) => [i, 0]) },
    { ...route, end: 0 },
    { ...route, end: source.count },
    { ...route, stride: 0 },
    { ...route, stride: 1.4 },
  ])
    assert.throws(() => compileClipKeys(source, [{ ...anchor, route: invalid }]), /path/);
  assert.throws(() => compileClipKeys(source, [{ ...anchor, route, heading: undefined }]), /path/);
  assert.throws(
    () =>
      compileClipKeys(source, [
        { ...anchor, route },
        { ...anchor, route, step: 12 },
      ]),
    /Overlapping/,
  );
});

test('Version 10 walks reopen with a reconstructed path and keep editable points after the first bend', async () => {
  const source = newMotion(core, fresh(), 4);
  const plan = beginFootstepRoute({ source }, 6, 0);
  const { keys } = plan.adjust([plan.origin.clone().add({ x: 1, y: 0, z: 0.22 })]);
  const previous = keys.map(({ route, ...k }) => k);
  const legacy = saveVideoMotion({ ...source, editorKeys: previous }, 'Legacy path');
  const size = new DataView(await legacy.slice(0, 8).arrayBuffer()).getUint32(4, true);
  assert.equal(JSON.parse(await legacy.slice(8, 8 + size).text()).version, 10);
  const { sequence } = await openVideoMotion(core, legacy);
  const clip = solve(sequence, sequence.editorKeys);
  const [stroke] = listFootstepRoutes(clip);
  const edit = beginFootstepReshape(clip, stroke.joint, stroke.step).adjust(0, { dx: 0, dz: 0.025 });
  const result = solve(sequence, edit.keys);
  const file = saveVideoMotion({ ...sequence, editorKeys: edit.keys, resolved: result.resolved }, 'Bent');
  const loaded = (await openVideoMotion(core, file)).sequence;
  assert.ok(loaded.editorKeys.some((k) => k.route));
  assert.deepEqual(loaded.resolved.positions, result.resolved.positions);
  assert.deepEqual(loaded.editorKeys.find((k) => k.route).route, edit.keys.find((k) => k.route).route);
});
