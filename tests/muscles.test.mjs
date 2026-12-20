import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { jointTrace } from '../apps/studio/drive.js';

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
    { name: 'route\n' },
    { name: '\ud800' },
    { origin: { joint: 2 ** 32 + 1, fraction: 0 } },
    { guide: { joint: 78, fraction: 0.2 } },
    { insertion: data.muscles[0].origin },
    {
      origin: { ...data.muscles[0].origin, fraction: 1 },
      insertion: { ...data.muscles[0].insertion, fraction: 1e-8 },
    },
  ]) {
    assert.throws(() => core.load({ ...data, species: 1, muscles: [{ ...data.muscles[0], ...invalid }] }));
    assert.deepEqual(core.sample(0.5), before);
  }
  assert.throws(() => core.load({ ...data, muscles: Array(33).fill(data.muscles[0]) }));
  assert.throws(() => core.fitMuscle(0, { ...data.muscles[0], guide: data.muscles[0].origin }));
});

test('Drive conditions survive JSON, affect a single channel and report limits between samples', () => {
  const core = new Core(wasm);
  const condition = { point: 16, channel: 5, scale: 0, responseMs: 2 };
  const physics = { ...defaults, assisted: false, muscleOnly: true, condition };
  const data = { ...fresh(), acting: true, physics };
  const take = core.load(data);
  assert.deepEqual(core.load(JSON.parse(JSON.stringify(take))), take);
  const trial = core.simulate(take);
  const limit = trial.firstLimit;
  assert.equal(limit.point, condition.point);
  assert.equal(limit.channel, condition.channel);
  assert.equal(limit.reason, 1);
  assert.equal(limit.available, 0);
  assert.ok(limit.requested > 0 && limit.missed > 0);
  assert.ok(limit.tick > 0 && limit.tick < trial.frames[0].stats.ticks / 120);
  assert.ok(trial.frames.slice(1).every((frame) => frame.drive[(condition.point - 1) * 12 + 11] === 0));
  assert.throws(() => jointTrace(trial, 0));
  assert.throws(() => jointTrace(trial, 25));
  const before = core.sample(0);
  for (const patch of [
    { point: 0 },
    { point: 25 },
    { point: 1.1 },
    { channel: -2 },
    { channel: 6 },
    { channel: '2' },
    { scale: -1 },
    { scale: Infinity },
    { responseMs: 0.9 },
    { responseMs: 51 },
  ]) {
    assert.throws(() =>
      core.load({ ...data, physics: { ...physics, condition: { ...condition, ...patch } } }),
    );
    assert.deepEqual(core.sample(0), before);
  }
  const grip = { ...physics, condition: { ...condition, point: 24 } };
  assert.throws(() => core.load({ ...fresh(), physics: grip }));
  assert.doesNotThrow(() => core.load({ ...data, physics: grip }));
  assert.throws(() => core.load({ ...data, physics: { ...defaults, condition } }));
  const delayed = core.simulate(data, {
    ...physics,
    condition: { point: 0, channel: -1, scale: 1, responseMs: 50 },
  });
  assert.equal(delayed.firstLimit.reason, 2);
  assert.notDeepEqual(delayed.frames[1].drive, trial.frames[1].drive);
});

test('Excitation follows clip phase while activation follows elapsed seconds', () => {
  const core = new Core(wasm);
  const [m] = core.musclePresets(0);
  const timed = { ...m, onset: 0.226, release: 0.622, excitation: 0.75 };
  for (const speed of [0.5, 1, 1.5]) {
    const { frames } = core.simulate({ ...fresh(), speed, muscles: [timed] });
    const { duration } = frames[0];
    for (let i = 0; i < frames.length; i++) {
      const phase = i / (frames.length - 1);
      const pulse = Math.max(0, Math.min(phase, timed.release) - timed.onset);
      const off = Math.max(0, phase - timed.release);
      const expected =
        timed.excitation *
        (1 - Math.exp((-pulse * duration) / m.activationTime)) *
        Math.exp((-off * duration) / m.activationTime);
      assert.ok(Math.abs(frames[i].muscles[0].activation - expected) < 1e-12);
    }
  }
  const prior = { ...timed };
  delete prior.onset;
  delete prior.release;
  const [restored] = core.load({ ...fresh(), muscles: [prior] }).muscles;
  assert.equal(restored.onset, 0);
  assert.equal(restored.release, 1);
  for (const bad of [{ onset: null }, { release: 2 }, { onset: 0.7 }, { release: 0.226 }])
    assert.throws(() => core.load({ ...fresh(), muscles: [{ ...timed, ...bad }] }));
});

for (const [species, [name]] of rigs.entries()) {
  test(name + ' active muscles in free walks, jumps and turns', () => {
    const core = new Core(wasm);
    const muscles = core.musclePresets(species);
    muscles[0].excitation = 0.6;
    for (const acting of [false, true]) {
      const take = { ...fresh(species), acting, muscles };
      for (const movement of [0, 1, 2]) {
        const { frames } = core.simulate(take, { movement, assisted: movement !== 0 });
        const supported = frames.slice(1).filter((f) => f.joints.some((j) => j.planted)).length;
        assert.ok(frames.slice(1).every((f) => f.muscles[0].tension > 0 && f.stats.stretch <= 1e-6));
        if (!movement) {
          assert.ok(supported >= 119);
          assert.ok(frames.every((f) => f.stats.guide === 0 && f.stats.error < 0.03));
        } else {
          assert.ok(supported > 0 && supported < 115);
          assert.ok(frames.some((f) => f.joints.filter((j) => j.foot).every((j) => j.p.y > 0.03)));
        }
      }
    }
  });
  test(name + ' authored pulls coexist with muscle-only locomotion', () => {
    const core = new Core(wasm);
    const muscles = core.musclePresets(species);
    muscles[0].excitation = 0.6;
    for (const acting of [false, true]) {
      const take = { ...fresh(species), acting, muscles };
      for (const movement of [0, 1, 2]) {
        const { frames } = core.simulate(take, { movement, assisted: false, muscleOnly: true });
        for (const { stats, muscles: samples } of frames.slice(1)) {
          assert.equal(stats.motorWork, 0);
          assert.equal(stats.guide, 0);
          assert.ok(stats.peakTension > 0 && samples[0].tension > 0);
          assert.ok(stats.stretch <= 1e-6 && stats.error < 0.03);
        }
        assert.ok(frames.at(-1).joints.some((j) => j.planted));
        if (movement)
          assert.ok(frames.some((f) => f.joints.filter((j) => j.foot).every((j) => j.p.y > 0.03)));
      }
    }
  });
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
