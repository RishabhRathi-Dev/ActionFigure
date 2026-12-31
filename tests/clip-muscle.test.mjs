import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { applyClipMuscles, createClipMuscleSamples } from '../apps/studio/clip-muscle.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const near = (x, y, epsilon = 1e-10) => assert.ok(Math.abs(x - y) < epsilon, x + ' vs ' + y);
const row = (sequence, i) => {
  const { positions } = sequence.track;
  const stride = positions.length / sequence.count;
  return positions.subarray(i * stride, (i + 1) * stride);
};

function clip(core, { species = 0, acting = false, custom = false, walking = false, count = 61 } = {}) {
  const base = { ...fresh(species), acting };
  if (custom) base.design = { ...core.rigTemplate(species), name: 'Clip actor', size: 1.15 };
  core.load(base);
  const take = core.load({ ...base, muscles: [{ ...core.musclePresets(species)[0], excitation: 1 }] });
  const rig = core.stance();
  rig.duration = 1;
  const times = Float64Array.from({ length: count }, (_, i) => i / (count - 1));
  const positions = new Float32Array(3 * count * (rig.joints.length + Number(!!rig.prop)));
  let cursor = 0;
  for (const t of times) {
    const pose = walking ? core.sample(t) : rig;
    for (const { p } of pose.joints) {
      p.toArray(positions, cursor);
      cursor += 3;
    }
    if (pose.prop) {
      pose.prop.axis.toArray(positions, cursor);
      cursor += 3;
    }
  }
  return { sourceMotion: true, tracked: true, take, rig, count, times, track: { positions } };
}

test('every stock and custom walking rig responds to every preset, preserving support, keys and props', () => {
  const core = new Core(wasm);
  for (const [species] of rigs.entries())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const sequence = clip(core, { species, acting, custom, walking: true });
        const keys = [{ joint: 1, degrees: [0, 0, 2], step: 23 }];
        const input = compileClipKeys(sequence, keys).bake();
        const original = input.track.positions.slice();
        const presets = core.musclePresets(species);
        for (const preset of presets) {
          input.take.muscles = [{ ...preset, excitation: 1 }];
          const { affected, maxCorrection } = applyClipMuscles(core, input, keys);
          assert.equal(affected, input.count - 3, [species, acting, custom, preset.name].join(' '));
          assert.ok(maxCorrection > 0 && maxCorrection <= 0.032);
        }
        input.take.muscles = presets.map((m) => ({ ...m, excitation: 0.6 }));
        const result = applyClipMuscles(core, input, keys);
        assert.equal(result.affected, input.count - 3);
        assert.equal(result.sequence.times, input.times);
        assert.deepEqual(input.track.positions, original);
        for (const i of [0, 23, input.count - 1]) assert.deepEqual(row(result.sequence, i), row(input, i));
        for (let i = 0; i < input.count; ++i) {
          const before = trackedPose(input, i);
          const after = trackedPose(result.sequence, i);
          assert.deepEqual(after.prop, before.prop);
          for (const [j, { parent, foot, p }] of before.joints.entries()) {
            const q = after.joints[j].p;
            if (!j || foot || before.joints[parent].foot) assert.ok(q.equals(p));
            assert.ok(q.y >= Math.min(0, p.y) - 1e-7);
            assert.ok(q.distanceTo(p) <= 0.032);
            if (j) near(q.distanceTo(after.joints[parent].p), p.distanceTo(before.joints[parent].p), 1e-5);
          }
        }
      }
});

test('activation integrates the exact command window on irregular clocks with random access', () => {
  const core = new Core(wasm);
  const input = clip(core, { count: 5 });
  input.times.set([0, 0.2, 0.45, 0.83, 1]);
  const m = input.take.muscles[0];
  Object.assign(m, { onset: 0.25, release: 0.33, excitation: 0.7, activationTime: 0.05 });
  const sample = createClipMuscleSamples(core, input);
  const after = sample(3);
  const middle = 0.7 * (1 - Math.exp(-0.08 / 0.05)) * Math.exp(-0.12 / 0.05);
  near(sample(2).muscles[0].activation, middle);
  near(sample(2).muscles[0].tension, (m.capacity * (0.7 * 0.08 - 0.05 * middle)) / 0.25);
  near(sample(1).muscles[0].tension, 0);
  near(after.muscles[0].activation, middle * Math.exp(-0.38 / 0.05));
  near(after.muscles[0].tension, (m.capacity * 0.05 * (middle - after.muscles[0].activation)) / 0.38);
  core.load(fresh(3));
  assert.deepEqual(sample(3), after);
  after.muscles[0].tension = 0;
  assert.ok(sample(3).muscles[0].tension > 0);
});

test('seeking many points on a long timeline reads only the requested interval', () => {
  const core = new Core(wasm);
  const input = clip(core, { count: 7201 });
  input.rig.duration = 120;
  let reads = 0;
  input.times = new Proxy(
    Array.from(input.times, (t) => t * 120),
    {
      get(target, prop) {
        ++reads;
        return target[prop];
      },
    },
  );
  const sample = createClipMuscleSamples(core, input);
  reads = 0;
  for (let i = 0; i < 500; ++i) assert.ok(sample((1777 * i) % input.count).muscles[0].activation >= 0);
  assert.ok(reads <= 1000);
});

test('rigid turns generate no cable stretch, damping or work, including guided routes', () => {
  const core = new Core(wasm);
  const input = clip(core);
  const m = input.take.muscles[0];
  Object.assign(m, { excitation: 0, damping: 100, restLength: 0.2, guide: { joint: 6, fraction: 0.4 } });
  for (let i = 1; i < input.count; ++i) {
    const points = row(input, i);
    for (let j = 0; j < points.length; j += 3) {
      new Vector3()
        .fromArray(points, j)
        .applyAxisAngle(new Vector3(0, 1, 0), (i * Math.PI) / 12)
        .toArray(points, j);
    }
  }
  const sample = createClipMuscleSamples(core, input);
  for (let i = 0; i < input.count; ++i) {
    const cable = sample(i).muscles[0];
    near(cable.rate, 0, 1e-5);
    near(cable.tension, 0, 0.001);
    near(cable.work, 0, 1e-9);
  }
});

test('guide reaction contributes to the branch lever, and work equals minus tension times span change', () => {
  const core = new Core(wasm);
  const input = clip(core, { acting: true, walking: true });
  const m = { ...core.musclePresets(0)[3], guide: { joint: 20, fraction: 0.45 }, excitation: 0.5 };
  input.take.muscles = [m];
  const sample = createClipMuscleSamples(core, input);
  const step = 22;
  const { joints } = trackedPose(input, step);
  const pivot = joints[joints[m.insertion.joint].parent].p;
  function length(axis, angle) {
    const positions = joints.map(({ p }, i) =>
      i === 19 || i === 20 ? p.clone().sub(pivot).applyAxisAngle(axis, angle).add(pivot) : p,
    );
    const [a, g, b] = [m.origin, m.guide, m.insertion].map(({ joint, fraction }) =>
      new Vector3().lerpVectors(positions[joints[joint].parent], positions[joint], fraction),
    );
    return a.distanceTo(g) + g.distanceTo(b);
  }
  const arm = [0, 1, 2].map((i) => {
    const axis = new Vector3().setComponent(i, 1);
    return (length(axis, 1e-5) - length(axis, -1e-5)) / 2e-5;
  });
  const r = sample(step).muscles[0];
  near(r.momentArm, Math.hypot(...arm), 1e-8);
  const extension = r.length - sample(step - 1).muscles[0].length;
  assert.ok(Math.abs(extension) > 1e-6);
  near(r.work, -r.tension * extension);
});

test('slack passive routes, disabled edits and unsupported samples preserve the source', () => {
  const core = new Core(wasm);
  const input = clip(core, { walking: true });
  const m = input.take.muscles[0];
  Object.assign(m, { excitation: 0, stiffness: 100, damping: 100, restLength: 2 });
  assert.equal(applyClipMuscles(core, input).sequence, input);
  m.excitation = 1;
  assert.equal(applyClipMuscles(core, input, [], { influence: 0 }).sequence, input);
  input.landing = { first: 10, last: 20, edge: 100, direction: 1, height: 0.2 };
  const source = structuredClone(input);
  for (let i = 54; i <= 55; ++i) {
    const p = row(source, i);
    for (let j = 1; j < p.length; j += 3) p[j] += 0.1;
  }
  for (let i = 36; i <= 47; ++i) {
    const p = row(input, i);
    for (let j = 1; j < p.length; j += 3) p[j] += 0.1;
  }
  const result = applyClipMuscles(core, structuredClone(input), [], { source });
  assert.ok(result.affected > 0);
  for (let i = 1; i < input.count - 1; ++i) {
    const untouched = (i >= 10 && i <= 20) || (i >= 35 && i <= 48) || (i >= 53 && i <= 56);
    assert.equal(
      row(input, i).every((x, j) => x === row(result.sequence, i)[j]),
      untouched,
    );
  }
});

test('competing pulls use one mass-based force limiter and a heavier held load moves less', () => {
  const core = new Core(wasm);
  const input = clip(core, { acting: true });
  const m = { ...core.musclePresets(0)[3], insertion: { joint: 20, fraction: 1 }, excitation: 1 };
  input.take.muscles = [
    { ...m, capacity: 100000 },
    { ...m, capacity: 50000 },
  ];
  const report = createClipMuscleSamples(core, input)(25);
  assert.ok(report.muscleScale > 0 && report.muscleScale < 1);
  near(report.muscles[0].tension, 2 * report.muscles[1].tension);
  near(report.muscles[0].tension + report.muscles[1].tension, 20 * core.mocapMasses()[20]);
  input.take.muscles = [m];
  function shift(load) {
    input.take.physics = { ...defaults, load };
    const after = applyClipMuscles(core, input).sequence;
    return trackedPose(input, 25).joints[20].p.distanceTo(trackedPose(after, 25).joints[20].p);
  }
  const light = shift(0.2),
    heavy = shift(3);
  assert.ok(light > heavy && heavy > 0);
});

test('a sword grazing the ground stops the grip without interrupting a knee pull', () => {
  const core = new Core(wasm);
  const source = compileClipKeys(clip(core, { acting: true }), [
    { joint: 18, step: 30, degrees: [0, 90, 0] },
  ]).bake();
  const presets = core.musclePresets(0);
  source.take.muscles = [0, 7].map((i) => ({ ...presets[i], excitation: 1 }));
  const { joint, length } = source.rig.prop;
  const grip = 3 * joint + 1;
  const original = row(source, 30);
  const free = row(applyClipMuscles(core, source).sequence, 30);
  assert.ok(free[grip] < original[grip]);
  const dy = -original[grip] / length;
  original.set([Math.sqrt(1 - dy * dy), dy, 0], original.length - 3);
  const held = row(applyClipMuscles(core, source).sequence, 30);
  assert.equal(held[grip], original[grip]);
  assert.deepEqual(held.slice(-3), original.slice(-3));
  assert.notEqual(held[12], original[12]);
  assert.equal(held[12], free[12]);
});

test('bad storage, clocks, indices and force parameters fail before an edit can replace the source', () => {
  const core = new Core(wasm);
  const input = clip(core);
  const sample = createClipMuscleSamples(core, input);
  for (const step of [-1, 0.5, NaN, input.count]) assert.throws(() => sample(step));
  for (const influence of [NaN, -1, 1.01])
    assert.throws(() => applyClipMuscles(core, input, [], { influence }));
  assert.throws(() =>
    createClipMuscleSamples(core, { ...input, track: { positions: input.track.positions.subarray(1) } }),
  );
  const times = input.times.slice();
  times[1] = 0;
  assert.throws(() => createClipMuscleSamples(core, { ...input, times }));
  input.track.positions[0] = NaN;
  assert.throws(() => sample(1));
  input.take.muscles[0].capacity = Infinity;
  assert.throws(() => applyClipMuscles(core, input));
});
