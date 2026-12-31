import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { fitImpacts } from '../apps/studio/video-impact-fit.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const arc = { first: 8, last: 22, height: 0.14 };
const rate = 30;
function jump(armed = false, legs = 2) {
  const { first, last, height } = arc;
  const n = 32,
    stride = 3 * (1 + 5 * legs + Number(armed));
  const positions = new Float32Array(n * stride),
    rig = { joints: [] };
  const masses = new Float64Array(stride / 3).fill(1);
  masses[0] = 45;
  if (armed) rig.prop = { joint: 0, length: 0.35 };
  const frames = Array.from({ length: n }, (_, i) => {
    const t = Math.max(0, Math.min(1, (i - first) / (last - first)));
    const lift = height * t + (4.905 * (last - first) ** 2 * t * (1 - t)) / rate ** 2;
    // A brief straightening next to each support breaks the impulse cone.
    const y = 0.86 + (i === first - 1 || i === last + 1 ? 0.022 : 0);
    let j = 0;
    const put = (x, h, z, parent, foot = false) => {
      const p = new Vector3(x, h, z);
      if (i === 0) rig.joints.push({ parent, p, foot });
      new Vector3(x + 0.2 * t, h + lift, z).toArray(positions, i * stride + 3 * j++);
    };
    put(0, y, 0, -1);
    for (let l = 0; l < legs; l++) {
      const x = l % 2 ? 0.12 : -0.12,
        z = l < 2 ? 0 : -0.4;
      put(x, y, z, 0);
      put(x, (y + 0.08) / 2, z + Math.sqrt(0.25 - ((y - 0.08) / 2) ** 2), j - 1);
      put(x, 0.08, z, j - 1);
      put(x, 0, z, j - 1, true);
      put(x, 0, z + 0.16, j - 1);
    }
    if (armed) positions[(i + 1) * stride - 3] = 1;
    const image = [];
    for (const k of [23, 24]) image[k] = { x: 0.5, y: 0.5 - lift / 2, visibility: 1 };
    return { image };
  });
  return { stride, positions, frames, rig, masses, rate, friction: 0.8 };
}

test('settling both impacts keeps the measured trajectory ballistic and preserves planted chains', () => {
  for (const legs of [2, 4])
    for (const armed of [false, true]) {
      const s = jump(armed, legs),
        { positions: p, stride, rig } = s;
      const src = p.slice();
      assert.ok(fitImpacts(s, arc, 2));
      for (let i = 0; i < s.frames.length; i++) {
        const row = i * stride;
        if (armed)
          assert.deepEqual(
            p.slice(row + stride - 3, row + stride),
            src.slice(row + stride - 3, row + stride),
          );
        const at = (j) => new Vector3().fromArray(p, row + 3 * j);
        for (const [j, b] of rig.joints.entries()) {
          if (j)
            assert.ok(
              Math.abs(at(j).distanceTo(at(b.parent)) - b.p.distanceTo(rig.joints[b.parent].p)) < 1e-6,
            );
          if (b.foot && (i <= arc.first || i >= arc.last))
            assert.ok(at(j).distanceTo(new Vector3().fromArray(src, row + 3 * j)) < 1e-6);
        }
        if (!i || i + 1 === s.frames.length) continue;
        const a = massCenter(s, i - 1),
          b = massCenter(s, i),
          c = massCenter(s, i + 1);
        const d = (k) => a[k] + c[k] - 2 * b[k];
        const normal = d(1) + 9.81 / rate ** 2;
        if (i > arc.first && i < arc.last) assert.ok(Math.hypot(d(0), normal, d(2)) < 1e-6);
        else assert.ok(normal >= 0 && Math.hypot(d(0), d(2)) <= s.friction * normal + 1e-6);
      }
    }
});

test('absent evidence, an edited frame or an attached load leaves the whole trajectory alone', () => {
  for (const change of [
    (s) => delete s.frames[0].image[23],
    (s) => (s.frames[16].image[24].visibility = 0.1),
    (s) => (s.frames[12].poseEdited = true),
    (s) => (s.frames[20].weaponAngle = 30),
    (s) => (s.rig.prop.joint = 4),
    (s) => (s.masses[0] = NaN),
    (s) => (s.friction = 0),
    (s) => s.frames.length--,
  ]) {
    const s = jump(true);
    change(s);
    const src = s.positions.slice();
    assert.equal(fitImpacts(s, arc, 2), false);
    assert.deepEqual(s.positions, src);
  }
});

test('a delayed landing can catch up to the pelvis only along a sliding support', () => {
  for (const sign of [1, -1])
    for (const still of [true, false]) {
      const s = jump(),
        { positions: p, stride, frames } = s;
      s.aspect = 1;
      for (let i = 0; i < frames.length; i++) {
        const drift = still ? 0 : Math.max(0, i - arc.last) * 0.014;
        for (let j = i * stride; j < (i + 1) * stride; j += 3) p[j] = sign * (p[j] + drift);
        for (const id of [23, 24]) {
          frames[i].image[id].x = 0.5 + (p[i * stride] + (i > arc.first ? sign * 0.018 : 0)) / 2;
        }
      }
      const before = p.slice();
      assert.ok(fitImpacts(s, { ...arc, direction: sign }, 2));
      const shift = sign * (p[arc.last * stride] - before[arc.last * stride]);
      if (still) assert.ok(Math.abs(shift) < 1e-6);
      else assert.ok(shift > 0.005);
      for (let i = arc.last; i < arc.last + 3; i++)
        for (const j of [4, 5, 9, 10]) {
          const k = i * stride + 3 * j;
          const d = (q) => Math.hypot(q[k] - q[k + stride], q[k + 2] - q[k + stride + 2]);
          assert.ok(d(p) <= d(before) + 1e-6);
        }
      assert.deepEqual(p.subarray((arc.last + 3) * stride), before.subarray((arc.last + 3) * stride));
    }
});
