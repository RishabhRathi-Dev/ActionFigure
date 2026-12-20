import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));

test('Muscle edits are value owned, bounded and committed atomically', () => {
  const core = new Core(wasm);
  const data = { ...fresh(0), muscles: core.musclePresets(0) };
  data.muscles[0].name = 'Knee pull';
  const loaded = core.load(data);
  data.muscles[0].origin.fraction = 0.8;
  assert.equal(loaded.muscles[0].origin.fraction, 0.35);
  assert.deepEqual(core.load(JSON.parse(JSON.stringify(loaded))), loaded);
  const before = core.sample(0.5);
  for (const invalid of [
    { excitation: 1.1 },
    { stiffness: -1 },
    { activationTime: NaN },
    { capacity: Infinity },
    { name: ' '.repeat(65) },
    { origin: { joint: 2 ** 32 + 1, fraction: 0 } },
    { guide: { joint: 78, fraction: 0.2 } },
    { insertion: data.muscles[0].origin },
  ]) {
    assert.throws(() => core.load({ ...data, species: 1, muscles: [{ ...data.muscles[0], ...invalid }] }));
    assert.deepEqual(core.sample(0.5), before);
  }
  assert.throws(() => core.load({ ...data, muscles: Array(33).fill(data.muscles[0]) }));
  assert.throws(() => core.fitMuscle(0, { ...data.muscles[0], guide: data.muscles[0].origin }));
});

for (const [species, [name]] of rigs.entries()) {
  test(name + ' muscle presets, remapped guides and loaded walk', () => {
    const core = new Core(wasm);
    const muscles = core.musclePresets(species);
    assert.equal(muscles.length, species === 0 ? 9 : species === 5 ? 11 : 10);
    for (const m of muscles) assert.equal(core.fitMuscle(species, m), m.restLength);
    muscles[0].guide = { ...muscles[4].origin };
    muscles[0].restLength = core.fitMuscle(species, muscles[0]);
    muscles[0].excitation = 0.5;
    for (const acting of [false, true]) {
      const { frames } = core.simulate({ ...fresh(species), acting, muscles });
      for (const f of frames.slice(1)) {
        const m = f.muscles[0];
        assert.ok(m.tension > 0 && m.length > 0 && m.activation > 0 && m.activation <= 0.5);
        assert.ok(f.muscleScale > 0 && f.muscleScale <= 1);
        assert.ok(f.muscles.every((s) => Object.values(s).every(Number.isFinite)));
      }
    }
  });
}
