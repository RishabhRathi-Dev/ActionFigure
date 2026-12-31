import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Core, fresh, plantedJoint, rigs, steps } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { createReview } from '../apps/studio/review.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const pitch = (joint, step, angle) => ({ joint, step, degrees: [0, angle, 0] });

test('Plant feet preserves world support, swing and link lengths on stock and custom gaits', () => {
  const base = new Core(bytes);
  const raw = new Core(bytes);
  const planted = new Core(bytes);
  for (const i of rigs.keys()) {
    const scaffold = newSkeleton(base, i, 'Custom', true);
    scaffold.design.size = 1.2;
    for (const source of [{ ...fresh(i), acting: true }, scaffold]) {
      const take = base.load({ ...source, travel: true });
      const keys = [pitch(0, 0, 0), pitch(0, 60, i ? 4 : 25)];
      raw.load({ ...take, keys });
      const edit = planted.load({ ...take, keys, plantFeet: true });
      assert.equal(edit.plantFeet, true);
      assert.deepEqual(planted.sample(0), planted.sample(1));
      const anchors = new Map();
      let rawDrift = 0;
      // Include subframes outside the preflight grid and both loop ends.
      for (let k = 0; k <= 3 * steps; k++) {
        const phase = k / (3 * steps);
        const { joints, travel } = base.sample(phase);
        const q = planted.sample(phase).joints;
        const free = raw.sample(phase).joints;
        assert.deepEqual(q[2], free[2], 'chest edit retained');
        for (let j = 1; j < joints.length; j++) {
          const a = joints[j];
          const b = q[j];
          const rest = a.p.distanceTo(joints[a.parent].p);
          assert.ok(Math.abs(rest - b.p.distanceTo(q[b.parent].p)) < 1e-10);
          if (!a.foot) continue;
          assert.equal(b.planted, a.planted);
          for (const p of [j - 1, j, j + 1]) assert.ok(q[p].p.distanceTo(joints[p].p) < 1e-11);
          if (!b.planted) {
            anchors.delete(j);
            continue;
          }
          const point = b.p.clone();
          const released = free[j].p.clone();
          point.x += phase * travel;
          released.x += phase * travel;
          if (!anchors.has(j)) anchors.set(j, { point, released });
          rawDrift = Math.max(rawDrift, released.distanceTo(anchors.get(j).released));
          assert.ok(point.distanceTo(anchors.get(j).point) < 1e-10, 'sliding support');
        }
      }
      assert.ok(rawDrift > 0.01, 'fixture must displace a free foot during stance');
    }
  }
});

test('Large torso bends keep the knees continuous at right angles and opposite axes', () => {
  const core = new Core(bytes);
  for (const angle of [110, 180]) {
    core.load({ ...fresh(), plantFeet: true, keys: [pitch(0, 0, 0), pitch(0, 60, angle)] });
    let prior = core.sample(0).joints;
    for (let k = 1; k <= steps; k++) {
      const joints = core.sample(k / steps).joints;
      for (const [pad, j] of joints.entries()) {
        if (j.foot) assert.ok(prior[pad - 2].p.distanceTo(joints[pad - 2].p) < 0.04, 'knee pop');
      }
      prior = joints;
    }
  }
});

test('Explicit lower-limb keys release only that limb, including after save and reload', () => {
  const core = new Core(bytes);
  const take = core.load({ ...fresh(3), keys: [pitch(0, 45, 4)] });
  const { joints } = core.sample(0);
  const pads = joints.flatMap((j, i) => (j.foot ? [i] : []));
  assert.equal(pads.length, 4);
  const pad = pads[1];
  const free = { ...take, keys: [...take.keys, pitch(pad - 2, 40, 12)] };
  core.load(free);
  const raw = core.sample(0.2).joints;
  const edited = core.load({ ...free, plantFeet: true });
  assert.deepEqual(core.load(JSON.parse(JSON.stringify(edited))), edited);
  const fitted = core.sample(0.2).joints;
  assert.deepEqual(fitted[pad], raw[pad]);
  for (const p of pads) {
    assert.equal(plantedJoint(edited, joints, p - 3), false, 'mount stays editable');
    for (let i = p - 2; i <= p + 1; i++) assert.equal(plantedJoint(edited, joints, i), p !== pad);
    if (p !== pad) assert.ok(fitted[p].p.distanceTo(raw[p].p) > 0.001);
  }
  assert.deepEqual(core.load({ ...edited, plantFeet: false }), free);
  assert.deepEqual(core.sample(0.2).joints, raw);
});

test('An impossible later support or malformed option leaves the active revision intact', () => {
  const core = new Core(bytes);
  core.load({ ...fresh(), plantFeet: true, keys: [pitch(0, 0, 25)] });
  const pose = core.sample(0.17);
  const impossible = { ...fresh(5), plantFeet: true, keys: [pitch(1, 0, 0), pitch(1, 60, -90)] };
  assert.throws(() => core.load(impossible), /foot cannot reach/);
  // These forward leans put an elbow below the floor while its paw stays fixed.
  for (const [species, angle] of [
    [3, 30],
    [4, 60],
    [5, 60],
  ]) {
    const keys = [pitch(0, 0, 0), pitch(0, 60, angle)];
    assert.throws(() => core.load({ ...fresh(species), plantFeet: true, keys }), /foot cannot reach/);
  }
  // Extreme rotations can cancel the two candidate bend planes.
  for (const [species, degrees] of [
    [0, [0, 130, 165]],
    [1, [0, 150, 150]],
    [1, [-160, 0, 0]],
  ]) {
    const keys = [pitch(0, 0, 0), { joint: 0, step: 60, degrees }];
    assert.throws(() => core.load({ ...fresh(species), plantFeet: true, keys }), /foot cannot reach/);
  }
  assert.throws(() => core.load({ ...fresh(), plantFeet: 'yes' }), /Invalid take/);
  assert.deepEqual(core.sample(0.17), pose);
  for (const phase of [NaN, Infinity, -0.0001, 1.0001]) assert.throws(() => core.sample(phase));
});

test('Review protects the support mode and leg membership even for zero-valued keys', () => {
  const core = new Core(bytes);
  const review = createReview({ core, bytes, el: () => ({}) });
  const take = review.read({
    ...fresh(),
    keys: [pitch(0, 10, 20)],
    plantFeet: true,
    review: { lock: { start: 4, end: 15 } },
  });
  const pose = core.sample(0.1);
  const pad = pose.joints.findIndex((j) => j.foot);
  assert.throws(() => review.load({ ...take, plantFeet: false }, take), /protected/);
  const released = { ...take, keys: [...take.keys, pitch(pad, 90, 0)] };
  assert.throws(() => review.load(released, take), /protected/);
  assert.deepEqual(core.sample(0.1), pose);
});
