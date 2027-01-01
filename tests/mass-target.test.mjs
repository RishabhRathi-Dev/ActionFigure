import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { solveMassTarget } from '../apps/studio/mass-target.js';
import { createPoseBalance } from '../apps/studio/pose-balance.js';

const near = (a, b, tolerance = 1e-6) =>
  assert.ok(a.distanceTo(b) <= tolerance, a.toArray() + ' vs ' + b.toArray());

test('Mass target solves a coupled response from a nonzero offset using a bounded number of pose probes', () => {
  const start = new Vector3(0.15, -0.1, 0.03);
  const desired = new Vector3(0.21, -0.17, -0.04);
  const scratch = new Vector3();
  const response = ({ x, y, z }) =>
    scratch.set(8 + 0.7 * x - 0.1 * y, 1.2 + 0.1 * x + 0.8 * y + 0.15 * z, -3 + 0.9 * z - 0.12 * x);
  const target = response(desired).clone();
  let calls = 0;
  const result = solveMassTarget({
    target,
    start,
    tolerance: 1e-6,
    limit: 0.15,
    evaluate(p) {
      calls++;
      assert.ok(p.distanceTo(start) <= 0.15);
      return response(p);
    },
  });
  scratch.setScalar(NaN);
  assert.ok(result.reached && calls === result.evaluations && calls <= 6);
  near(result.translation, desired);
  near(result.center, target);
  assert.equal(result.error, result.center.distanceTo(target));
  assert.deepEqual(start.toArray(), [0.15, -0.1, 0.03]);
});

test('A singular response finds the nearest reachable point inside the translation limit', () => {
  const target = new Vector3(0.255, 0.2, 0.3);
  const evaluate = (p) => new Vector3(2 * p.x, p.y, 0);
  const result = solveMassTarget({ target, evaluate, limit: 0.2 });
  // The constrained least-squares gradient at (0.12, 0.16, 0) is
  // parallel to the radius of the 20 cm ball, with multiplier 0.25.
  assert.equal(result.reached, false);
  assert.ok(result.translation.length() <= 0.2);
  near(result.translation, new Vector3(0.12, 0.16, 0), 1e-5);
  near(result.center, evaluate(result.translation));
  const immovable = solveMassTarget({ target, evaluate: () => new Vector3() });
  near(immovable.translation, new Vector3());
  assert.equal(immovable.error, target.length());
});

test('A blocked axis retains other components and full extension allows a small crouch', () => {
  const blocked = solveMassTarget({
    target: new Vector3(0.12, 0.05, 0.03),
    evaluate: (p) => (p.x > 0.04 ? null : p),
  });
  assert.ok(!blocked.reached && blocked.translation.x <= 0.04);
  near(blocked.center, new Vector3(0.04, 0.05, 0.03), 0.0002);
  const ankle = new Vector3(0, -1, 0);
  const target = new Vector3(0.2, 0, 0);
  const crouch = solveMassTarget({ target, evaluate: (p) => (p.distanceTo(ankle) <= 1 ? p : null) });
  assert.ok(crouch.translation.y < 0 && crouch.translation.distanceTo(ankle) <= 1);
  assert.ok(crouch.error < target.distanceTo(ankle) - 1 + 0.0005);
});

test('Invalid, infeasible and exhausted probes never publish an unmeasured candidate', () => {
  const target = new Vector3(0.1, 0.1, 0.1);
  const evaluate = (p) => p;
  assert.equal(solveMassTarget({ target: new Vector3(Infinity, 0, 0), evaluate }), null);
  assert.equal(solveMassTarget({ target, evaluate: () => null }), null);
  assert.equal(solveMassTarget({ target, evaluate: () => new Vector3(0, NaN, 0) }), null);
  for (const budget of [1, 2, 3, 5, 9, 20]) {
    let calls = 0;
    const result = solveMassTarget({
      target,
      budget,
      evaluate(p) {
        calls++;
        return p.length() === 0 ? p : new Vector3(0, Infinity, NaN);
      },
    });
    assert.ok(calls === result.evaluations && calls <= budget);
    near(result.translation, new Vector3());
    assert.equal(result.error, target.length());
  }
});

function support(core, source) {
  const { center, measure } = createPoseBalance(core, source);
  const pose = (translation) => {
    const edited = {
      ...source,
      joints: source.joints.map((j) => ({ ...j, p: j.p.clone().add(translation) })),
    };
    return fitClipSupports(source, edited) ? edited : null;
  };
  return { center, measure, pose, evaluate: (translation) => measure(pose(translation)) };
}

test('A rising diagonal drag keeps moving sideways when the legs reach full extension', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  core.load({ ...fresh(2), acting: true });
  const { center, evaluate } = support(core, core.stance());
  let previous;
  for (let i = 60; i <= 90; ++i) {
    const target = center.clone().addScaledVector(new Vector3(0.3, 1, -0.5), i * 0.002);
    const result = solveMassTarget({ target, evaluate });
    assert.ok(result.center.y < target.y);
    assert.ok(Math.hypot(result.center.x - target.x, result.center.z - target.z) < 0.0005);
    if (previous) assert.ok(previous.distanceTo(result.center) < 0.003);
    previous = result.center;
  }
});

test('Measured mass reaches its target on built-in and customized rigs with fixed feet and prop loads', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of rigs.keys()) {
    for (const custom of [false, true]) {
      const take = { ...fresh(species), acting: true };
      if (custom) {
        take.design = { ...core.rigTemplate(species), size: 1.4 };
        take.design.bones.forEach((bone, i) => (bone.name = 'Altered ' + i));
      }
      core.load(take);
      for (const standing of [true, false]) {
        const source = standing ? core.stance() : core.sample(0.63);
        const { measure, pose, evaluate } = support(core, source);
        const moves = [new Vector3(0.1, -0.02, 0.05), new Vector3(-0.1, 0.01, -0.05)];
        // Close to extension, a linear extrapolation can exceed the
        // available leg span even though the desired centre is reachable.
        if (!species && !custom && standing) moves.push(new Vector3(0.18145, 0.10352, -0.02411));
        for (const move of moves) {
          const target = evaluate(move);
          const result = solveMassTarget({ evaluate, target });
          assert.ok(result.reached && result.evaluations <= 20);
          const edited = pose(result.translation);
          near(measure(edited), target, 0.0005);
          for (const [i, j] of source.joints.entries()) {
            if (!j.foot) continue;
            for (const joint of [i - 1, i, i + 1]) near(edited.joints[joint].p, source.joints[joint].p);
          }
        }
      }
    }
  }
});
