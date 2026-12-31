import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { fitFlight, massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(readFileSync('build/studio.wasm'));
const up = new Vector3(0, 1, 0);
const zero = { flights: 0, corrected: 0, peak: 0 };

// Give every point the same curved camera drift. Also turn the entire
// character and swing the prop independently to move the COM in the pose.
function jump(take = fresh(), n = 18, rate = 30.125) {
  core.load({ ...take, physics: { ...defaults, load: 1.5 } });
  const rig = core.stance(1.5),
    masses = core.mocapMasses();
  const stride = 3 * masses.length,
    start = 2,
    end = start + n + 1;
  const positions = new Float32Array((end + 2) * stride);
  for (let i = 0; i < end + 2; ++i) {
    const s = Math.min(n, Math.max(0, i - start)),
      u = s / n;
    const wave = Math.sin(Math.PI * u);
    const shift = new Vector3(
      0.65 * u + 0.025 * wave,
      (4.905 * s * (n - s)) / rate ** 2 + 0.02 * wave,
      -u + 0.01 * wave,
    );
    const row = i * stride;
    for (const [j, point] of rig.joints.entries())
      point.p
        .clone()
        .applyAxisAngle(up, 0.085 * wave)
        .add(shift)
        .toArray(positions, row + 3 * j);
    if (rig.prop) new Vector3(Math.cos(u), Math.sin(u), 0).toArray(positions, row + stride - 3);
  }
  return { rig, masses, stride, positions, start, end, rate, strength: 1 };
}

// Independent reference using reconstructed world-space points.
function center({ rig, masses, stride, positions }, i) {
  const points = rig.joints.map((_, j) => new Vector3().fromArray(positions, i * stride + 3 * j));
  if (rig.prop) {
    const axis = new Vector3().fromArray(positions, (i + 1) * stride - 3);
    points.push(points[rig.prop.joint].clone().addScaledVector(axis, rig.prop.length / 2));
  }
  return points
    .reduce((sum, p, j) => sum.addScaledVector(p, masses[j]), new Vector3())
    .divideScalar(masses.reduce((a, b) => a + b));
}

const custom = newSkeleton(core, 0, 'Heavy spine', true);
custom.design.bones[1].mass = 20;
for (const take of [...rigs.map((_, i) => fresh(i)), custom])
  for (const acting of [false, true]) {
    const name = take.design?.name ?? rigs[take.species][0];
    test(name + ' follows the 3D ballistic centre ' + (acting ? 'with a moving load' : 'unloaded'), () => {
      const input = jump({ ...take, acting });
      const { start, end, stride, positions, rate, rig, masses } = input;
      const before = positions.slice(),
        last = end - 1;
      const a = center(input, start),
        b = center(input, last);
      assert.equal(masses.length, rig.joints.length + Number(acting));
      if (take.design) assert.equal(masses[1], 20);
      if (acting && take.species === 0) assert.ok(Math.abs(masses.at(-1) - 1.8) < 1e-12);
      const callbacks = [];
      const result = fitFlight({
        ...input,
        onFlight: (first, last) => callbacks.push([first, last, center(input, first + 1)]),
      });
      assert.equal(result.flights, 1);
      assert.equal(result.corrected, 1);
      assert.ok(result.peak > 0.01 && result.peak <= 0.18);
      assert.deepEqual(callbacks, [[start, last, center(input, start + 1)]]);
      assert.deepEqual(positions.slice(0, (start + 1) * stride), before.slice(0, (start + 1) * stride));
      assert.deepEqual(positions.slice(last * stride), before.slice(last * stride));
      for (let i = start + 1; i < last; ++i) {
        const expected = a.clone().lerp(b, (i - start) / (last - start));
        expected.y += (4.905 * (i - start) * (last - i)) / rate ** 2;
        assert.ok(center(input, i).distanceTo(expected) < 3e-7);
        const row = i * stride;
        const delta = (k) => new Vector3().fromArray(positions, k).sub(new Vector3().fromArray(before, k));
        const root = delta(row);
        for (let k = row; k < row + 3 * rig.joints.length; k += 3) {
          assert.ok(delta(k).distanceTo(root) < 4e-7);
          assert.ok(positions[k + 1] > 1e-5);
        }
        if (acting)
          assert.deepEqual(
            positions.slice(row + stride - 3, row + stride),
            before.slice(row + stride - 3, row + stride),
          );
      }
      assert.deepEqual(fitFlight(input), { flights: 1, corrected: 0, peak: 0 });
    });
  }

test('Fractional correction follows the same bounded trajectory and zero is a no-op', () => {
  const input = jump({ ...fresh(), acting: true });
  const before = input.positions.slice(),
    half = before.slice();
  const out = new Float64Array(3);
  assert.equal(massCenter(input, 7, out), out);
  assert.ok(center(input, 7).distanceTo(new Vector3().fromArray(out)) < 1e-12);
  assert.deepEqual(fitFlight({ ...input, strength: 0, onFlight: assert.fail }), zero);
  assert.deepEqual(input.positions, before);
  const full = fitFlight(input);
  const partial = fitFlight({ ...input, positions: half, strength: 0.5 });
  assert.equal(partial.peak, full.peak / 2);
  for (const [k, x] of half.entries()) assert.ok(Math.abs(x - (before[k] + input.positions[k]) / 2) < 2e-7);
});

test('Short gaps, unsupported edges, cuts, edited and undetected poses are immutable', () => {
  const input = jump();
  const visible = { image: { 23: { x: 0.4, y: 0.4 }, 27: { x: 0.4, y: 0.8 } } };
  const frames = Array.from({ length: input.end }, () => visible);
  for (const change of [
    jump(fresh(), 3, 15),
    jump(fresh(), 4, 30),
    jump(fresh(), 50),
    { start: input.start + 1, loop: true },
    { end: input.end - 1, loop: true },
    { mode: 'upper' },
    { frames: frames.with(9, { ...visible, cut: true }) },
    { frames: frames.with(10, { ...visible, poseEdited: true }) },
    { frames: frames.slice().fill({}, 4, 14) },
  ]) {
    const candidate = { ...input, ...change, onFlight: assert.fail };
    const before = candidate.positions.slice();
    assert.deepEqual(fitFlight(candidate), zero);
    assert.deepEqual(candidate.positions, before);
  }
  assert.equal(fitFlight({ ...input, frames }).corrected, 1);
});

test('No new prop contact when a low blade limits the entire fitted flight', () => {
  const input = jump({ ...fresh(), acting: true });
  const { rig, positions, stride } = input;
  // Only the tip skims the floor at the apex, far below the prop particle.
  const row = 11 * stride,
    handle = row + 3 * rig.prop.joint + 1;
  for (let j = row + 1; j < row + stride - 3; j += 3) positions[j] += 0.04;
  rig.prop.length = positions[handle] - 0.004;
  positions.set([0, -1, 0], row + stride - 3);
  const before = positions.slice();
  const result = fitFlight(input);
  assert.equal(result.corrected, 1);
  assert.ok(positions[handle] < before[handle]);
  assert.ok(positions[handle] - rig.prop.length > 1e-5);
  positions.set(before);
  rig.prop.length = before[handle];
  assert.deepEqual(fitFlight({ ...input, onFlight: assert.fail }), zero);
  assert.deepEqual(positions, before);
});

test('A toe-only stance brackets two flights without fitting through the shared landing', () => {
  const input = jump();
  const { rig, positions, stride, start, end } = input;
  const observed = {
    pair: [
      { x: 10, y: 2 },
      { x: 20, y: 4 },
    ],
  };
  const frames = Array.from({ length: 2 * end }, () => observed);
  const both = new Float32Array((2 * end - start - 1) * stride);
  both.set(positions.subarray(0, end * stride));
  both.set(positions.subarray((start + 1) * stride, end * stride), end * stride);
  const toe = 3 * (rig.joints.findIndex((b) => b.foot) + 1) + 1;
  const k = (end - 1) * stride;
  for (let j = 1; j < stride; j += 3) if (j !== toe) both[k + j] += 0.03;
  both[k + toe] = 0;
  const shared = both.slice(k, k + stride);
  const marked = {
    ...input,
    positions: both,
    end: both.length / stride,
    mode: 'side',
    markerHeight: 100,
    aspect: 1,
  };
  const events = [];
  const result = fitFlight({ ...marked, frames, onFlight: (a, b) => events.push([a, b]) });
  assert.equal(result.flights, 2);
  assert.deepEqual(events, [
    [start, end - 1],
    [end - 1, marked.end - 1],
  ]);
  assert.deepEqual(both.slice(k, k + stride), shared);
});

test('No inferred launch from millimetre support flicker or malformed masses', () => {
  const input = jump();
  const { positions, start, end, stride, masses } = input;
  for (let i = start + 1; i < end - 1; ++i)
    for (let j = 1; j < stride; j += 3) positions[i * stride + j] = positions[start * stride + j] + 0.006;
  const before = positions.slice();
  assert.deepEqual(fitFlight({ ...input, onFlight: assert.fail }), zero);
  for (const change of [
    { masses: masses.slice(1) },
    { masses: masses.with(0, NaN) },
    { rate: 0 },
    { strength: 2 },
  ])
    assert.throws(() => fitFlight({ ...input, ...change }), /Invalid flight/);
  assert.deepEqual(positions, before);
});

test('A single bad depth observation cannot introduce a step at either support', () => {
  const input = jump();
  const { positions, stride, start, end, rate } = input;
  for (let j = 2; j < stride; j += 3) positions[(start + 1) * stride + j] += 2;
  const before = positions.slice();
  assert.equal(fitFlight(input).corrected, 1);
  const step = new Vector3();
  for (let i = start; i < end; ++i) {
    const k = i * stride;
    const d = new Vector3().fromArray(positions, k).sub(new Vector3().fromArray(before, k));
    assert.ok(d.distanceTo(step) * rate <= 1.50001);
    step.copy(d);
  }
});

test('The COM fit respects both support impulses even on a frictionless floor', () => {
  const input = jump();
  const { positions, stride, rate, start: first } = input;
  const last = input.end - 1;
  // A shallow arc asks for extra launch velocity. The adjacent support
  // samples already have the same lateral velocity as the measured flight.
  for (let i = first + 1; i < last; ++i) {
    const wave = Math.sin((Math.PI * (i - first)) / (last - first));
    for (let j = 1; j < stride; j += 3) positions[i * stride + j] -= 0.08 * wave;
  }
  for (const [i, step] of [
    [first, 1],
    [last, -1],
  ]) {
    const drift = center(input, i).sub(center(input, i + step));
    for (let j = (i - step) * stride; j < (i - step + 1) * stride; j += 3) {
      positions[j] += drift.x;
      positions[j + 2] += drift.z;
    }
  }
  const change = (i) =>
    center(input, i - 1)
      .add(center(input, i + 1))
      .addScaledVector(center(input, i), -2)
      .multiplyScalar(rate);
  const edges = [first, last].map((i) => change(i).length());
  const energy = () =>
    Array.from({ length: last - first - 1 }, (_, i) =>
      change(first + 1 + i)
        .multiplyScalar(rate)
        .addScaledVector(up, 9.81)
        .lengthSq(),
    ).reduce((a, b) => a + b);
  const initial = energy();
  const result = fitFlight({ ...input, start: 0, end: positions.length / stride, friction: 0 });
  assert.equal(result.corrected, 1);
  assert.ok(energy() < initial);
  for (const [j, i] of [first, last].entries()) {
    const v = change(i);
    assert.ok(v.length() <= edges[j] + 1e-5);
    assert.ok(v.y + 9.81 / rate >= 0);
    assert.ok(Math.hypot(v.x, v.z) < 1e-5);
  }
});

test('A folded body needs independent hip and ankle lift to confirm an ambiguous flight', () => {
  const rig = { joints: [{}, { foot: true }, {}] };
  const masses = new Float64Array([9, 0.5, 0.5]);
  const stride = 9,
    n = 12,
    rate = 30;
  const positions = new Float32Array((n + 1) * stride);
  for (let i = 0; i <= n; ++i) {
    // Rotate a rigid leg. Its sole rises, but the heavy torso descends.
    const lift = (4.905 * i * (n - i)) / rate ** 2;
    const y = 1 - 1.6 * lift,
      x = Math.sqrt(1 - y * y);
    positions.set([0, y + lift, 0, x, lift, 0, x + 0.1, lift, 0], i * stride);
  }
  const input = { rig, masses, positions, stride, rate, start: 0, end: n + 1, strength: 1 };
  const source = (hip, ankle) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const rise = Math.sin((Math.PI * i) / n);
      return { image: { 23: { x: 0.5, y: 0.5 - hip * rise }, 27: { x: 0.5, y: 0.8 - ankle * rise } } };
    });
  const before = positions.slice();
  for (const frames of [undefined, source(0, 0), source(0, 0.1), source(0.1, 0)]) {
    assert.deepEqual(fitFlight({ ...input, frames, onFlight: assert.fail }), zero);
    assert.deepEqual(positions, before);
  }
  const height = center(input, n / 2).y;
  assert.equal(fitFlight({ ...input, frames: source(0.1, 0.1) }).corrected, 1);
  assert.ok(center(input, n / 2).y > height);
});
