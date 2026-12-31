import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { blendTransition } from '../apps/studio/state-blend.js';

const clip = (rig, times, rows) => ({
  sourceMotion: true,
  rig,
  count: times.length,
  times: Float64Array.from(times),
  track: { positions: Float32Array.from(rows.flat()) },
});
const chain = { joints: [{ parent: -1 }, { parent: 0 }] };
const row = (positions, stride, i) => positions.subarray(stride * i, stride * (i + 1));
const point = (positions, index) => new Vector3().fromArray(positions, 3 * index);
const direction = (positions) => point(positions, 1).sub(point(positions, 0));
function checkBridge(from, to, seconds) {
  const result = blendTransition(from, to, seconds);
  const { count, positions, times } = result;
  const stride = from.track.positions.length / from.count;
  assert.ok(positions instanceof Float32Array && positions.every(Number.isFinite));
  assert.equal(positions.length, count * stride);
  assert.ok(times instanceof Float64Array);
  assert.equal(count, Math.round(seconds * 60) + 1);
  assert.equal(times.length, count);
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), seconds);
  assert.ok(times.every((t, i) => !i || t > times[i - 1]));
  assert.deepEqual(row(positions, stride, 0), row(from.track.positions, stride, from.count - 1));
  assert.deepEqual(row(positions, stride, count - 1), row(to.track.positions, stride, 0));
  return result;
}

test('An aligned transition carries uniform travel, bone swings and prop spin across nonuniform sample clocks', () => {
  const seconds = 0.73;
  const rig = { ...chain, prop: { joint: 1 } };
  const frame = (t) => {
    const x = 0.3 * t,
      y = 2 - 0.05 * t,
      z = -0.15 * t;
    return [
      x,
      y,
      z,
      x + 0.75 * Math.cos(2.1 * t),
      y + 0.75 * Math.sin(2.1 * t),
      z,
      0,
      Math.cos(1.2 * t),
      Math.sin(1.2 * t),
    ];
  };
  const from = clip(rig, [0, 0.17, 0.25], [-0.25, -0.08, 0].map(frame));
  const to = clip(
    rig,
    [0, 0.036, 0.4],
    [0, 0.036, 0.4].map((t) => frame(t + seconds)),
  );
  const prior = structuredClone([from, to]);
  const { positions, times } = checkBridge(from, to, seconds);
  for (const [i, t] of times.entries()) {
    const expected = frame(t);
    row(positions, 9, i).forEach((v, j) => assert.ok(Math.abs(v - expected[j]) < 1e-6));
  }
  assert.deepEqual([from, to], prior);
});

test('A turn into another plane retains compatible vertical angular velocity and keeps unit length', () => {
  const frame = (x, y, z) => [0, 0, 0, ...new Vector3(x, y, z).normalize().toArray()];
  const from = clip(chain, [0, 0.01], [frame(1, -0.01, -0.005), frame(1, 0, 0)]);
  const to = clip(chain, [0, 0.02], [frame(0, 1, 0), frame(-0.02, 1, 0.01)]);
  const { positions, count, times } = checkBridge(from, to, 1);
  const axis = (i) => direction(row(positions, 6, i));
  const velocity = (i) =>
    axis(i + 1)
      .sub(axis(i))
      .divideScalar(times[i + 1] - times[i]);
  assert.ok(velocity(0).distanceTo(new Vector3(0, 1, 0.5)) < 0.05);
  assert.ok(velocity(count - 2).distanceTo(new Vector3(-1, 0, 0.5)) < 0.05);
  for (let i = 0; i < count; i++) assert.ok(Math.abs(axis(i).length() - 1) < 1e-6);
});

test('Half turns remain continuous, following the incoming spin or a deterministic plane at rest', () => {
  const frame = (x, y, z) => [0, 0, 0, x, y, z];
  const start = frame(1, 0, 0);
  for (const moving of [true, false])
    for (const epsilon of [0, 1e-12, 1e-6]) {
      const finish = frame(-1, 0, epsilon);
      const from = clip(chain, [0, 0.1], [moving ? frame(Math.cos(0.1), 0, -Math.sin(0.1)) : start, start]);
      const to = clip(chain, [0, 0.1], [finish, finish]);
      const { positions, count } = checkBridge(from, to, 0.5);
      assert.deepEqual(positions, blendTransition(from, to, 0.5).positions);
      let prior = new Vector3(1, 0, 0);
      for (let i = 0; i < count; i++) {
        const current = direction(row(positions, 6, i));
        assert.ok(Math.abs(current.length() - 1) < 1e-6);
        assert.ok(current.x <= prior.x + 1e-6 && current.dot(prior) > 0.98);
        prior = current;
      }
      if (moving) assert.ok(direction(row(positions, 6, 15)).z > 0.9);
    }
});

test('Reversals stop, equal coordinates hold and excessive velocities cannot overshoot a short span', () => {
  const frame = (x, y, angle) => [x, y, 0, x + Math.cos(angle), y + Math.sin(angle), 0];
  for (const sign of [-1, 1]) {
    const from = clip(chain, [0, 0.001], [frame(-sign, 2, -sign), frame(0, 1, 0)]);
    const to = clip(chain, [0, 0.001], [frame(0.1, 1, 0.2), frame(0.1 + sign, 0, 0.2 + sign)]);
    const { positions, count } = checkBridge(from, to, 1);
    let prior = 0,
      angle = 0;
    for (let i = 0; i < count; i++) {
      const current = row(positions, 6, i),
        d = direction(current);
      const next = Math.atan2(d.y, d.x);
      assert.ok(current[0] >= prior && current[0] <= 0.100001);
      assert.equal(current[1], 1);
      assert.ok(next >= angle - 1e-6 && next <= 0.200001);
      if (sign < 0) {
        const u = i / (count - 1),
          ease = u * u * (3 - 2 * u);
        assert.ok(Math.abs(current[0] - 0.1 * ease) < 1e-6);
        assert.ok(Math.abs(next - 0.2 * ease) < 1e-6);
      }
      prior = current[0];
      angle = next;
    }
  }
});

test('Every stock and extended skeleton preserves its links and loaded prop axis', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const draft = custom ? newSkeleton(core, species, 'Extended', false) : fresh(species);
      if (custom)
        draft.design.bones.push({
          name: 'Fin',
          parent: 2,
          source: -1,
          offset: [0.1, 0, 0.02],
          radius: 0.02,
          mass: 0.1,
          scale: 1,
        });
      core.load({ ...draft, acting: true });
      const rig = core.stance(),
        n = rig.joints.length,
        stride = 3 * (n + 1);
      const frame = (t) => {
        const { joints, prop } = core.sample(t);
        return [...joints.flatMap((j) => j.p.toArray()), ...prop.axis.toArray()];
      };
      const from = clip(rig, [0, 0.13, 0.19], [0, 0.13, 0.17].map(frame));
      const to = clip(rig, [0, 0.05, 0.19], [0.57, 0.63, 0.87].map(frame));
      const { positions, count } = checkBridge(from, to, 0.35);
      for (let i = 0; i < count; i++) {
        const current = row(positions, stride, i);
        assert.ok(Math.abs(point(current, n).length() - 1) < 1e-6);
        for (const [j, { parent, p }] of rig.joints.entries()) {
          if (parent < 0) continue;
          const length = point(current, j).distanceTo(point(current, parent));
          assert.ok(Math.abs(length - p.distanceTo(rig.joints[parent].p)) < 1e-6, rig.joints[j].name);
        }
      }
    }
});

test('Invalid timing, missing directions and incompatible hierarchies fail before blending', () => {
  const p = [0, 0, 0, 1, 0, 0],
    s = clip(chain, [0, 1], [p, p]);
  for (const seconds of [0, -1, Infinity, NaN])
    assert.throws(() => blendTransition(s, s, seconds), /duration/);
  assert.throws(() => blendTransition(s, clip(chain, [0, 0], [p, p]), 1), /timing/);
  assert.throws(() => blendTransition(s, clip(chain, [0, 1], [[0, 0, 0, 0, 0, 0], p]), 1));
  assert.throws(() => blendTransition(s, clip(chain, [0, 1], [[0, 0, 0, NaN, 0, 0], p]), 1));
  assert.throws(() => blendTransition(s, clip(chain, [0, 1], [[0, 0, 0, 2, 0, 0], p]), 1), /length/);
  assert.throws(
    () => blendTransition(s, { ...s, rig: { joints: [{ parent: -1 }, { parent: 1 }] } }, 1),
    /skeleton/,
  );
});
