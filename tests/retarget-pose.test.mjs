import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { transferPose } from '../apps/studio/retarget-pose.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const up = new Vector3(0, 1, 0);
const side = new Vector3(0, 0, 1);
const neutral = (species, acting = true) => newMotion(core, { ...fresh(species), acting }, 1);
const stride = ({ rig }) => 3 * (rig.joints.length + Number(!!rig.prop));
const point = (bank, row, i) => new Vector3().fromArray(bank, row + 3 * i);
const near = (actual, expected, tolerance = 2e-6) =>
  assert.ok(actual.distanceTo(expected) < tolerance, actual.toArray() + ' vs ' + expected.toArray());

function walk(draft) {
  const take = core.load({ ...draft, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0);
}

function checkLinks({ positions, scale }, count, target) {
  const { joints, prop } = target.rig;
  const width = stride(target);
  assert.ok(Number.isFinite(scale) && scale > 0);
  assert.ok(positions instanceof Float32Array);
  assert.equal(positions.length, width * count);
  assert.ok(positions.every(Number.isFinite));
  for (let row = 0; row < positions.length; row += width) {
    for (let i = 1; i < joints.length; i++) {
      const { parent, p } = joints[i];
      const length = point(positions, row, i).distanceTo(point(positions, row, parent));
      assert.ok(Math.abs(length - p.distanceTo(joints[parent].p)) < 1e-6);
    }
    if (prop) assert.ok(Math.abs(point(positions, row, joints.length).length() - 1) < 1e-7);
  }
}

test('All 36 loaded walks preserve target lengths, prop directions, stride and diagonal support order', () => {
  const targets = rigs.map((_, i) => neutral(i));
  for (const i of rigs.keys()) {
    const source = walk({ ...fresh(i), acting: true });
    const original = source.track.positions.slice();
    for (const [j, target] of targets.entries()) {
      const fit = transferPose(source, target);
      checkLinks(fit, source.count, target);
      const { positions, scale, pads } = fit;
      const expected = i < 2 ? (j < 2 ? [6, 15] : [6, 15, 15, 6]) : j < 2 ? [6, 16] : [6, 11, 16, 21];
      assert.deepEqual(pads, expected);
      const travel = (bank, width) => point(bank, steps * width, 0).sub(point(bank, 0, 0));
      near(travel(positions, stride(target)), travel(original, stride(source)).multiplyScalar(scale));
      if (i === j) {
        assert.equal(scale, 1);
        assert.ok(positions.every((v, k) => Math.abs(v - original[k]) < 1e-6));
      }
    }
    assert.deepEqual(source.track.positions, original);
  }
});

test('The neutral target follows a rigid stage turn, travel and rise through 180 degrees, with or without a prop', () => {
  for (const [from, to, hasSource, hasTarget] of [
    [0, 5, false, true],
    [2, 0, true, true],
    [1, 4, true, false],
  ]) {
    const source = neutral(from, hasSource);
    const target = neutral(to, hasTarget);
    const original = target.track.positions.slice();
    const yaw = (step) => (2 * Math.PI * step) / (source.count - 1);
    const shift = (step) => new Vector3(0.04 * step, 0.01 * step, -0.02 * step);
    for (let step = 0; step < source.count; ++step) {
      const row = step * stride(source);
      for (let i = 0; i < stride(source) / 3; ++i) {
        const p = point(source.track.positions, row, i).applyAxisAngle(up, yaw(step));
        if (i < source.rig.joints.length) p.add(shift(step));
        p.toArray(source.track.positions, row + 3 * i);
      }
    }
    const fit = transferPose(source, target);
    checkLinks(fit, source.count, target);
    for (let step = 0; step < source.count; ++step) {
      const row = step * stride(target);
      for (let i = 0; i < stride(target) / 3; ++i) {
        const expected = point(original, 0, i).applyAxisAngle(up, yaw(step));
        if (i < target.rig.joints.length) expected.addScaledVector(shift(step), fit.scale);
        near(point(fit.positions, row, i), expected, 6e-6);
      }
    }
    assert.deepEqual(target.track.positions, original);
  }
});

test('A renamed and uniformly resized rig reproduces the performance, without scaling the held axis', () => {
  const source = walk({ ...fresh(4), acting: true });
  const draft = newSkeleton(core, 4, 'Marionette', false);
  draft.design.size = 0.72;
  draft.design.bones.forEach((b, i) => (b.name = 'Link ' + i));
  draft.acting = true;
  const target = newMotion(core, draft, 1);
  const { positions, scale } = transferPose(source, target);
  assert.ok(Math.abs(scale - draft.design.size) < 1e-9);
  for (let k = 0; k < positions.length; ++k) {
    const axis = k % stride(target) >= stride(target) - 3;
    assert.ok(Math.abs(positions[k] - source.track.positions[k] * (axis ? 1 : scale)) < 1e-6);
  }
});

function feathered(species, label, extra) {
  const draft = newSkeleton(core, species, label, true);
  const { bones } = draft.design;
  bones.forEach((b, i) => (b.name = label + ' ' + i));
  function add(parent, offset) {
    bones.push({
      parent,
      source: -1,
      name: label + ' ' + bones.length,
      offset,
      radius: 0.015,
      mass: 0.03,
      scale: 1,
    });
  }
  add(2, [0.2, 0, 0.25]);
  add(bones.length - 1, [0.1, 0, 0.2]);
  if (extra) add(bones.length - 1, [0.06, 0.02, 0.1]);
  return newMotion(core, draft, 1);
}

test('Pruned, renamed rigs retain animated free branches and carry newly attached links with their parent', () => {
  const source = feathered(0, 'Quill', false);
  const target = feathered(3, 'Plume', true);
  const base = source.rig.joints[2].p;
  for (const i of [13, 14]) {
    const p = source.rig.joints[i].p.clone().sub(base).applyAxisAngle(side, 0.9).add(base);
    p.toArray(source.track.positions, 3 * i);
  }
  const fit = transferPose(source, target);
  assert.deepEqual(fit.pads, [6, 11, 11, 6]);
  checkLinks(fit, source.count, target);
  const joints = target.rig.joints;
  for (const i of [23, 24, 25]) {
    const expected = joints[i].p.clone().sub(joints[2].p).applyAxisAngle(side, 0.9).add(joints[2].p);
    near(point(fit.positions, 0, i), expected);
    near(point(fit.positions, stride(target), i), joints[i].p);
  }
});

test('A custom limb with a different rest direction carries its swing smoothly through the half turn', () => {
  function fin(offset) {
    const draft = newSkeleton(core, 0, 'Puppet', true);
    draft.design.bones.push({
      name: 'Fin',
      parent: 2,
      source: -1,
      offset,
      radius: 0.02,
      mass: 0.1,
      scale: 1,
    });
    return newMotion(core, draft, 1);
  }
  const source = fin([1, 0, 0]);
  const target = fin([0, 0, 1]);
  const swing = (body, step) => {
    const root = body.rig.joints[2].p;
    return body.rig.joints[13].p
      .clone()
      .sub(root)
      .applyAxisAngle(side, (step * Math.PI) / 30)
      .add(root);
  };
  for (let i = 0; i < source.count; ++i)
    swing(source, i).toArray(source.track.positions, stride(source) * i + 3 * 13);
  const fit = transferPose(source, target);
  for (let i = 0; i < source.count; ++i) near(point(fit.positions, stride(target) * i, 13), swing(target, i));
  const trim = {
    ...source,
    count: source.count - 30,
    track: { positions: source.track.positions.slice(stride(source) * 30) },
  };
  const partial = transferPose(trim, target);
  for (let i = 0; i < trim.count; ++i)
    near(point(partial.positions, stride(target) * i, 13), swing(target, i + 30));
});

test('Free arm gestures do not pull a four-legged target off its diagonal gait', () => {
  const source = walk(fresh());
  const edit = compileClipKeys(source, [
    { joint: 9, step: 35, degrees: [0, 95, 0] },
    { joint: 19, step: 60, degrees: [45, 90, 0] },
  ]).bake();
  assert.notDeepEqual(source.track.positions, edit.track.positions);
  const target = neutral(2, false);
  assert.deepEqual(transferPose(edit, target).positions, transferPose(source, target).positions);
});

test('A turning leap keeps a long low chest and jaw clear before support fitting', () => {
  const leap = core.simulate({ ...fresh(), travel: true }, { movement: 2 });
  const source = trialMotion(core, leap, 0);
  const target = neutral(2);
  const fit = transferPose(source, target);
  checkLinks(fit, source.count, target);
  const chest = target.rig.joints.findIndex((j) => j.name === 'Chest');
  const jaw = target.rig.prop.joint;
  for (let row = 0; row < fit.positions.length; row += stride(target)) {
    assert.ok(point(fit.positions, row, chest).y > 0);
    assert.ok(point(fit.positions, row, jaw).y > 0);
  }
});

test('Walks and turning leaps from forepaws keep free arms bent without reversing their elbows', () => {
  for (const species of [2, 3, 4, 5]) {
    const config = { ...fresh(species), acting: true, travel: true };
    const leap = trialMotion(core, core.simulate(config, { movement: 2 }), 0);
    for (const source of [walk(config), leap]) {
      for (const target of [neutral(0), neutral(1), neutral(0, false)]) {
        const { positions } = transferPose(source, target);
        for (const elbow of [9, 18]) {
          let prior;
          for (let row = 0; row < positions.length; row += stride(target)) {
            const p = (i) => point(positions, row, i);
            const upper = p(elbow).sub(p(elbow - 1));
            const lower = p(elbow + 1).sub(p(elbow));
            const normal = upper.clone().cross(lower).normalize();
            assert.ok(upper.angleTo(lower) > 0.08);
            if (prior) assert.ok(normal.angleTo(prior) < 0.18, 'Elbow plane flipped');
            const hand = p(elbow + 2).sub(p(elbow + 1));
            assert.ok(hand.angleTo(lower) < 1e-4, 'The wrist copied a paw pivot');
            prior = normal;
          }
        }
      }
    }
  }
});

test('Incomplete or degenerate source rows cannot publish invalid geometry', () => {
  const source = neutral(0);
  const target = neutral(3);
  assert.throws(() => transferPose({ ...source, count: source.count + 1 }, target), /Incomplete/);
  const bank = source.track.positions;
  bank[bank.length - 1] = NaN;
  assert.throws(() => transferPose(source, target), /position/);
  bank.fill(0, bank.length - 3);
  assert.throws(() => transferPose(source, target), /direction/);
  bank.copyWithin(3, 0, 3);
  assert.throws(() => transferPose(source, target), /direction/);
});
