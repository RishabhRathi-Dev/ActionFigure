import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { packLandmarks } from '../apps/studio/retarget.js';
import { planContacts, planTargetContacts, stabilizeContacts } from '../apps/studio/video-contacts.js';

// Build two rigid legs with independent camera observations. Include an
// optional prop axis after the 24 joints to expose any stride mistakes.
const leg = 0.46;
function shot({
  count = 31,
  rate = 30,
  prop = false,
  lift = () => 0,
  drift = (i) => 0.04 * Math.sin(i),
} = {}) {
  const stride = prop ? 75 : 72;
  const positions = new Float32Array(count * stride);
  const length = Array(24).fill(leg);
  const frames = Array.from({ length: count }, (_, i) => {
    const image = [];
    for (const [j, id, x] of [
      [5, 27, -0.15],
      [14, 28, 0.15],
    ]) {
      image[id] = { x: 0.5 + x, y: 0.8, z: 0, visibility: 1 };
      const dx = drift(i),
        y = lift(i),
        z = dx * 0.5;
      const bend = Math.sqrt(leg ** 2 - (0.84 ** 2 + dx ** 2) / 4);
      positions.set(
        [
          x,
          y + 0.92,
          z,
          x + dx / 2,
          y + 0.5,
          z + bend,
          x + dx,
          y + 0.08,
          z,
          x + dx,
          y,
          z,
          x + dx,
          y + 0.01,
          z + 0.15,
        ],
        i * stride + (j - 2) * 3,
      );
    }
    if (prop) positions.set([1, 0, 0], i * stride + 72);
    return { image };
  });
  return { frames, aspect: 16 / 9, positions, stride, start: 0, end: count, rate, length };
}
const point = (s, i, j, p = s.positions) => new Vector3().fromArray(p, i * s.stride + 3 * j);
function unchanged(s, before, start, end) {
  const range = (p) => p.subarray(start * s.stride, end * s.stride);
  assert.deepEqual(range(s.positions), range(before));
}

const core = new Core(readFileSync('build/studio.wasm'));
function targetShot(species, custom = false, acting = false) {
  const take = custom ? newSkeleton(core, species, 'Renamed', true) : fresh(species);
  if (custom) {
    take.design.size = species % 2 ? 0.5 : 2;
    for (const [i, bone] of take.design.bones.entries()) bone.name = 'Joint ' + i;
  }
  core.load({ ...take, acting });
  const rig = core.stance();
  const stride = (rig.joints.length + Number(acting)) * 3;
  const end = 31;
  const positions = new Float32Array(stride * end);
  const frames = Array.from({ length: end }, (_, i) => {
    const image = [];
    for (const id of [27, 28, 15, 16]) image[id] = { x: 0.45, y: 0.8, z: 0, visibility: 1 };
    for (const [j, joint] of rig.joints.entries()) joint.p.toArray(positions, i * stride + 3 * j);
    if (acting) rig.prop.axis.toArray(positions, (i + 1) * stride - 3);
    return { image };
  });
  return { rig, frames, positions, stride, start: 0, end, rate: 30, aspect: 16 / 9 };
}

test('all stock and pruned rigs anchor each true pad in solver order with or without a prop', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const s = targetShot(species, custom, acting);
        const pads = s.rig.joints.filter((b) => b.foot);
        assert.equal(pads.length, species < 2 ? 2 : 4);
        if (custom && species < 2) assert.ok(s.rig.joints[11].foot);
        const width = 5 * pads.length;
        for (const frame of s.frames) frame.image = packLandmarks(frame.image);
        const original = s.positions.slice();
        const anchors = planTargetContacts(s);
        assert.ok(anchors instanceof Float64Array);
        assert.equal(anchors.length, width * s.end);
        assert.ok(anchors.every(Number.isFinite));
        for (let i = 0; i < s.end; ++i)
          for (const [slot, pad] of pads.entries()) {
            const k = i * width + slot * 5;
            assert.equal(anchors[k + 4], 1);
            assert.ok(Math.abs(anchors[k] - pad.p.x) < 1e-6);
            assert.ok(Math.abs(anchors[k + 1] - pad.p.z) < 1e-6);
            assert.ok(Math.abs(Math.hypot(anchors[k + 2], anchors[k + 3]) - 1) < 1e-10);
          }
        if (species === 0 && !custom) assert.deepEqual(anchors, planContacts(s));
        assert.deepEqual(s.positions, original);
      }
});

const firstWeights = (anchors) => [4, 9, 14, 19].map((j) => anchors[j]);

test('a trimmed custom quadruped settles pad jitter independently on either side of a cut', () => {
  const s = targetShot(2, true, true);
  s.start = 4;
  s.end = 28;
  const cut = 14;
  s.frames[cut].cut = true;
  const pads = s.rig.joints.filter((b) => b.foot);
  const width = 5 * pads.length;
  for (let i = 0; i < s.frames.length; ++i) {
    const dx = (i < cut ? 0 : 0.5) + (i % 2 ? -0.01 : 0.01);
    for (let j = 0; j < s.rig.joints.length; ++j) s.positions[i * s.stride + 3 * j] += dx;
  }
  const original = s.positions.slice();
  const anchors = planTargetContacts(s);
  for (const [start, end] of [
    [s.start, cut],
    [cut, s.end],
  ]) {
    const part = planTargetContacts({ ...s, start, end });
    assert.deepEqual(anchors.subarray((start - s.start) * width, (end - s.start) * width), part);
    for (let i = 0; i < end - start; ++i)
      for (const [slot, pad] of pads.entries()) {
        const k = i * width + 5 * slot;
        assert.equal(part[k + 4], 1);
        assert.ok(Math.abs(part[k] - (pad.p.x + (start === cut ? 0.5 : 0))) < 0.0001);
      }
  }
  assert.deepEqual(s.positions, original);
});

test('a quadruped can follow arm motion or contralateral foot motion, and releases all pads in flight', () => {
  const s = targetShot(3, true, true);
  for (const [i, frame] of s.frames.entries()) {
    frame.image[15].visibility = 0.1;
    frame.image[28].x += 0.015 * i;
  }
  for (let i = 10; i < 16; ++i)
    for (let j = 0; j < s.rig.joints.length; ++j) s.positions[i * s.stride + j * 3 + 1] += 0.05;
  assert.deepEqual(firstWeights(planTargetContacts(s)), [1, 0, 0, 1]);
  const landmarks = [27, 28, 28, 27];
  for (const frame of s.frames) delete frame.image[16];
  assert.deepEqual(firstWeights(planTargetContacts(s)), [1, 0, 0, 0]);
  const anchors = planTargetContacts({ ...s, landmarks });
  assert.deepEqual(firstWeights(anchors), [1, 0, 0, 1]);
  assert.ok(anchors.subarray(10 * 20, 16 * 20).every((x) => x === 0));
  assert.deepEqual(firstWeights(anchors.subarray(16 * 20)), [1, 0, 0, 1]);
});

test('an elevated paw is compared with target reach rather than a fixed metre threshold', () => {
  for (const species of [2, 4]) {
    const s = targetShot(species);
    for (let i = 0; i < s.end; ++i)
      for (const j of [10, 11, 12]) s.positions[i * s.stride + j * 3 + 1] += 0.015;
    assert.deepEqual(firstWeights(planTargetContacts(s)), [1, species === 2 ? 0 : 1, 1, 1]);
  }
});

test('marker contacts require a visible, reliable endpoint on the indicated leg', () => {
  const s = { ...targetShot(5, true), marker: 11, markerHeight: 450 };
  for (const [i, frame] of s.frames.entries()) {
    delete frame.image;
    frame.pair = [
      { x: 180 + i * 2, y: 160 },
      { x: 200, y: 300, confidence: 1 },
    ];
  }
  for (const marker of [10, 11, 12])
    assert.deepEqual(firstWeights(planTargetContacts({ ...s, marker })), [0, 1, 0, 0]);
  assert.ok(planTargetContacts({ ...s, marker: 2 }).every((x) => x === 0));
  for (const [i, frame] of s.frames.entries()) {
    if (i < 10) frame.pair[1].confidence = 0.3;
    else if (i < 20) frame.pair[1].x = 820;
    else frame.pair[1].x += i * 4;
  }
  assert.ok(planTargetContacts(s).every((x) => x === 0));
  assert.throws(() => planTargetContacts({ ...s, markerHeight: 0 }), /target contact/);
  assert.throws(() => planTargetContacts({ ...s, stride: s.stride + 3 }), /target contact/);
  assert.throws(() => planTargetContacts({ ...s, landmarks: [27, 28] }), /target support/);
});

test('a half turn through the angle wrap keeps a continuous unit toe heading', () => {
  const angles = [90, 90, 90, 90, 150, 210, 270, 270, 270, 270];
  const s = shot({ count: angles.length, drift: () => 0 });
  for (const [i, degrees] of angles.entries()) {
    const a = (degrees * Math.PI) / 180;
    const toe = point(s, i, 6).add(new Vector3(0.15 * Math.cos(a), 0.01, 0.15 * Math.sin(a)));
    toe.toArray(s.positions, i * s.stride + 21);
  }
  const anchors = planContacts(s);
  for (let i = 0; i < s.end; i++) {
    const k = i * 10;
    assert.equal(anchors[k + 4], 1);
    const x = anchors[k + 2],
      z = anchors[k + 3];
    assert.ok(Math.abs(Math.hypot(x, z) - 1) < 1e-10);
    // The symmetric hold has a mean heading of 180 degrees.
    assert.ok(x < -Math.cos((5 * Math.PI) / 180));
    if (i) assert.ok(x * anchors[k - 8] + z * anchors[k - 7] > Math.cos((2 * Math.PI) / 180));
  }
});

test('planning at explicit cuts is identical to solving each independent range', () => {
  for (const prop of [false, true]) {
    const s = shot({ prop, drift: (i) => (i < 13 ? 0 : 0.2) });
    s.start = 4;
    s.end = 28;
    s.frames[13].cut = true;
    s.frames[14].cut = true;
    const planned = planContacts(s);
    for (const [start, end] of [
      [4, 13],
      [13, 14],
      [14, 28],
    ]) {
      const part = planContacts({ ...s, start, end });
      assert.deepEqual(planned.subarray(10 * (start - s.start), 10 * (end - s.start)), part);
      if (end - start === 1) assert.ok(part.every((v) => v === 0));
      else assert.equal(part[4], 1);
    }
  }
});

test('a visible toe can turn around a planted pad without snapping on release', () => {
  const s = shot({ count: 12, drift: () => 0 });
  const angles = [0, 0, 0, 0, -30, -60, -90, -120, -150, -180, -210, -210];
  for (const [i, degrees] of angles.entries()) {
    const angle = (degrees * Math.PI) / 180;
    const toe = point(s, i, 6).add(new Vector3(0.15 * Math.cos(angle), 0, 0.15 * Math.sin(angle)));
    toe.toArray(s.positions, i * s.stride + 21);
    const image = s.frames[i].image;
    if (i >= 8) image[27].x += (i - 7) * 0.01;
    image[31] = { ...image[27], x: image[27].x + 0.03 * Math.cos(angle) };
  }
  const anchors = planContacts(s);
  assert.equal(anchors[74], 1);
  assert.ok(anchors[84] < 1);
  const yaw = (i) => Math.atan2(anchors[10 * i + 3], anchors[10 * i + 2]);
  assert.ok(yaw(7) < -Math.PI / 2);
  for (let i = 1; i <= 8; ++i) assert.ok(Math.cos(yaw(i) - yaw(i - 1)) > Math.cos(Math.PI / 4));
});

test('a raised hidden foot cannot inherit a plant while the other foot supports the body', () => {
  const s = shot();
  const i = 8;
  for (const joint of [5, 6, 7]) s.positions[i * s.stride + joint * 3 + 1] += 0.28;
  s.frames[i].image[27].visibility = 0;
  const anchors = planContacts(s);
  assert.equal(anchors[(i - 1) * 10 + 4], 1);
  assert.equal(anchors[i * 10 + 4], 0);
  assert.equal(anchors[i * 10 + 9], 1);
  assert.equal(anchors[(i + 1) * 10 + 4], 1);
});

test('one noisy ankle interval between holds releases smoothly but a visible step keeps its travel', () => {
  for (const prop of [false, true]) {
    const s = shot({ prop, drift: (i) => (i < 15 ? 0 : 0.1) });
    const before = s.positions.slice();
    for (const frame of s.frames.slice(15)) {
      frame.image[27].x += 0.006;
      frame.image[28].x += 0.05;
    }
    const anchors = planContacts(s);
    const travel = (slot) =>
      Math.hypot(anchors[150 + slot] - anchors[140 + slot], anchors[151 + slot] - anchors[141 + slot]);
    assert.ok(travel(0) < 0.004);
    assert.ok(Math.abs(travel(5) - Math.hypot(0.1, 0.05)) < 1e-5);
    assert.deepEqual(s.positions, before);
  }
});

test('a long plant shares an excessive correction instead of clipping one key in isolation', () => {
  const s = shot({ drift: (i) => (i === 14 ? 0.2 : 0) });
  const anchors = planContacts(s);
  const pad = point(s, 14, 6);
  const residual = Math.hypot(anchors[140] - pad.x, anchors[141] - pad.z);
  // The native limiter accepts 18 cm on this leg. The outlier should
  // need under one additional centimetre, with no snap at either edge.
  assert.ok(residual < 0.19);
  for (const k of [130, 150])
    assert.ok(Math.hypot(anchors[140] - anchors[k], anchors[141] - anchors[k + 1]) < 0.001);
  assert.ok(anchors.every(Number.isFinite));
});

test('stationary ankles settle without stretching either leg or changing foot orientation, root or prop', () => {
  for (const rate of [6, 12, 30]) {
    const s = shot({ rate, prop: rate === 30, count: 4 * rate + 1 });
    for (const frame of s.frames) frame.image = packLandmarks(frame.image);
    const before = s.positions.slice();
    stabilizeContacts(s);
    assert.notDeepEqual(s.positions, before);
    for (let i = 0; i < s.end; i++) {
      for (const j of [5, 14]) {
        const hip = point(s, i, j - 2),
          knee = point(s, i, j - 1),
          ankle = point(s, i, j);
        assert.deepEqual(hip, point(s, i, j - 2, before));
        assert.ok(Math.abs(hip.distanceTo(knee) - leg) < 1e-6);
        assert.ok(Math.abs(knee.distanceTo(ankle) - leg) < 1e-6);
        assert.ok(ankle.distanceTo(point(s, 0, j)) < 1e-6);
        assert.equal(ankle.y, point(s, i, j, before).y);
        for (const k of [j + 1, j + 2]) {
          const original = point(s, i, k, before).sub(point(s, i, j, before));
          assert.ok(point(s, i, k).sub(ankle).distanceTo(original) < 1e-6);
        }
      }
      assert.deepEqual(point(s, i, 0), point(s, i, 0, before));
      if (s.stride === 75) assert.deepEqual(point(s, i, 24), point(s, i, 24, before));
    }
  }
});

test('fast steps, continuous slow steps, missing, occluded and cropped ankles are never planted', () => {
  for (const speed of [0.3, 0.075]) {
    const s = shot();
    for (const [i, frame] of s.frames.entries()) {
      frame.image[27].x += (speed * i) / (s.rate * s.aspect);
      if (i < 10) frame.image[28].visibility = 0.2;
      else if (i < 20) frame.image[28].y = 1.01;
      else delete frame.image[28];
    }
    const before = s.positions.slice();
    stabilizeContacts(s);
    unchanged(s, before, 0, s.end);
  }
});

test('supports release before flight and reacquire after landing with no cross-shot correction', () => {
  const s = shot({ count: 50, lift: (i) => (i >= 16 && i < 24 ? 0.25 : 0) });
  s.start = 4;
  s.end = 46;
  s.frames[34].cut = true;
  const before = s.positions.slice();
  stabilizeContacts(s);
  unchanged(s, before, 0, 4);
  unchanged(s, before, 15, 25);
  unchanged(s, before, 33, 35);
  unchanged(s, before, 46, 50);
  for (const i of [7, 28, 42]) assert.ok(point(s, i, 5).distanceTo(point(s, i, 5, before)) > 1e-3);
});

test('an unreachable anchor leaves a fully or nearly extended leg unchanged', () => {
  const s = shot({ drift: (i) => (i === 15 ? 0 : 0.1) });
  const offset = 15 * s.stride + 9;
  s.positions.set([-0.15, 1, 0, -0.15, 0.54, 0], offset);
  const half = Math.sqrt(leg ** 2 - 0.001 ** 2);
  s.positions.set([0.15, 0.08 + 2 * half, 0, 0.15, 0.08 + half, 0.001], offset + 27);
  const before = s.positions.slice();
  stabilizeContacts(s);
  assert.ok(s.positions.every(Number.isFinite));
  unchanged(s, before, 15, 16);
});

test('a small reachable shift cannot bend an almost straight knee backwards', () => {
  const s = shot({ drift: (i) => (i === 15 ? 0.14 : 0.07) });
  const hip = point(s, 15, 3),
    ankle = point(s, 15, 5);
  hip.y = ankle.y + Math.sqrt(4 * (leg ** 2 - 0.01 ** 2) - 0.14 ** 2);
  const axis = ankle.clone().sub(hip);
  const bend = new Vector3(axis.y, -axis.x, 0).setLength(0.01);
  const knee = hip.clone().lerp(ankle, 0.5).add(bend);
  hip.toArray(s.positions, 15 * s.stride + 9);
  knee.toArray(s.positions, 15 * s.stride + 12);
  stabilizeContacts(s);
  const newAxis = point(s, 15, 5).sub(hip);
  const newBend = point(s, 15, 4).sub(hip).projectOnPlane(newAxis);
  assert.ok(newBend.dot(bend) > 0);
});

test('Stationary holds on both sides of a low shuffle cannot erase the moving interval', () => {
  for (const rate of [12, 24, 30])
    for (const repeat of [1, 2])
      for (const lift of [0, 0.01]) {
        const phase = (i) => Math.min(1, Math.max(0, (Math.floor(i / repeat) * repeat - rate) / rate));
        const s = shot({
          count: 3 * rate + 1,
          rate,
          drift: (i) => 0.16 * phase(i),
          lift: (i) => lift * Math.sin(phase(i) * Math.PI),
        });
        for (const [i, f] of s.frames.entries()) f.image[27].x += (0.08 * phase(i)) / s.aspect;
        const before = s.positions.slice();
        stabilizeContacts(s);
        const anchors = planContacts(s);
        for (let i = rate; i <= 2 * rate; i++) {
          assert.ok(point(s, i, 6).distanceTo(point(s, i, 6, before)) < 1e-6);
          if (anchors[i * 10 + 4] > 0) assert.ok(Math.abs(anchors[i * 10] - point(s, i, 6).x) < 0.002);
        }
        assert.equal(anchors[4], 1);
        assert.equal(anchors[(s.end - 1) * 10 + 4], 1);
        assert.ok(anchors[Math.round(1.5 * rate) * 10 + 4] < 0.1);
      }
});
