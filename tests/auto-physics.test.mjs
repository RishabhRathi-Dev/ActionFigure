import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes),
  solver = new Core(bytes);
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 1 };
const solve = (source, keys = [], options = {}) =>
  solveEditedClip(solver, { source, keys, settings: { ...settings, ...options } });
const row = (bank, i, d) => bank.subarray(i * d, (i + 1) * d);
const point = (bank, k) => new Vector3().fromArray(bank, k);
const contact = (step, y) => ({ joint: 6, step, offset: [0, y, 0], degrees: [0, 0, 0] });

function acceleration({ count, rig, times }, positions) {
  const state = { rig, positions, stride: positions.length / count, masses: solver.mocapMasses() };
  const center = (i) => point(massCenter(state, i), 0);
  const velocity = (i) =>
    center(i)
      .sub(center(i - 1))
      .divideScalar(times[i] - times[i - 1]);
  let energy = 0;
  for (let i = 1; i < count - 1; i++) {
    const dt = (times[i + 1] - times[i - 1]) / 2;
    energy += velocity(i + 1).distanceToSquared(velocity(i)) / dt;
  }
  return Math.sqrt(energy / rig.duration);
}

function checkFit(source, original, output, pins) {
  const { rig, count } = source;
  const stride = original.length / count;
  for (const i of [0, ...pins, count - 1]) assert.deepEqual(row(output, i, stride), row(original, i, stride));
  for (let i = 0; i < count; i++) {
    const a = row(original, i, stride),
      b = row(output, i, stride);
    if (rig.prop) assert.deepEqual(a.subarray(-3), b.subarray(-3));
    for (const [j, { parent, foot }] of rig.joints.entries()) {
      const k = j * 3;
      assert.ok(b[k + 1] >= Math.min(0, a[k + 1]) - 2e-6);
      if (parent >= 0) {
        const length = (p) => point(p, k).distanceTo(point(p, parent * 3));
        assert.ok(Math.abs(length(a) - length(b)) < 2e-6, 'Stretched ' + rig.joints[j].name);
      }
      if (foot && Math.abs(a[k + 1]) < 0.0005)
        for (const offset of [k, k + 3]) assert.ok(point(a, offset).distanceTo(point(b, offset)) < 2e-6);
    }
  }
}

test('Authored and custom walk copies retain speed, full source poses, support paths and review locks', async () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const config = {
        ...fresh(species),
        acting: custom,
        speed: custom ? 1.27 : 0.87,
        travel: custom,
        keys: [{ step: 42, joint: 2, degrees: [0, 4, 0] }],
      };
      if (custom) config.design = { ...core.rigTemplate(species), size: 1.2, name: 'Performer' };
      const take = core.load(config);
      const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
      const source = trialMotion(solver, { take, frames }, 61, (i) => i >= 46 && i <= 48);
      assert.equal(source.rig.duration, frames[0].duration / config.speed);
      assert.equal(source.loop, true);
      assert.deepEqual(source.pinSteps, [42, 46, 47, 48]);
      const original = source.track.positions.slice();
      const { positions, stats } = solve(source);
      assert.ok(stats.balanced > 0);
      assert.deepEqual(source.track.positions, original);
      checkFit(source, original, positions, source.pinSteps);
      const file = saveVideoMotion({ ...source, resolved: { ...settings, positions } }, 'Walk');
      const saved = (await openVideoMotion(solver, file)).sequence;
      assert.deepEqual(saved.resolved, { ...settings, positions });
      assert.deepEqual(saved.pinSteps, source.pinSteps);
      assert.deepEqual(solve(saved).positions, positions);
    }
});

test('Single support pulls the body toward the other leg while holding the full keyed pose', () => {
  const source = newMotion(core, fresh());
  const keys = [contact(20, 0), contact(60, 0.12), contact(100, 0)];
  const authored = compileClipKeys(source, keys).bake().track.positions;
  const { positions, stats } = solve(source, keys);
  const stride = positions.length / source.count;
  assert.ok(stats.weightShift > 0.01);
  assert.ok(positions[40 * stride + 2] > 0.01 && positions[80 * stride + 2] > 0.01);
  assert.ok(Math.abs(solve(source, keys, { friction: 0 }).positions[40 * stride + 2]) < 0.001);
  assert.deepEqual(solve(source, keys, { strength: 0 }).positions, authored);
  assert.deepEqual(
    solve(source, keys, { autoPhysics: false }).positions.filter((_, i) => i % stride < 3),
    authored.filter((_, i) => i % stride < 3),
  );
  checkFit(
    source,
    authored,
    positions,
    keys.map((k) => k.step),
  );
});

test('Irregular samples smooth loaded centre of mass acceleration without sliding either foot', () => {
  const source = newMotion(core, { ...fresh(), acting: true });
  source.variableTime = true;
  const {
    rig,
    times,
    count,
    track: { positions: original },
  } = source;
  const stride = original.length / count;
  for (let i = 0; i < count; i++) {
    const offset = new Vector3(0, 0, (i % 2 ? 1 : -1) * 0.007);
    const pose = { joints: rig.joints.map((j) => ({ ...j, p: j.p.clone().add(offset) })) };
    assert.ok(fitClipSupports(rig, pose));
    for (const [j, joint] of pose.joints.entries()) joint.p.toArray(original, i * stride + 3 * j);
    if (i % 2) times[i] += 0.003;
  }
  const clock = times.slice();
  const { positions } = solve(source);
  assert.ok(acceleration(source, positions) < 0.25 * acceleration(source, original));
  checkFit(source, original, positions, []);
  assert.deepEqual(source.times, clock);
});

test('Solved walks, jumps and turning leaps reduce RMS acceleration with unchanged timing and endpoints', () => {
  for (const movement of [0, 1, 2]) {
    const trial = core.simulate(fresh(), { movement });
    const source = trialMotion(solver, trial, 60);
    assert.equal(source.rig.duration, trial.frames[0].duration);
    const { positions } = solve(source);
    assert.ok(acceleration(source, positions) < acceleration(source, source.track.positions));
    checkFit(source, source.track.positions, positions, []);
  }
});

test('Held poses, sparse clocks and duplicate solves stay stable', () => {
  for (const species of rigs.keys()) {
    const source = newMotion(core, { ...fresh(species), acting: true });
    assert.deepEqual(solve(source).positions, source.track.positions);
    source.times = Float64Array.from(source.times, (_, i) => i * 0.25);
    source.rig.duration = source.times.at(-1);
    const keys = [{ step: 40, joint: 1, degrees: [0, 6, 0] }];
    assert.deepEqual(solve(source, keys).positions, compileClipKeys(source, keys).bake().track.positions);
  }
});
