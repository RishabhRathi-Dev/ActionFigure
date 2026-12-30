import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearTrackedTip,
  applyWeaponTrack,
  softenWeaponMarks,
  weaponEvidence,
} from '../apps/studio/video-weapon.js';

function still(angle, { occluded = false, bright = false } = {}) {
  const w = 320,
    h = 240,
    pixels = new Uint8Array(w * h).fill(bright ? 25 : 210);
  const image = [];
  for (const [i, x, y] of [
    [11, 184, 70],
    [12, 136, 70],
    [23, 176, 145],
    [24, 144, 145],
    [14, 106, 146],
    [16, 160, 120],
    [18, 160, 120],
    [20, 160, 120],
  ])
    image[i] = { x: x / w, y: y / h, visibility: 1 };
  const c = Math.cos((angle * Math.PI) / 180),
    s = Math.sin((angle * Math.PI) / 180);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const reach = c * (x - 160) - s * (y - 120);
      const offset = s * (x - 160) + c * (y - 120);
      if (reach >= 4 && reach < 117 && Math.abs(offset) <= 2 && (!occluded || reach < 37 || reach > 54))
        pixels[y * w + x] = bright ? 240 : 30;
    }
  return { pixels, w, h, image };
}

function trajectory(frames) {
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) positions.set([0, 0.8, 0.6], i * 75 + 72);
  const matched = applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30 });
  const angles = frames.map((_, i) => {
    const [x, y, z] = positions.slice(i * 75 + 72, i * 75 + 75);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
    assert.ok(Math.abs(z - 0.6) < 1e-6);
    return Math.round((Math.atan2(y, x) * 180) / Math.PI) || 0;
  });
  return { matched, angles };
}

test('The grip finds a shaft of either polarity through a partial occlusion', () => {
  for (const angle of [0, 33, 117, 164, -75]) {
    const { pixels, w, h, image } = still(angle, { bright: angle > 75, occluded: true });
    const weapon = weaponEvidence(pixels, w, h, image);
    const result = trajectory([{ weapon }]);
    assert.equal(result.matched, 1);
    assert.ok(Math.abs(result.angles[0] - angle) <= 3);
    pixels.fill(100);
    assert.equal(weaponEvidence(pixels, w, h, image), undefined);
  }
});
test('Shaft search range follows the selected weapon size', () => {
  const { w, h, pixels, image } = still(0);
  for (let y = 0; y < h; y++) pixels.fill(210, y * w + 210, (y + 1) * w);
  const short = weaponEvidence(pixels, w, h, image, 'short');
  assert.ok(short?.[1] > 0.32);
  assert.equal(trajectory([{ weapon: short }]).matched, 1);
  assert.equal(trajectory([{ weapon: weaponEvidence(pixels, w, h, image, 'long') }]).matched, 0);
  assert.throws(() => weaponEvidence(pixels, w, h, image, 'unknown'), /size/);
});
test('A missing wrist, a lone contrast edge or bad pixel data cannot suggest a shaft', () => {
  const { pixels, w, h, image } = still(0);
  assert.equal(weaponEvidence(pixels, w + 1, h, image), undefined);
  assert.equal(weaponEvidence(pixels, w, h, null), undefined);
  image[16].visibility = 0;
  assert.equal(weaponEvidence(pixels, w, h, image), undefined);
  image[16].visibility = 1;
  pixels.fill(33);
  pixels.fill(221, pixels.length / 2);
  assert.equal(weaponEvidence(pixels, w, h, image), undefined);
});
test('Ambiguous ends do not reverse the weapon between strong observations', () => {
  const r = trajectory([{ weapon: [10, 0.55] }, { weapon: [192, 0.49, 12, 0.45] }, { weapon: [14, 0.54] }]);
  assert.deepEqual(r, { matched: 3, angles: [10, 12, 14] });
});
test('Bridge short missing spans on the shortest arc and keep long gaps independent', () => {
  const r = trajectory([
    { weapon: [350, 0.55] },
    {},
    { weapon: [10, 0.54] },
    {},
    {},
    {},
    {},
    {},
    { weapon: [45, 0.6] },
  ]);
  assert.equal(r.matched, 3);
  assert.deepEqual(r.angles, [-10, 0, 10, 90, 90, 90, 90, 90, 45]);
  const split = trajectory([{ weapon: [350, 0.55] }, {}, { cut: true, weapon: [10, 0.55] }]);
  assert.deepEqual(split.angles, [-10, 90, 10]);
});
test('Explicit headings override automatic observation without changing neighboring keys', () => {
  const r = trajectory([{ weaponAngle: 40 }, { weaponAngle: -30, weapon: [130, 0.6] }, { weaponAngle: 400 }]);
  assert.deepEqual(r.angles, [40, -30, 40]);
});

test('A reverse grip reverses both observation and fallback while keeping clicked headings', () => {
  const frames = [{ weapon: [0, 0.64] }, { weaponAngle: 90 }, {}, {}, {}, {}, {}, {}];
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) positions.set([0.8, 0, 0.6], i * 75 + 72);
  const matched = applyWeaponTrack({
    frames,
    positions,
    stride: 75,
    start: 0,
    end: frames.length,
    rate: 30,
    reverse: true,
  });
  assert.equal(matched, 2);
  for (let i = 0; i < frames.length; i++) {
    const [x, y, z] = positions.slice(i * 75 + 72, i * 75 + 75);
    assert.ok(Math.abs(x - (i === 1 ? 0 : -0.8)) < 1e-6);
    assert.ok(Math.abs(y - (i === 1 ? 0.8 : 0)) < 1e-6);
    assert.ok(Math.abs(z + 0.6) < 1e-6);
  }
});

test('Two hands aligned with the shaft resolve foreshortening even if the rear is brighter', () => {
  const frames = Array.from({ length: 5 }, () => ({ weapon: [180, 0.53, 0, 0.39] }));
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) {
    positions.set([0.4, 0, 0.1], i * 75 + 33);
    positions.set([0, 0, 0], i * 75 + 60);
    positions.set([0, 1, 0], i * 75 + 72);
  }
  const matched = applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30 });
  assert.equal(matched, frames.length);
  for (let i = 0; i < frames.length; i++) assert.ok(positions[i * 75 + 72] > 0.999);
});

test('Weak evidence cannot borrow confidence from the other side of a cut', () => {
  const r = trajectory([{ weapon: [0, 0.28] }, { cut: true, weapon: [0, 0.67] }]);
  assert.deepEqual(r, { matched: 1, angles: [90, 0] });
});

function gripSample(weapon, paired = false) {
  const image = [],
    world = [];
  image[16] = { x: 0.5, y: 0.5 };
  image[15] = paired ? { x: 0.7, y: 0.5 } : { x: 0.5, y: 0.8 };
  world[16] = { x: 0, y: 0, z: 0 };
  world[15] = { x: 0.4, y: 0, z: 0 };
  return { image, world, weapon };
}

test('One-hand tracking can recover a faint ray past a blurred sample only on the same end and shot', () => {
  const start = Array.from({ length: 5 }, () => gripSample([0, 0.55]));
  const run = (angle, cut = false) => trajectory([...start, { cut }, gripSample([angle, 0.24])]);
  assert.equal(run(0).matched, 6);
  assert.equal(run(0).angles.at(-1), 0);
  for (const result of [run(180), run(90), run(0, true)]) {
    assert.equal(result.matched, 5);
    assert.equal(result.angles.at(-1), 90);
  }
});

test('A free hand crossing the blade after a gap cannot flip a one-handed grip', () => {
  const frames = [
    ...Array.from({ length: 8 }, () => gripSample([180, 0.6])),
    ...Array.from({ length: 6 }, () => ({})),
    ...Array.from({ length: 3 }, () => gripSample([180, 0.55, 0, 0.35], true)),
  ];
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) {
    positions.set(i < 14 ? [0, 0.4, 0] : [0.4, 0, 0], i * 75 + 33);
    positions.set([0, 1, 0], i * 75 + 72);
  }
  const matched = applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30 });
  assert.equal(matched, 11);
  assert.equal(positions.at(-3), -1);
});

test('A visible two-hand grip can correct a wide projected wrist offset in the fitted pose', () => {
  const frames = Array.from({ length: 8 }, () => gripSample([180, 0.54, 0, 0.4], true));
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) {
    positions.set([0.3, 0.25, 0], i * 75 + 33);
    positions.set([0, 1, 0], i * 75 + 72);
  }
  const matched = applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30 });
  assert.equal(matched, frames.length);
  for (let i = 0; i < frames.length; i++) assert.equal(positions[i * 75 + 72], 1);
});

test('A consistent two-hand thumb direction can identify a reversed grip and respects the override', () => {
  const image = [],
    world = [];
  for (const offset of [0, 1]) {
    const x = offset ? -0.2 : 0.2;
    image[15 + offset] = { x: 0.5 + x, y: 0.5, visibility: 1 };
    world[15 + offset] = { x, y: 0, z: 0, visibility: 1 };
    world[17 + offset] = { x: x + 0.02, y: 0.07, z: 0, visibility: 1 };
    world[19 + offset] = { x: x - 0.02, y: 0.07, z: 0, visibility: 1 };
    world[21 + offset] = { x: x - 0.04, y: 0.06, z: 0, visibility: 1 };
  }
  const frames = Array.from({ length: 10 }, () => ({ image, world, weapon: [0, 0.62, 180, 0.45] }));
  for (const reverse of [false, true]) {
    const positions = new Float32Array(frames.length * 75);
    for (let i = 0; i < frames.length; i++) {
      positions.set([0.4, 0, 0], i * 75 + 33);
      positions.set([1, 0, 0], i * 75 + 72);
    }
    assert.equal(
      applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30, reverse }),
      10,
    );
    for (let i = 0; i < frames.length; i++) assert.equal(positions[i * 75 + 72], reverse ? 1 : -1);
  }
});

function pins(angles, marked, cut = -1) {
  const frames = angles.map((a, i) => ({ cut: i === cut, weaponAngle: marked.includes(i) ? a : undefined }));
  const positions = new Float32Array(frames.length * 75);
  for (const [i, angle] of angles.entries()) {
    positions.set([Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180), 0], 75 * i + 72);
  }
  const axis = (i) => positions.slice(75 * i + 72, 75 * i + 75);
  const expected = marked.map(axis);
  softenWeaponMarks({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30 });
  assert.deepEqual(marked.map(axis), expected);
  for (let i = 0; i < frames.length; i++) assert.ok(Math.abs(Math.hypot(...axis(i)) - 1) < 1e-6);
  return {
    axis,
    arc: (i) =>
      Math.acos(
        Math.min(
          1,
          Math.max(
            -1,
            axis(i).reduce((dot, x, j) => dot + x * axis(i - 1)[j], 0),
          ),
        ),
      ),
  };
}
test('A clicked opposite heading preserves both ends of an existing swing without a one-sample flip', () => {
  const angles = [0, 0, 0, 0, 0, 0, 0, 180, 0, 0, 0, 0, 0, 0, 0];
  const { axis, arc } = pins(angles, [7]);
  for (let i = 1; i < angles.length; i++) assert.ok(arc(i) <= 16 / 30 + 1e-6);
  for (const i of [0, 1, 13, 14]) assert.deepEqual(axis(i), new Float32Array([1, 0, 0]));
});
test('Close corrections follow the shortest arc. Identical automatic frames between reachable pins survive.', () => {
  const { axis, arc } = pins([0, 90, 180, 180, 0, 0, 20, 0], [0, 2, 3, 4, 5, 7]);
  assert.ok(Math.abs(arc(1) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(arc(2) - Math.PI / 2) < 1e-6);
  assert.ok(axis(6)[1] > 0.3);
});
test('A manual weapon heading cannot change the neighbouring take, even at a clip edge', () => {
  const { axis, arc } = pins([0, 0, 0, 0, 180, 0, 0], [4], 3);
  for (const i of [0, 1, 2]) assert.deepEqual(axis(i), new Float32Array([1, 0, 0]));
  for (const i of [4, 5, 6]) assert.ok(arc(i) <= 16 / 30 + 1e-6);
});

test('a low attachment retains the marked screen angle through vertical without a depth flip', () => {
  for (const front of [false, true]) {
    const rig = { prop: { joint: 0, length: 1.35 } };
    const positions = new Float32Array(6 * 4);
    const angles = [0, -1.36, -1.77, 0];
    const depth = front ? 0 : 2;
    for (const [i, a] of angles.entries()) {
      const z = i === 2 ? -0.01 : 0.02,
        visible = Math.sqrt(1 - z * z);
      positions.set([0, 0.25, 0], 6 * i);
      positions[6 * i + 3 + depth] = z;
      positions[6 * i + 5 - depth] = visible * Math.cos(a);
      positions[6 * i + 4] = visible * Math.sin(a);
    }
    assert.equal(clearTrackedTip({ positions, rig, stride: 6, start: 0, end: 4 }, front), 2);
    for (const [i, a] of angles.entries()) {
      const [x, y, z] = positions.slice(6 * i + 3, 6 * i + 6);
      assert.ok(Math.abs(Math.atan2(y, front ? z : x) - a) < 1e-6);
      assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
      assert.ok(0.25 + 1.35 * y > -1e-6);
      assert.ok((front ? x : z) > 0);
    }
  }
});

test('a short clearance fit respects the clip edges and a shaft along the camera axis', () => {
  const rig = { prop: { joint: 0, length: 1 } };
  const positions = Float32Array.from([
    0, 0.2, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1e-12, 1, 0, 0.2, 0, 0, -1, 0,
  ]);
  const snapshot = positions.slice();
  assert.equal(clearTrackedTip({ positions, rig, stride: 6, start: 1, end: 3, rate: 30 }, false), 1);
  assert.equal(positions[10], 0);
  assert.equal(positions[11], 1);
  assert.ok(positions[16] >= 0);
  assert.equal(Math.abs(positions[17]), 1);
  assert.deepEqual(positions.slice(0, 6), snapshot.slice(0, 6));
  assert.deepEqual(positions.slice(18), snapshot.slice(18));
});

test('A cropped second wrist cannot reverse a visible one-hand shaft', () => {
  const image = [],
    world = [];
  image[15] = { x: -0.15, y: 0.5, z: 0, visibility: 1 };
  image[16] = { x: 0.65, y: 0.5, z: 0, visibility: 1 };
  world[15] = { x: -0.35, y: 0, z: 0, visibility: 1 };
  world[16] = { x: 0.2, y: 0, z: 0, visibility: 1 };
  const frames = Array.from({ length: 12 }, () => ({ image, world, weapon: [0, 0.4] }));
  const positions = new Float32Array(frames.length * 75);
  for (let i = 0; i < frames.length; i++) {
    positions.set([0, 0.5, 0], i * 75 + 33);
    positions.set([1, 0, 0], i * 75 + 72);
  }
  applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30, aspect: 16 / 9 });
  for (let i = 0; i < frames.length; i++) assert.equal(positions[i * 75 + 72], 1);
});

test('A low socket can clear the floor through a change of depth without reversing the shaft', () => {
  const rig = { prop: { joint: 0, length: 1 } },
    positions = new Float32Array(22 * 6);
  for (let i = 0; i < 22; i++) {
    const heading = 0.1 * (i - 10),
      tilt = 1.2 * Math.tanh(0.3 * (i - 11));
    positions.set(
      [0, 0.3, 0, Math.sin(heading) * Math.cos(tilt), -Math.cos(heading) * Math.cos(tilt), Math.sin(tilt)],
      i * 6,
    );
  }
  clearTrackedTip({ rig, stride: 6, positions, start: 0, end: 22, rate: 30 });
  for (let k = 3; k < positions.length; k += 6) {
    const [x, y, z] = positions.subarray(k, k + 3);
    assert.ok(y >= -0.300001);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
    assert.ok(Math.abs(Math.atan2(x, -y) - 0.1 * ((k - 3) / 6 - 10)) < 1e-6);
    if (k > 3) assert.ok(x * positions[k - 6] + y * positions[k - 5] + z * positions[k - 4] > Math.cos(0.75));
  }
});
