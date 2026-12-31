import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitAirTuck } from '../apps/studio/video-air-tuck.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { measureMomentum } from '../apps/studio/video-momentum.js';

const arc = { first: 2, last: 18 };

// Two folded chains with the filmed ankle direction known exactly.
// A one-frame opening of both legs disturbs otherwise steady momentum.
function folded(loaded, sign) {
  const joints = [-1, 0, 1, 0, 3, 4, 5, 6, 2, 0, 9, 10, 11, 12, 2].map((parent, j) => ({
    parent,
    foot: j === 6 || j === 12,
  }));
  const rig = { joints, prop: loaded ? { joint: 2, length: 0.4 } : undefined };
  const n = 21,
    stride = 3 * (joints.length + Number(loaded));
  const frames = Array.from({ length: n }, () => ({ image: [] }));
  const positions = new Float32Array(n * stride);
  const masses = new Float32Array(stride / 3).fill(1);
  const input = { rig, positions, masses, stride, frames, rate: 30, aspect: 1, friction: 0.8 };
  let centre;
  for (let i = 0; i < n; i++) {
    const row = i * stride;
    const put = (j, x, y, z = 0) => positions.set([sign * x, y, z], row + 3 * j);
    put(0, 0, 1);
    put(1, 0, 1.2);
    put(2, 0, 1.4);
    for (const side of [0, 1]) {
      const k = 3 + 6 * side,
        z = side ? 0.1 : -0.1;
      const a = i === 10 ? 0.18 : 0;
      const x = 0.4 - 0.2 * Math.cos(a) + 0.32 * Math.sin(a),
        y = 1 - 0.32 * Math.cos(a) - 0.2 * Math.sin(a);
      put(k, 0, 1, z);
      put(k + 1, 0.4, 1, z);
      put(k + 2, x, y, z);
      put(k + 3, x, y - 0.05, z);
      put(k + 4, x + 0.1, y - 0.05, z);
      put(k + 5, 0, 1.4, z);
      for (const [id, u, v] of [
        [11, 0, 1.4],
        [23, 0, 1],
        [25, 0.4, 1],
        [27, 0.2, 0.68],
      ])
        frames[i].image[id + side] = { x: 0.5 + (sign * u) / 2, y: 1 - v / 2, visibility: 1 };
    }
    if (loaded) put(joints.length, 1, 0);
    const c = massCenter(input, i);
    centre ??= c;
    const h = Math.max(0, (4.905 * (i - arc.first) * (arc.last - i)) / 900);
    for (let j = row; j < row + 3 * joints.length; j += 3) {
      positions[j] += centre[0] - c[0];
      positions[j + 1] += h + centre[1] - c[1];
    }
  }
  return input;
}

test('a measured fold reduces loaded momentum error, retaining the path, lengths and grip', () => {
  for (const sign of [1, -1])
    for (const loaded of [false, true]) {
      const s = folded(loaded, sign),
        p = s.positions.slice(),
        { stride, rig } = s;
      const before = measureMomentum(s, arc.first, arc.last);
      assert.ok(fitAirTuck(s, arc));
      const after = measureMomentum(s, arc.first, arc.last);
      assert.ok(after.variance < before.variance);
      for (let i = 0; i < s.frames.length; i++) {
        const row = i * stride;
        if (i !== 10)
          assert.deepEqual(s.positions.subarray(row, row + stride), p.subarray(row, row + stride));
        if (loaded)
          assert.deepEqual(
            s.positions.subarray(row + stride - 3, row + stride),
            p.subarray(row + stride - 3, row + stride),
          );
        const a = massCenter(s, i),
          b = massCenter({ ...s, positions: p }, i);
        assert.ok(a.every((x, k) => Math.abs(x - b[k]) < 1e-6));
        for (const [j, { parent }] of rig.joints.entries()) {
          if (parent < 0) continue;
          const length = (q) =>
            Math.hypot(...[0, 1, 2].map((k) => q[row + 3 * j + k] - q[row + 3 * parent + k]));
          assert.ok(Math.abs(length(p) - length(s.positions)) < 1e-6);
        }
      }
    }
});
test('bad evidence and attachments leave even the interior of a tuck untouched', () => {
  for (const edit of [
    (s) => (s.frames[10].poseEdited = true),
    (s) => (s.frames[12].cut = true),
    (s) => (s.frames[10].weaponAngle = 30),
    (s) => (s.rig.prop.joint = 6),
    (s) => (s.rig.joints[14].parent = 5),
    (s) => (s.frames[10].image = []),
    (s) => (s.masses[4] = NaN),
    (s) => (s.frames[10].image[27].visibility = s.frames[10].image[28].visibility = 0.2),
  ]) {
    const s = folded(true, 1);
    edit(s);
    const before = s.positions.slice();
    assert.equal(fitAirTuck(s, arc), false);
    assert.deepEqual(s.positions, before);
  }
});
