import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs, MocapCorrectionError } from '../apps/studio/core.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { correctClipPhysics } from '../apps/studio/clip-physics.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const wasm = readFileSync('build/studio.wasm');
function clip(core, species = 0, acting = true, custom = false, jitter = 0.003) {
  const config = { ...fresh(species), acting };
  if (custom) config.design = { ...core.rigTemplate(species), name: 'Custom correction', size: 1.2 };
  const take = core.load(config),
    rig = core.stance();
  rig.duration = 1;
  rig.travel = 0;
  const count = 31,
    times = Float64Array.from({ length: count }, (_, i) => i / 30);
  const d = 3 * (rig.joints.length + Number(!!rig.prop));
  const positions = new Float32Array(d * count);
  for (let i = 0; i < count; i++) {
    for (const [j, { p }] of rig.joints.entries())
      positions.set([p.x, p.y, p.z + jitter * (i % 2)], i * d + 3 * j);
    if (rig.prop) rig.prop.axis.toArray(positions, i * d + d - 3);
  }
  return { sourceMotion: true, tracked: true, take, rig, count, times, track: { positions } };
}

const row = (p, i, d) => p.subarray(i * d, (i + 1) * d);
const span = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);

function checkResult(core, edited, { positions, stats }, key) {
  const {
    rig,
    count,
    track: { positions: input },
  } = edited;
  const d = positions.length / count;
  assert.ok(stats.normalImpulse > 0 && stats.ticks > 0 && stats.changed > 0);
  assert.ok(stats.maxCorrection > 0 && stats.maxCorrection < 0.01);
  assert.equal(stats.skipped, 0);
  assert.ok(stats.slipAfter <= stats.slipBefore);
  for (const i of [0, key, count - 1]) assert.deepEqual(row(positions, i, d), row(input, i, d));
  const layout = { rig, stride: d, masses: core.mocapMasses() };
  for (let i = 0; i < count; i++) {
    const a = row(input, i, d),
      b = row(positions, i, d);
    assert.deepEqual(a.subarray(0, 3), b.subarray(0, 3));
    if (rig.prop) {
      assert.deepEqual(a.subarray(-3), b.subarray(-3));
      const tip = (p) => p[3 * rig.prop.joint + 1] + rig.prop.length * p[d - 2];
      assert.ok(tip(b) >= Math.min(0, tip(a)) - 1e-6);
    }
    const before = massCenter({ ...layout, positions: input }, i);
    const after = massCenter({ ...layout, positions }, i);
    assert.ok(Math.hypot(...after.map((x, c) => x - before[c])) <= 0.004);
    for (const [j, { parent }] of rig.joints.entries()) {
      if (j === 0) continue;
      const k = 3 * j,
        h = 3 * parent;
      assert.ok(Math.abs(span(a, k, h) - span(b, k, h)) < 1e-6);
      assert.ok(b[k + 1] >= Math.min(0, a[k + 1]) - 1e-6);
    }
  }
}

test('WASM resolves heel jitter and retains sparse keyed motion on all stock and edited rigs with and without props', () => {
  const core = new Core(wasm);
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const source = clip(core, species, acting, custom);
        const original = source.track.positions.slice();
        const baseline = correctClipPhysics(core, structuredClone(source), source.track.positions);
        assert.ok(baseline.stats.slipBefore > 0.089);
        assert.ok(baseline.stats.slipAfter < 0.001);
        const key = {
          step: 15,
          joint: source.rig.prop?.joint ?? source.rig.joints.length - 1,
          degrees: [12, 10, 5],
        };
        const edited = compileClipKeys(source, [key]).bake();
        const authored = edited.track.positions.slice();
        assert.notDeepEqual(original, authored);
        const solved = correctClipPhysics(core, structuredClone(source), edited, [key]);
        checkResult(core, edited, solved, key.step);
        assert.deepEqual(source.track.positions, original);
        assert.deepEqual(edited.track.positions, authored);
      }
});

test('short legs at 60 Hz distinguish rigid foot jitter from deliberate travel and pivots in either bank', () => {
  const core = new Core(wasm);
  for (const species of [2, 3])
    for (const acting of [true, false])
      for (const custom of [false, true]) {
        const source = clip(core, species, acting, custom);
        source.rig.duration = 0.5;
        source.times = Float64Array.from(source.times, (t) => t * 0.5);
        const {
          track: { positions: p },
          count,
          rig,
        } = source;
        const d = p.length / count;
        const { stats } = correctClipPhysics(core, source, source);
        assert.ok(stats.slipBefore > 0.179 && stats.slipAfter < 0.0003);
        const drift = p.slice(),
          pivot = p.slice();
        for (let i = 0; i < count; i++)
          for (const [j, link] of rig.joints.entries()) {
            const k = i * d + 3 * j;
            drift[k + 2] += 0.0005 * i;
            if (i % 2 && link.foot) {
              const x = p[k + 3] - p[k],
                z = p[k + 5] - p[k + 2];
              pivot[k + 3] = p[k] + Math.cos(0.03) * x - Math.sin(0.03) * z;
              pivot[k + 5] = p[k + 2] + Math.sin(0.03) * x + Math.cos(0.03) * z;
            }
          }
        for (const motion of [drift, pivot]) {
          assert.deepEqual(correctClipPhysics(core, source, motion).positions, motion);
          assert.deepEqual(
            correctClipPhysics(core, { ...source, track: { positions: motion } }, p).positions,
            p,
          );
        }
      }
});

test('the applied strength controls actual contact displacement and never changes an authored sample', () => {
  const core = new Core(wasm);
  const source = clip(core);
  let previous = Infinity;
  for (const strength of [0, 0.15, 0.4, 0.75, 1]) {
    const { positions, stats } = correctClipPhysics(core, source, source, [], { strength });
    if (!strength) {
      assert.deepEqual(positions, source.track.positions);
      assert.notEqual(positions, source.track.positions);
      assert.equal(stats.changed, 0);
    }
    assert.ok(stats.slipAfter < previous);
    previous = stats.slipAfter;
  }
});

test('irregular clocks are passed interval-by-interval and a ballistic arc and raised touchdown remain byte-exact', () => {
  const core = new Core(wasm);
  const source = clip(core);
  source.landing = { first: 10, last: 20, height: 0.15, edge: 1, direction: 1 };
  const {
    times,
    count,
    rig,
    track: { positions },
  } = source;
  const d = positions.length / count;
  for (let i = 0; i < count; i++) {
    if (i % 2) times[i] += 0.004;
    const u = Math.max(0, Math.min(1, (times[i] - times[10]) / (times[20] - times[10])));
    const t = (times[20] - times[10]) * u;
    for (let j = 0; j < rig.joints.length; j++) {
      positions[i * d + 3 * j] += 2 * u;
      positions[i * d + 3 * j + 1] += 0.15 * u + 4.905 * t * (times[20] - times[10] - t);
    }
  }
  const clock = times.slice();
  const intervals = [];
  const native = core.correctMocap.bind(core);
  core.correctMocap = (batch, anchors, dt) => {
    assert.equal(batch.length, 2 * d);
    intervals.push(dt);
    return native(batch, anchors, dt);
  };
  const result = correctClipPhysics(core, source, source);
  assert.ok(result.stats.changed > 0);
  assert.ok(intervals.length > 1);
  assert.deepEqual(
    intervals,
    Array.from(intervals, (_, i) => times[i + 1] - times[i]),
  );
  assert.deepEqual(times, clock);
  assert.deepEqual(result.positions.subarray(10 * d), positions.subarray(10 * d));
});

test('a rejected native row is isolated and cannot roll back the rest of the clip', () => {
  const core = new Core(wasm);
  const source = clip(core);
  const {
    count,
    track: { positions: input },
  } = source;
  const d = input.length / count;
  // Valid AFVM link error, beyond the stricter native rod tolerance.
  const k = 15 * d + 3 * (source.rig.joints.length - 1),
    h = k - 3;
  const norm = span(input, k, h);
  for (let c = 0; c < 3; c++) input[k + c] += (0.00015 * (input[k + c] - input[h + c])) / norm;
  const { positions, stats } = correctClipPhysics(core, source, source);
  assert.ok(stats.changed > 0);
  assert.ok(stats.skipped > 0 && stats.skipped <= 2);
  assert.deepEqual(row(positions, 15, d), row(input, 15, d));
  assert.notDeepEqual(row(positions, 5, d), row(input, 5, d));
  assert.notDeepEqual(row(positions, 25, d), row(input, 25, d));
  core.correctMocap = () => {
    throw new MocapCorrectionError('infeasible sample');
  };
  const failed = correctClipPhysics(core, source, source);
  assert.deepEqual(failed.positions, input);
  assert.equal(failed.stats.changed, 0);
  core.correctMocap = () => {
    throw new Error('unrelated error');
  };
  assert.throws(() => correctClipPhysics(core, source, source), /unrelated error/);
});

test('nominal millisecond intervals at native batch boundaries survive decimal roundoff', () => {
  const core = new Core(wasm);
  const source = clip(core, 0, false, false, 0.0001);
  const original = source.track.positions,
    d = original.length / source.count;
  const count = 520;
  source.rig.duration = (count - 1) / 1000;
  source.count = count;
  source.times = Float64Array.from({ length: count }, (_, i) => i / 1000);
  source.track.positions = Float32Array.from({ length: count * d }, (_, i) => original[i % (2 * d)]);
  const { stats } = correctClipPhysics(core, source, source);
  assert.equal(stats.skipped, 0);
  assert.equal(stats.ticks, count - 1);
  assert.ok(stats.changed > 0);
});

test('an edited swinging leg is corrected without moving the planted leg or forcing a premature landing', () => {
  const core = new Core(wasm);
  const source = clip(core, 0, false, false, 0);
  const key = { step: 15, joint: 4, degrees: [-10, 0, 0] };
  const edited = compileClipKeys(source, [key]).bake();
  const result = correctClipPhysics(core, source, edited, [key]);
  checkResult(core, edited, result, key.step);
  const d = result.positions.length / source.count;
  const [left, right] = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  for (let i = 0; i < source.count; i++) {
    const a = row(edited.track.positions, i, d),
      b = row(result.positions, i, d);
    assert.deepEqual(
      b.subarray((right - 3) * 3, (right + 2) * 3),
      a.subarray((right - 3) * 3, (right + 2) * 3),
    );
    if (a[left * 3 + 1] > 0.001) assert.ok(b[left * 3 + 1] > 0.0005);
  }
});

test('uncorrected recordings and deliberately moving feet remain unchanged', () => {
  const core = new Core(wasm);
  const source = clip(core, 0, true, false, 0);
  const key = { step: 15, joint: 18, degrees: [-20, 25, 15] };
  const animated = compileClipKeys(source, [key]).bake();
  const solved = correctClipPhysics(core, source, animated, [key]);
  checkResult(core, animated, solved, key.step);
  // The same arm motion as an original capture must not be smoothed.
  const { positions } = animated.track;
  const d = positions.length / animated.count;
  for (let i = 0; i < animated.count; i++)
    for (let j = 0; j < animated.rig.joints.length; j++) positions[d * i + 3 * j] += i * 0.05;
  const untouched = correctClipPhysics(core, animated, animated);
  assert.deepEqual(untouched.positions, positions);
  assert.equal(untouched.stats.changed, 0);
});

test('invalid corrections are rejected before invoking the native solver', () => {
  const core = new Core(wasm);
  const s = clip(core);
  const p = s.track.positions;
  core.correctMocap = () => assert.fail('unsafe input reached native solver');
  for (const options of [
    { strength: NaN },
    { strength: -1 },
    { strength: 1.01 },
    { friction: Infinity },
    { friction: 2.1 },
  ])
    assert.throws(() => correctClipPhysics(core, s, p, [], options), /Invalid/);
  for (const invalid of [p.subarray(1), p.with(0, NaN), p.with(4, 10), p.with(p.length - 1, 5)])
    assert.throws(() => correctClipPhysics(core, s, invalid), /Invalid/);
  assert.throws(() => correctClipPhysics(core, s, { ...s, times: s.times.with(2, 0.05) }), /Invalid/);
  assert.throws(() => correctClipPhysics(core, s, p, [{ step: s.count }]), /Invalid/);
});

function bendingCost(source, positions) {
  const {
    times,
    count,
    rig,
    track: { positions: original },
  } = source;
  const d = positions.length / count;
  let sum = 0;
  for (let i = 1; i < count - 1; i++) {
    const left = times[i] - times[i - 1],
      right = times[i + 1] - times[i];
    for (let j = 0; j < rig.joints.length * 3; j++) {
      const k = i * d + j;
      const velocityIn = (positions[k] - original[k] - (positions[k - d] - original[k - d])) / left;
      const velocityOut = (positions[k + d] - original[k + d] - (positions[k] - original[k])) / right;
      sum += (2 * (velocityOut - velocityIn) ** 2) / (left + right);
    }
  }
  return sum;
}

test('physics reduces added acceleration on a moving arm with uniform and variable clocks', () => {
  const core = new Core(wasm);
  for (const irregular of [false, true]) {
    const input = clip(core, 0, true, false, 0);
    if (irregular) for (let i = 1; i < input.count - 1; i += 2) input.times[i] += 0.007;
    const original = compileClipKeys(input, [
      { step: 6, joint: 18, degrees: [12, 20, 28] },
      { step: 22, joint: 18, degrees: [8, -10, -15] },
    ]).bake();
    const keys = [
      { step: 12, joint: 18, degrees: [-24, 19, 12] },
      { step: 20, joint: 19, degrees: [15, 8, 0] },
    ];
    const edited = compileClipKeys(original, keys).bake();
    const { positions, stats } = correctClipPhysics(core, original, edited, keys);
    const before = bendingCost(original, edited.track.positions);
    const after = bendingCost(original, positions);
    assert.ok(stats.changed > 0);
    assert.ok(after < before);
    const d = positions.length / original.count;
    for (const { step } of keys)
      assert.deepEqual(row(positions, step, d), row(edited.track.positions, step, d));
  }
});
