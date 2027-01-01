import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { footContacts, moveFootContact } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const up = new Vector3(0, 1, 0);
const near = (a, b, tolerance = 1e-7) =>
  assert.ok(a.distanceTo(b) < tolerance, a.toArray() + ' vs ' + b.toArray());
const turn = (p, { pivot, dx, dz, yaw }) =>
  p
    .clone()
    .sub(pivot)
    .applyAxisAngle(up, yaw)
    .add(pivot)
    .add(new Vector3(dx, 0, dz));
function walk(species = 0, custom = false) {
  const input = { ...fresh(species), acting: true, travel: true };
  if (custom) {
    input.design = { ...core.rigTemplate(species), size: 1.4 };
    input.design.bones.forEach((b, i) => (b.name = 'Alternate ' + i));
  }
  const take = core.load(input);
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0);
}

function verify(source, span, result, original = compileClipKeys(source, [])) {
  const { joint } = span;
  const curve = compileClipKeys(source, result.keys);
  assert.ok(result.keys.some((k) => k.joint === joint && k.step === span.first));
  assert.ok(result.keys.some((k) => k.joint === joint && k.step === span.last));
  for (let i = span.first; i <= span.last; i++) {
    const a = original.pose(i).joints,
      b = curve.pose(i, true).joints;
    for (const k of [joint - 1, joint, joint + 1]) near(b[k].p, turn(a[k].p, result));
    for (const [j, { parent, foot }] of a.entries()) {
      if (parent < 0) continue;
      const length = (pose) => pose[j].p.distanceTo(pose[parent].p);
      assert.ok(Math.abs(length(a) - length(b)) < 1e-7);
      if (foot && j !== joint) near(a[j].p, b[j].p);
    }
  }
  return curve;
}

test('Footprint translation and yaw carry both planted sites and the ankle on loaded and custom walks', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const source = walk(species, custom);
      const before = source.track.positions.slice();
      const spans = footContacts(source);
      for (const span of spans.filter((s) => s.last - s.first > 10)) {
        const step = Math.round((span.first + span.last) / 2);
        const edit = beginFootPlacement({ source }, span, step);
        const result = edit({ dx: 0.035, dz: 0.025, yaw: 0.42 });
        assert.equal(result.limited, false);
        assert.deepEqual([result.dx, result.dz, result.yaw], [0.035, 0.025, 0.42]);
        verify(source, span, result);
      }
      assert.deepEqual(before, source.track.positions);
    }
});

test('A cropped 1,801-sample hold moves as two keys and repeated turns preserve the grip midpoint', () => {
  const source = newMotion(core, fresh(), 30);
  const [interval] = footContacts(source, { first: 810, last: 990, joint: 6 });
  const edit = beginFootPlacement({ source }, interval, 900);
  const first = edit({ dx: 0.04, dz: -0.02, yaw: 2.8 });
  assert.deepEqual([first.first, first.last, first.keys.length], [0, 1800, 2]);
  const initial = compileClipKeys(source, first.keys);
  const next = beginFootPlacement(
    { source, keys: first.keys, evaluator: initial },
    interval,
    900,
  )({ yaw: 0.8 });
  assert.equal(next.keys.length, 2);
  near(next.pivot, first.pivot.clone().add(new Vector3(0.04, 0, -0.02)));
  const curve = compileClipKeys(source, next.keys);
  for (const i of [0, 809, 900, 991, 1800]) {
    const joints = curve.pose(i, true).joints;
    for (const j of [5, 6, 7]) near(joints[j].p, turn(initial.pose(i).joints[j].p, next));
    near(joints[6].p.clone().lerp(joints[7].p, 0.5), next.pivot);
  }
  const released = moveFootContact(
    { source, keys: next.keys, evaluator: curve },
    { joint: 6, first: 0, last: 1800 },
    'lift',
    450,
  );
  assert.equal(released.step, 450);
  assert.ok(released.keys.length < 20);
  const raised = compileClipKeys(source, released.keys);
  near(raised.pose(450, true).joints[7].p, curve.pose(450, true).joints[7].p);
  assert.ok(raised.pose(460, true).joints[6].p.y > 0.03);
});

test('A custom branch attached to a planted pad inherits its full turn', () => {
  const source = newMotion(core, fresh());
  const { positions } = source.track;
  const stride = positions.length / source.count;
  const spur = source.rig.joints[6].p.clone().add(new Vector3(0.06, 0.03, 0.08));
  source.rig.joints.push({ name: 'Spur', parent: 6, p: spur });
  const extended = new Float32Array(source.count * (stride + 3));
  for (let i = 0; i < source.count; i++) {
    extended.set(positions.subarray(i * stride, (i + 1) * stride), i * (stride + 3));
    spur.toArray(extended, i * (stride + 3) + stride);
  }
  source.track.positions = extended;
  const [span] = footContacts(source, { joint: 6 });
  const result = beginFootPlacement({ source }, span, 50)({ yaw: 0.9 });
  const frame = compileClipKeys(source, result.keys).pose(50, true);
  near(frame.joints.at(-1).p, turn(spur, result));
});

test('A rolling toe keeps its anchor, the last stationary knot, and the changing heel clearance', () => {
  const source = newMotion(core, fresh());
  const stride = source.track.positions.length / source.count;
  const heel = source.rig.joints[6].p;
  const length = heel.distanceTo(source.rig.joints[7].p);
  const toe = heel.clone().add(new Vector3(length, 0, 0));
  for (let i = 0; i < source.count; i++) {
    const frame = trackedPose(source, i),
      edited = trackedPose(source, i);
    const roll = Math.min(40, Math.max(0, i - 40)) / 180;
    const axis = new Vector3(Math.cos(roll), -Math.sin(roll), 0).multiplyScalar(length);
    frame.joints[7].p.copy(frame.joints[6].p).add(axis);
    const offsets = [];
    offsets[6] = toe.clone().sub(axis).sub(frame.joints[6].p);
    assert.ok(fitClipSupports(frame, edited, offsets));
    edited.joints.forEach((j, k) => j.p.toArray(source.track.positions, i * stride + 3 * k));
  }
  const [span] = footContacts(source, { joint: 6 });
  const result = beginFootPlacement({ source }, span, 55)({ dx: -0.02, dz: 0.035, yaw: 0.75 });
  assert.ok(result.keys.some((k) => k.step === 40));
  assert.ok(result.keys.length < 50);
  const curve = verify(source, span, result);
  for (let i = 0; i <= 120; i++) near(curve.pose(i, true).joints[7].p, turn(toe, result));
});

test('A retimed swing eases into the footprint and a later contact edit keeps the new heading', () => {
  const input = walk();
  const source = retimePath(input, pathTiming({ times: input.times, step: 48, target: 53 }));
  const span = footContacts(source, { joint: 15 }).at(-1);
  const placed = beginFootPlacement({ source }, span, 90)({ dx: 0.012, dz: -0.02, yaw: 0.4 });
  const curve = verify(source, span, placed);
  const heading = (i) => curve.yaw(15, i);
  assert.equal(heading(20), 0);
  assert.ok(heading(59) > 0.395 && heading(59) < 0.4);
  for (let i = 21; i < 60; i++) assert.ok(heading(i) >= heading(i - 1));
  for (const step of [57, 65]) {
    const result = moveFootContact({ source, keys: placed.keys, evaluator: curve }, span, 'plant', step);
    assert.equal(result.step, step);
    const edited = compileClipKeys(source, result.keys);
    for (let i = step; i <= span.last; i++) {
      for (const j of [15, 16]) near(edited.pose(i, true).joints[j].p, curve.pose(span.first).joints[j].p);
    }
  }
});

test('Reach reduces the entire gesture while cuts, explicit pins and neighboring poses stay fixed', () => {
  const source = walk();
  const span = footContacts(source, { joint: 15 }).at(-1);
  const keys = [{ joint: 19, step: 45, degrees: [0, 0, 15] }];
  const edit = beginFootPlacement({ source, keys }, span, 90);
  const result = edit({ dx: 0.8, dz: 0.05, yaw: 0.1 });
  assert.ok(result.limited && result.dx > 0.07 && result.dx < 0.2);
  assert.equal(result.dx / 16, result.dz);
  assert.equal(result.dx / 8, result.yaw);
  const old = compileClipKeys(source, keys);
  const curve = verify(source, span, result, old);
  for (let i = 0; i <= 45; i++) assert.deepEqual(curve.pose(i), old.pose(i));
  assert.throws(() => beginFootPlacement({ source: { ...source, pinSteps: [77] } }, span, 90), /protected/);
  const times = source.times.slice();
  for (let i = 60; i < times.length; i++) times[i] += 0.2;
  assert.throws(() => beginFootPlacement({ source: { ...source, times } }, span, 90), /protected/);
  assert.throws(() => edit({ dx: NaN }), /Invalid/);
  assert.equal(edit({}).keys, keys);
});

test('An independently keyed wrist leaves a custom footprint editable without disturbing the arm', () => {
  const source = newMotion(core, fresh(), 4);
  const span = footContacts(source, { joint: 6 })[0];
  const keys = [{ joint: 10, step: 120, degrees: [15, 0, 0] }];
  const before = compileClipKeys(source, keys);
  const edit = beginFootPlacement({ source, keys }, span, 120)({ dx: 0.04, yaw: 0.23 });
  assert.equal(edit.limited, false);
  assert.ok(edit.keys.includes(keys[0]));
  const after = verify(source, span, edit, before);
  near(before.pose(120).joints[10].p, after.pose(120).joints[10].p);
  for (const joint of [0, 3, 7]) {
    const keyed = [{ ...keys[0], joint }];
    assert.throws(() => beginFootPlacement({ source, keys: keyed }, span, 120), /protected/);
  }
});

test('Only generated foot placements can carry finite signed rotations', () => {
  const source = newMotion(core, fresh());
  const key = { joint: 6, step: 60, contact: true, offset: [0, 0, 0], degrees: [0, 0, 0], yaw: 0.35 };
  for (const change of [
    { contact: undefined },
    { yaw: NaN },
    { yaw: Infinity },
    { yaw: Math.PI + 0.1 },
    { joint: 0 },
  ]) {
    assert.throws(() => compileClipKeys(source, [{ ...key, ...change }]), /Invalid/);
  }
  const curve = compileClipKeys(source, [key]);
  const before = trackedPose(source, 60).joints,
    after = curve.pose(60, true).joints;
  near(before[6].p, after[6].p);
  near(after[7].p, turn(before[7].p, { ...key, pivot: before[6].p, dx: 0, dz: 0 }));
});
