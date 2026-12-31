import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { packLandmarks, landmark, setLandmark } from '../apps/studio/retarget.js';
import { fitDepth } from '../apps/studio/video-depth-fit.js';

const core = new Core(readFileSync('build/studio.wasm'));
function capture(species = 0, acting = false, custom = false, returnAt = 17) {
  const take = custom ? newSkeleton(core, species, 'Edited ' + species, true) : fresh(species);
  core.load({ ...take, acting });
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const pads = rig.joints.flatMap((bone, j) => (bone.foot ? [j] : []));
  const n = 46,
    start = 3,
    end = n + start;
  const positions = new Float32Array((end + 3) * stride);
  const plantEdges = new Uint8Array(pads.length * n);
  const frames = Array.from({ length: end + 3 }, (_, i) => {
    const k = i - start;
    const height = 0.05 * Math.max(0, Math.min(9, k - 3, returnAt + 8 - k));
    if ((k >= 4 && k <= 12) || (k >= returnAt && k <= returnAt + 8)) plantEdges[k * pads.length] = 1;
    for (const [j, b] of rig.joints.entries()) {
      b.p.toArray(positions, i * stride + j * 3);
      positions[i * stride + j * 3 + 2] += height;
    }
    if (acting) rig.prop.axis.toArray(positions, i * stride + stride - 3);
    const image = [];
    for (const id of [27, 28, 31, 32])
      image[id] = { x: 0.4 + Math.sin(i) * 0.0001, y: 0.75, z: 0, visibility: 1 };
    return { image: packLandmarks(image) };
  });
  return {
    fit: {
      rig,
      depth: true,
      mode: 'body',
      stride,
      masses,
      start,
      end,
      positions,
      rate: 30,
      friction: 0.8,
      frames,
      aspect: 16 / 9,
    },
    support: { pads, plantEdges },
  };
}
for (const [species, [name]] of rigs.entries())
  test(name + ' reduces returning depth drift on a shared support with fixed screen pose', () => {
    for (const custom of [true, false])
      for (const acting of [false, true]) {
        const { fit, support } = capture(species, acting, custom);
        const { positions: p, stride: s, start, end, rig } = fit,
          q = p.slice();
        assert.equal(fitDepth(fit, support), 1);
        let gain = 0;
        for (let i = 0; i < p.length / s; i++) {
          const row = i * s;
          const shift = p[row + 2] - q[row + 2];
          assert.ok(Math.abs(shift) < 0.180001);
          if (i <= start + 3 || i >= start + 25)
            assert.deepEqual(p.slice(row, row + s), q.slice(row, row + s));
          if (acting) assert.deepEqual(p.slice(row + s - 3, row + s), q.slice(row + s - 3, row + s));
          for (let j = row; j < row + 3 * rig.joints.length; j += 3) {
            assert.equal(p[j], q[j]);
            assert.equal(p[j + 1], q[j + 1]);
            assert.ok(Math.abs(p[j + 2] - q[j + 2] - shift) < 1e-6);
            if (i <= start || i >= end) continue;
            const step = (a) => a[j + 2] - a[j + 2 - s];
            const saved = Math.abs(step(q)) - Math.abs(step(p));
            assert.ok(saved >= -1e-6);
            gain += saved;
          }
        }
        assert.ok(gain > 0.06 * rig.joints.length);
      }
  });
test('adjacent opposite directions share a single acceleration allowance', () => {
  const { fit, support } = capture(0, true, false, 13);
  const { positions: p, stride: s } = fit,
    q = p.slice();
  assert.equal(fitDepth(fit, support), 1);
  const shift = (k) => p[k] - q[k];
  for (let j = s + 2; j < p.length - s; j += s)
    assert.ok(Math.abs(shift(j - s) + shift(j + s) - 2 * shift(j)) < 0.004501);
});
test('no depth adjustment on broken holds, weak evidence or protected motion', () => {
  for (const cause of [
    'lift',
    'pan',
    'cut',
    'occluded',
    'edit',
    'hidden toe',
    'slow lift',
    'disabled',
    'upper',
    'zero friction',
    'one way',
    'other foot',
    'conflict',
  ]) {
    const { fit, support } = capture();
    const { positions: p, start, stride: s, frames: f } = fit;
    const i = start + 14,
      j = 3 * support.pads[0],
      w = support.pads.length;
    if (cause === 'lift') {
      p[i * s + j + 1] += 0.04;
      p[i * s + j + 4] += 0.04;
    }
    if (cause === 'pan') fit.travel = { speed: new Float32Array(31).fill(0.1) };
    if (cause === 'cut') f[i].cut = true;
    if (cause === 'occluded') f[i].image = undefined;
    if (cause === 'edit') f[i].poseEdited = true;
    if (cause === 'hidden toe')
      for (const frame of f) setLandmark(frame.image, 31, { ...landmark(frame.image, 31), visibility: 0 });
    if (cause === 'slow lift')
      for (const [i, frame] of f.entries())
        for (const id of [27, 31]) {
          const original = landmark(frame.image, id);
          setLandmark(frame.image, id, { ...original, y: original.y - 0.002 * i });
        }
    if (cause === 'disabled') fit.depth = false;
    if (cause === 'upper') fit.mode = 'upper';
    if (cause === 'zero friction') fit.friction = 0;
    if (cause === 'one way') support.plantEdges.fill(0, 16 * w);
    if (cause === 'other foot')
      for (let k = 17; k <= 25; k++) {
        support.plantEdges[k * w] = 0;
        support.plantEdges[k * w + 1] = 1;
      }
    if (cause === 'conflict')
      for (let k = start + 4; k <= start + 12; k++)
        for (const d of [2, 5]) p[k * s + 3 * support.pads[1] + d] -= 0.1 * (k - start - 3);
    const q = p.slice();
    assert.equal(fitDepth(fit, support), 0, cause);
    assert.deepEqual(p, q);
  }
});

test('a large residual between holds names the affected frame without blocking preview', () => {
  for (const pivot of [true, false]) {
    const { fit, support } = capture();
    const at = fit.start + 8,
      seen = [];
    fit.onDepthSlip = (i, distance) => seen.push({ i, distance });
    const k = at * fit.stride + 3 * support.pads[0];
    support.plantEdges[8 * support.pads.length] = 0;
    for (let i = k; i < fit.positions.length; i += fit.stride) {
      fit.positions[i + 2] += 0.55;
      if (!pivot) fit.positions[i + 5] += 0.55;
    }
    fitDepth(fit, support);
    if (pivot) assert.deepEqual(seen, []);
    else {
      assert.equal(seen.length, 1);
      assert.equal(seen[0].i, at);
      assert.ok(seen[0].distance > 0.5);
    }
  }
});

test('the warning follows the largest surviving step, even if the original peak was fixed', () => {
  const { fit, support } = capture();
  const { start, end, positions: p, stride } = fit;
  for (let i = start + 8; i < end; i++) {
    const k = i - start;
    if (k >= 34 && k <= 39) support.plantEdges[k * support.pads.length] = 1;
    const z = 0.145 + 0.005 * Math.min(6, Math.max(0, k - 33)) + (k >= 37 ? 0.185 : 0);
    for (let j = i * stride + 2; j < (i + 1) * stride; j += 3) p[j] += z;
  }
  const seen = [];
  fit.onDepthSlip = (i) => seen.push(i);
  assert.equal(fitDepth(fit, support), 1);
  assert.deepEqual(seen, [start + 37]);
  seen.length = 0;
  let rank;
  fit.deferDepthReview = (fn) => {
    rank = fn;
  };
  fitDepth(fit, support);
  assert.deepEqual(seen, []);
  for (let j = (start + 37) * stride + 1; j < (start + 38) * stride; j += 3) p[j] += 0.1;
  rank();
  assert.deepEqual(seen, []);
});
