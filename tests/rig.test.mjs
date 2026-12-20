import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, defaults, rigs, movements } from '../apps/studio/core.js';
import { compareSamples } from '../apps/studio/comparison.js';
import { newSkeleton, afterAppend, prune } from '../apps/studio/designer.js';
import { bake } from '../apps/studio/glb.js';
import { drivePoints } from '../apps/studio/drive.js';

const core = new Core(readFileSync('build/studio.wasm'));
const branch = (name, parent = 2) => ({
  name,
  source: -1,
  parent,
  offset: [0.05, 0.02, 0.08],
  mass: 0.05,
  radius: 0.01,
  scale: 1,
});

test('Drive selection follows a renamed ankle, trimmed limb and moving prop particle', () => {
  for (const species of rigs.keys()) {
    const take = newSkeleton(core, species, 'Monitor', false);
    take.acting = true;
    const before = drivePoints(take, take.design.bones.length);
    assert.equal(take.design.bones[5].name, 'Left ankle');
    take.design.bones[5].name = 'Hock';
    const trim = prune(take, (b) => !core.sourceRole(species, b.source));
    trim.design.bones.push(branch('payload'));
    const after = drivePoints(trim, trim.design.bones.length);
    assert.equal(after.indexOf(before[5]), 5);
    assert.equal(after.indexOf(before.at(-1)), after.length - 1);
    assert.equal(after.indexOf(before[13]), species < 2 ? 9 : 13);
    assert.equal(new Set(after).size, after.length);
  }
});

test('Adding, mirroring and pruning branches keep keys, muscles and grip conditioning bound', () => {
  let take = newSkeleton(core, 0, 'Kite', true);
  const { bones } = take.design;
  const n = bones.length;
  const condition = { point: n, channel: 4, scale: 0.6, responseMs: 7 };
  take = { ...take, acting: true, physics: { ...defaults, assisted: false, muscleOnly: true, condition } };
  for (const bone of [branch('Left fin'), { ...branch('Right fin'), offset: [0.05, -0.02, 0.08] }]) {
    take = core.load(afterAppend(take, { ...take.design, bones: [...take.design.bones, bone] }));
    assert.deepEqual(take.physics.condition, { ...condition, point: take.design.bones.length });
  }
  take.keys = [{ joint: n + 1, step: 15, degrees: [1, 2, 3] }];
  const pull = core.musclePresets(0)[0];
  pull.insertion.joint = n + 1;
  pull.restLength = core.fitMuscle(0, pull);
  take.muscles = [pull];
  assert.throws(() => prune(take, (_, i) => i === n + 1), /Remove keys/);
  const trimmed = core.load(prune(take, (_, i) => i === n));
  assert.equal(trimmed.keys[0].joint, n);
  assert.equal(trimmed.muscles[0].insertion.joint, n);
  assert.deepEqual(trimmed.physics.condition, { ...condition, point: n + 1 });
  assert.equal(take.muscles[0].insertion.joint, n + 1);
});

test('Rejected design revisions keep the former names and geometry alive across WASM calls', () => {
  const t = newSkeleton(core, 3, 'Test', false);
  core.load(t);
  const before = core.sample(0.3);
  for (const edit of [
    (d) => (d.bones[3].parent = 3),
    (d) => (d.bones[1].name = d.bones[2].name),
    (d) => (d.bones[1].source = 2 ** 32 + 1),
    (d) => (d.bones[5].mass = NaN),
    (d) => (d.bones[0].radius = 0),
    (d) => (d.bones[0].name = '☃'.repeat(17)),
    (d) => (d.grip = 6),
    (d) => (d.size = Infinity),
    (d) => d.bones.push({ ...branch('Added'), parent: 6 }),
    (d) => (d.bones[5].scale = 1.1),
    (d) => d.bones.push({ ...branch('Added'), offset: [0, 0, 0] }),
    (d) => d.bones.splice(1, 1),
  ]) {
    const bad = structuredClone(t);
    edit(bad.design);
    assert.throws(() => core.load(bad));
    assert.deepEqual(core.sample(0.3), before);
  }
  for (let i = 0; i < 40; ++i) {
    t.design.bones[2].name = 'Chest ' + i;
    core.load(t);
    assert.equal(core.sample(0.25).joints[2].name, 'Chest ' + i);
  }
});

test('Physical A and B share a display mode and compare real samples by progress or elapsed time', () => {
  const trial = (travel, duration, n) => ({
    take: { travel },
    frames: Array.from({ length: n + 1 }, () => ({
      travel: 2,
      duration,
      joints: [{ name: 'Root', parent: -1, p: { x: 0, y: 0, z: 0 } }],
    })),
  });
  const a = trial(false, 1, 120),
    b = trial(true, 1, 120);
  assert.ok(compareSamples(a, b, 'phase').rows.every((r) => r.shift === 0));
  const c = trial(true, 2, 240);
  const { rows } = compareSamples(a, c, 'time');
  assert.equal(rows[73].index, 73);
  assert.equal(rows[176].index, 120);
  assert.equal(rows[240].index, 120);
  assert.equal(compareSamples(a, c, 'phase').rows[120].index, 60);
  c.frames[18].joints[0].name = 'different';
  assert.throws(() => compareSamples(a, c, 'time'), /mapping/);
});

for (const [species, [name]] of rigs.entries()) {
  for (const frame of [false, true]) {
    test(
      name +
        ' custom ' +
        (frame ? 'bare frame' : 'full template') +
        ' walks, jumps and turns with and without a prop',
      async () => {
        const t = newSkeleton(core, species, name + ' glider', frame);
        const d = t.design;
        d.size = frame ? 0.95 : 1.05;
        d.bones[2].name = 'Keel';
        d.bones.push(branch('Fin'));
        if (frame) d.grip = d.bones.length - 1;
        core.load(t);
        const muscles = core.anatomy(species).muscles;
        for (const acting of [false, true])
          for (const movement of movements.keys()) {
            const physics = { ...defaults, assisted: false, muscleOnly: true, movement };
            const trial = core.simulate({ ...t, muscles, acting, physics });
            const mass = d.bones.reduce((kg, b) => kg + b.mass, 0);
            assert.equal(trial.frames.length, 121);
            for (const pose of trial.frames) {
              assert.equal(pose.joints.length, d.bones.length);
              assert.equal(pose.joints.at(-1).name, 'Fin');
              assert.equal(pose.prop?.joint, acting ? d.grip : undefined);
              assert.ok(Math.abs(pose.stats.mass - pose.stats.propMass - mass) < 1e-7);
              const link = pose.joints.at(-1).p.distanceTo(pose.joints[2].p);
              assert.ok(Math.abs(link - d.size * Math.hypot(...d.bones.at(-1).offset)) < 1e-7);
              assert.equal(pose.stats.guide, 0);
              assert.equal(pose.stats.motorWork, 0);
            }
            const report = await validateBytes(bake(core, trial.take, trial));
            assert.equal(report.issues.numErrors, 0);
          }
      },
    );
  }
}
