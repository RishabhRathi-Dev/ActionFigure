import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Line3, Triangle, Vector3 } from 'three';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { createPoseBalance, supportHull } from '../apps/studio/pose-balance.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const near = (a, b) => assert.ok(a.distanceTo(b) < 1e-11, `${a.toArray()} ≠ ${b.toArray()}`);
const flat = (p) => p.clone().setY(0);

test('Only grounded, planted pads and their touching toes span the support region', () => {
  const pose = { joints: [] };
  function pad(x, y, z, planted, toe) {
    const parent = pose.joints.length;
    pose.joints.push({ p: new Vector3(x, y, z), foot: true, planted });
    pose.joints.push({ p: new Vector3(...toe), parent });
  }
  pad(-1, 0, -1, true, [1, 0, -1]);
  pad(-1, 0, 1, true, [1, 0, 1]);
  pad(0, 0, 0, true, [2, 0.008, 0]);
  pad(4, 0, 0, false, [5, 0, 0]);
  pad(2, 0.002, 0, true, [3, 0, 0]);
  const hull = supportHull(pose);
  assert.deepEqual(
    hull.map((p) => [p.x, p.z]),
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
  );
  assert.equal(supportHull(pose, 2).length, 3);
  hull[0].x = 99;
  assert.equal(pose.joints[0].p.x, -1);

  pose.joints.length = 0;
  pad(0, 0, 0, true, [0, 0, 0]);
  assert.equal(supportHull(pose).length, 1);
  pad(1, 0, 0, true, [2, 0, 0]);
  assert.deepEqual(
    supportHull(pose).map((p) => p.x),
    [0, 2],
  );
});

test('Candidate centre uses the actual point masses, including the shifted and rotated prop', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    const physics = { ...defaults, load: 3 };
    core.load({ ...fresh(species), acting: true, physics });
    const pose = core.sample(0.05);
    const balance = createPoseBalance(core, pose);
    const masses = core.mocapMasses();
    const candidate = core.sample(0.05);
    candidate.joints[2].p.x += 0.12;
    candidate.joints[candidate.prop.joint].p.z += 0.08;
    candidate.prop.axis.set(0, 0, 1);
    const out = new Vector3();
    for (const frame of [pose, candidate]) {
      const { prop, joints } = frame;
      const points = joints.map((j) => j.p);
      points.push(joints[prop.joint].p.clone().addScaledVector(prop.axis, prop.length / 2));
      const total = masses.reduce((a, b) => a + b);
      const expected = points.reduce((sum, p, i) => sum.addScaledVector(p, masses[i] / total), new Vector3());
      assert.equal(balance.measure(frame, out), out);
      near(out, expected);
      if (frame === pose) near(balance.center, expected);
    }
    assert.ok(out.distanceTo(balance.center) > 1e-4);
  }
});

test('A reach transfers weight toward the hand, keeping the existing dynamic stance allowance', () => {
  const core = new Core(bytes);
  core.load(fresh());
  const pose = core.sample(6 / steps);
  const { center, target, pads } = createPoseBalance(core, pose);
  assert.equal(pads.length, 2);
  const forward = target(new Vector3(0.2, 0, 0));
  assert.ok(forward.x - center.x > 0.03 && forward.x - center.x < 0.05);
  assert.ok(target(new Vector3(-0.2, 0, 0)).x < center.x - 0.03);
  assert.ok(forward.z < center.z, 'forward pressure moves toward the leading left foot');
  near(target(new Vector3(0, 1, 0)), center);
  const tiny = target(new Vector3(1e-8, 0, 0));
  assert.ok(tiny.distanceTo(center) <= 2.51e-9);

  // One pad alone cannot dictate static equilibrium during a moving walk.
  const walking = core.sample(58 / steps);
  const stance = createPoseBalance(core, walking);
  assert.equal(stance.pads.length, 1);
  const sole = walking.joints[stance.pads[0]].p;
  const margin = flat(stance.center).distanceTo(sole);
  assert.ok(margin > 0.2);
  near(stance.target(new Vector3()), stance.center);
  for (const reach of [1e-6, 0.3, -0.3, 1e5]) {
    const goal = stance.target(new Vector3(reach, 0, reach));
    assert.ok(flat(goal).distanceTo(sole) <= margin + 1e-12);
    assert.ok(goal.distanceTo(stance.center) <= Math.min(0.1, Math.abs(reach)));
  }
  const swing = walking.joints.findIndex((j) => j.foot && !j.planted);
  near(createPoseBalance(core, walking, swing).target(new Vector3(0, 0.15, 0)), stance.center);
  const unsupported = createPoseBalance(core, walking, stance.pads[0]);
  assert.deepEqual(unsupported.pads, []);
  assert.equal(unsupported.target(new Vector3(0, 0.2, 0)), null);
});

test('Lifting a foot eases weight onto remaining supports without a jump at pointer-down', () => {
  const core = new Core(bytes);
  core.load(fresh());
  const pose = core.sample(6 / steps);
  for (const pad of [6, 15]) {
    const { center, pads, target } = createPoseBalance(core, pose, pad);
    const support = pose.joints[pads[0]].p;
    const distance = (p) => flat(p).distanceTo(support);
    assert.equal(pads.length, 1);
    assert.notEqual(pads[0], pad);
    near(target(new Vector3()), center);
    near(target(new Vector3(0, -0.2, 0)), center);
    assert.ok(target(new Vector3(0, 1e-6, 0)).distanceTo(center) < 1e-9);
    let prior = distance(center);
    for (const height of [0.01, 0.02, 0.04, 0.08]) {
      const goal = target(new Vector3(0, height, 0));
      assert.equal(goal.y, center.y);
      assert.ok(distance(goal) < prior);
      prior = distance(goal);
    }
    assert.ok(prior < distance(center) * 0.2);
  }
});

test('During every gait phase, target changes respect both the drag direction and the support boundary', () => {
  // Verify against independent closest-point queries on a triangulated hull.
  function outside(p, hull) {
    const q = flat(p),
      closest = new Vector3();
    if (hull.length === 1) return q.distanceTo(hull[0]);
    if (hull.length === 2) return q.distanceTo(new Line3(...hull).closestPointToPoint(q, true, closest));
    let shortest = Infinity;
    for (let i = 2; i < hull.length; i++) {
      const patch = new Triangle(hull[0], hull[i - 1], hull[i]);
      shortest = Math.min(shortest, q.distanceTo(patch.closestPointToPoint(q, closest)));
    }
    return shortest;
  }
  const core = new Core(bytes);
  const drags = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8;
    return new Vector3(0.4 * Math.cos(a), -0.2, 0.4 * Math.sin(a));
  });
  for (const species of rigs.keys())
    for (const acting of [false, true]) {
      core.load({ ...fresh(species), acting });
      for (let step = 0; step < steps; step++) {
        const pose = core.sample(step / steps);
        const { center, target, pads } = createPoseBalance(core, pose);
        const region = supportHull(pose),
          allowance = outside(center, region);
        for (const drag of drags) {
          const p = target(drag);
          assert.ok(outside(p, region) <= allowance + 1e-11);
          assert.ok(p.clone().sub(center).dot(drag) >= -1e-11);
        }
        for (const pad of pads) {
          const remaining = supportHull(pose, pad);
          const goal = createPoseBalance(core, pose, pad).target(new Vector3(0, 0.08, 0));
          if (!remaining.length) assert.equal(goal, null);
          else assert.ok(outside(goal, remaining) <= outside(center, remaining) + 1e-11);
        }
      }
    }
});

test('Quadruped paw transfer follows support and scales with the custom rig', () => {
  const core = new Core(bytes);
  for (const species of [2, 3, 4, 5]) {
    const take = newSkeleton(core, species, 'Scaled', true);
    let original;
    for (const size of [1, 1.5]) {
      take.design.size = size;
      core.load(take);
      const pose = core.sample(6 / steps);
      const paw = pose.joints.findIndex((j) => j.foot && j.planted && j.name.endsWith('paw'));
      assert.ok(paw >= 0);
      const { center, pads, target } = createPoseBalance(core, pose, paw);
      assert.equal(pads.length, 2);
      assert.ok(pads.every((i) => pose.joints[i].p.x < center.x));
      const shift = target(new Vector3(0, 0.15 * size, 0)).sub(center);
      assert.ok(shift.x < -0.01);
      if (original) near(shift, original.clone().multiplyScalar(size));
      else original = shift;
    }
  }
});

test('Stock rigs can move the loaded body toward a lift target and retain every other pad', () => {
  const core = new Core(bytes),
    edited = new Core(bytes);
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true });
    const pose = core.sample(6 / steps);
    for (const pad of createPoseBalance(core, pose).pads) {
      const { center, pads, target, measure } = createPoseBalance(core, pose, pad);
      const lift = new Vector3(0, 0.08, 0);
      const goal = target(lift);
      const shift = goal.clone().sub(center);
      const keys = [];
      for (const [joint, delta] of [
        [0, shift],
        [pad, lift],
      ]) {
        for (const step of [114, 6, 18]) {
          keys.push({ joint, step, degrees: [0, 0, 0], offset: step === 6 ? delta.toArray() : [0, 0, 0] });
        }
      }
      edited.load({ ...take, plantFeet: true, keys });
      const candidate = edited.sample(6 / steps);
      near(candidate.joints[pad].p, pose.joints[pad].p.clone().add(lift));
      for (const other of pads) near(candidate.joints[other].p, pose.joints[other].p);
      // The fixed limbs retain part of the mass. The first body translation
      // must close most of the horizontal error before iterative refinement.
      const remaining = flat(measure(candidate)).distanceTo(flat(goal));
      assert.ok(remaining < 0.4 * shift.length(), `${rigs[species][0]} pad ${pad}`);
    }
  }
});

test('Missing masses, invalid candidates and non-finite goals never create a support or correction', () => {
  const core = new Core(bytes);
  core.load(fresh());
  const pose = core.sample(0);
  const invalid = core.mocapMasses();
  invalid[0] = NaN;
  for (const m of [null, [], invalid]) assert.equal(createPoseBalance({ mocapMasses: () => m }, pose), null);
  assert.equal(createPoseBalance({}, pose), null);
  assert.equal(createPoseBalance(core, pose, 2), null);
  const balance = createPoseBalance(core, pose);
  assert.equal(balance.target(new Vector3(Infinity, 0, 0)), null);
  assert.equal(balance.measure({ joints: [] }), null);
  const damaged = core.sample(0.2);
  damaged.joints[0].p.x = NaN;
  const out = new Vector3(1, 2, 3);
  assert.equal(balance.measure(damaged, out), null);
  near(out, new Vector3(1, 2, 3));
});
