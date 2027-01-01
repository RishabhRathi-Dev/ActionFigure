import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { beginAutoPose } from '../apps/studio/auto-pose.js';
import { sampledFlightAt } from '../apps/studio/auto-flight.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { editableRecording } from '../apps/studio/clip-source.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { jumpMoments } from '../apps/studio/jump-phases.js';
import { resizeMotion } from '../apps/studio/motion-length.js';
import { flightSteps } from '../apps/studio/motion-path.js';
import { createPoseBalance } from '../apps/studio/pose-balance.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes),
  scratch = new Core(bytes);
const path = { path: true };
const feet = (joints) => joints.flatMap((j, i) => (j.foot ? [i] : []));
const near = (a, b, tolerance = 1e-6) =>
  assert.ok(a.distanceTo(b) < tolerance, a.toArray() + ' vs ' + b.toArray());
function clipDrag(source, keys, step, selected = [0], options = path) {
  const clip = { source, keys, step, evaluator: compileClipKeys(source, keys) };
  return beginClipAutoPose(core, clip, selected.at(-1), selected, options);
}

test('A hip path drag shifts a walking body without lifting its feet or writing a jump', () => {
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true });
    const initial = core.sample(6 / steps);
    const gesture = beginAutoPose(core, scratch, take, 6, 0, undefined, [0], path);
    assert.equal(gesture(new Vector3()).take, take);
    for (const dy of [0.02, -0.04]) {
      const delta = new Vector3(0.02, dy, 0.008);
      const { take: edit, guide } = gesture(delta);
      assert.ok(edit.plantFeet && guide.supported && !guide.flight && !guide.limited);
      assert.deepEqual(jumpMoments(edit.keys, initial.joints, true), []);
      assert.ok(edit.keys.every((k) => !k.joint || !k.offset));
      scratch.checkAutoPose(edit);
      near(scratch.sample(6 / steps).joints[0].p, initial.joints[0].p.clone().add(delta));
      for (let i = 0; i <= steps; i++) {
        const base = core.sample(i / steps),
          posed = scratch.sample(i / steps);
        for (const pad of feet(initial.joints))
          for (const j of [pad, pad + 1]) near(posed.joints[j].p, base.joints[j].p);
      }
    }
    const high = gesture(new Vector3(0, 1, 0));
    assert.ok(high.guide.limited && high.guide.supported);
  }
});

test('A planted clip uses counterbalance, bounded guards and an immutable gesture snapshot', () => {
  const source = newMotion(core, { ...fresh(), acting: true });
  source.times[59] -= 0.003;
  const initial = compileClipKeys(source, []).pose(60);
  const balance = createPoseBalance(core, source.rig);
  const delta = new Vector3(0.07, -0.03, 0.035);
  const solve = clipDrag(source, [], 60);
  const { take, guide } = solve(delta);
  const curve = compileClipKeys(source, take.keys);
  curve.validate();
  const after = curve.pose(60, true);
  near(after.joints[0].p, guide.goal);
  const plain = compileClipKeys(
    source,
    take.keys.filter((k) => !k.joint),
  ).pose(60, true);
  const wanted = balance.target(delta);
  const error = (pose) => balance.measure(pose).sub(wanted).setY(0).length();
  assert.ok(error(after) < error(plain) * 0.75);
  for (const i of [0, 20, 100, 120]) assert.deepEqual(curve.pose(i, true), initial);
  solve(new Vector3(0.01, 0.02, 0));
  assert.deepEqual(solve(delta).take, take);
  assert.throws(() => solve(new Vector3(NaN, 0, 0)), /Invalid drag/);
  assert.ok(clipDrag(source, [], 60, [0], {})(new Vector3(0, 0.18, 0)).guide.flight);
});

test('A wraparound jump keeps its phases when pulling a point on either side of the apex', () => {
  for (const species of rigs.keys()) {
    const base = core.load({ ...fresh(species), acting: true });
    const edit = beginAutoPose(core, scratch, base, 6, 0)(new Vector3(0.07, 0.22, 0));
    const take = core.load(edit.take);
    const { joints } = core.sample(0);
    const [jump] = jumpMoments(take.keys, joints, true);
    assert.ok(jump.takeoff > jump.apex && jump.landing > jump.apex);
    const pads = feet(joints);
    for (const step of [
      Math.round((jump.takeoff + steps + 6) / 2) % steps,
      Math.round((jump.landing + 6) / 2),
    ]) {
      const initial = core.sample(step / steps);
      for (const selected of [[0], [pads[0]], pads]) {
        const delta = new Vector3(0.02, 0.015, 0.01);
        const gesture = beginAutoPose(core, scratch, take, step, selected.at(-1), undefined, selected, path);
        const { take: next, guide } = gesture(delta);
        assert.ok(guide.flight && !guide.limited);
        assert.deepEqual(jumpMoments(next.keys, joints, true), [jump]);
        assert.ok(!next.keys.some((k) => k.step === step && k.offset));
        scratch.checkAutoPose(next);
        const pose = scratch.sample(step / steps);
        for (const j of selected) near(pose.joints[j].p, initial.joints[j].p.clone().add(delta));
        if (selected.length === 1 && selected[0]) near(pose.joints[0].p, initial.joints[0].p);
      }
    }
  }
});

test('Changing both hands in flight leaves every body and pad key untouched', () => {
  const source = newMotion(core, fresh());
  const {
    take: { keys },
  } = clipDrag(source, [], 60, [0], {})(new Vector3(0, 0.24, 0));
  const initial = compileClipKeys(source, keys);
  const delta = new Vector3(0.015, 0.03, 0);
  const { take, guide } = clipDrag(source, keys, 55, [11, 20])(delta);
  assert.equal(guide.goals.length, 2);
  assert.deepEqual(
    take.keys.filter((k) => k.offset),
    keys.filter((k) => k.offset),
  );
  const curve = compileClipKeys(source, take.keys);
  for (let i = 0; i < source.count; i++) {
    const a = initial.pose(i, true),
      b = curve.pose(i, true);
    for (const j of [0, ...feet(a.joints)]) near(a.joints[j].p, b.joints[j].p);
    if (i === 55) for (const j of [11, 20]) near(a.joints[j].p.clone().add(delta), b.joints[j].p, 0.0005);
  }
});

test('A copied turning leap uses measured phases and current irregular times, including after resizing', () => {
  for (const species of rigs.keys()) {
    const trial = core.simulate({ ...fresh(species), acting: true }, { movement: 2 });
    const jump = flightSteps(trial.frames);
    const original = trialMotion(core, trial, 60);
    const source = resizeMotion(original, original.count + 12);
    source.times[52] += 0.001;
    const raw = source.track.positions.slice();
    const before = compileClipKeys(source, []);
    const delta = new Vector3(0.025, 0.018, -0.014);
    const { take, guide } = clipDrag(source, [], 52)(delta);
    assert.ok(guide.flight && !guide.limited);
    const { joints } = source.rig;
    assert.deepEqual(jumpMoments(take.keys, joints, false), [jump]);
    const after = compileClipKeys(source, take.keys);
    after.validate();
    near(after.pose(52).joints[0].p, before.pose(52).joints[0].p.clone().add(delta));
    const pad = feet(joints)[0];
    const toeLift = new Vector3(0.005, 0.012, 0);
    const footEdit = clipDrag(source, take.keys, 68, [pad])(toeLift);
    const footCurve = compileClipKeys(source, footEdit.take.keys);
    assert.deepEqual(jumpMoments(footEdit.take.keys, joints, false), [jump]);
    near(footCurve.pose(68).joints[pad].p, after.pose(68).joints[pad].p.clone().add(toeLift));
    for (let i = jump.takeoff; i <= jump.landing; i++)
      near(footCurve.pose(i, true).joints[0].p, after.pose(i, true).joints[0].p);
    assert.deepEqual(source.track.positions, raw);
    const trimmed = resizeMotion(original, 70);
    assert.throws(() => clipDrag(trimmed, [], 60), /planted/);
    assert.throws(() => clipDrag(trimmed, [], 60, feet(joints)), /takeoff and landing/);
  }
});

test('A video jump without phase tags remains editable without flattening the measured footwork', () => {
  const capture = JSON.parse(readFileSync(new URL('../fixtures/video/Jump.afmotion.json', import.meta.url)));
  const source = editableRecording(core.solveRecording(capture.take, capture.track));
  const raw = source.track.positions.slice();
  const before = compileClipKeys(source, []);
  const phases = { takeoff: 82, apex: 95, landing: 108 };
  assert.deepEqual(sampledFlightAt(source, 88), phases);
  const delta = new Vector3(0.012, 0.028, -0.003);
  for (const selected of [[0], [6, 20]]) {
    const { take } = clipDrag(source, [], 88, selected)(delta);
    const curve = compileClipKeys(source, take.keys);
    curve.validate();
    for (const joint of selected)
      near(curve.pose(88, true).joints[joint].p, before.pose(88).joints[joint].p.clone().add(delta), 0.0005);
    if (selected.includes(0)) assert.deepEqual(jumpMoments(take.keys, source.rig.joints, false), [phases]);
    else
      for (let i = 0; i < source.count; i++)
        near(curve.pose(i, true).joints[0].p, before.pose(i).joints[0].p);
    const second = clipDrag(source, take.keys, 88, selected)(delta);
    assert.equal(second.take.keys.length, take.keys.length);
  }
  assert.deepEqual(source.track.positions, raw);
  // Neither a camera cut nor another point supporting the body is free flight.
  const times = source.times.map((time, i) => time + (i >= 100 ? 0.2 : 0));
  assert.equal(sampledFlightAt({ ...source, times }, 88), undefined);
  const p = raw.slice();
  p[100 * (p.length / source.count) + 3 * 20 + 1] = 0;
  assert.equal(sampledFlightAt({ ...source, track: { positions: p } }, 88), undefined);
});
