import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import {
  clipSupportHull,
  contactSource,
  createClipBalance,
  markClipContacts,
} from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const planted = (pose) => pose.joints.flatMap((j, i) => (j.planted ? [i] : []));

function capture(core, take, offset = () => new Vector3()) {
  core.load(take);
  const rig = core.stance();
  const count = 9;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const positions = new Float32Array(stride * count);
  const times = Float64Array.from({ length: count }, (_, i) => i / 30);
  rig.duration = times.at(-1);
  for (const joint of rig.joints) joint.planted = false;
  for (let i = 0; i < count; i++) {
    const shift = offset(i);
    let k = i * stride;
    for (const j of rig.joints) {
      j.p.clone().add(shift).toArray(positions, k);
      k += 3;
    }
    if (rig.prop) rig.prop.axis.toArray(positions, k);
  }
  return { take, rig, count, track: { positions }, times, sourceMotion: true, tracked: true };
}

test('Packed world poses keep their contacts through float noise and source boundaries', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    const source = capture(
      core,
      { ...fresh(species), acting: true },
      (i) => new Vector3(250 + 0.00002 * (i % 2), 0.00001 * Math.cos(i), -10),
    );
    const expected = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
    const before = source.track.positions.slice();
    for (const step of [0, 4, 8]) {
      const pose = trackedPose(source, step);
      assert.deepEqual(createClipBalance(core, source, step, pose).pads, expected);
      assert.equal(markClipContacts(source, step, pose), pose);
      assert.deepEqual(planted(pose), expected);
      const hull = clipSupportHull(source, step, pose);
      assert.ok(hull.length >= 2 && hull.every((p) => p.y === 0 && p.x > 240));
      hull[0].x = 0;
      assert.ok(pose.joints.every((j) => j.p.x > 240));
    }
    assert.deepEqual(source.track.positions, before);
    assert.deepEqual(planted(source.rig), []);
  }
});

test('Only quiet contacts on the real capture clock carry weight, including a toe pivot', () => {
  const core = new Core(bytes);
  const source = capture(core, fresh(), (i) => new Vector3(i * 0.003, 0, 0));
  const step = 4;
  source.times[3] = source.times[step] - 0.005;
  source.times[5] = source.times[step] + 0.005;
  const pose = trackedPose(source, step);
  assert.deepEqual(clipSupportHull(source, step, pose), []);
  assert.deepEqual(planted(markClipContacts(source, step, pose)), []);
  const pad = pose.joints.findIndex((j) => j.foot);
  const toe = pad + 1;
  const stride = source.track.positions.length / source.count;
  const point = pose.joints[toe].p.setY(0);
  for (const i of [step, step + 1]) point.toArray(source.track.positions, stride * i + toe * 3);
  pose.joints[pad].p.y = 0.04;
  assert.deepEqual(planted(markClipContacts(source, step, pose)), [pad]);
  assert.deepEqual(clipSupportHull(source, step, pose), [point]);
  assert.equal(createClipBalance(core, source, step, pose, pad).target(new Vector3()), null);
  pose.joints[toe].p.x += 0.05;
  assert.deepEqual(planted(markClipContacts(source, step, pose)), []);
  assert.deepEqual(clipSupportHull(source, step, pose), []);
});

test('A horizontal edit carries support to a new hold but never turns a slide into a plant', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    const source = capture(core, fresh(species));
    const pads = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
    const keys = [0, ...pads].flatMap((joint) =>
      [0, 2, 6, 8].map((step) => ({
        joint,
        step,
        degrees: [0, 0, 0],
        offset: [step < 4 ? 0 : 0.24, 0, 0.04],
      })),
    );
    const evaluator = compileClipKeys(source, keys);
    const contacts = contactSource({ source, evaluator, keys });
    const at = (i) => markClipContacts(contacts, i, evaluator.pose(i, true));
    assert.deepEqual(planted(at(1)), pads);
    assert.deepEqual(planted(at(4)), []);
    assert.deepEqual(planted(at(7)), pads);
    const hull = clipSupportHull(contacts, 7, at(7));
    assert.ok(hull.length >= 2);
    const home = clipSupportHull(source, 7, trackedPose(source, 7));
    for (const p of home) {
      const moved = p.clone().add(new Vector3(0.24, 0, 0.04));
      assert.ok(hull.some((q) => q.distanceTo(moved) < 1e-6));
    }
    assert.deepEqual(createClipBalance(core, contacts, 7, at(7)).pads, pads);
  }
});

test('A mirrored raised landing moves weight to the remaining planted foot at world height', () => {
  const core = new Core(bytes);
  for (const direction of [-1, 1]) {
    const landing = { first: 2, last: 6, height: 0.237, edge: direction, direction };
    const source = capture(core, fresh(), (i) => {
      const t = Math.max(0, Math.min(1, (i - landing.first) / (landing.last - landing.first)));
      return new Vector3(2 * direction * t, t * landing.height + 2 * t * (1 - t), 0);
    });
    source.landing = landing;
    const lift = new Vector3(0, 0.15, 0);
    const start = trackedPose(source, landing.first);
    const initial = createClipBalance(core, source, landing.first, start);
    assert.equal(initial.pads.length, 2);
    assert.ok(clipSupportHull(source, landing.first, start).every((p) => p.y === 0));
    const flight = trackedPose(source, 4);
    assert.deepEqual(clipSupportHull(source, 4, flight), []);
    assert.equal(createClipBalance(core, source, 4, flight).target(lift), null);
    const finish = trackedPose(source, landing.last);
    const [foot, other] = initial.pads;
    const { pads, center, target } = createClipBalance(core, source, landing.last, finish, foot);
    assert.deepEqual(pads, [other]);
    assert.ok(Math.abs(center.y - initial.center.y - landing.height) < 1e-6);
    const shifted = target(lift);
    const bearing = finish.joints[other].p;
    assert.equal(shifted.y, center.y);
    assert.ok(shifted.distanceTo(bearing) < center.distanceTo(bearing));
    finish.joints[foot].p.add(lift);
    assert.deepEqual(planted(markClipContacts(source, landing.last, finish)), [other]);
    assert.deepEqual(clipSupportHull(source, landing.last, finish), [bearing.clone().setY(landing.height)]);
    const unloaded = createClipBalance(core, source, landing.last, finish, foot);
    assert.deepEqual(unloaded.target(lift), unloaded.center);
  }
});

test('Custom rig contacts use the hierarchy, leaving even a shallow source preview unchanged', () => {
  const core = new Core(bytes);
  const take = newSkeleton(core, 3, 'Clip rig', true);
  take.design.size = 1.15;
  const source = capture(core, take);
  const before = structuredClone(source.rig);
  const pose = markClipContacts(source, 4, source.rig);
  assert.equal(planted(pose).length, 4);
  assert.deepEqual(createClipBalance(core, source, 4, pose).pads, planted(pose));
  assert.deepEqual(structuredClone(source.rig), before);
  assert.deepEqual(clipSupportHull(source, -1, pose), []);
  source.track.positions = source.track.positions.subarray(3);
  assert.deepEqual(clipSupportHull(source, 4, pose), []);
});
