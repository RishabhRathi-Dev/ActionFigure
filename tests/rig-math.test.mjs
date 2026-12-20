import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Core, defaults, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { compareSamples } from '../apps/studio/comparison.js';
import { jointTrace } from '../apps/studio/drive.js';
const core = new Core(readFileSync('build/studio.wasm'));
for (const [s, [name]] of rigs.entries()) {
  test(name + ' custom world-space COM, muscle power, CSV and independent A/B reconstruction', () => {
    let comError = 0,
      powerError = 0,
      timingError = 0,
      traceError = 0,
      compareError = 0,
      samples = 0,
      compSamples = 0;
    const orig = newSkeleton(core, s, 'A', true);
    const d = orig.design;
    d.bones.push({
      name: 'Tip',
      source: -1,
      parent: 2,
      scale: 1,
      offset: [0.05, 0.02, 0.08],
      radius: 0.01,
      mass: 0.05,
    });
    d.grip = d.bones.length - 1;
    d.size = 0.95;
    core.load(orig);
    const muscles = core.anatomy(s).muscles;
    for (const movement of [0, 1, 2]) {
      const ts = [];
      for (const acting of [false, true]) {
        const physics = {
          ...defaults,
          assisted: false,
          muscleOnly: true,
          movement,
          cycles: movement || !acting ? 1 : 2,
        };
        const trial = core.simulate({ ...orig, acting, physics, muscles, travel: acting });
        const last = trial.frames.length - 1;
        const iPoint = acting ? d.bones.length : d.bones.length - 1;
        const trace = jointTrace(trial, iPoint).trim().split('\n').slice(1);
        for (const [i, f] of trial.frames.entries()) {
          const m = f.stats.mass;
          const coords = f.joints.map((v, j) => [v.p, d.bones[j].mass]);
          if (acting)
            coords.push([
              f.joints[f.prop.joint].p.clone().addScaledVector(f.prop.axis, f.prop.length * 0.5),
              f.stats.propMass,
            ]);
          const com = coords
            .reduce((v, [p, m]) => v.addScaledVector(p, m), f.joints[0].p.clone().setScalar(0))
            .divideScalar(m);
          // Web rendering uses (forward, up, -left) relative to planned travel.
          // The COM ledger is in world metres and uses (forward, left, up).
          com.x += (f.travel * i) / last;
          comError = Math.max(comError, Math.hypot(com.x - f.stats.x, com.y - f.stats.z, -com.z - f.stats.y));
          if (!i) continue;
          const csv = trace[i - 1].split(',').map(Number);
          timingError = Math.max(timingError, Math.abs(csv[6] - (i * f.duration) / last));
          for (let k = 0; k < 12; k++)
            traceError = Math.max(traceError, Math.abs(csv[k + 7] - f.drive[f.drive.length - 12 + k]));
          for (const pull of f.muscles)
            powerError = Math.max(
              powerError,
              Math.abs((pull.work * f.stats.ticks) / f.duration + pull.rate * pull.tension),
            );
          samples++;
        }
        ts.push(trial);
      }
      for (const [a, b] of [ts, [...ts].reverse()])
        for (const mode of ['phase', 'time']) {
          const cmp = compareSamples(a, b, mode);
          assert.equal(cmp.rows.length, b.frames.length);
          let pk = -1;
          for (const [i, r] of cmp.rows.entries()) {
            const f = b.frames[i];
            const g = a.frames[r.index];
            if (mode === 'time') {
              const t = (i * f.duration) / (b.frames.length - 1),
                ref = (r.index * g.duration) / (a.frames.length - 1);
              assert.ok(
                Math.abs(Math.min(t, g.duration) - ref) <= g.duration / (a.frames.length - 1) / 2 + 1e-11,
              );
            } else {
              const ideal = (i * (a.frames.length - 1)) / (b.frames.length - 1);
              assert.ok(Math.abs(r.index - ideal) <= 0.5 + 1e-12);
            }
            const shifts = f.joints.map((joint, j) => {
              const p = joint.p.clone();
              const q = g.joints[j].p.clone();
              if (b.take.travel) {
                p.x += (f.travel * i) / (b.frames.length - 1);
                q.x += (g.travel * r.index) / (a.frames.length - 1);
              }
              return p.distanceTo(q);
            });
            const shift = Math.max(...shifts);
            assert.ok(Math.abs(shifts[r.joint] - shift) < 1e-11);
            compareError = Math.max(compareError, Math.abs(r.shift - shift));
            pk = Math.max(pk, shift);
            compSamples++;
          }
          assert.ok(Math.abs(pk - cmp.rows[cmp.peak].shift) < 1e-12);
        }
    }
    assert.equal(samples, 840);
    assert.equal(compSamples, 1692);
    assert.ok(comError < 1e-8, 'Payload-inclusive COM in metres: ' + comError);
    assert.ok(powerError < 1e-8, 'Step-start power in watts: ' + powerError);
    assert.ok(timingError < 1e-12);
    assert.equal(traceError, 0);
    assert.ok(compareError < 1e-11);
  });
}
