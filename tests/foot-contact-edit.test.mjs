import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { beginFootContact, footContacts, moveFootContact } from '../apps/studio/foot-contact-edit.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
function walk(species = 0, custom = false) {
  const input = { ...fresh(species), acting: true, travel: true };
  if (custom) {
    input.design = { ...core.rigTemplate(species), size: 1.4 };
    input.design.bones.forEach((bone, i) => (bone.name = 'Custom ' + i));
  }
  const take = core.load(input);
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0);
}

function bounds(intervals) {
  return intervals.map(({ joint, first, last }) => [joint, first, last]);
}

test('Contact spans use both visible world samples and absolute frame numbers, excluding slides and clipped edges', () => {
  const source = walk();
  const intervals = footContacts(source);
  assert.deepEqual(bounds(intervals), [
    [6, 0, 72],
    [15, 0, 12],
    [15, 60, 120],
  ]);
  const pose = (i) => trackedPose(source, i);
  const partial = footContacts({ count: source.count, times: source.times }, { first: 40, last: 90, pose });
  assert.deepEqual(bounds(partial), [
    [6, 40, 72],
    [15, 60, 90],
  ]);
  assert.deepEqual(
    partial.map((s) => [s.plant, s.lift]),
    [
      [false, true],
      [true, false],
    ],
  );
  const slide = (i) => {
    const frame = pose(i);
    for (const j of [6, 7]) frame.joints[j].p.x += i * 0.0004;
    return frame;
  };
  assert.deepEqual(footContacts(source, { pose: slide, joint: 6 }), []);
});

test('Both edges move earlier and later on loaded walks across built-in and customized rigs', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const source = walk(species, custom);
      const original = source.track.positions.slice();
      const spans = footContacts(source);
      const lift = spans.find((s) => s.first === 0 && s.last >= 12 && s.last <= 110);
      const plant = spans.find((s) => s.first > 12 && s.first < 100 && s.last >= 100);
      for (const [edge, interval] of [
        ['plant', plant],
        ['lift', lift],
      ]) {
        const { joint } = interval;
        const initial = edge === 'lift' ? interval.last : interval.first;
        const change = beginFootContact({ source }, interval, edge);
        const anchor = trackedPose(source, initial).joints[joint].p;
        for (const delta of [3, -3]) {
          const result = change(initial + delta);
          assert.equal(result.limited, false);
          assert.equal(result.step, initial + delta);
          assert.ok(result.keys.every((k) => k.contact && k.offset && k.joint === joint));
          const curve = compileClipKeys(source, result.keys);
          const edited = footContacts(source, { pose: curve.pose, joint });
          assert.ok(edited.some((s) => s.first === result.first && s.last === result.last));
          for (let i = result.first; i <= result.last; ++i) {
            const foot = curve.pose(i, true).joints[joint];
            assert.ok(foot.p.distanceTo(anchor) < 0.002);
          }
          const swing = curve.pose(result.step + (edge === 'lift' ? 1 : -1), true);
          assert.ok(swing.joints[joint].p.y > 0.0005);
          assert.ok(swing.joints[joint].p.distanceTo(anchor) < 0.01);
          const other = source.rig.joints.findIndex((j, k) => j.foot && k !== joint);
          const check = curve.pose(initial + delta, true);
          assert.deepEqual(check.joints[other].p, trackedPose(source, initial + delta).joints[other].p);
        }
      }
      assert.deepEqual(source.track.positions, original);
    }
});

test('Returning a contact to its captured boundary restores the original swing exactly', () => {
  const source = walk();
  const interval = footContacts(source)[2];
  const moved = moveFootContact({ source }, interval, 'plant', 55);
  const edited = { ...source, editorKeys: moved.keys };
  const restored = moveFootContact({ source: edited }, footContacts(edited)[2], 'plant', 60);
  assert.deepEqual(restored.keys, []);
  assert.deepEqual(compileClipKeys(source, restored.keys).bake().track.positions, source.track.positions);
});

test('A distant foot key retains its local fade and does not lift a later stance', () => {
  const source = walk();
  const keys = [{ joint: 15, step: 114, offset: [0, 0.02, 0], degrees: [0, 0, 0] }];
  const original = compileClipKeys(source, keys);
  const [span] = footContacts(source, { pose: original.pose, joint: 15 });
  const result = moveFootContact({ source, keys }, span, 'lift', 10);
  assert.equal(result.step, 10);
  const edited = compileClipKeys(source, result.keys);
  for (let i = 60; i < source.count; ++i) assert.deepEqual(edited.pose(i), original.pose(i));
});

test('Standing poses allow a late plant and early lift with eased clearance at clip endpoints', () => {
  const source = newMotion(core, fresh(), 30);
  const [span] = footContacts(source, { joint: 6 });
  for (const [edge, step, sign] of [
    ['plant', 1200, -1],
    ['lift', 600, 1],
  ]) {
    const result = moveFootContact({ source }, span, edge, step);
    assert.equal(result.step, step);
    assert.ok(result.keys.length < 20);
    const curve = compileClipKeys(source, result.keys);
    const y = (i) => curve.pose(i, true).joints[6].p.y;
    assert.equal(y(step), 0);
    assert.ok(y(step + sign) > 0.0005 && y(step + sign) < 0.005);
    assert.ok(y(step + 10 * sign) > 0.03);
    assert.equal(y(step + 10 * sign), y(sign < 0 ? 0 : source.count - 1));
  }
});

test('A rolling sole can hold on the toe through a delayed lift', () => {
  const source = newMotion(core, fresh());
  const stride = source.track.positions.length / source.count;
  const floor = source.rig.joints[6].p;
  const length = floor.distanceTo(source.rig.joints[7].p);
  const toe = floor.clone().add(new Vector3(length, 0, 0));
  for (let i = 0; i < source.count; ++i) {
    const frame = trackedPose(source, i),
      edited = trackedPose(source, i);
    const angle = 0.06 + i / 700;
    const axis = new Vector3(Math.cos(angle), -Math.sin(angle), 0).multiplyScalar(length);
    frame.joints[7].p.copy(frame.joints[6].p).add(axis);
    const goal = toe.clone().sub(axis);
    if (i > 60) goal.y += Math.min(0.05, (i - 60) ** 2 * 0.0008);
    const offsets = [];
    offsets[6] = goal.sub(frame.joints[6].p);
    assert.ok(fitClipSupports(frame, edited, offsets));
    edited.joints.forEach((j, k) => j.p.toArray(source.track.positions, i * stride + 3 * k));
  }
  const [span] = footContacts(source, { joint: 6 });
  assert.equal(span.liftSite, 'toe');
  assert.equal(span.last, 60);
  const result = moveFootContact({ source }, span, 'lift', 65);
  assert.equal(result.step, 65);
  const curve = compileClipKeys(source, result.keys);
  for (let i = 59; i <= 65; ++i) {
    const { joints } = curve.pose(i, true);
    assert.ok(joints[7].p.distanceTo(toe) < 1e-6);
    assert.ok(joints[6].p.y > 0.01);
  }
});

test('A retimed swing cannot cross cuts, protected samples or a foreign keyed pose', () => {
  const raw = walk();
  const source = retimePath(raw, pathTiming({ times: raw.times, step: 58, target: 61 }));
  const [span] = footContacts(source, { joint: 6 });
  const keys = [{ joint: 19, step: 81, degrees: [0, 0, 20] }];
  const clip = { source: { ...source, pinSteps: [65] }, keys };
  const change = beginFootContact(clip, span, 'lift');
  for (const target of [10, 110]) {
    const result = change(target);
    assert.ok(result.limited && result.step >= 65 && result.step < 81);
    assert.ok(result.keys.includes(keys[0]));
    const curve = compileClipKeys(source, result.keys),
      before = compileClipKeys(source, keys);
    for (const i of [0, 65, 81, 120]) assert.deepEqual(curve.pose(i), before.pose(i));
  }
  const times = source.times.slice();
  for (let i = 34; i < source.count; ++i) times[i] += 0.2;
  const split = footContacts({ ...source, times }, { joint: 6 });
  assert.deepEqual(bounds(split), [
    [6, 0, 33],
    [6, 34, 72],
  ]);
  assert.equal(split[0].lift, false);
  assert.equal(split[1].plant, false);
  assert.throws(() => beginFootContact({ source: { ...source, times } }, split[1], 'plant'), /protected/);
});
