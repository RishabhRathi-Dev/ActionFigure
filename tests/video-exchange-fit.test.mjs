import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { fitExchange } from '../apps/studio/video-exchange-fit.js';
import { movePaw } from '../apps/studio/video-transfer.js';

const core = new Core(fs.readFileSync('build/studio.wasm'));

// Pose opposite legs over a flat floor. Quadrupeds exchange diagonal
// supports. The interior frames initially have at least one planted foot.
function capture(species = 0, custom = false, acting = false) {
  const take = { ...fresh(species), acting };
  if (custom) {
    const rig = core.rigTemplate(species);
    take.design = {
      ...rig,
      name: 'Edited',
      size: 1.08,
      bones: rig.bones.map((b, j) => ({
        ...b,
        name: 'Edited ' + j,
        scale: /head|snout/i.test(b.name) ? 1.08 : 1,
      })),
    };
  }
  core.load(take);
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = masses.length * 3;
  const first = 8,
    last = 16,
    rate = 30,
    frames = Array.from({ length: 24 }, () => ({ image: [] }));
  const positions = new Float32Array(frames.length * stride);
  const height = Math.max(...rig.joints.map((b) => b.p.y));
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  for (let i = 0; i < frames.length; i++) {
    const row = i * stride;
    for (const [j, b] of rig.joints.entries()) b.p.toArray(positions, row + 3 * j);
    if (rig.prop)
      rig.prop.axis
        .clone()
        .applyAxisAngle(new Vector3(0, 0, 1), 0.025 * i)
        .toArray(positions, row + stride - 3);
    const t = Math.max(-1, Math.min(1, (2 * (i - first)) / (last - first) - 1));
    for (const [slot, pad] of pads.entries()) {
      const side = slot === 0 || slot === 3 ? 1 : -1;
      if (side * t <= 0) continue;
      const shift = new Vector3(0, 0.04 * height * Math.abs(t), 0);
      assert.ok(movePaw(positions, row + 3 * pad, link(pad - 2), link(pad - 1), shift, 0.85));
    }
  }
  return {
    input: {
      rig,
      positions,
      frames,
      masses,
      stride,
      start: 2,
      end: 22,
      rate,
      friction: 0.8,
      mode: 'body',
      grip: 'track',
    },
    arc: { first, last },
  };
}
// Independently reconstruct the loaded centre using the grip midpoint
// for an attached prop. The final triple is an axis, not a position.
function centre({ positions: p, masses, rig, stride }, i) {
  const point = [0, 0, 0];
  let mass = 0;
  for (const [j, m] of masses.entries()) {
    const held = j === rig.joints.length;
    const row = i * stride + 3 * (held ? rig.prop.joint : j);
    for (let k = 0; k < 3; k++)
      point[k] += m * (p[row + k] + (held ? 0.5 * rig.prop.length * p[(i + 1) * stride - 3 + k] : 0));
    mass += m;
  }
  return point.map((x) => x / mass);
}

for (const [species, [name]] of rigs.entries())
  test(name + ' exchanges supports under gravity without changing filmed pose or timing', () => {
    for (const custom of [false, true])
      for (const armed of [false, true]) {
        const { input, arc } = capture(species, custom, armed);
        const { positions: q, stride: s, rate, rig } = input,
          { first, last } = arc;
        const p = q.slice();
        assert.ok(fitExchange(input, arc));
        assert.deepEqual(q.subarray(0, (first + 1) * s), p.subarray(0, (first + 1) * s));
        assert.deepEqual(q.subarray(last * s), p.subarray(last * s));
        for (let i = first; i <= last; i++) {
          const a = centre(input, i - 1),
            b = centre(input, i),
            c = centre(input, i + 1);
          const [x, y, z] = b.map((v, k) => (a[k] + c[k] - 2 * v) * rate + (k === 1 ? 9.81 / rate : 0));
          if (i === first || i === last) {
            assert.ok(y > 0 && y <= 5);
            assert.ok(Math.hypot(x, z) <= input.friction * y + 1e-5);
            continue;
          }
          assert.ok(Math.hypot(x, y, z) * rate < 0.001);
          const row = i * s;
          for (let j = 0; j < rig.joints.length; j++) {
            const k = row + 3 * j;
            assert.ok(q[k + 1] > 0.005);
            for (let d = 0; d < 3; d++)
              assert.ok(Math.abs(q[k + d] - q[row + d] - (p[k + d] - p[row + d])) < 1e-6);
          }
          if (armed) {
            const axis = row + s - 3;
            assert.deepEqual(q.subarray(axis, axis + 3), p.subarray(axis, axis + 3));
            assert.ok(q[row + 3 * rig.prop.joint + 1] + q[axis + 1] * rig.prop.length > 0.005);
          }
        }
        const fitted = q.slice();
        assert.equal(fitExchange(input, arc), false);
        assert.deepEqual(q, fitted);
      }
  });

test('an ambiguous exchange or infeasible trajectory is rejected without partial writes', () => {
  for (const reason of [
    'same support',
    'already airborne',
    'cut',
    'edited',
    'weapon',
    'missing',
    'shot start',
    'shot end',
    'fractional',
    'short',
    'long',
    'loop',
    'marker',
    'mass',
    'non-finite',
    'floor',
    'prop floor',
    'friction',
    'downward',
    'speed',
    'camera jump',
  ]) {
    const { input, arc } = capture(0, false, true);
    const { positions: p, frames, stride: s, rig } = input,
      { first, last } = arc;
    const mid = (first + last) / 2,
      row = mid * s;
    function shift(i, k, v) {
      for (let j = 0; j < rig.joints.length; j++) p[i * s + 3 * j + k] += v;
    }
    if (reason === 'same support') p.set(p.slice(first * s, (first + 1) * s), last * s);
    if (reason === 'already airborne') shift(mid, 1, 0.03);
    if (reason === 'cut') frames[mid].cut = true;
    if (reason === 'edited') frames[mid].poseEdited = true;
    if (reason === 'weapon') frames[mid].weaponAngle = 0;
    if (reason === 'missing') frames[mid].image = null;
    if (reason === 'shot start') input.start = first;
    if (reason === 'shot end') input.end = last + 1;
    if (reason === 'fractional') arc.first += 0.1;
    if (reason === 'short') arc.last = first + 3;
    if (reason === 'long') input.rate = 15;
    if (reason === 'loop') input.loop = true;
    if (reason === 'marker') input.mode = 'front';
    if (reason === 'mass') input.masses[1] = 0;
    if (reason === 'non-finite') p[row + 2] = NaN;
    if (reason === 'floor') p[row + 3 * rig.prop.joint + 1] = -0.25;
    if (reason === 'prop floor') {
      rig.prop.length = 2;
      input.masses[rig.joints.length] = 0.01;
      p.set([0, -1, 0], row + s - 3);
    }
    if (reason === 'friction') shift(first - 1, 0, 0.1);
    // Perturb only the torso, so the outside pose still has a planted pad.
    for (const j of [0, 1, 2]) {
      if (reason === 'downward') p[(last + 1) * s + 3 * j + 1] -= 0.15;
      if (reason === 'speed') p[(first - 1) * s + 3 * j + 1] += 0.3;
    }
    if (reason === 'camera jump') shift(mid, 2, 0.3);
    const before = p.slice();
    assert.equal(fitExchange(input, arc), false, reason);
    assert.deepEqual(p, before, reason);
  }
});
