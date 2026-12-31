import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { transferPose } from '../apps/studio/retarget-pose.js';
import { fitRetargetSupports } from '../apps/studio/retarget-support.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const pads = (rig) => rig.joints.flatMap((j, k) => (j.foot ? [k] : []));
const dist = (p, k, h) => Math.hypot(p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]);
function motion(id, movement, acting = true) {
  const take = core.load({ ...fresh(id), acting, travel: true, physics: { ...defaults, load: 1.35 } });
  if (movement) return trialMotion(core, core.simulate(take, { movement }), 0);
  const frames = Array.from({ length: 121 }, (_, i) => core.sample(i / 120));
  return trialMotion(core, { take, frames }, 0);
}
function fit(source, species, custom = false, acting = true) {
  const config = { ...fresh(species), acting };
  if (custom) config.design = { ...core.rigTemplate(species), size: 1.13, name: 'Scaled' };
  const { rig, roles, take } = newMotion(core, config, 1);
  const { count, times } = source;
  rig.duration = times.at(-1);
  const transfer = transferPose(source, { rig, roles, take });
  const { scale, positions: p } = transfer;
  const fk = p.slice();
  const masses = core.mocapMasses();
  const result = { rig, roles, take, count, times, track: { positions: p } };
  if (source.landing)
    result.landing = {
      ...source.landing,
      height: Math.min(0.4, source.landing.height * scale),
      edge: source.landing.edge * scale,
    };
  const before = structuredClone(source),
    original = structuredClone(result);
  fitRetargetSupports(source, result, transfer, masses);
  assert.deepEqual(structuredClone(source), before);
  assert.deepEqual(structuredClone({ ...result, track: { positions: fk } }), original);
  const d = p.length / count;
  for (let i = 0; i < count; i++) {
    const r = i * d;
    for (const [j, q] of rig.joints.entries()) {
      const k = r + j * 3;
      assert.ok(p[k + 1] >= -1e-6);
      if (j)
        assert.ok(Math.abs(dist(p, k, r + q.parent * 3) - q.p.distanceTo(rig.joints[q.parent].p)) < 3e-6);
    }
    if (rig.prop) {
      assert.deepEqual(p.subarray(r + d - 3, r + d), fk.subarray(r + d - 3, r + d));
      assert.ok(p[r + 3 * rig.prop.joint + 1] + p[r + d - 2] * rig.prop.length >= -1e-6);
    }
  }
  return { result, rig, p, d, fk, masses, scale, drivers: transfer.pads };
}

test('Mapped heels stay still through walk, jump and turning leap on all 36 pairs, including scaled targets', () => {
  for (const id of rigs.keys())
    for (const kind of [0, 1, 2]) {
      const source = motion(id, kind, kind !== 2);
      const q = source.track.positions,
        w = q.length / source.count;
      for (const target of rigs.keys()) {
        const { rig, p, d, drivers } = fit(source, target, kind === 1, kind !== 2);
        for (const [slot, j] of pads(rig).entries()) {
          for (let i = 0; i < source.count; i++) {
            const a = i * w + 3 * drivers[slot],
              b = i * d + 3 * j;
            const loaded = Math.min(q[a + 1], q[a + 4]) <= 0.0005;
            assert.equal(Math.min(p[b + 1], p[b + 4]) <= 0.0005, loaded);
            if (loaded && i && q[a - w + 1] <= 0.0005 && dist(q, a, a - w) < 0.0001)
              assert.ok(dist(p, b, b - d) < 0.0001);
          }
        }
      }
    }
});

test('A different foot length rolls about the loaded toe while the heel rises', () => {
  const source = newMotion(core, fresh(0), 1);
  const axis = new Vector3(0, 0, 1),
    pivot = source.rig.joints[7].p;
  const q = source.track.positions,
    w = q.length / source.count;
  for (let i = 0; i < source.count; i++)
    for (let j = 0; j < source.rig.joints.length; j++) {
      const k = i * w + 3 * j;
      const v = new Vector3()
        .fromArray(q, k)
        .sub(pivot)
        .applyAxisAngle(axis, -0.12 - (0.22 * i) / (source.count - 1));
      v.add(pivot)
        .setY(v.y - pivot.y)
        .toArray(q, k);
    }
  const { rig, p, d } = fit(source, 1);
  for (const pad of pads(rig)) {
    const k = 3 * pad;
    assert.ok(p.at(k + 1 - d) > p[k + 1] + 0.05);
    for (let i = 0; i < source.count; i++) {
      assert.ok(dist(p, k + 3, i * d + k + 3) < 1e-6);
      assert.ok(Math.abs(p[i * d + k + 4]) < 1e-6);
    }
  }
});

test('A still hold stays still while slow deliberate floor travel survives transfer', () => {
  const source = newMotion(core, fresh(), 1);
  const idle = fit(source, 3, true);
  for (let i = 1; i < source.count; i++)
    assert.deepEqual(idle.p.slice(i * idle.d, (i + 1) * idle.d), idle.p.slice(0, idle.d));
  const q = source.track.positions,
    w = q.length / source.count;
  for (let i = 0; i < source.count; i++)
    for (let j = 0; j < source.rig.joints.length; j++) q[i * w + 3 * j] += 0.0004 * i;
  const { rig, p, d, scale } = fit(source, 3, true);
  for (const pad of pads(rig)) assert.ok(Math.abs(p.at(3 * pad - d) - p[3 * pad] - 0.024 * scale) < 1e-6);
});

test('Loaded center moves toward alternating supports, and an unreachable airborne paw releases without stretching', () => {
  const { rig, p, d, fk, masses } = fit(motion(1, 0), 0);
  const side = (positions, i) => massCenter({ rig, stride: d, positions, masses }, i)[2];
  assert.ok(side(p, 30) < side(fk, 30) - 0.004);
  assert.ok(side(p, 90) > side(fk, 90) + 0.004);
  const source = motion(0, 2, false);
  const leap = fit(source, 5, false, false);
  const k = 50 * leap.d + 3 * 21;
  const a = (50 * source.track.positions.length) / source.count + 3 * leap.drivers[3];
  const raw = source.track.positions[a + 1] * leap.scale;
  const reach = dist(leap.p, k - 9, k - 6) + dist(leap.p, k - 6, k - 3);
  const ankleHeight = raw + leap.p[k - 2] - leap.p[k + 1];
  assert.ok(leap.p[k - 8] - ankleHeight > reach);
  assert.ok(leap.p[k + 1] > raw + 0.005);
});

test('Scaling a landing honors the height cap on the irregular source clock', () => {
  const source = newMotion(core, fresh(0), 1);
  const first = 10,
    last = 50,
    height = 0.36;
  source.landing = { first, last, height, direction: 1, edge: 2 };
  const q = source.track.positions,
    w = q.length / source.count;
  for (let i = 1; i < source.count; i++) source.times[i] += (i % 2) * 0.002;
  for (let i = 0; i < source.count; i++) {
    const t =
      (source.times[Math.max(first, Math.min(last, i))] - source.times[first]) /
      (source.times[last] - source.times[first]);
    for (let j = 0; j < source.rig.joints.length; j++) {
      const k = i * w + 3 * j;
      q[k] += 4 * t;
      q[k + 1] += t * (height + 2 * (1 - t));
    }
  }
  const { p, d, rig, fk, scale } = fit(source, 4);
  assert.ok(height * scale > 0.4);
  for (const j of pads(rig)) assert.ok(Math.abs(p[last * d + 3 * j + 1] - 0.4) < 1e-6);
  const mid = 31;
  const ratio = (source.times[mid] - source.times[first]) / (source.times[last] - source.times[first]);
  assert.ok(Math.abs(p[mid * d + 1] - fk[mid * d + 1] - ratio * (0.4 - height * scale)) < 1e-6);
});
