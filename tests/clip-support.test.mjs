import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const vector = (x, y, z) => new Vector3(x, y, z);
const near = (a, b, tolerance = 1e-10) =>
  assert.ok(a.distanceTo(b) <= tolerance, a.toArray() + ' vs ' + b.toArray());
const pads = ({ joints }) => joints.flatMap((j, i) => (j.foot ? [i] : []));
function shiftPose(source, shift = vector(0, 0, 0)) {
  return {
    ...source,
    joints: source.joints.map((j) => ({ ...j, p: j.p.clone().add(shift) })),
    prop: source.prop && { ...source.prop, axis: source.prop.axis.clone() },
  };
}

function checkLinks(source, edited) {
  for (const [i, { p, parent }] of source.joints.entries()) {
    if (parent < 0) continue;
    const before = p.distanceTo(source.joints[parent].p);
    const after = edited.joints[i].p.distanceTo(edited.joints[parent].p);
    assert.ok(Math.abs(before - after) < 1e-10, 'length changed on joint ' + i);
  }
}

test('tracked support paths survive world travel, scaling, renamed joints and torso translation', () => {
  const core = new Core(readFileSync('build/studio.wasm'));
  for (const species of rigs.keys())
    for (const size of [1, 1.4]) {
      const take = { ...fresh(species), acting: true };
      if (size !== 1) {
        take.design = { ...core.rigTemplate(species), size };
        take.design.bones.forEach((b, i) => (b.name = 'Renamed ' + i));
      }
      core.load(take);
      for (const phase of [0, 0.32, 0.79]) {
        const rig = core.sample(phase);
        const travel = vector(25 + phase * rig.travel, 0, -6);
        const positions = new Float32Array(3 * (rig.joints.length + 1));
        rig.joints.forEach(({ p }, i) =>
          p
            .clone()
            .add(travel)
            .toArray(positions, 3 * i),
        );
        rig.prop.axis.toArray(positions, 3 * rig.joints.length);
        const source = trackedPose({ rig, count: 1, track: { positions } }, 0);
        const original = shiftPose(source);
        for (const pad of pads(source)) {
          const edited = shiftPose(source, vector(0.001, -0.006, 0.001));
          const upperBody = shiftPose(edited);
          const offsets = [];
          offsets[pad] = vector(0.002, 0.01, -0.001);
          assert.ok(fitClipSupports(source, edited, offsets));
          checkLinks(source, edited);
          for (const i of pads(source)) {
            for (const j of [i - 1, i, i + 1]) {
              const target = source.joints[j].p.clone();
              if (i === pad) target.add(offsets[pad]);
              near(edited.joints[j].p, target);
            }
          }
          assert.deepEqual(edited.prop, upperBody.prop);
          assert.deepEqual(edited.joints[rig.prop.joint], upperBody.joints[rig.prop.joint]);
        }
        assert.deepEqual(source, original);
      }
    }
});

test('a travelling clip keeps the fitted paw path through FK, preview and baking', () => {
  const core = new Core(readFileSync('build/studio.wasm'));
  const take = core.load({ ...fresh(3), acting: true });
  const rig = core.stance();
  rig.duration = 1;
  const count = 25;
  const times = Float64Array.from({ length: count }, (_, i) => i / (count - 1));
  const stride = (rig.joints.length + 1) * 3;
  const positions = new Float32Array(stride * count);
  for (const [step, phase] of times.entries()) {
    const pose = core.sample(phase);
    for (const [i, { p }] of pose.joints.entries()) {
      p.x += 34 + pose.travel * phase;
      p.toArray(positions, step * stride + 3 * i);
    }
    pose.prop.axis.toArray(positions, (step + 1) * stride - 3);
  }
  const source = { sourceMotion: true, tracked: true, take, rig, count, times, track: { positions } };
  const original = positions.slice();
  const paw = pads(rig)[1];
  const motion = compileClipKeys(source, [
    { joint: 0, step: 12, degrees: [0, 1, 0], offset: [0.002, -0.012, 0.001] },
    { joint: paw, step: 12, degrees: [0, 0, 0], offset: [0.004, 0.025, 0.001] },
  ]);
  const baked = motion.bake();
  for (let step = 0; step < count; step++) {
    const raw = trackedPose(source, step);
    const preview = motion.pose(step, true);
    const saved = trackedPose(baked, step);
    checkLinks(raw, preview);
    const weight = Math.max(0, 1 - Math.abs(step - 12) / 6);
    const delta = vector(0.004, 0.025, 0.001).multiplyScalar(weight * weight * (3 - 2 * weight));
    for (const i of pads(raw)) {
      const target = raw.joints[i].p.clone();
      if (i === paw) target.add(delta);
      near(preview.joints[i].p, target);
      near(saved.joints[i].p, target, 3e-6);
    }
  }
  assert.deepEqual(positions, original);
});

// The toe is the low end of the sole. Four consecutive chains represent
// a quadruped in rear/front order with no dependence on joint names.
function legs(count, noise = 0) {
  const joints = [];
  for (let i = 0; i < count; i++) {
    const x = 20 + i;
    const points = [
      vector(x, 2.2, 4),
      vector(x + noise, 1.2, 4),
      vector(x, 0.2, 4),
      vector(x, 0.03, 4),
      vector(x + 0.2, 0, 4),
    ];
    points.forEach((p, k) => joints.push({ parent: k ? joints.length - 1 : -1, p, foot: k === 3 }));
  }
  return { joints };
}

test('straight and nearly straight legs use consistent forward knees and rearward front elbows', () => {
  for (const noise of [0, -1e-9, 1e-9]) {
    const source = legs(4, noise);
    const edited = shiftPose(source, vector(0, -0.2, 0));
    assert.ok(fitClipSupports(source, edited));
    for (const [slot, i] of pads(source).entries()) {
      const side = slot % 2 ? -1 : 1;
      near(edited.joints[i - 2].p, vector(20 + slot + side * Math.sqrt(1 - 0.9 ** 2), 1.1, 4));
    }
    checkLinks(source, edited);
  }
});

test('the FK bend plane drives the knee and attached branches rotate with their parent link', () => {
  const source = legs(1, 0.3);
  for (const parent of [1, 3, 4, 5]) {
    source.joints.push({ parent, p: source.joints[parent].p.clone().add(vector(0.03, 0.05, 0.01)) });
  }
  const edited = shiftPose(source, vector(0, -0.12, 0));
  edited.joints[1].p.add(vector(-0.3, 0, 0.3));
  for (const i of [5, 8]) edited.joints[i].p.add(vector(-0.3, 0, 0.3));
  const before = shiftPose(edited);
  assert.ok(fitClipSupports(source, edited));
  assert.ok(edited.joints[1].p.z > 4.4, 'kept FK orientation instead of snapping to the source plane');
  checkLinks(source, edited);
  const angle = ({ joints }) =>
    joints[5].p.clone().sub(joints[1].p).angleTo(joints[1].p.clone().sub(joints[0].p));
  assert.ok(Math.abs(angle(before) - angle(edited)) < 1e-11);
  for (const i of [6, 7]) near(edited.joints[i].p, source.joints[i].p);
  assert.ok(edited.joints[8].p.distanceTo(before.joints[8].p) > 0.01);
});

test('floor checks include toe pivots, existing capture error and each candidate platform', () => {
  const source = legs(2, 0.35);
  for (const j of source.joints.slice(5)) j.p.y += 0.3;
  source.joints[4].p.y = -0.003;
  const floorAt = (p) => (p.x >= 20.5 ? 0.3 : 0);
  const edited = shiftPose(source, vector(0, -0.05, 0));
  const prior = shiftPose(edited);
  for (const [pad, delta] of [
    [8, vector(0, -0.01, 0)],
    [3, vector(0, -0.01, 0)],
    [3, vector(0.31, 0, 0)],
  ]) {
    const offsets = [];
    offsets[pad] = delta;
    assert.equal(fitClipSupports(source, edited, offsets, floorAt), false);
    assert.deepEqual(edited, prior);
  }
  assert.ok(fitClipSupports(source, edited, [], floorAt));
  near(edited.joints[4].p, source.joints[4].p);
  near(edited.joints[9].p, source.joints[9].p);
});

test('unreachable targets roll back every leg, released pads keep FK, and rounding noise is tolerated', () => {
  const source = legs(2);
  const edited = shiftPose(source, vector(0, -0.05, 0));
  const prior = shiftPose(edited);
  const offsets = [];
  offsets[8] = vector(4, 0, 0);
  assert.equal(fitClipSupports(source, edited, offsets), false);
  assert.deepEqual(edited, prior);
  offsets[8].x = NaN;
  assert.equal(fitClipSupports(source, edited, offsets), false);
  assert.deepEqual(edited, prior);
  assert.ok(fitClipSupports(source, edited, offsets, undefined, new Set([8])));
  assert.deepEqual(edited.joints.slice(5), prior.joints.slice(5));
  near(edited.joints[3].p, source.joints[3].p);
  const rounding = shiftPose(source, vector(0, 1e-9, 0));
  assert.ok(fitClipSupports(source, rounding));
  near(rounding.joints[3].p, source.joints[3].p, 1e-8);
  checkLinks(source, rounding);
});
