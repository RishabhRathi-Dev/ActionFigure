import { settleFlightAngle } from '../apps/studio/video-air-spin.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { fitInvertedFlight } from '../apps/studio/video-inverted-flight.js';
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { massCenter } from '../apps/studio/video-flight-fit.js';
const core = new Core(fs.readFileSync('build/studio.wasm'));
function pose(species, custom = false, armed = false, facing = 1) {
  const actor = fresh(species);
  if (custom) {
    const d = core.rigTemplate(species);
    actor.design = {
      ...d,
      name: 'Adjusted',
      size: 1.08,
      bones: d.bones.map((b, j) => ({
        ...b,
        name: 'Edited ' + j,
        scale: /head|snout/i.test(b.name) ? 1.08 : 1,
      })),
    };
  }
  core.load({ ...actor, acting: armed });
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const frames = Array.from({ length: 66 }, () => ({ image: [] }));
  const positions = new Float32Array(frames.length * stride);
  for (let i = 0; i < frames.length; i++) {
    let k = i * stride;
    const store = (j, p, axis = false) =>
      positions.set([facing * p.x + (axis ? 0 : 0.002 * i), p.y, facing * p.z], k + 3 * j);
    for (const [j, b] of rig.joints.entries()) store(j, b.p);
    if (rig.prop) store(rig.joints.length, rig.prop.axis, true);
  }
  const first = 23,
    last = first + 18;
  const turn = {
    first,
    last,
    angle: Array.from(
      { length: last - first + 1 },
      (_, k) =>
        facing * ((2 * Math.PI * k) / (last - first) + 0.12 * Math.sin((6 * Math.PI * k) / (last - first))),
    ),
  };
  const input = {
    rig,
    masses,
    stride,
    positions,
    frames,
    start: 2,
    end: 64,
    rate: 30,
    friction: 0.8,
    grip: 'track',
  };
  const arc = fitInvertedFlight(input, turn);
  assert.ok(arc);
  return { input, arc };
}

// Recompute signed angular momentum independently from the loaded points.
// H_z * dt is the mass-weighted cross product between consecutive poses.
function torque(input, { first, last }) {
  const { positions: p, rig, stride, masses } = input;
  let prev,
    h,
    energy = 0,
    peak = 0;
  for (let i = first; i <= last; ++i) {
    const c = massCenter(input, i);
    const points = Array.from(masses, (_, j) => {
      const prop = j === rig.joints.length;
      const k = i * stride + 3 * (prop ? rig.prop.joint : j);
      return [0, 1].map(
        (d) => p[k + d] - c[d] + (prop ? p[i * stride + stride - 3 + d] * rig.prop.length * 0.5 : 0),
      );
    });
    if (prev) {
      const v = points.reduce((s, [x, y], j) => s + masses[j] * (prev[j][0] * y - prev[j][1] * x), 0);
      if (h !== undefined) {
        energy += (v - h) ** 2;
        peak = Math.max(peak, Math.abs(v - h));
      }
      h = v;
    }
    prev = points;
  }
  return { energy, peak };
}

for (const [species, [name]] of rigs.entries())
  test(name + ' inversion reduces spin variation and preserves loaded flight', () => {
    for (const custom of [false, true])
      for (const armed of [false, true]) {
        const { input, arc } = pose(species, custom, armed, custom ? -1 : 1);
        const { positions: q, stride: s, rig } = input;
        const { first, last } = arc;
        const p = q.slice();
        const before = torque(input, arc);
        assert.ok(settleFlightAngle(input, arc));
        const after = torque(input, arc);
        assert.ok(after.energy < before.energy);
        assert.ok(after.peak <= before.peak + 1e-6);
        assert.deepEqual(q.subarray(0, (first + 1) * s), p.subarray(0, (first + 1) * s));
        assert.deepEqual(q.subarray(last * s), p.subarray(last * s));
        const budget = 0.02 * Math.max(...rig.joints.map((b) => b.p.y));
        for (let i = first + 1; i < last; i++) {
          const c = massCenter(input, i),
            orig = massCenter({ ...input, positions: p }, i);
          const a = massCenter(input, i - 1),
            b = massCenter(input, i + 1);
          for (let d = 0; d < 3; d++) {
            assert.ok(Math.abs(c[d] - orig[d]) < 5e-7);
            assert.ok(Math.abs(a[d] + b[d] - 2 * c[d] + (d === 1 ? 9.81 / input.rate ** 2 : 0)) < 1e-6);
          }
          for (const [j, bone] of rig.joints.entries()) {
            const k = i * s + 3 * j;
            assert.equal(p[k + 2], q[k + 2]);
            assert.ok(q[k + 1] > 0.005);
            assert.ok(Math.hypot(q[k] - p[k], q[k + 1] - p[k + 1]) <= budget + 1e-6);
            if (bone.parent < 0) continue;
            const h = i * s + 3 * bone.parent;
            const len = (v) => Math.hypot(v[k] - v[h], v[k + 1] - v[h + 1], v[k + 2] - v[h + 2]);
            assert.ok(Math.abs(len(p) - len(q)) < 1e-6);
          }
          if (armed) {
            const end = (i + 1) * s;
            assert.deepEqual(q.subarray(end - 3, end), p.subarray(end - 3, end));
            assert.ok(q[i * s + 3 * rig.prop.joint + 1] + q[end - 2] * rig.prop.length > 0.005);
          }
        }
      }
  });
test('free shaft rotates rigidly, while a measured shaft retains its orientation', () => {
  for (const grip of ['rig', 'marker']) {
    const { input, arc } = pose(0, false, true);
    const { positions: q, stride: s } = input;
    const p = q.slice();
    input.grip = grip;
    assert.ok(settleFlightAngle(input, arc));
    let spin = 0;
    for (let i = arc.first + 1; i < arc.last; i++) {
      const k = (i + 1) * s - 3;
      assert.ok(Math.abs(Math.hypot(q[k], q[k + 1], q[k + 2]) - 1) < 1e-6);
      spin += Math.abs(q[k] - p[k]) + Math.abs(q[k + 1] - p[k + 1]);
    }
    assert.equal(spin > 1e-6, grip === 'rig');
  }
});
test('unsupported or edited inversion remains byte-identical', () => {
  for (const why of [
    'cut',
    'edited',
    'weapon',
    'missing',
    'ground',
    'invalid',
    'rate',
    'gravity',
    'impulse',
    'boundary',
    'floating',
    'non-finite',
  ]) {
    const { input, arc } = pose(0);
    const { positions: q, frames, stride } = input;
    const i = arc.first + 4;
    if (why === 'cut') frames[i].cut = true;
    if (why === 'edited') frames[i].poseEdited = true;
    if (why === 'weapon') frames[i].weaponAngle = 0.5;
    if (why === 'missing') frames[i].image = undefined;
    if (why === 'ground') q[i * stride + 1] = 0;
    if (why === 'invalid') input.masses[0] = NaN;
    if (why === 'rate') input.rate = 0;
    if (why === 'gravity') q[i * stride + 1] += 0.1;
    if (why === 'impulse') q[(arc.first - 1) * stride + 1] -= 2;
    if (why === 'boundary') input.start = arc.first;
    if (why === 'floating') for (let j = 1; j < q.length; j += 3) q[j] += 0.1;
    if (why === 'non-finite') q[i * stride + 2] = NaN;
    const p = q.slice();
    assert.equal(settleFlightAngle(input, arc), false, why);
    assert.deepEqual(p, q);
  }
});
