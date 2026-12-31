import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { blendTransition } from '../apps/studio/state-blend.js';
import { alignState } from '../apps/studio/state-support.js';

const frame = (x, angle) => [x, 1, 0, x + Math.cos(angle), 1 + Math.sin(angle), 0];
const clip = (times, rows) => ({
  count: times.length,
  times: Float64Array.from(times),
  rig: { joints: [{ parent: -1 }, { parent: 0 }] },
  track: { positions: Float32Array.from(rows.flat()) },
});

test('Coincident poses keep moving with bounded follow-through, while a genuine hold remains still', () => {
  const a = clip([0, 0.05, 0.09], [frame(-0.045, -0.09), frame(-0.02, -0.04), frame(0, 0)]);
  const b = clip([0, 0.02, 0.08], [frame(0, 0), frame(0.01, -0.02), frame(0.04, -0.08)]);
  const { positions: p, times, count } = blendTransition(a, b, 0.35);
  const dt = times[1];
  const theta = (i) => Math.atan2(p[6 * i + 4] - 1, p[6 * i + 3] - p[6 * i]);
  for (const [i, sign] of [
    [0, 1],
    [count - 1, -1],
  ]) {
    assert.ok(Math.abs(p[6 * (i + sign)] / (sign * dt) - 0.5) < 0.04);
    assert.ok(Math.abs(theta(i + sign) / dt - 1) < 0.07);
  }
  for (let i = 0; i < count; i++) {
    assert.ok(Math.abs(p[6 * i]) < 0.04);
    assert.ok(Math.abs(theta(i)) < 0.1);
  }
  const hold = clip(
    [0, 0.01, 0.08],
    Array.from({ length: 3 }, () => frame(1, 0)),
  );
  const still = blendTransition(hold, hold, 0.35);
  assert.ok(still.positions.every((x, k) => x === hold.track.positions[k % 6]));
});

test('A single millisecond tracking error does not dominate the surrounding travel', () => {
  const a = clip(
    [0, 0.04, 0.079, 0.08],
    [-0.08, -0.04, -0.005, 0].map((x) => frame(x, 0)),
  );
  const b = clip(
    [0, 0.03, 0.07],
    [0.35, 0.38, 0.42].map((x) => frame(x, 0)),
  );
  const { positions: p, times } = blendTransition(a, b, 0.35);
  assert.ok(Math.abs(p[6] / times[1] - 1) < 0.6);
  for (let i = 1; i < times.length; i++) assert.ok(p[6 * i] > p[6 * i - 6]);
});

test('Natural starts, stops and takeoff preparations carry root, hand, tail and prop velocity at both seams', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of rigs.keys())
    for (const acting of [false, true]) {
      const take = core.load({ ...fresh(species), travel: true, acting });
      const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
      const walk = trialMotion(core, { take, frames }, 0);
      const idle = newMotion(core, take, 1);
      const jump = trialMotion(core, core.simulate(take, { movement: 1 }), 0);
      const skip = new Set(walk.rig.joints.flatMap((j, i) => (j.foot ? [i - 2, i - 1, i, i + 1] : [])));
      for (const [from, to] of [
        [idle, walk],
        [walk, idle],
        [walk, jump],
      ]) {
        const aligned = alignState(from, to, 0.35);
        const bridge = blendTransition(from, aligned, 0.35);
        const stride = bridge.positions.length / bridge.count;
        for (const [clip, left] of [
          [from, true],
          [aligned, false],
        ]) {
          const edge = left ? clip.count - 1 : 0;
          const join = left ? 0 : bridge.count - 1;
          const step = left ? -1 : 1;
          for (let j = 0; j < stride / 3; j++) {
            if (skip.has(j)) continue; // the support pass fits legs independently
            const speed = (bank, times, i, s) =>
              new Vector3()
                .fromArray(bank, (i + s) * stride + 3 * j)
                .sub(new Vector3().fromArray(bank, i * stride + 3 * j))
                .divideScalar(times[i + s] - times[i]);
            const boundary = speed(clip.track.positions, clip.times, edge, step);
            const inside = speed(bridge.positions, bridge.times, join, -step);
            const change = boundary.distanceTo(inside);
            assert.ok(
              change < 0.16,
              rigs[species][0] + ' ' + (walk.rig.joints[j]?.name ?? 'prop') + ' ' + change,
            );
          }
        }
      }
    }
});
