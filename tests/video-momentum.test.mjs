import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { settleSpin } from '../apps/studio/video-momentum.js';
const wasm = readFileSync('build/studio.wasm');
const core = new Core(wasm);
const start = 2,
  n = 16,
  end = start + n;
function airborne(species, acting, grip, angle = 0.012) {
  const rate = 30;
  core.load({ ...fresh(species), acting });
  const rig = core.stance(),
    masses = core.mocapMasses();
  const stride = 3 * masses.length;
  const positions = new Float32Array((end + 3) * stride);
  for (let i = start; i <= end; i++) {
    const u = (i - start) / n,
      theta = angle * Math.sin(u * 2 * Math.PI);
    const drift = new Vector3(0.95 * u, (4.905 * (i - start) * (end - i)) / rate ** 2, -0.73 * u);
    for (const [j, b] of rig.joints.entries())
      b.p
        .clone()
        .applyAxisAngle(new Vector3(0, 1, 0), theta)
        .add(drift)
        .toArray(positions, i * stride + 3 * j);
    if (acting) positions[(i + 1) * stride - 3] = 1;
  }
  return { positions, rig, stride, masses, grip, rate, strength: 1 };
}

// Reconstruct particle paths and measure L = sum(r cross m*v) at
// interval midpoints independently from the inverse inertia fit.
function inspect({ rig, stride, positions: p, masses, rate }) {
  const centres = [],
    momenta = [],
    lengths = [];
  let last;
  for (let i = start; i <= end; i++) {
    const pose = rig.joints.map((_, j) => new Vector3().fromArray(p, i * stride + 3 * j));
    for (let j = 1; j < pose.length; j++) lengths.push(pose[j].distanceTo(pose[rig.joints[j].parent]));
    if (rig.prop) {
      const axis = new Vector3().fromArray(p, (i + 1) * stride - 3);
      assert.ok(Math.abs(axis.length() - 1) < 1e-6);
      pose.push(pose[rig.prop.joint].clone().addScaledVector(axis, rig.prop.length / 2));
    }
    const c = pose
      .reduce((s, v, j) => s.addScaledVector(v, masses[j]), new Vector3())
      .divideScalar(masses.reduce((a, b) => a + b));
    centres.push(c);
    for (const v of pose) v.sub(c);
    if (last) {
      const angular = new Vector3();
      for (const [j, v] of pose.entries()) {
        const velocity = v.clone().sub(last[j]).multiplyScalar(rate);
        const mid = v.clone().lerp(last[j], 0.5);
        angular.addScaledVector(mid.cross(velocity), masses[j]);
      }
      momenta.push(angular);
    }
    last = pose;
  }
  const mean = momenta.reduce((a, b) => a.add(b), new Vector3()).divideScalar(n);
  const variance = momenta.reduce((s, v) => s + v.distanceToSquared(mean), 0) / n;
  return { centres, lengths, variance };
}
for (const [species, [name]] of rigs.entries())
  for (const grip of [null, 'track-reverse', 'rig']) {
    test(
      name +
        ' preserves airborne pose geometry while reducing angular momentum variation, ' +
        (grip ?? 'unloaded'),
      () => {
        const input = airborne(species, !!grip, grip);
        const { positions: p, stride: s } = input,
          original = p.slice();
        const before = inspect(input);
        assert.equal(settleSpin(input, start, end), true);
        const after = inspect(input);
        assert.ok(after.variance < 0.5 * before.variance);
        for (const [i, c] of before.centres.entries()) assert.ok(c.distanceTo(after.centres[i]) < 5e-7);
        for (const [i, d] of before.lengths.entries()) assert.ok(Math.abs(d - after.lengths[i]) < 1e-6);
        assert.deepEqual(p.slice(0, (start + 1) * s), original.slice(0, (start + 1) * s));
        assert.deepEqual(p.slice(end * s), original.slice(end * s));
        if (grip === 'track-reverse')
          for (let i = start; i <= end; i++)
            assert.deepEqual(
              p.slice((i + 1) * s - 3, (i + 1) * s),
              original.slice((i + 1) * s - 3, (i + 1) * s),
            );
      },
    );
  }
test('rotation rejects singular, still, edited and unsafe flights atomically', () => {
  for (const reason of ['singular', 'still', 'edit', 'floor', 'range', 'disabled']) {
    const input = airborne(0, false, null, reason === 'still' ? 0 : 0.012);
    const { positions: p, stride: s } = input;
    if (reason === 'singular') for (let k = 0; k < p.length; k += 3) p[k] = p[k + 2] = 0;
    if (reason === 'edit') {
      input.frames = [];
      input.frames[end - 1] = { poseEdited: true };
    }
    if (reason === 'floor') p[(end - 1) * s + 1] = -1;
    if (reason === 'range') for (let k = 0; k < p.length; k += 3) p[k] += 1001;
    if (reason === 'disabled') input.strength = 0;
    const original = p.slice();
    assert.equal(settleSpin(input, start, end), false, reason);
    assert.deepEqual(p, original);
  }
});
test('native mass snapshots are owned and follow load and rig changes', () => {
  const c = new Core(wasm);
  assert.throws(() => c.mocapMasses(), /active body/);
  c.load({ ...fresh(), acting: true, physics: { ...defaults, load: 1.5 } });
  const a = c.mocapMasses(),
    copy = a.slice();
  assert.ok(Math.abs(a.at(-1) - 1.8) < 1e-10);
  c.load({ ...fresh(5), acting: false });
  const b = c.mocapMasses();
  assert.equal(b.length, c.stance().joints.length);
  b[1] = -1;
  assert.ok(c.mocapMasses()[1] > 0);
  assert.deepEqual(a, copy);
});
