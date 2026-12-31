import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { fitStanceHeight } from '../apps/studio/video-stance-height.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

// Equal links, a rigid planted ankle and a raised foot. The shoulder and ear
// landmarks stand still, but the pelvis estimate bobs as the knee folds.
function capture({ feet = 2, armed = false, flat = false, scale = 1 } = {}) {
  const start = 3,
    end = 42;
  const pads = Array.from({ length: feet }, (_, j) => 5 + 5 * j);
  const count = 2 + feet * 5,
    stride = 3 * (count + Number(armed));
  const positions = new Float32Array(stride * (end + 2));
  const rig = { joints: [] };
  if (armed) rig.prop = { joint: 1, length: 0.45 * scale };
  const masses = new Float64Array(stride / 3).fill(2);
  masses[0] = 15;
  if (armed) masses[count] = 9;
  const frames = Array.from({ length: end + 2 }, (_, i) => {
    const y = 0.95 + (flat ? 0 : 0.035 * Math.sin(((i - start) * Math.PI) / 9));
    let index = 0;
    function put(x, y, z, parent, foot = false) {
      const p = new Vector3(x, y, z).multiplyScalar(scale);
      p.toArray(positions, i * stride + index * 3);
      if (!i) rig.joints.push({ p, parent, foot });
      index++;
    }
    put(0, y, 0, -1);
    put(0, y + 0.45, 0, 0);
    for (const [side, pad] of pads.entries()) {
      const x = side % 2 ? 0.15 : -0.15,
        z = side < 2 ? 0 : -0.45;
      const lift = side === 1 ? 0.35 : 0,
        ankle = 0.08 + lift;
      const bend = Math.sqrt(0.25 - ((y - ankle) / 2) ** 2);
      put(x, y, z, 0);
      put(x, (y + ankle) / 2, z + bend, pad - 3);
      put(x, ankle, z, pad - 2);
      put(x, lift, z, pad - 1, true);
      put(x, lift, z + 0.17, pad);
    }
    if (armed) positions[(i + 1) * stride - 3] = 1;
    const points = [];
    for (const [id, h] of [
      [7, 0.15],
      [11, 0.24],
      [23, 0.45],
      [27, 0.85],
    ])
      for (const k of [0, 1])
        points[id + k] = { x: k ? 0.4 : 0.6, y: id === 27 && k ? 0.7 : h, z: 0, visibility: 1 };
    return { image: packLandmarks(points) };
  });
  return { positions, frames, start, end, stride, rig, masses, rate: 30, friction: 0.8, mode: 'body', pads };
}

function effort(input, positions) {
  const { start, end, rate, friction } = input;
  const centers = Array.from({ length: end - start }, (_, i) =>
    massCenter({ ...input, positions }, i + start),
  );
  const excess = [];
  let energy = 0;
  for (let i = 2; i < centers.length; i++) {
    const [x, y, z] = centers[i].map((s, j) => (s - 2 * centers[i - 1][j] + centers[i - 2][j]) * rate ** 2);
    energy += x * x + y * y + z * z;
    excess.push(Math.max(0, -y - 9.81, Math.hypot(x, z) - friction * (y + 9.81)));
  }
  return { excess, energy };
}

test('supported torso height reduces measured bias without moving contacts, stretching legs or changing prop axes', () => {
  for (const feet of [2, 4])
    for (const armed of [false, true])
      for (const scale of [0.7, 1.4]) {
        const fit = capture({ feet, armed, scale }),
          { positions: p, stride: s, start, end, pads, rig } = fit;
        const before = p.slice();
        const changed = fitStanceHeight(fit);
        assert.ok(changed > 0, JSON.stringify({ feet, armed, scale }));
        let edits = 0,
          prior = 0,
          now = 0;
        for (let i = 0; i < p.length / s; i++) {
          const row = i * s;
          if (i < start || i >= end) {
            assert.deepEqual(p.slice(row, row + s), before.slice(row, row + s));
            continue;
          }
          if (p[row + 1] !== before[row + 1]) edits++;
          prior += (before[row + 1] - 0.95 * scale) ** 2;
          now += (p[row + 1] - 0.95 * scale) ** 2;
          assert.ok(Math.abs(p[row + 1] - before[row + 1]) <= 0.03 * scale + 1e-6);
          for (const pad of pads) {
            const k = row + 3 * pad;
            assert.deepEqual(p.slice(k - 3, k + 6), before.slice(k - 3, k + 6));
          }
          if (armed) assert.deepEqual(p.slice(row + s - 3, row + s), before.slice(row + s - 3, row + s));
          const point = (j) => new Vector3().fromArray(p, row + 3 * j);
          for (const [j, { parent, p: rest }] of rig.joints.entries())
            if (parent >= 0)
              assert.ok(
                Math.abs(point(j).distanceTo(point(parent)) - rest.distanceTo(rig.joints[parent].p)) < 1e-6,
              );
        }
        assert.equal(edits, changed);
        assert.ok(now < prior * 0.75);
        const a = effort(fit, before),
          b = effort(fit, p);
        assert.ok(b.energy <= a.energy);
        assert.ok(b.excess.every((value, i) => value <= a.excess[i] + 1e-4));
      }
});

test('flat hips, edits, cuts, flight, uncertain head tracking and invalid dynamics stay untouched', () => {
  for (const cause of [
    'flat',
    'poseEdited',
    'weaponAngle',
    'cut',
    'flight',
    'occluded',
    'lean',
    'loop',
    'upper',
    'friction',
    'mass',
    'prop',
    'branch',
  ]) {
    const fit = capture({ flat: cause === 'flat', armed: true });
    const { positions, frames, rig, stride, pads } = fit;
    const frame = frames[14];
    if (['poseEdited', 'cut'].includes(cause)) frame[cause] = true;
    if (cause === 'weaponAngle') frame.weaponAngle = 0;
    if (cause === 'flight')
      for (const pad of pads) for (const j of [pad, pad + 1]) positions[14 * stride + 3 * j + 1] = 0.05;
    if (cause === 'occluded' || cause === 'lean')
      setLandmark(frame.image, 7, { x: 0.5, y: 0.01, z: 0, visibility: cause === 'lean' ? 1 : 0 });
    if (cause === 'loop') fit.loop = true;
    if (cause === 'upper') fit.mode = 'upper';
    if (cause === 'friction') fit.friction = 0;
    if (cause === 'mass') fit.masses[0] = NaN;
    if (cause === 'prop') rig.prop.joint = pads[0];
    if (cause === 'branch') rig.joints[1].parent = pads[0] - 2;
    const unchanged = positions.slice();
    assert.equal(fitStanceHeight(fit), 0, cause);
    assert.deepEqual(positions, unchanged, cause);
  }
});
