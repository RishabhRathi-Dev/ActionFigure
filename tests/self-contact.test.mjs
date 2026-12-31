import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { createSelfContact } from '../apps/studio/self-contact.js';

const packed = (a, b) => Float32Array.from([0, 0, 4, -1, 0, 0, 1, 0, 0, ...a, ...b]);
const crossing = (z) => packed([0.25, -1, z], [0.25, 1, z]);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
function fork(row = crossing(1), size = 1) {
  const joints = [-1, 0, 1, 0, 3].map((parent, i) => ({
    parent,
    radius: i === 2 || i === 4 ? 0.05 * size : 0,
    p: new Vector3().fromArray(row, i * 3).multiplyScalar(size),
  }));
  return { rig: { joints }, roles: joints.map(() => 'Custom') };
}

test('Capsule contacts return signed separation and finite-segment coordinates on custom branches', () => {
  const check = createSelfContact(fork());
  for (const sign of [-1, 1]) {
    const row = crossing(sign * 0.03),
      before = row.slice();
    const hits = check(row);
    assert.equal(hits.length, 1);
    const { a, b, nx, ny, nz, depth, u, v } = hits[0];
    assert.deepEqual([a, b], [2, 4]);
    near(depth, 0.05);
    near(nx, 0);
    near(ny, 0);
    near(nz, -sign);
    near(u, 0.625);
    near(v, 0.5);
    assert.deepEqual(row, before);
    assert.deepEqual(check(crossing(sign * 0.081)), []);
  }
  const [end] = check(packed([1.02, 0.03, 0], [1.02, 1, 0]));
  near(end.u, 1);
  near(end.v, 0);
  near(end.depth, 0.08 - Math.hypot(0.02, 0.03));
  assert.equal(check(packed([1.1, -1, 0], [1.1, 1, 0])).length, 0);
});

test('Crossing, parallel, antiparallel and collapsed links have stable normalized responses', () => {
  const check = createSelfContact(fork());
  for (const row of [
    crossing(0),
    packed([-0.5, 0, 0], [0.5, 0, 0]),
    packed([0.5, 0, 0], [-0.5, 0, 0]),
    packed([0, 0, 0], [0, 0, 0]),
    new Float32Array(15),
  ]) {
    const [hit] = check(row);
    assert.deepEqual(check(row), [hit]);
    near(Math.hypot(hit.nx, hit.ny, hit.nz), 1);
    near(hit.depth, 0.08);
    assert.ok(hit.u >= 0 && hit.u <= 1 && hit.v >= 0 && hit.v <= 1);
  }
  const [parallel] = check(packed([0.5, 0, 0.01], [-0.5, 0, 0.01]));
  near(parallel.u, 0.5);
  near(parallel.v, 0.5);
  near(parallel.nz, -1);
  const [cross] = check(crossing(0));
  near(cross.nz, -1);
});

test('Rest overlap, direct relatives and missing radii create no spurious reaction', () => {
  const check = createSelfContact(fork(crossing(0.05)));
  assert.deepEqual(check(crossing(0.05)), []);
  assert.ok(check(crossing(0.03))[0].depth > 0);
  const tiny = fork();
  tiny.rig.joints.forEach((j) => delete j.radius);
  assert.deepEqual(createSelfContact(tiny)(crossing(0)), []);
  const chain = fork();
  chain.rig.joints.forEach((j, i) => {
    j.parent = i - 1;
    j.radius = 0.04;
  });
  const hits = createSelfContact(chain)(new Float32Array(15));
  assert.ok(hits.every(({ a, b }) => b - a > 2));
  assert.deepEqual(check(null), []);
  assert.deepEqual(check(crossing(0).fill(NaN)), []);
});

test('A nearby branch can cross a sibling midway along a shaft beyond its shared attachment', () => {
  const joints = [{ parent: -1 }, { parent: 0, radius: 0.05 }, { parent: 0 }, { parent: 2, radius: 0.05 }];
  const check = createSelfContact({ rig: { joints } });
  const [hit] = check(Float32Array.of(0, 1, 0, 1, 1, 0, 0.8, 1.03, -0.4, 0.8, 1.03, 0.4));
  assert.deepEqual([hit.a, hit.b], [1, 3]);
  near(hit.u, 0.8);
  near(hit.v, 0.5);
  near(hit.depth, 0.05);
});

test('Moving and scaling a character preserves contact parameters and scales penetration', () => {
  for (const size of [0.4, 1, 2.5]) {
    const check = createSelfContact(fork(undefined, size));
    const row = crossing(0.025).map((x, i) => x * size + [1, -0.3, 0.4][i % 3]);
    const [hit] = check(row);
    near(hit.depth, 0.055 * size);
    near(hit.u, 0.625);
    near(hit.v, 0.5);
  }
});

test('Sweep order stays deterministic for a large moving fan of custom segments', () => {
  const joints = Array.from({ length: 80 }, (_, j) => ({
    parent: j === 0 ? -1 : j % 2 === 0 ? j - 1 : 0,
    radius: j && j % 2 === 0 ? 0.05 : 0,
  }));
  const check = createSelfContact({ rig: { joints } });
  for (const turn of [0, 1, -1, 0]) {
    const row = new Float32Array(240),
      expected = [];
    for (let i = 2; i < 80; i += 2) {
      const x = 0.06 * Math.cos(0.7 * i + turn) * i,
        y = 0.05 * Math.sin(1.1 * i - turn);
      row.set([x, y, -1, x, y, 1], 3 * (i - 1));
      for (let j = 2; j < i; j += 2)
        if (Math.hypot(row[3 * j] - x, row[3 * j + 1] - y) < 0.08) expected.push([j, i]);
    }
    assert.deepEqual(
      check(row).map(({ a, b }) => [a, b]),
      expected.sort(([a, b], [c, d]) => a - c || b - d),
    );
  }
});

test('All stock neutral poses clear and the loaded giraffe detects passing front and rear legs', () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  for (const species of rigs.keys()) {
    const s = newMotion(core, { ...fresh(species), acting: true });
    const check = createSelfContact(s);
    assert.deepEqual(check(s.track.positions.subarray(0, s.track.positions.length / s.count)), []);
    if (species === 4) {
      const { joints } = core.sample(0.4);
      const row = Float32Array.from(joints.flatMap((j) => j.p.toArray()));
      assert.ok(check(row).some((hit) => hit.a === 14 && hit.b === 20 && hit.depth > 0.02));
    }
  }
});
