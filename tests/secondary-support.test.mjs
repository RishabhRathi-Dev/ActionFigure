import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { trialMotion } from '../apps/studio/custom-motion.js';
import { applySecondaryMotion } from '../apps/studio/secondary-motion.js';
import { defaultSecondary, secondaryWeights } from '../apps/studio/secondary-settings.js';
import { createSecondarySupport } from '../apps/studio/secondary-support.js';
import { createSelfContact } from '../apps/studio/self-contact.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const dist = (p, k, h) => Math.hypot(p[k] - p[h], p[k + 1] - p[h + 1], p[k + 2] - p[h + 2]);

// Two collinear links and a held rod share one rotating attachment.
function swing({ x = 0, y = 0.6, theta = 0, turn = -Math.PI / 3, direction = 1, landing } = {}) {
  const count = 9,
    times = Float64Array.from({ length: count }, (_, i) => i / 60);
  const rig = { joints: [{ parent: -1 }, { parent: 0 }, { parent: 1 }], prop: { joint: 2, length: 0.5 } };
  const build = (gain) => {
    const a = theta + turn * gain;
    const u = direction * Math.cos(a),
      v = Math.sin(a);
    return Float32Array.of(x, y, 0, x + 0.5 * u, y + 0.5 * v, 0, x + 0.75 * u, y + 0.75 * v, 0, u, v, 0);
  };
  const positions = new Float32Array(12 * count);
  for (let i = 0; i < count; i++) positions.set(build(0), 12 * i);
  const pin = new Uint8Array(count);
  pin[3] = 1;
  const support = createSecondarySupport({ rig, count, times, landing, pinSteps: [5] }, positions, {
    pin,
    times,
    masses: [5, 1, 1, 2],
    softness: [0, 1, 0],
  });
  return { fit: support.fit, build, positions };
}

test('The loaded tip limits the swing while its hard child and held axis follow the parent', () => {
  const { fit, build, positions: p } = swing();
  const gain = fit(1, build);
  assert.ok(gain > 0.35 && gain < 0.6);
  assert.deepEqual(p.slice(12, 24), build(gain));
  const tip = p[19] + 0.5 * p[22];
  assert.ok(tip >= -1e-7 && tip < 0.01);
  for (const i of [3, 5]) {
    assert.equal(
      fit(i, () => assert.fail('pin sampled')),
      0,
    );
    assert.deepEqual(p.slice(i * 12, (i + 1) * 12), build(0));
  }
});

test('Stage clearance checks the entire segment in both directions, even when both ends clear', () => {
  for (const direction of [-1, 1])
    for (const gap of [0.1, 0.17, 0.85]) {
      const landing = { first: 1, last: 7, direction, height: 0.3, edge: 0 };
      const {
        fit,
        build,
        positions: p,
      } = swing({
        x: -gap * direction,
        y: 0.05,
        theta: Math.PI / 2,
        turn: gap > 0.75 ? -1.34 : -Math.PI / 3,
        direction,
        landing,
      });
      const gain = fit(4, build);
      assert.ok(gain > 0 && gain < 1);
      assert.ok(p[49] + (gap * p[58]) / (direction * p[57]) >= 0.3 - 1e-6);
    }
});

test('A branch crossing the lip between two individually safe rows is limited', () => {
  const times = Float64Array.of(0, 0.02, 0.04);
  const rig = { joints: [{ parent: -1 }, { parent: 0 }] };
  const landing = { first: 0, last: 2, direction: 1, height: 0.3, edge: 0 };
  const p = Float32Array.of(
    -0.02,
    0.29,
    0,
    -0.02,
    0.04,
    0,
    0.1,
    0.5,
    0,
    -0.15,
    0.5,
    0,
    0.1,
    0.5,
    0,
    -0.15,
    0.5,
    0,
  );
  const { fit } = createSecondarySupport({ rig, count: 3, landing }, p, {
    times,
    softness: [0, 1],
    masses: [1, 1],
  });
  const g = fit(1, (t) =>
    Float32Array.of(0.1, 0.5, 0, 0.1 - 0.25 * Math.cos(Math.PI * t), 0.5 + 0.25 * Math.sin(Math.PI * t), 0),
  );
  assert.ok(g > 0 && g < 1);
  assert.ok(p[9] < 0 || 0.04 + (0.02 * (p[10] - 0.04)) / (p[9] + 0.02) >= 0.3 - 1e-6);
});

test('Invalid rotations, distorted bones and unsafe swings never replace the original pose', () => {
  const { fit, build, positions: p } = swing({ y: 0 });
  const before = p.slice();
  assert.equal(fit(1, build), 0);
  for (const [k, v] of [
    [0, 4],
    [3, 8],
    [6, NaN],
    [9, 2],
  ]) {
    assert.equal(
      fit(2, () => {
        const q = build(0.1);
        q[k] = v;
        return q;
      }),
      0,
    );
  }
  assert.deepEqual(p, before);
});

function foldingBranch() {
  const joints = [-1, 0, 1, 0, 3].map((parent, i) => ({ parent, radius: i === 2 || i === 4 ? 0.05 : 0 }));
  const pose = (angle) => {
    const x = Math.cos(angle),
      y = Math.sin(angle);
    return Float32Array.of(0, 1, 0, x / 2, 1 + y / 2, 0, x, 1 + y, 0, 0.8, 1.24, -0.4, 0.8, 1.24, 0.4);
  };
  return { rig: { joints }, pose, softness: [0, 1, 0, 0, 0] };
}

test('A hard tip carried by a soft branch can leave a body contact but cannot enter or deepen it', () => {
  const { rig, pose, softness } = foldingBranch();
  const source = { rig, count: 1 };
  const contacts = createSelfContact(source);
  const swing = (start, end) => {
    const p = pose(start);
    const support = createSecondarySupport(source, p, { times: [0], softness });
    const gain = support.fit(0, (g) => pose(start + (end - start) * g));
    return { gain, p };
  };
  assert.equal(contacts(pose(0)).length, 0);
  assert.ok(contacts(pose(0.23))[0].depth > 0);
  const limited = swing(0, 0.27);
  assert.ok(limited.gain > 0.65 && limited.gain < 0.8);
  assert.deepEqual(contacts(limited.p), []);
  const deeper = swing(0.23, 0.27);
  assert.deepEqual(deeper.p, pose(0.23));
  const separating = swing(0.23, 0.21);
  assert.equal(separating.gain, 1);
  assert.ok(contacts(separating.p)[0].depth < contacts(pose(0.23))[0].depth);
});

test('Mass at the prop centre limits loaded balance without moving the stance', () => {
  const joints = [-1, 0, 1, 2, 3, 4, 0].map((parent, i) => ({ parent, foot: i === 4 }));
  const rig = { joints, prop: { joint: 6, length: 1 } };
  const times = Float64Array.of(0, 0.02, 0.04);
  const count = 3;
  const build = (g) =>
    Float32Array.of(
      0,
      1,
      0,
      0,
      1,
      0,
      0,
      0.5,
      0,
      0,
      0.1,
      0,
      0,
      0,
      0,
      0.2,
      0,
      0,
      0.2 * Math.cos(g),
      1 + 0.2 * Math.sin(g),
      0,
      Math.cos(g),
      Math.sin(g),
      0,
    );
  const loaded = (mass) => {
    const p = new Float32Array(72);
    for (let i = 0; i < count; i++) p.set(build(0), 24 * i);
    const masses = [10, 5, 3, 2, 1, 1, 0.1, mass];
    const support = createSecondarySupport({ rig, count }, p, {
      times,
      masses,
      softness: [0, 0, 0, 0, 0, 0, 1],
    });
    const gain = support.fit(1, build);
    const center = (i) => massCenter({ rig, positions: p, stride: 24, masses }, i);
    const a = center(0),
      b = center(1);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.9 * 0.015 + 1e-6);
    assert.deepEqual(p.slice(0, 18), p.slice(24, 42));
    return gain;
  };
  assert.ok(loaded(30) < loaded(0.01));
});

test('A short impact eases across variable frame times without crossing a pin or modifying preview data', () => {
  const times = Float64Array.of(0, 0.052, 0.06, 0.071, 0.087, 0.1, 0.12, 0.145, 0.191);
  const count = times.length;
  const { rig, pose, softness } = foldingBranch();
  const build = (i, g) => pose((i === 5 ? 0.23 : 0) + g * 0.035);
  const p = new Float32Array(15 * count);
  for (let i = 0; i < count; i++) p.set(build(i, 0), 15 * i);
  const before = p.slice();
  const { fit, envelope } = createSecondarySupport({ rig, count, pinSteps: [2] }, p, {
    times,
    softness,
  });
  assert.equal(envelope(), null);
  for (let i = 0; i < count; i++) fit(i, (g) => build(i, g), 1, true);
  assert.deepEqual(p, before);
  const caps = envelope();
  assert.equal(caps[1], 1);
  assert.ok(caps[3] > caps[4] && caps[4] < 0.1 && caps[5] === 0);
  assert.ok(caps[6] < caps[7] && Math.abs(caps[7] - 0.5) < 1e-10 && caps[8] === 1);
  for (let i = 0; i < count; i++) fit(i, (g) => build(i, g), caps[i]);
  for (const i of [2, 5]) assert.deepEqual(p.slice(15 * i, 15 * i + 15), build(i, 0));
  for (const i of [3, 4, 6]) assert.deepEqual(p.slice(15 * i, 15 * i + 15), build(i, caps[i]));
});

test('Stock and custom walk, jump and turn keep links, pinned poses, floor and support points intact', () => {
  for (const species of rigs.keys())
    for (const movement of [0, 1, 2])
      for (const custom of [false, true]) {
        const cfg = { ...fresh(species), acting: true, travel: true, physics: { ...defaults, load: 1.35 } };
        if (custom) cfg.design = { ...core.rigTemplate(species), name: 'Puppet', size: 1.13 };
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
        const masses = core.mocapMasses(),
          softness = secondaryWeights(source, defaultSecondary());
        const pin = new Uint8Array(count),
          d = p.length / count;
        pin[0] = pin[60] = pin[count - 1] = 1;
        const q = p.slice();
        const { secondaryPeak } = applySecondaryMotion(source, q, {
          softness,
          damping: 0.5,
          pin,
          masses,
          times,
        });
        assert.ok(secondaryPeak > 1e-5);
        const contacts = createSelfContact(source);
        const active = [];
        for (const [j, bone] of rig.joints.entries()) active[j] = softness[j] > 0 || active[bone.parent];
        for (let i = 0; i < count; i++) {
          const r = i * d;
          if (pin[i]) assert.deepEqual(q.slice(r, r + d), p.slice(r, r + d));
          const before = contacts(p.subarray(r, r + d));
          for (const { a, b, depth } of contacts(q.subarray(r, r + d))) {
            const original = before.find((pair) => pair.a === a && pair.b === b);
            assert.ok(depth <= (original?.depth ?? 0) + 1e-7);
          }
          for (const [j, bone] of rig.joints.entries()) {
            const k = r + 3 * j,
              h = r + 3 * bone.parent;
            if (!active[j]) assert.ok(q[k] === p[k] && q[k + 1] === p[k + 1] && q[k + 2] === p[k + 2]);
            if (j) assert.ok(Math.abs(dist(q, k, h) - dist(p, k, h)) < 2e-6);
            assert.ok(q[k + 1] >= Math.min(0, p[k + 1]) - 1e-7);
          }
          const { prop } = rig;
          const tip = (v) => v[r + 3 * prop.joint + 1] + v[r + d - 2] * prop.length;
          assert.ok(tip(q) >= Math.min(0, tip(p)) - 1e-7);
          assert.ok(Math.abs(Math.hypot(...q.subarray(r + d - 3, r + d)) - 1) < 1e-6);
        }
      }
});
