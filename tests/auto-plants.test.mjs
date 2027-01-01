import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { stabilizePlants } from '../apps/studio/auto-plants.js';
import { trialMotion } from '../apps/studio/custom-motion.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const row = (p, i, d) => p.subarray(i * d, (i + 1) * d);
const span = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);

function clip(species = 0, { custom = false, acting = true, walk = false, jitter = 0.003 } = {}) {
  const config = { ...fresh(species), acting };
  if (custom) config.design = { ...core.rigTemplate(species), size: 1.2, name: 'Scaled' };
  const take = core.load(config);
  const rig = core.stance();
  const count = walk ? 121 : 61;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  rig.duration = walk ? core.sample(0).duration : 1;
  const times = Float64Array.from({ length: count }, (_, i) => (i * rig.duration) / (count - 1));
  const positions = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    const frame = walk ? core.sample(i / (count - 1)) : rig;
    for (const [j, { p }] of frame.joints.entries()) {
      positions.set(
        [p.x + (frame.travel * i) / (count - 1), p.y, p.z + jitter * (i % 2)],
        i * stride + 3 * j,
      );
    }
    frame.prop?.axis.toArray(positions, (i + 1) * stride - 3);
  }
  return { take, rig, times, count, stride, track: { positions } };
}

function verify(source, result) {
  const {
    rig,
    count,
    stride: d,
    track: { positions: p },
  } = source;
  const { positions: q, stats } = result;
  assert.notEqual(p, q);
  assert.ok(stats.slipAfter <= stats.slipBefore);
  for (const i of [0, count - 1]) assert.deepEqual(row(p, i, d), row(q, i, d));
  for (let i = 0; i < count; i++) {
    const a = row(p, i, d),
      b = row(q, i, d);
    assert.deepEqual(a.subarray(0, 3), b.subarray(0, 3));
    if (rig.prop) assert.deepEqual(a.subarray(-3), b.subarray(-3));
    for (const [j, joint] of rig.joints.entries()) {
      if (joint.parent < 0) continue;
      const k = 3 * j,
        h = 3 * joint.parent;
      assert.ok(Math.abs(span(a, k, h) - span(b, k, h)) < 1e-6);
      assert.ok(b[k + 1] >= Math.min(0, a[k + 1]) - 1e-6);
      if (i && joint.foot) {
        for (const l of [i * d + k, i * d + k + 3]) {
          const motion = (v) => Math.hypot(v[l] - v[l - d], v[l + 2] - v[l - d + 2]);
          // Include the toe and both edges at every correction boundary.
          assert.ok(motion(q) <= motion(p));
        }
      }
    }
  }
}

test('A noisy sustained stance locks to the actual feet of stock and scaled rigs, with and without props', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const source = clip(species, { custom, acting });
        const original = structuredClone(source);
        const result = stabilizePlants(source);
        verify(source, result);
        const pads = source.rig.joints.filter((j) => j.foot).length;
        assert.equal(result.stats.plants, pads);
        assert.ok(result.stance.every((mask) => mask === (1 << pads) - 1));
        assert.ok(result.stats.slipBefore > 0.179);
        assert.equal(result.stats.slipAfter, 0);
        assert.equal(result.stats.changed, 30);
        assert.deepEqual(structuredClone(source), original);
      }
});

test('Unedited world-space gaits keep their original timing and every sample byte for byte', () => {
  for (const species of rigs.keys()) {
    const source = clip(species, { walk: true, jitter: 0 });
    const result = stabilizePlants(source, source.track.positions, [], { clearFloor: true });
    assert.equal(result.stats.changed, 0);
    assert.equal(result.stats.lifted, 0);
    assert.ok(result.stance.every((mask) => mask));
    assert.deepEqual(result.positions, source.track.positions);
    const noisy = clip(species, { walk: true });
    const adjusted = stabilizePlants(noisy);
    assert.ok(adjusted.stats.changed > 50);
    verify(noisy, adjusted);
  }
});

test('Two-axis capture noise no longer splits a planted foot during walks, jumps and turns', () => {
  for (const species of rigs.keys())
    for (const movement of [0, 1, 2]) {
      const cfg = { ...fresh(species), acting: true, travel: true };
      if ((species + movement) % 2) cfg.design = { ...core.rigTemplate(species), name: 'Scaled', size: 1.2 };
      const take = core.load(cfg);
      const trial = movement
        ? core.simulate(take, { movement })
        : { take, frames: Array.from({ length: 121 }, (_, i) => core.sample(i / 120)) };
      const source = trialMotion(core, trial, 0);
      const {
        rig,
        times,
        count,
        track: { positions: p },
      } = source;
      const d = p.length / count;
      source.stride = d;
      const clean = p.slice();
      // Rigid per-frame tracking error leaves every link and prop axis valid.
      let seed = 1234;
      const error = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return ((seed / 2 ** 32) * 2 - 1) * 0.0035;
      };
      for (let i = 0; i < count; i++) {
        const x = error(),
          z = error();
        for (let j = 0; j < rig.joints.length; j++) {
          p[i * d + 3 * j] += x;
          p[i * d + 3 * j + 2] += z;
        }
      }
      const result = stabilizePlants(source);
      verify(source, result);
      const energy = (bank) => {
        let speed = 0,
          changes = 0;
        for (const [j, bone] of rig.joints.entries()) {
          if (!bone.foot) continue;
          let previous;
          for (let i = 1; i < count; i++) {
            const k = i * d + 3 * j;
            if (Math.abs(clean[k + 1]) > 0.0005 || span(clean, k, k - d) > 1e-5) {
              previous = undefined;
              continue;
            }
            const velocity = (c) => (bank[k + c] - bank[k + c - d]) / (times[i] - times[i - 1]);
            const x = velocity(0),
              z = velocity(2);
            speed += x * x + z * z;
            if (previous) changes += (x - previous.x) ** 2 + (z - previous.z) ** 2;
            previous = { x, z };
          }
        }
        return { speed, changes };
      };
      const original = energy(p),
        fitted = energy(result.positions);
      assert.ok(
        fitted.speed < 0.03 * original.speed && fitted.changes < 0.02 * original.changes,
        rigs[species][0] + ' movement ' + movement,
      );
      for (let i = 1; i < count - 1; i++) {
        if (
          rig.joints.some((b, j) => b.foot && Math.min(p[i * d + 3 * j + 1], p[i * d + 3 * j + 4]) <= 0.0005)
        )
          continue;
        for (const q of [i - 1, i, i + 1]) assert.deepEqual(row(result.positions, q, d), row(p, q, d));
      }
    }
});

test('Free chest turns lift buried forepaws vertically and ease to zero at protected poses', () => {
  const edit = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of [2, 3, 4, 5]) {
    const take = core.load({ ...fresh(species), keys: [{ step: 42, joint: 2, degrees: [0, 4, 0] }] });
    const frames = Array.from({ length: 121 }, (_, i) => core.sample(i / 120));
    const source = trialMotion(edit, { take, frames }, 61, (i) => i >= 78 && i <= 84);
    const {
      count,
      rig,
      track: { positions: p },
    } = source;
    source.stride = p.length / count;
    const d = source.stride;
    const pin = new Uint8Array(count);
    pin[20] = 1;
    const full = stabilizePlants(source, p, [], { clearFloor: true, pin });
    const half = stabilizePlants(source, p, [], { clearFloor: true, pin, strength: 0.5 });
    assert.deepEqual(stabilizePlants(source, p).positions, p);
    assert.deepEqual(stabilizePlants(source, p, [], { clearFloor: true, strength: 0 }).positions, p);
    verify(source, full);
    verify(source, half);
    assert.ok(full.stats.lifted > 80);
    assert.equal(full.stats.lifted, full.stats.changed);
    const lift = [];
    for (let i = 0; i < count; i++) {
      const q = full.positions;
      if (pin[i] || source.pinSteps.includes(i)) assert.deepEqual(row(q, i, d), row(p, i, d));
      lift[i] = 0;
      for (const [j, joint] of rig.joints.entries()) {
        if (!joint.foot) continue;
        const k = i * d + j * 3;
        if (Math.max(p[k + 1], p[k + 4]) >= -0.0005)
          assert.deepEqual(p.subarray(k, k + 6), q.subarray(k, k + 6));
        for (const h of [k, k + 3]) {
          assert.equal(q[h], p[h]);
          assert.equal(q[h + 2], p[h + 2]);
          const delta = q[h + 1] - p[h + 1];
          assert.ok(delta >= 0 && delta <= 0.036001);
          assert.ok(Math.abs(half.positions[h + 1] - p[h + 1] - delta * 0.5) < 1e-7);
          lift[i] = Math.max(lift[i], delta);
        }
      }
    }
    assert.equal(lift[42], 0);
    assert.ok(lift[43] > 0 && lift[43] < lift[44] && lift[44] < lift[45]);
    if (species === 5) assert.ok(Math.max(...lift) > 0.03);
  }
});

test('A valid heel, toe, raised sole or held pose cannot be detached by vertical clearance', () => {
  for (const condition of ['heel', 'toe', 'raised', 'held', 'air']) {
    const source = clip(0, { jitter: condition === 'held' ? 0 : 0.0003 });
    const {
      rig,
      count,
      stride,
      track: { positions: p },
    } = source;
    const pad = rig.joints.findIndex((j) => j.foot);
    const pitch = rig.joints[pad + 1].p.y;
    for (let i = 0; i < count; i++) {
      for (const [j, joint] of rig.joints.entries()) {
        const k = i * stride + 3 * j;
        if (condition === 'heel' && joint.foot) p[k + 4] *= -1;
        else if (condition === 'toe') p[k + 1] -= pitch;
        else if (condition === 'raised') p[k + 1] -= pitch / 2;
        else if (condition === 'held' || condition === 'air') p[k + 1] -= 0.015;
      }
    }
    if (condition === 'air') {
      source.landing = { first: 0, last: count - 1, edge: 2, height: 0.3, direction: 1 };
    }
    const result = stabilizePlants(source, p, [], { clearFloor: true });
    assert.equal(result.stats.lifted, 0, condition);
    assert.deepEqual(result.positions, p, condition);
  }
});

test('A shallow penetration clears the floor without flattening the toe or drifting sideways', () => {
  const source = clip(0, { jitter: 0.0003 });
  const {
    count,
    stride,
    rig,
    track: { positions: p },
  } = source;
  for (let i = 0; i < count; i++)
    for (let j = 0; j < rig.joints.length; j++) p[i * stride + 3 * j + 1] -= 0.012;
  const lifted = stabilizePlants(source, p, [], { clearFloor: true });
  verify(source, lifted);
  assert.equal(lifted.stats.lifted, count - 2);
  for (const [j, joint] of rig.joints.entries())
    if (joint.foot) {
      const k = 30 * stride + 3 * j;
      assert.equal(lifted.positions[k + 1], 0);
      assert.ok(Math.abs(lifted.positions[k + 4] - rig.joints[j + 1].p.y) < 1e-7);
    }
});

test('Independent time ramps keep authored keys and protected rows exact on irregular clocks', () => {
  const source = clip();
  const {
    times,
    stride: d,
    track: { positions: p },
  } = source;
  for (let i = 1; i < times.length; i += 2) times[i] += 0.003;
  const clock = times.slice();
  const pin = new Uint8Array(source.count);
  pin[43] = 1;
  const keys = [{ step: 17, joint: 0 }];
  let before = Infinity;
  for (const strength of [0, 0.3, 0.65, 1]) {
    const result = stabilizePlants(source, p, keys, { pin, strength });
    const { positions: q, stats } = result;
    verify(source, result);
    if (!strength) assert.deepEqual(q, p);
    assert.ok(stats.slipAfter < before);
    before = stats.slipAfter;
    for (const i of [17, 43]) assert.deepEqual(row(q, i, d), row(p, i, d));
    if (strength === 1) {
      const z = (i) => q[i * d + 3 * 6 + 2];
      assert.ok(z(0) < z(1) && z(1) < z(2) && z(2) < z(3));
      assert.equal(z(6), z(11));
      assert.ok(z(14) < z(15) && z(15) < z(16) && z(16) < z(17));
    }
  }
  assert.deepEqual(times, clock);
  assert.equal(
    pin.reduce((a, b) => a + b),
    1,
  );
});

test('Short intervals cannot spend a whole contact ramp at once', () => {
  const source = clip();
  const {
    times,
    track: { positions: p },
    stride: d,
  } = source;
  for (let i = 1; i < times.length; i += 2) times[i] += 0.009;
  const result = stabilizePlants(source, p, [{ step: 17 }]);
  verify(source, result);
  assert.deepEqual(row(result.positions, 17, d), row(p, 17, d));
  // Each endpoint is 1.5 mm from the mean. The 80 ms smoothstep has
  // maximum slope 1.5, even across the shortest 7.7 ms interval.
  assert.ok(result.stats.slipAfter > 0 && result.stats.slipAfter <= (0.0015 * 1.5) / 0.08 + 1e-6);
});

test('Sideways jitter cannot hide a short deliberate slide or a return in either bank', () => {
  const source = clip(3, { jitter: 0.005 });
  const {
    count,
    track: { positions: p },
    stride: d,
    rig,
  } = source;
  assert.equal(stabilizePlants(source).stats.slipAfter, 0);
  for (const curve of [(t) => t, (t) => Math.sin(Math.PI * t)]) {
    const q = p.slice();
    for (let i = 0; i < count; i++)
      for (let j = 0; j < rig.joints.length; j++) q[i * d + j * 3] += 0.006 * curve(i / (count - 1));
    for (const [original, input] of [
      [p, q],
      [q, p],
      [q, q],
    ]) {
      const result = stabilizePlants({ ...source, track: { positions: original } }, input);
      assert.equal(result.stats.plants, 0);
      assert.deepEqual(result.positions, input);
    }
  }
});

test('A short reposition leaves the old and new holds independently correctable', () => {
  const source = clip(0, { jitter: 0.002 });
  const {
    count,
    track: { positions: p },
    stride: d,
    rig,
  } = source;
  for (let i = 31; i < count; i++) for (let j = 0; j < rig.joints.length; j++) p[i * d + 3 * j] += 0.008;
  const result = stabilizePlants(source);
  verify(source, result);
  assert.equal(result.stats.plants, 4);
  assert.ok(result.stats.changed > 30);
  for (const i of [30, 31]) assert.deepEqual(row(result.positions, i, d), row(p, i, d));
});

test('Intentional sliding, a toe pivot and movement out and back cannot become fixed supports', () => {
  const source = clip(3);
  const {
    track: { positions: p },
    count,
    stride: d,
    rig,
  } = source;
  for (const motion of ['slide', 'pivot', 'return']) {
    const q = motion === 'return' ? clip(3, { jitter: 0 }).track.positions : p.slice();
    for (let i = 0; i < count; i++)
      for (const [j, joint] of rig.joints.entries()) {
        const k = i * d + j * 3;
        if (motion === 'slide') q[k + 2] += i * 0.0004;
        if (motion === 'return') q[k + 2] += 0.006 * Math.sin((Math.PI * i) / (count - 1));
        if (motion === 'pivot' && joint.foot) {
          const x = p[k + 3] - p[k],
            z = p[k + 5] - p[k + 2],
            a = 0.015 * Math.sin(i / 9);
          q[k + 3] = p[k] + x * Math.cos(a) - z * Math.sin(a);
          q[k + 5] = p[k + 2] + x * Math.sin(a) + z * Math.cos(a);
        }
      }
    for (const [original, input] of [
      [p, q],
      [q, p],
      [q, q],
    ]) {
      const result = stabilizePlants({ ...source, track: { positions: original } }, input);
      assert.deepEqual(result.positions, input);
      assert.equal(result.stats.plants, 0);
    }
  }
});

test('Ballistic samples, takeoff and raised landing stay exact between independently stabilized holds', () => {
  for (const direction of [-1, 1]) {
    const source = clip();
    const {
      count,
      stride: d,
      rig,
      track: { positions: p },
    } = source;
    const first = 20,
      last = 40,
      height = 0.237;
    source.landing = { first, last, height, direction, edge: direction };
    for (let i = 0; i < count; i++) {
      const u = Math.min(1, Math.max(0, (i - first) / (last - first)));
      for (let j = 0; j < rig.joints.length; j++) {
        p[i * d + 3 * j] += 2 * u * direction;
        p[i * d + 3 * j + 1] += height * u + (4.905 * u * (1 - u)) / 9;
      }
    }
    const result = stabilizePlants(source);
    verify(source, result);
    assert.equal(result.stats.plants, 4);
    assert.equal(result.stats.changed, 20);
    assert.deepEqual(
      result.positions.subarray(first * d, (last + 1) * d),
      p.subarray(first * d, (last + 1) * d),
    );
    assert.ok(result.stance.slice(first + 1, last).every((v) => !v));
  }
});
