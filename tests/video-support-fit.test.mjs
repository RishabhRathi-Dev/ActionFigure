import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { packLandmarks } from '../apps/studio/retarget.js';
import { fitSupport } from '../apps/studio/video-support-fit.js';

const core = new Core(readFileSync('build/studio.wasm'));
const up = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const point = (s, i, j, data = s.positions) => new Vector3().fromArray(data, i * s.stride + 3 * j);
const steps = (s, j, data) => {
  let distance = 0;
  for (let i = s.start + 1; i < s.end; ++i)
    distance += point(s, i, j, data).distanceTo(point(s, i - 1, j, data));
  return distance;
};
const frame = (s, i, data = s.positions) => data.slice(i * s.stride, (i + 1) * s.stride);

// A rigid world-space disturbance simulates a moving camera. The leg
// solver must take up the error without moving the pelvis or torso.
function shot({
  species = 0,
  custom = false,
  acting = false,
  noise = (i) => 0.002 * Math.sin(i),
  pivot,
  lift = () => 0,
} = {}) {
  const take = custom ? newSkeleton(core, species, 'Support', true) : fresh(species);
  if (custom) {
    take.design.size = species % 2 ? 0.65 : 1.4;
    for (const [i, bone] of take.design.bones.entries()) bone.name = 'Joint ' + i;
  }
  core.load({ ...take, acting });
  const rig = core.stance();
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const end = 39;
  const positions = new Float32Array(stride * end);
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const fulcrum = rig.joints[pads[0] + Number(pivot === 'toe')].p;
  const frames = Array.from({ length: end }, (_, i) => {
    const image = [];
    for (const id of [27, 28, 15, 16])
      image[id] = { x: id % 2 ? 0.45 : 0.55, y: 0.8, z: 0, visibility: !pivot || id === 27 ? 1 : 0 };
    for (const [j, joint] of rig.joints.entries()) {
      const v = joint.p.clone();
      if (pivot) {
        v.sub(fulcrum)
          .applyAxisAngle(forward, pivot === 'toe' ? -0.15 : 0)
          .applyAxisAngle(up, i * 0.05);
        v.add(fulcrum).setY(v.y - fulcrum.y);
      }
      v.x += noise(i);
      v.y += lift(i);
      v.toArray(positions, i * stride + 3 * j);
    }
    if (rig.prop) rig.prop.axis.toArray(positions, (i + 1) * stride - 3);
    return { image: packLandmarks(image), time: i / 30 };
  });
  return {
    rig,
    pads,
    stride,
    end,
    frames,
    positions,
    start: 0,
    rate: 30,
    strength: 1,
    aspect: 16 / 9,
    mode: 'body',
    forelegs: 'steps',
  };
}

test('planted feet stabilize on six stock and six edited rigs with or without props', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const s = shot({ species, custom, acting });
        const before = s.positions.slice();
        const detector = structuredClone(s.frames);
        const report = fitSupport(s);
        assert.deepEqual(s.frames, detector);
        assert.equal(report.supports, s.pads.length);
        assert.equal(report.plantEdges.length, s.pads.length * s.end);
        assert.deepEqual(report.pads, s.pads);
        assert.ok(report.corrected > 0);
        const moved = new Set(s.pads.flatMap((pad) => [pad - 2, pad - 1, pad, pad + 1]));
        for (const pad of s.pads) {
          assert.ok(steps(s, pad) < steps(s, pad, before) * 0.25, 'failed ' + species + ' pad ' + pad);
          for (let i = 0; i < s.end; ++i)
            for (let j = pad - 1; j <= pad + 1; ++j) assert.equal(point(s, i, j).y, point(s, i, j, before).y);
        }
        let peak = 0;
        for (let i = 0; i < s.end; ++i) {
          for (const [j, bone] of s.rig.joints.entries()) {
            const p = point(s, i, j);
            const old = point(s, i, j, before);
            if (!moved.has(j)) assert.deepEqual(p, old);
            peak = Math.max(peak, p.distanceTo(old));
            assert.ok(p.y >= -1e-6);
            if (j) {
              const length = bone.p.distanceTo(s.rig.joints[bone.parent].p);
              assert.ok(Math.abs(p.distanceTo(point(s, i, bone.parent)) - length) < 1e-5);
            }
          }
          if (acting)
            assert.deepEqual(point(s, i, s.rig.joints.length), point(s, i, s.rig.joints.length, before));
        }
        assert.equal(report.peak, peak);
      }
});

test('a turning foot can roll about either fulcrum without locking the other end', () => {
  for (const pivot of ['pad', 'toe']) {
    const s = shot({ pivot });
    const fixed = s.pads[0] + Number(pivot === 'toe');
    const free = s.pads[0] + Number(pivot === 'pad');
    const before = s.positions.slice();
    assert.ok(fitSupport(s).corrected > 0);
    assert.ok(steps(s, fixed) < 0.1 * steps(s, fixed, before));
    assert.ok(steps(s, free) > 0.9 * steps(s, free, before));
    for (let i = 0; i < s.end; ++i) {
      const heading = (p) => point(s, i, free, p).sub(point(s, i, fixed, p));
      assert.ok(heading(before).distanceTo(heading()) < 1e-6);
    }
    const exact = shot({ pivot, noise: () => 0 });
    const still = exact.positions.slice();
    fitSupport(exact);
    assert.deepEqual(exact.positions, still);
  }
});

test('manual keys, detector gaps, cuts, takeoff, flight and landing are immutable', () => {
  const s = shot({ lift: (i) => (i > 15 && i < 23 ? 0.16 * Math.sin(((i - 15) * Math.PI) / 8) : 0) });
  s.start = 2;
  s.end -= 2;
  s.loop = true;
  s.frames[7].poseEdited = true;
  delete s.frames[12].image;
  s.frames[30].cut = true;
  const before = s.positions.slice();
  assert.ok(fitSupport(s).corrected > 0);
  for (let i = 0; i < s.frames.length; ++i)
    if (i <= s.start || i >= s.end - 1 || [7, 12, 29, 30].includes(i) || (i >= 15 && i <= 23))
      assert.deepEqual(frame(s, i), frame(s, i, before));
});

test('deliberate slides, arm-driven forepaws, marker workflows and disabled cleanup survive', () => {
  for (const opts of [{ strength: 0 }, { mode: 'front' }, { mode: 'side' }, { mode: 'upper' }]) {
    const s = shot();
    const before = s.positions.slice();
    assert.equal(fitSupport({ ...s, ...opts }).corrected, 0);
    assert.deepEqual(s.positions, before);
  }
  const slide = shot({ noise: (i) => i * 0.003 });
  const original = slide.positions.slice();
  fitSupport(slide);
  assert.deepEqual(slide.positions, original);
  const s = shot({ species: 2, acting: true });
  const before = s.positions.slice();
  assert.ok(fitSupport({ ...s, forelegs: 'arms' }).corrected > 0);
  for (const pad of [s.pads[1], s.pads[3]])
    for (let i = 0; i < s.end; ++i)
      for (let j = pad - 2; j <= pad + 1; ++j) assert.deepEqual(point(s, i, j), point(s, i, j, before));
});

test('a noisy hold cannot push its error into a quiet boundary or a single knee or toe sample', () => {
  for (const species of [0, 2, 4, 5]) {
    const s = shot({
      species,
      custom: true,
      noise: (i) => (i < 15 ? 0.002 * Math.sin(i) : [20, 26, 35].includes(i) ? 0.018 : 0),
    });
    for (const i of [16, 24, 31]) delete s.frames[i].image;
    const before = s.positions.slice();
    fitSupport(s);
    for (const pad of s.pads) {
      for (let i = 1; i < s.end; i++) {
        for (const j of [pad, pad + 1]) {
          const slip = (p) =>
            point(s, i, j, p)
              .sub(point(s, i - 1, j, p))
              .setY(0)
              .length();
          assert.ok(slip() <= slip(before) + 0.0005);
          if (slip(before) === 0) assert.ok(slip() < 0.00005);
        }
        if (i === s.end - 1) continue;
        for (let j = pad - 2; j <= pad + 1; j++) {
          const second = (p) =>
            point(s, i + 1, j, p)
              .add(point(s, i - 1, j, p))
              .addScaledVector(point(s, i, j, p), -2);
          assert.ok(second().length() <= second(before).length() + 0.005);
        }
      }
    }
  }
});

test('a straight leg without a reliable bend pole stays on its original branch', () => {
  const s = shot();
  const j = s.pads[0];
  const { joints } = s.rig;
  const length = (k) => joints[k].p.distanceTo(joints[k - 1].p);
  const upper = length(j - 2),
    lower = length(j - 1);
  for (let i = 0; i < s.end; ++i) {
    const hip = point(s, i, j - 3),
      ankle = point(s, i, j - 1);
    const lift = upper + lower + ankle.y - hip.y;
    for (let k = 0; k < joints.length; ++k)
      if (k < j - 2 || k > j + 1) s.positions[i * s.stride + 3 * k + 1] += lift;
    ankle
      .clone()
      .addScaledVector(up, lower)
      .toArray(s.positions, i * s.stride + 3 * (j - 2));
  }
  const before = s.positions.slice();
  fitSupport(s);
  assert.deepEqual(s.positions, before);
});

test('strength blends the planted translation and keeps rigid lengths', () => {
  const s = shot({ acting: true });
  const before = s.positions.slice();
  const half = { ...s, strength: 0.5, positions: before.slice() };
  const fullReport = fitSupport(s),
    halfReport = fitSupport(half);
  assert.ok(halfReport.peak > 0 && halfReport.peak < fullReport.peak);
  for (const j of s.pads)
    for (let i = 0; i < s.end; ++i) {
      const target = point(s, i, j, before).lerp(point(s, i, j), 0.5);
      assert.ok(target.distanceTo(point(half, i, j)) < 1e-6);
      const knee = point(half, i, j - 2),
        ankle = point(half, i, j - 1);
      assert.ok(
        Math.abs(knee.distanceTo(ankle) - s.rig.joints[j - 2].p.distanceTo(s.rig.joints[j - 1].p)) < 1e-6,
      );
    }
});
