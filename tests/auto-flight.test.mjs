import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { editableRecording } from '../apps/studio/clip-source.js';
import { fitAutoFlights } from '../apps/studio/auto-flight.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const point = (s, i) => new Vector3().fromArray(massCenter(s, i));

function jump(
  species = 0,
  { acting = true, custom = false, gravity = 9.81, noise = 0.015, direction = 0 } = {},
) {
  const config = { ...fresh(species), acting };
  if (custom) config.design = { ...core.rigTemplate(species), size: 1.12, name: 'Scaled jump' };
  const take = core.load(config),
    rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const first = 3,
    last = 21,
    count = 25;
  const times = Float64Array.from({ length: count }, (_, i) => i / 30 + (i % 2) * 0.002);
  const positions = new Float32Array(count * stride);
  const landing = direction ? { first, last, height: 0.15, edge: direction, direction } : undefined;
  const duration = times[last] - times[first];
  for (let i = 0; i < count; i++) {
    const t = times[Math.min(last, Math.max(first, i))] - times[first],
      u = t / duration;
    const wave = Math.sin(Math.PI * u);
    const shift = new Vector3(
      (direction ? 2 * direction : 0.2) * u + noise * wave,
      (landing?.height ?? 0) * u + (gravity * t * (duration - t)) / 2 + noise * wave,
      -0.2 * u + 0.2 * noise * wave,
    );
    for (const [j, { p }] of rig.joints.entries())
      p.clone()
        .applyAxisAngle(new Vector3(0, 1, 0), 0.05 * wave)
        .add(shift)
        .toArray(positions, i * stride + j * 3);
    if (acting) positions.set([Math.cos(u), Math.sin(u), 0], (i + 1) * stride - 3);
  }
  return { take, rig, masses, stride, count, times, gravity, landing, first, last, positions };
}

function metrics(s) {
  const { first, last, gravity, times } = s;
  const a = point(s, first),
    b = point(s, last);
  const T = times[last] - times[first];
  let peak = 0,
    acceleration = 0,
    jerk = 0,
    prior;
  for (let i = first + 1; i < last; i++) {
    const t = times[i] - times[first];
    const ideal = a.clone().lerp(b, t / T);
    ideal.y += (gravity * t * (T - t)) / 2;
    const current = point(s, i);
    peak = Math.max(peak, current.distanceTo(ideal));
    const left = times[i] - times[i - 1],
      right = times[i + 1] - times[i];
    const acc = point(s, i - 1)
      .sub(current)
      .divideScalar(left)
      .add(
        point(s, i + 1)
          .sub(current)
          .divideScalar(right),
      )
      .multiplyScalar(2 / (left + right));
    acc.y += gravity;
    acceleration += acc.lengthSq() * (left + right);
    if (prior) jerk += acc.distanceToSquared(prior) / left;
    prior = acc;
  }
  return { peak, acceleration, jerk };
}

function check(s) {
  const { positions: p, first, last, stride, rig, count } = s;
  const baseline = p.slice(),
    times = s.times.slice();
  const before = metrics(s);
  assert.equal(fitAutoFlights(s, p, s), 1);
  const after = metrics(s);
  assert.ok(after.acceleration < before.acceleration);
  assert.ok(after.jerk <= before.jerk + 1e-6);
  assert.deepEqual(s.times, times);
  let previous = new Vector3();
  for (let i = 0; i < count; i++) {
    const row = i * stride;
    if (i <= first || i >= last || s.pin?.[i])
      assert.deepEqual(p.slice(row, row + stride), baseline.slice(row, row + stride));
    const change = (k) => new Vector3().fromArray(p, k).sub(new Vector3().fromArray(baseline, k));
    const shift = change(row);
    assert.ok(shift.length() <= 0.120001);
    if (i) {
      const cap = i === first + 1 || i === last ? 0.25 : 1.5;
      assert.ok(shift.distanceTo(previous) <= cap * (times[i] - times[i - 1]) + 1e-6);
    }
    previous = shift;
    for (let j = 0; j < rig.joints.length; j++) {
      const k = row + 3 * j;
      assert.ok(change(k).distanceTo(shift) < 1e-6);
      if (i > first && i < last) {
        const floor = s.landing && (p[k] - s.landing.edge) * s.landing.direction >= 0 ? s.landing.height : 0;
        assert.ok(p[k + 1] > floor + 0.0005);
      }
    }
    if (rig.prop)
      assert.deepEqual(
        p.slice(row + stride - 3, row + stride),
        baseline.slice(row + stride - 3, row + stride),
      );
  }
  return after;
}

test('Variable-rate leaps follow the 3D ballistic centre with a turning rig and independently moving prop', () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const s = jump(species, { acting, custom });
        assert.ok(check(s).peak < 1e-6);
        const fitted = s.positions.slice();
        assert.equal(fitAutoFlights(s, s.positions, s), 0);
        assert.deepEqual(s.positions, fitted);
      }
  assert.ok(check(jump(0, { gravity: 3.7 })).peak < 1e-6);
});

test('An authored airborne sample stays exact through a bounded jerk-reducing correction', () => {
  const s = jump();
  s.pin = new Uint8Array(s.count);
  s.pin[12] = 1;
  for (let i = s.first + 1; i < s.last; i++)
    for (let j = 0; j < s.rig.joints.length; j++) s.positions[i * s.stride + 3 * j + 2] += (i % 2) * 0.008;
  check(s);
  const large = jump(0, { noise: 0.13 });
  check(large);
  const partial = jump();
  const before = metrics(partial).peak;
  partial.strength = 0.5;
  assert.ok(Math.abs(check(partial).peak - before / 2) < 1e-6);
});

test('An elevated landing in either direction preserves endpoint velocities if traction is limited', () => {
  for (const direction of [-1, 1]) {
    const s = jump(0, { direction });
    const before = s.positions.slice(),
      d = s.stride;
    check(s);
    for (const i of [s.first + 1, s.last - 1])
      assert.deepEqual(s.positions.slice(i * d, (i + 1) * d), before.slice(i * d, (i + 1) * d));
  }
});

test('Already simulated jumps remain byte-exact on every stock rig', () => {
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true, physics: { ...defaults, movement: 1 } });
    const source = editableRecording(
      core.solveRecording(take, {
        seconds: 3.5,
        joints: [1],
        rotations: [0, 0, 0, 1, 0, 0, 0, 1],
        jumps: [{ apex: 1.5, lift: 1 }],
      }),
    );
    const p = source.track.positions.slice();
    assert.equal(fitAutoFlights(source, p, { masses: core.mocapMasses() }), 0);
    assert.deepEqual(p, source.track.positions);
  }
});

test('Timing gaps, missing supports, contact on the blade and support flicker do not produce flights', () => {
  for (const reason of ['gap', 'launch', 'landing', 'blade', 'flicker', 'fixed', 'zero']) {
    const s = jump(),
      { first, last, stride: d, rig, positions: p } = s;
    if (reason === 'gap') for (let i = 12; i < s.count; i++) s.times[i] += 0.2;
    if (reason === 'fixed') s.pin = new Uint8Array(s.count).fill(1);
    if (reason === 'zero') s.strength = 0;
    if (reason === 'blade') {
      rig.prop.length = p[12 * d + 3 * rig.prop.joint + 1];
      p.set([0, -1, 0], 13 * d - 3);
    }
    for (let i = 0; i < s.count; i++)
      for (let j = 0; j < rig.joints.length; j++) {
        if ((reason === 'launch' && i <= first) || (reason === 'landing' && i >= last))
          p[i * d + 3 * j + 1] += 0.05;
        if (reason === 'flicker' && i > first && i < last) p[i * d + 3 * j + 1] = rig.joints[j].p.y + 0.003;
      }
    const before = p.slice();
    assert.equal(fitAutoFlights(s, p, s), 0, reason);
    assert.deepEqual(p, before);
  }
});
