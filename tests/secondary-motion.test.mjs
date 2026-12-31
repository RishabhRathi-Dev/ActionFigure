import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { trialMotion } from '../apps/studio/custom-motion.js';
import { applySecondaryMotion } from '../apps/studio/secondary-motion.js';
import { peakShift } from '../apps/studio/clip-results.js';

function chain({
  links = 3,
  rate = 60,
  duration = 3,
  clock = (t) => t,
  x = (t) => Math.min(t, 0.5),
  angle = () => 0,
  prop = false,
  loop = false,
} = {}) {
  const count = duration * rate + 1;
  const times = Float64Array.from({ length: count }, (_, i) => clock(i / rate));
  const joints = Array.from({ length: links + 1 }, (_, i) => ({
    parent: i - 1,
    p: new Vector3(0, 2 + 0.2 * (links - i), 0),
  }));
  const stride = 3 * (links + 1 + Number(prop));
  const rig = { joints, ...(prop && { prop: { joint: links, length: 0.3 } }) };
  const source = { count, rig, times, loop };
  const bank = new Float32Array(stride * count);
  for (const [i, t] of times.entries()) {
    const c = Math.cos(angle(t)),
      s = Math.sin(angle(t));
    for (let j = 0; j <= links; j++)
      bank.set([x(t) + 0.2 * j * s, 2 + 0.2 * (links - j * c), 0], i * stride + 3 * j);
    if (prop) bank.set([c, s, 0], (i + 1) * stride - 3);
  }
  const options = {
    times,
    pin: new Uint8Array(count),
    damping: 0.5,
    masses: new Float64Array(stride / 3).fill(0.1),
    softness: new Float64Array(links + 1).fill(1, 1),
  };
  function run(changes = {}) {
    const positions = bank.slice();
    const stats = applySecondaryMotion(source, positions, { ...options, ...changes });
    assert.equal(stats.secondaryPeak, peakShift(source, bank, positions).distance);
    const shift = (i, j = links) => positions[i * stride + 3 * j] - bank[i * stride + 3 * j];
    return { positions, shift, ...stats };
  }
  return { source, options, bank, stride, count, run };
}

test('Constant travel and stillness produce no secondary motion on irregular clocks', () => {
  for (const speed of [0, 1.37]) {
    const { run, bank } = chain({
      x: (t) => 0.55 + speed * t,
      clock: (t) => t + 0.003 * Math.sin(40 * t),
      prop: true,
    });
    const result = run();
    assert.equal(result.secondaryPeak, 0);
    assert.deepEqual(result.positions, bank);
  }
});

test('The chain trails a start, follows through a stop and settles later at the tip', () => {
  const { run } = chain({ x: (t) => Math.max(0, Math.min(t - 0.4, 0.5)) });
  const { shift, secondaryBones } = run();
  assert.equal(secondaryBones, 3);
  assert.ok(shift(30) < -0.03 && shift(60) > 0.03);
  const peak = (j) =>
    Array.from({ length: 16 }, (_, q) => q + 54).sort((a, b) => shift(b, j) - shift(a, j))[0];
  assert.ok(peak(1) < peak(3));
  assert.ok(Math.abs(shift(120)) < 0.0001);
  assert.ok(run({ damping: 0 }).secondaryPeak > run({ damping: 1 }).secondaryPeak);
  assert.ok(run({ softness: Float64Array.of(0, 0.25, 0.25, 0.25) }).secondaryPeak < shift(60));
});

test('Inertial response tracks elapsed seconds across 30, 60, 120 Hz and variable timing', () => {
  const reference = chain().run();
  for (const rate of [30, 60, 120]) {
    const shot = chain({ rate, clock: (t) => t + 0.002 * Math.sin(30 * Math.PI * t) });
    const result = shot.run();
    for (let i = 15; i < 40; i++)
      assert.ok(Math.abs(result.shift((i * rate) / 30) - reference.shift(i * 2)) < 0.0025);
  }
});

test('A rigid descendant and a held axis turn with the soft parent when a rotation stops', () => {
  const { run, bank, stride, count } = chain({
    links: 2,
    x: () => 0,
    angle: (t) => Math.min(0.8, t * 1.6),
    prop: true,
  });
  const { positions, secondaryPeak, secondaryBones } = run({ softness: Float64Array.of(0, 1, 0) });
  assert.equal(secondaryBones, 1);
  assert.ok(secondaryPeak > 0.005);
  for (let i = 0; i < count; ++i) {
    const p = (j) => new Vector3().fromArray(positions, i * stride + 3 * j);
    const u = p(1).sub(p(0)),
      v = p(2).sub(p(1));
    assert.ok(u.distanceTo(v) < 1e-6 && Math.abs(u.length() - 0.2) < 1e-6);
    assert.ok(Math.abs(p(3).length() - 1) < 1e-6 && Math.abs(u.dot(p(3))) < 1e-6);
  }
  assert.deepEqual(run({ softness: new Float64Array(3) }).positions, bank);
});

test('Protected samples ease to zero and a cut cannot carry momentum across missing time', () => {
  const { run, options } = chain();
  const free = run();
  options.pin[36] = 1;
  const pinned = run();
  assert.equal(pinned.shift(36), 0);
  assert.ok(pinned.shift(35) < 0.12 * free.shift(35));
  assert.equal(pinned.shift(42), free.shift(42));
  const cut = chain({ clock: (t) => (t < 0.6 ? t : t + 1), x: (t) => (t < 1 ? Math.min(t, 0.5) : 4) });
  const { positions } = cut.run();
  assert.deepEqual(positions.subarray(35 * cut.stride), cut.bank.subarray(35 * cut.stride));
});

test('A travelling loop uses the previous cycle and preserves the seam and its velocity', () => {
  const x = (t) => 0.5 * t + 0.17 * Math.sin(Math.PI * t);
  const loop = chain({ x, duration: 2, loop: true }).run();
  const repeated = chain({ x, duration: 4 }).run();
  for (const i of [0, 1, 119, 120]) assert.equal(loop.shift(i), 0);
  for (let i = 8; i < 40; i++) assert.ok(Math.abs(loop.shift(i) - repeated.shift(i + 120)) < 1e-5);
});

test('A long low-damping custom chain cannot amplify a short impulse indefinitely', () => {
  const { run } = chain({ links: 50 });
  const { shift, secondaryPeak } = run({ damping: 0 });
  assert.ok(secondaryPeak > 0 && secondaryPeak < 0.5);
  assert.ok(Math.abs(shift(160)) < secondaryPeak * 0.2);
});

test('Stock bodies preserve all support chains, keyed rows and segment lengths with props', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true, travel: true });
    const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const source = trialMotion(core, { take, frames }, 0);
    const {
      rig: { joints },
      times,
      count,
      track: { positions: bank },
    } = source;
    const positions = bank.slice(),
      stride = bank.length / count;
    const softness = Float64Array.from(joints, (j) =>
      Number(/^(Tail |Trunk |Left ear|Right ear|Right hand)/.test(j.name) || j.foot),
    );
    const pin = new Uint8Array(count);
    pin[60] = 1;
    const { secondaryPeak } = applySecondaryMotion(source, positions, {
      softness,
      pin,
      damping: 0.5,
      times,
      masses: core.mocapMasses(),
    });
    assert.ok(secondaryPeak > 0.0001);
    assert.deepEqual(positions.slice(60 * stride, 61 * stride), bank.slice(60 * stride, 61 * stride));
    for (let row = 0; row < positions.length; row += stride) {
      const p = (data, i) => new Vector3().fromArray(data, row + 3 * i);
      for (const [i, { parent, foot }] of joints.entries()) {
        if (!i) continue;
        const length = (data) => p(data, i).distanceTo(p(data, parent));
        assert.ok(Math.abs(length(positions) - length(bank)) < 1e-6);
        if (foot)
          for (let k = i + 1; k >= 0; k = joints[k].parent) assert.ok(p(bank, k).equals(p(positions, k)));
      }
    }
  }
});
