import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { fitQuadSupport } from '../apps/studio/video-stance-fit.js';
import { movePaw } from '../apps/studio/video-transfer.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(fs.readFileSync('build/studio.wasm'));
const peakFrame = 13;

// A turn leaves one paw grounded throughout a sharp sideways displacement.
// Construct the outlier by posing a real leg, preserving all bone lengths.
function capture(species = 5, custom = false, acting = false) {
  const take = { ...fresh(species), acting };
  if (custom) {
    const rig = core.rigTemplate(species);
    take.design = {
      ...rig,
      name: 'Edited',
      size: 1.12,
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
  const frames = Array.from({ length: 32 }, () => ({ image: [] }));
  const positions = new Float32Array(frames.length * stride);
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const pad = pads.at(-1);
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const upper = link(pad - 2),
    lower = link(pad - 1),
    span = upper + lower;
  for (let i = 0; i < frames.length; i++) {
    const row = i * stride;
    for (const [j, b] of rig.joints.entries()) b.p.toArray(positions, row + 3 * j);
    if (rig.prop) rig.prop.axis.toArray(positions, row + stride - 3);
    if (i >= peakFrame) {
      const delta = new Vector3(0.045 * span, 0, -0.085 * span);
      assert.ok(movePaw(positions, row + 3 * pad, upper, lower, delta, 0.35));
    }
  }
  return {
    rig,
    pads,
    pad,
    positions,
    frames,
    masses,
    stride,
    start: 1,
    end: 31,
    rate: 30,
    friction: 0.8,
    mode: 'body',
    forelegs: 'steps',
  };
}

function masks({ start, end }) {
  const plantEdges = new Uint8Array((end - start) * 4);
  plantEdges[(peakFrame - start) * 4 + 3] = 1;
  return { plantEdges };
}

const length = (p, k, h) => Math.hypot(p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]);
function deficit(input, i) {
  const a = massCenter(input, i - 1),
    b = massCenter(input, i),
    c = massCenter(input, i + 1);
  const [x, y, z] = b.map((u, j) => (a[j] + c[j] - 2 * u) * input.rate ** 2 + (j === 1 ? 9.81 : 0));
  return Math.max(0, -y, Math.hypot(x, z) - input.friction * y);
}

for (const [species, [name]] of rigs.entries())
  test(name + ' support caps preserve swing, contacts and loaded balance', () => {
    for (const custom of [false, true])
      for (const armed of [false, true]) {
        const input = capture(species, custom, armed),
          { rig, start, end, pad, stride: s, positions: q } = input;
        const p = q.slice(),
          before = { ...input, positions: p };
        const changed = fitQuadSupport(input, masks(input));
        if (species < 2) {
          assert.equal(changed, 0);
          assert.deepEqual(q, p);
          continue;
        }
        assert.ok(changed > 0);
        const k = peakFrame * s + 3 * pad;
        assert.ok(length(q, k, k - s) < 0.7 * length(p, k, k - s));
        assert.deepEqual(q.subarray(0, start * s), p.subarray(0, start * s));
        assert.deepEqual(q.subarray(end * s), p.subarray(end * s));
        for (let i = start; i < end; i++) {
          const row = i * s;
          if (armed) assert.deepEqual(q.subarray(row + s - 3, row + s), p.subarray(row + s - 3, row + s));
          for (const [j, b] of rig.joints.entries()) {
            const h = row + 3 * j;
            if (j < pad - 2 || j > pad + 1) assert.deepEqual(q.subarray(h, h + 3), p.subarray(h, h + 3));
            if (b.parent >= 0) {
              const other = row + 3 * b.parent;
              assert.ok(Math.abs(length(q, h, other) - length(p, h, other)) < 1e-6);
            }
            if (j === pad || j === pad + 1) {
              assert.equal(p[h + 1], q[h + 1]);
              if (i > start) assert.ok(length(q, h, h - s) <= length(p, h, h - s) + 1e-6);
            }
          }
          if (i > start && i < end - 1) assert.ok(deficit(input, i) <= deficit(before, i) + 1e-5);
        }
      }
  });

test('a verified stationary balance can bound slip even without a moving-camera mask', () => {
  const input = capture();
  assert.ok(fitQuadSupport(input) > 0);
});

test('an opposing body impulse can be preserved by compensating through all four knees', () => {
  for (const acting of [false, true]) {
    const input = capture(5, true, acting);
    const { rig, pads, pad, positions: q, stride: s, start, end } = input;
    // The torso moves in the opposite direction to the sliding forepaw.
    // Moving only that leg would increase the already excessive impulse.
    for (let i = peakFrame; i < end; i++)
      for (let j = 0; j < rig.joints.length; j++) {
        q[i * s + 3 * j] -= 0.018;
        q[i * s + 3 * j + 2] += 0.036;
      }
    const p = q.slice(),
      before = { ...input, positions: p };
    assert.ok(deficit(input, peakFrame) > 10);
    assert.ok(fitQuadSupport(input, masks(input)) > 0);
    const k = peakFrame * s + 3 * pad;
    assert.ok(length(q, k, k - s) < 0.5 * length(p, k, k - s));
    assert.ok(Math.abs(q[peakFrame * s] - p[peakFrame * s]) > 0.0001);
    for (let i = start; i < end; i++) {
      const row = i * s,
        a = massCenter(before, i),
        b = massCenter(input, i);
      assert.ok(Math.hypot(...a.map((v, h) => v - b[h])) < 1e-7);
      if (acting) assert.deepEqual(q.subarray(row + s - 3, row + s), p.subarray(row + s - 3, row + s));
      for (const [j, joint] of rig.joints.entries()) {
        const h = row + j * 3;
        if (joint.parent >= 0) {
          const parent = row + joint.parent * 3;
          assert.ok(Math.abs(length(q, h, parent) - length(p, h, parent)) < 1e-6);
        }
        if (pads.some((foot) => foot !== pad && j >= foot - 1 && j <= foot + 1))
          assert.deepEqual(q.subarray(h, h + 3), p.subarray(h, h + 3));
      }
    }
  }
});

test('missing evidence, flight, authored keys and independent arms are not re-planted', () => {
  for (const why of [
    'no plant',
    'wrong leg',
    'invalid mask',
    'cut',
    'edit',
    'weapon',
    'airborne',
    'loop',
    'mode',
    'forelegs',
    'friction',
    'nonfinite',
    'branch',
    'broken chain',
    'toe pivot',
  ]) {
    const input = capture(),
      { frames, positions: p, pads, stride: s, rig, pad } = input;
    const support = masks(input);
    const row = peakFrame * s;
    if (why === 'no plant') support.plantEdges.fill(0);
    if (why === 'wrong leg') support.plantEdges.reverse();
    if (why === 'invalid mask') support.plantEdges = support.plantEdges.slice(1);
    if (why === 'cut') frames[peakFrame].cut = true;
    if (why === 'edit') frames[peakFrame].poseEdited = true;
    if (why === 'weapon') frames[peakFrame].weaponAngle = 0;
    if (why === 'airborne') for (const j of pads) for (const k of [j, j + 1]) p[row + k * 3 + 1] += 0.05;
    if (why === 'loop') input.loop = true;
    if (why === 'mode') input.mode = 'point';
    if (why === 'forelegs') input.forelegs = 'arms';
    if (why === 'friction') input.friction = 0;
    if (why === 'nonfinite') p[row] = NaN;
    if (why === 'branch') rig.joints[1].parent = pad;
    if (why === 'broken chain') rig.joints[pad - 2].parent = 0;
    if (why === 'toe pivot')
      for (let i = 0; i < input.frames.length; i++) {
        const h = i * s + 3 * (pad + 1);
        p[h] = p[3 * (pad + 1)];
        p[h + 1] = 0;
        p[h + 2] = p[3 * (pad + 1) + 2];
      }
    const before = p.slice();
    assert.equal(fitQuadSupport(input, support), 0, why);
    assert.deepEqual(p, before, why);
  }
});
