import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Core, fresh } from '../apps/studio/core.js';
import { fitQuadSupport } from '../apps/studio/video-stance-fit.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(fs.readFileSync('build/studio.wasm'));
const turn = 20;

function capture(species, custom, acting, mirror = false, quiet = false) {
  const take = { ...fresh(species), acting };
  if (custom) {
    const rig = core.rigTemplate(species);
    take.design = {
      ...rig,
      size: 1.12,
      name: 'Edited',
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
  const frames = Array.from({ length: 40 }, () => ({ image: [] }));
  const p = new Float32Array(frames.length * stride);
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : [])),
    pad = pads.at(-1),
    length = rig.joints[pad + 1].p.distanceTo(rig.joints[pad].p);
  for (let i = 0; i < frames.length; i++) {
    const row = i * stride;
    for (const [j, b] of rig.joints.entries()) b.p.toArray(p, row + j * 3);
    if (rig.prop) rig.prop.axis.toArray(p, row + stride - 3);
    const k = row + 3 * (pad + 1);
    // The toe sweeps laterally while the pad stays still. A sudden
    // change of direction lies inside eight frames of support.
    const yaw =
      (i < turn ? -0.375 : 0.375) + (quiet ? 0 : Math.max(-0.35, Math.min(0.35, 0.06 * (i - turn))));
    const h = i >= turn - 5 && i <= turn + 2 ? 0 : 0.05 * length,
      radius = Math.sqrt(length * length - h * h);
    p[k] = p[k - 3] + radius * Math.cos(yaw);
    p[k + 1] = p[k - 2] + h;
    p[k + 2] = p[k - 1] - radius * Math.sin(yaw);
    if (mirror) for (let h = row + 2; h < row + stride; h += 3) p[h] = -p[h];
  }
  const input = {
    rig,
    masses,
    positions: p,
    frames,
    start: 1,
    end: frames.length - 1,
    stride,
    mode: 'body',
    forelegs: 'steps',
    rate: 30,
    friction: 0.8,
  };
  const plantEdges = new Uint8Array((input.end - input.start) * 4);
  plantEdges[4 * (turn - input.start) + 3] = 1;
  return { input, pad, support: { plantEdges } };
}

const distance = (p, k, h) => Math.hypot(p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]);

test('a lateral foretoe pivot conserves loaded balance, lengths and untouched branches', () => {
  for (const species of [2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const { input, support, pad } = capture(species, custom, acting);
        const { positions: q, stride: s, frames, rig, start, end } = input;
        const p = q.slice(),
          prior = { ...input, positions: p };
        assert.equal(fitQuadSupport(input, support), 8);
        const at = turn * s + 3 * (pad + 1);
        assert.ok(distance(p, at, at - s) - distance(q, at, at - s) > 0.0005);
        for (let i = 0; i < frames.length; i++) {
          const row = i * s;
          const a = massCenter(input, i),
            b = massCenter(prior, i);
          assert.ok(Math.hypot(...a.map((x, j) => x - b[j])) < 1e-7);
          if (acting) assert.deepEqual(q.subarray(row + s - 3, row + s), p.subarray(row + s - 3, row + s));
          for (const [j, bone] of rig.joints.entries()) {
            const k = row + 3 * j;
            if (i < start || i >= end || ![pad - 2, pad - 1, pad + 1].includes(j)) {
              assert.deepEqual(q.subarray(k, k + 3), p.subarray(k, k + 3));
              continue;
            }
            const parent = row + 3 * bone.parent;
            assert.ok(Math.abs(distance(p, k, parent) - distance(q, k, parent)) <= 1e-6);
            if (j === pad + 1) {
              assert.equal(q[k + 1], p[k + 1]);
              if (Math.max(q[k + 1], q[k - s + 1]) <= 0.005)
                assert.ok(distance(q, k, k - s) <= distance(p, k, k - s) + 1e-6);
            }
            if (i > 0 && i + 1 < frames.length) {
              const d = (t) => Math.hypot(...[k, k + 1, k + 2].map((h) => t[h - s] + t[h + s] - 2 * t[h]));
              assert.ok(d(q) <= d(p) + 6 / input.rate ** 2 + 1e-7);
            }
          }
        }
      }
});

test('reflecting the take also reflects the chosen elbow solution', () => {
  const a = capture(3, true, true),
    b = capture(3, true, true, true);
  assert.ok(fitQuadSupport(a.input, a.support) > 0);
  assert.ok(fitQuadSupport(b.input, b.support) > 0);
  const p = a.input.positions,
    q = b.input.positions;
  for (let k = 0; k < p.length; k++) assert.ok(Math.abs(p[k] - (k % 3 === 2 ? -q[k] : q[k])) < 1e-6);
});

test('a toe cannot pull a nearby quiet contact, pinned key, flight or attached branch', () => {
  for (const reason of [
    'quiet',
    'gap',
    'mark',
    'cut',
    'pin',
    'arms',
    'branch',
    'attachment',
    'flight',
    'unconfirmed',
    'degenerate',
  ]) {
    const { input, support, pad } = capture(3, false, true, false, reason === 'quiet');
    const { rig, frames, positions: p, stride: s } = input;
    if (reason === 'gap') delete frames[turn].image;
    if (reason === 'mark') frames[turn].weaponAngle = 0;
    if (reason === 'cut') frames[turn].cut = true;
    if (reason === 'pin') frames[turn].poseEdited = true;
    if (reason === 'arms') input.forelegs = 'arms';
    if (reason === 'branch') rig.joints[1].parent = pad - 2;
    if (reason === 'attachment') rig.prop.joint = pad + 1;
    if (reason === 'flight')
      for (const [j, b] of rig.joints.entries())
        if (b.foot) {
          p[turn * s + 3 * j + 1] = 0.12;
          p[turn * s + 3 * j + 4] = 0.12;
        }
    if (reason === 'degenerate')
      for (let i = 0; i < frames.length; i++) {
        const h = i * s + 3 * (pad - 2);
        p.set(p.subarray(h - 3, h), h);
        p.set(p.subarray(h - 3, h), h + 3);
      }
    if (reason === 'unconfirmed') support.plantEdges.fill(0);
    const before = p.slice();
    assert.equal(fitQuadSupport(input, support), 0, reason);
    assert.deepEqual(p, before, reason);
  }
});
