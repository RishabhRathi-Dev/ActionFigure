import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Core, fresh, movements, rigs } from '../apps/studio/core.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' versus ' + expected);

test('Capacity estimator projects fibre stress once and rejects unsupported inputs', () => {
  const core = new Core(wasm);
  const architecture = { massKg: 0.106, fibreM: 0.1, pennationDeg: 60, stressPa: 300000 };
  const estimate = core.estimateMuscle(architecture);
  close(estimate.areaM2, 0.001);
  close(estimate.forceN, 150);
  close(core.estimateMuscle({ ...architecture, pennationDeg: 0 }).forceN, 300);
  for (const invalid of [
    { massKg: 0 },
    { massKg: '1' },
    { massKg: 10001 },
    { fibreM: 0 },
    { fibreM: 101 },
    { pennationDeg: 90 },
    { pennationDeg: -1 },
    { stressPa: 0 },
    { stressPa: Infinity },
    { massKg: 100, fibreM: 0.001 },
  ])
    assert.equal(core.estimateMuscle({ ...architecture, ...invalid }), null);
  assert.deepEqual(core.estimateMuscle(architecture), estimate);
  assert.throws(() => core.anatomy(6));
});

for (const [species, [name]] of rigs.entries()) {
  test(name + ' regional estimates, loaded and unloaded physical previews', () => {
    const core = new Core(wasm);
    const { muscles, inputs } = core.anatomy(species);
    assert.equal(muscles.length, [13, 15, 15, 15, 16, 15][species]);
    assert.equal(new Set(muscles.map((m) => m.name)).size, muscles.length);
    assert.equal(inputs.length, muscles.length);
    assert.equal(muscles[0].name, 'Left knee');
    for (const i of [0, 2, 4, 6, 8, 11]) {
      assert.deepEqual(inputs[i], inputs[i + 1]);
      assert.equal(muscles[i].capacity, muscles[i + 1].capacity);
    }
    for (const [i, muscle] of muscles.entries()) {
      assert.equal(core.fitMuscle(species, muscle), muscle.restLength);
      const { massKg, fibreM, pennationDeg, stressPa } = inputs[i];
      const force = (massKg * stressPa * Math.cos((pennationDeg * Math.PI) / 180)) / (1060 * fibreM);
      close(muscle.capacity, force);
      assert.equal(core.estimateMuscle(inputs[i]).forceN, muscle.capacity);
    }
    const physics = { assisted: false, muscleOnly: true };
    for (const acting of [false, true]) {
      const take = core.load({ ...fresh(species), acting, muscles });
      assert.deepEqual(take.muscles, muscles);
      assert.equal(take.inputs, undefined);
      for (const movement of movements.keys()) {
        const trial = core.simulate(take, { ...physics, movement });
        assert.equal(trial.firstLimit, undefined);
        assert.ok(trial.frames.at(-1).joints.some((j) => j.planted));
        const samples = trial.frames.slice(1);
        assert.ok(samples.some((f) => f.muscles[0].tension > 0.009 * muscles[0].capacity));
        for (const { stats, muscles: pulls, muscleScale, prop } of samples) {
          assert.equal(!!prop, acting);
          assert.equal(stats.motorWork, 0);
          assert.equal(stats.guide, 0);
          assert.equal(muscleScale, 1);
          assert.ok(stats.stretch < 1e-6);
          assert.ok(pulls[0].tension <= 0.010001 * muscles[0].capacity);
          assert.ok(pulls.slice(1).every((m) => m.tension === 0));
        }
      }
    }
  });
}
