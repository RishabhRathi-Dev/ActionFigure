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

function reversedHands() {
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
  return { image, world };
}

test('A visible grip and forearm agree on the end while fitted hands overlap', () => {
  for (const reverse of [true, false])
    for (const visible of [true, false]) {
      const frames = Array.from({ length: 11 }, () => ({ ...reversedHands(), weapon: [0, 0.65] }));
      // In a reverse grip the left wrist is behind the tip. The arm and
      // strong directed ray together can overcome the neighbouring poses.
      const middle = frames[5];
      middle.weapon = [180, 0.48, 0, 0.19];
      middle.image[14] = { x: 0.56, y: 0.5, visibility: Number(visible) };
      const positions = new Float32Array(75 * frames.length);
      for (let j = 0; j < frames.length; j++) positions.set([1, 0, 0], j * 75 + 72);
      applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30, reverse });
      for (let i = 0; i < frames.length; i++)
        assert.equal(positions[i * 75 + 72], (reverse ? -1 : 1) * (i === 5 && visible ? -1 : 1));
    }
});

test('An isolated pommel ray has less weight between two confirmed sightings', () => {
  for (const reverse of [false, true]) {
    const frames = Array.from({ length: 11 }, () => ({ ...reversedHands(), weapon: [180, 0.65] }));
    frames[5].weapon = [0, 0.6];
    // The image and fitted hands overlap only at the middle sample.
    frames[5].image[15] = frames[5].image[16];
    const run = () =>
      shaftSequence(frames, {
        reverse,
        prior: [-1, 0, 0],
        wrists: (i) => (i === 5 ? [0, 0, 0] : [0.4, 0, 0]),
      });
    assert.equal(run().x(5), reverse ? 1 : -1);
    frames[5].weaponAngle = 0;
    assert.equal(run().x(5), 1);
  }
});

test('A consistent two-hand thumb direction can identify a reversed grip and respects the override', () => {
  const { image, world } = reversedHands();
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

test('a long low-socket turn keeps its projected motion and crosses depth without snapping', () => {
  const rig = { prop: { joint: 0, length: 1 } };
  const phase = (i) => Math.max(-15, Math.min(15, i - 24));
  for (const height of [0.2, 0.3]) {
    const positions = new Float32Array(49 * 6);
    for (let i = 0; i < 49; i++) {
      const heading = 0.1 * phase(i),
        tilt = 1.3 * Math.tanh(0.35 * phase(i));
      positions.set(
        [
          0,
          height,
          0,
          Math.sin(heading) * Math.cos(tilt),
          -Math.cos(heading) * Math.cos(tilt),
          Math.sin(tilt),
        ],
        i * 6,
      );
    }
    assert.ok(clearTrackedTip({ rig, stride: 6, positions, start: 0, end: 49, rate: 30 }) > 0);
    assert.ok(positions[5] < 0 && positions.at(-1) > 0);
    for (let i = 0; i < 49; i++) {
      const p = 6 * i + 3,
        [x, y, z] = positions.subarray(p, p + 3);
      assert.ok(height + y > -1e-6);
      assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
      assert.ok(Math.abs(Math.atan2(x, -y) - 0.1 * phase(i)) < 1e-6);
      if (i) assert.ok(x * positions[p - 6] + y * positions[p - 5] + z * positions[p - 4] > Math.cos(0.8));
    }
  }
});

test('A one-handed gap follows the holding arm, without counting estimates as visible rays', () => {
  const frames = Array.from({ length: 15 }, (_, i) => {
    const frame = gripSample(i < 5 ? [0, 0.62] : undefined);
    frame.image[14] = { x: 0.3, y: 0.5 };
    return frame;
  });
  frames[8].weapon = [20, 0.22, 170, 0.23];
  frames[9].image[14].visibility = 0;
  frames[10].image[16].x = 1.01;
  frames[11].image[14].x = 0.49;
  frames[12].weaponAngle = 90;
  frames[13].cut = true;
  for (const reverse of [false, true]) {
    const positions = new Float32Array(frames.length * 75);
    for (let i = 0; i < frames.length; i++) positions.set([-0.8, 0, 0.6], i * 75 + 72);
    assert.equal(
      applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate: 30, reverse }),
      6,
    );
    const sign = reverse ? -1 : 1;
    for (let i = 0; i < frames.length; i++) {
      const [x, y, z] = positions.slice(75 * i + 72, 75 * i + 75);
      const degrees = Math.round((Math.atan2(y * sign, x * sign) * 180) / Math.PI);
      if (i === 12) assert.ok(y > 0.79);
      else if (i === 8) assert.equal(degrees, 20);
      else if (i >= 9) assert.equal(Math.abs(degrees), 180);
      else assert.ok(Math.abs(degrees) === 0);
      assert.ok(Math.abs(z - 0.6 * sign) < 1e-6);
    }
  }
});

test('Repeated aligned holding-arm and shaft evidence can release a reversed grip after a hand swap', () => {
  const create = (visible, reverse = false, rate = 30, cropped = false) => {
    const frames = Array.from({ length: 20 }, (_, i) => {
      const frame = gripSample(i < 10 ? [180, 0.61] : i < 15 ? undefined : [0, 0.64], true);
      if (cropped && i >= 15) frame.image[15].x = 1.3;
      frame.image[14] = { x: 0.3, y: 0.5, visibility: i >= 15 && i < 15 + visible ? 1 : 0 };
      for (const side of [0, 1]) {
        const x = frame.world[15 + side].x;
        frame.world[17 + side] = { x: x + 0.02, y: 0.07, z: 0 };
        frame.world[19 + side] = { x: x - 0.02, y: 0.07, z: 0 };
        frame.world[21 + side] = { x: x - 0.04, y: 0.06, z: 0 };
      }
      return frame;
    });
    const positions = new Float32Array(frames.length * 75);
    for (let i = 0; i < frames.length; i++) {
      positions.set([0.4, 0, 0], 75 * i + 33);
      positions.set([1, 0, 0], 75 * i + 72);
    }
    assert.equal(
      applyWeaponTrack({ frames, positions, stride: 75, start: 0, end: frames.length, rate, reverse }),
      15,
    );
    assert.equal(positions[72], reverse ? 1 : -1);
    return positions.at(-3);
  };
  assert.equal(create(2), -1);
  assert.equal(create(5), 1);
  assert.equal(create(5, false, 10), 1);
  assert.equal(create(5, false, 30, true), -1);
  assert.equal(create(5, true), -1);
});

test('A long gap preserves a perpendicular one-handed guard without line evidence', () => {
  const frames = Array.from({ length: 20 }, (_, i) => {
    // Separate the free hand horizontally from the upright shaft.
    const frame = gripSample(i < 5 ? [90, 0.55] : undefined, true);
    frame.image[14] = { x: 0.3, y: 0.5 };
    return frame;
  });
  const { matched, angles } = trajectory(frames);
  assert.equal(matched, 5);
  assert.ok(angles.every((a) => a === 90));
});

function shaftSequence(frames, { rate = 30, reverse = false, prior = [0, 1, 0], wrists } = {}) {
  const positions = new Float32Array(frames.length * 75);
  frames.forEach((_, i) => {
    positions.set(typeof prior === 'function' ? prior(i) : prior, 75 * i + 72);
    if (wrists) positions.set(wrists(i), 75 * i + 33);
  });
  const matched = applyWeaponTrack({
    frames,
    positions,
    stride: 75,
    start: 0,
    end: frames.length,
    rate,
    reverse,
  });
  return { matched, x: (i) => positions[75 * i + 72], y: (i) => positions[75 * i + 73] };
}

test('An extended sleeve is not a blade, but a sustained backswing, strong tip and edits survive', () => {
  const frames = Array.from({ length: 20 }, (_, i) => {
    const f = gripSample(i < 6 ? [0, 0.61] : i === 12 ? [180, 0.32] : undefined);
    f.image[14] = { x: 0.35, y: 0.5 };
    f.image[12] = { x: 0.2, y: 0.5 };
    return f;
  });
  const free = shaftSequence(frames);
  assert.equal(free.matched, 6);
  assert.equal(free.x(12), 1);
  frames[12].weapon = [180, 0.6];
  assert.equal(shaftSequence(frames).x(12), -1);
  for (const i of [11, 12, 13]) frames[i].weapon = [180, 0.32];
  assert.equal(shaftSequence(frames).x(12), -1);
  frames[12].weaponAngle = 90;
  assert.equal(shaftSequence(frames).y(12), 1);
});

test('A short gap between strikes follows only continuous directed evidence, respecting reverse, cuts and sleeves', () => {
  for (const reverse of [true, false]) {
    const frames = Array.from({ length: 16 }, (_, i) => gripSample([0, i < 5 || i > 10 ? 0.62 : 0.18]));
    const result = shaftSequence(frames, { reverse });
    assert.equal(result.matched, 10);
    assert.equal(result.x(8), reverse ? -1 : 1);
    frames[7].weapon = [180, 0.18];
    assert.equal(Math.abs(shaftSequence(frames, { reverse }).x(8)), 0);
    frames[7].weapon = [0, 0.18];
    frames[8].cut = true;
    assert.equal(Math.abs(shaftSequence(frames, { reverse }).x(8)), 0);
    frames[8].cut = false;
    for (const f of frames) {
      f.image[14] = { x: 0.65, y: 0.5 };
      f.image[12] = { x: 0.8, y: 0.5 };
    }
    assert.equal(shaftSequence(frames, { reverse, prior: [-1, 0, 0] }).x(8), reverse ? 1 : -1);
  }
});

test('Projected wrist order supports a two-hand crossing but never borrows an off-screen wrist', () => {
  const frames = Array.from({ length: 12 }, (_, i) => gripSample(i < 8 ? [0, 0.55] : [180, 0.4], true));
  const wrists = (i) => (i < 8 ? [0.4, 0, 0] : [0, 0.22, 0]);
  assert.equal(shaftSequence(frames, { wrists }).x(11), 1);
  for (const f of frames.slice(8)) f.image[15].x = 1.1;
  assert.equal(shaftSequence(frames, { wrists }).x(11), -1);
});

test('A side-on reach can reject the free-hand fallback only with valid arm depth', () => {
  const frames = Array.from({ length: 12 }, (_, i) => {
    const f = gripSample(i < 8 ? [180, 0.54] : undefined);
    f.image[14] = { x: 0.35, y: 0.5 };
    f.image[12] = { x: 0.2, y: 0.5 };
    f.image[24] = { x: 0.2, y: 0.8 };
    f.world[14] = { x: -0.2, y: 0, z: 0 };
    return f;
  });
  const options = { prior: [-1, 0, 0] };
  assert.equal(shaftSequence(frames, options).x(9), 1);
  frames[9].world[14].visibility = 0;
  assert.equal(shaftSequence(frames, options).x(9), -1);
  frames[9].world[14] = { x: -0.02, y: 0, z: 0.2 };
  assert.equal(shaftSequence(frames, options).x(9), -1);
});

test('A briefly hidden wrist can connect matching strikes without overriding marks or longer gaps', () => {
  const make = (lost = 5, score = 0.62) =>
    Array.from({ length: 12 + lost }, (_, i) => {
      const hidden = i >= 6 && i < 6 + lost;
      const f = gripSample(hidden ? undefined : [0, score]);
      if (hidden) f.image[16].visibility = 0;
      return f;
    });
  const frames = make();
  for (const reverse of [true, false]) {
    const result = shaftSequence(frames, { reverse });
    assert.equal(result.matched, 12);
    assert.equal(result.x(8), reverse ? -1 : 1);
  }
  assert.equal(shaftSequence(make(9)).y(8), 1);
  assert.equal(shaftSequence(make(5, 0.32)).y(8), 1);
  for (const f of frames.slice(11)) f.weapon = [130, 0.62];
  assert.equal(shaftSequence(frames).y(8), 1);
  frames[8].weaponAngle = 180;
  assert.equal(shaftSequence(frames).x(8), -1);
});

function coveredSwing(length) {
  return Array.from({ length: 12 + length }, (_, i) => {
    const lost = i >= 6 && i < 6 + length;
    const frame = gripSample(lost ? undefined : [0, 0.6]);
    frame.image[12] = { x: 0.3, y: 0.4 };
    frame.image[24] = { x: 0.3, y: 0.75 };
    if (lost) frame.image[16].visibility = 0;
    return frame;
  });
}

test('Matching sightings re-centre a covered swing without flattening it or counting hidden frames', () => {
  for (const gap of [9, 15, 21]) {
    const frames = coveredSwing(gap);
    const mid = 6 + Math.floor(gap / 2);
    const prior = (i) => {
      const angle = Math.PI + (i === mid ? 0.3 : 0);
      return [0.8 * Math.cos(angle), 0.8 * Math.sin(angle), 0.6];
    };
    for (const reverse of [false, true]) {
      const s = shaftSequence(frames, { prior, reverse });
      const sign = reverse ? -1 : 1;
      assert.equal(s.matched, 12);
      assert.ok(Math.abs(s.x(mid - 1) - 0.8 * sign) < 1e-6);
      assert.ok(Math.abs(s.x(mid) - 0.8 * sign * Math.cos(0.3)) < 1e-6);
      assert.ok(Math.abs(s.y(mid) - 0.8 * sign * Math.sin(0.3)) < 1e-6);
    }
  }
});

test('A hidden strike, moving wrist, distant sighting, pin or cut rules out re-centring', () => {
  const frames = coveredSwing(15);
  const strike = shaftSequence(frames, { prior: (i) => (i === 13 ? [-1, 0, 0] : [0, 1, 0]) });
  assert.equal(strike.x(13), -1);
  assert.equal(shaftSequence(coveredSwing(28)).y(13), 1);
  for (const edit of [
    (f) => {
      f[4].image[16].x = 0.2;
    },
    (f) => {
      f[5].image[16].visibility = 0;
    },
    (f) => {
      f[13].image[16] = { x: 0.95, y: 0.5 };
    },
    (f) => {
      for (let i = 0; i < 4; i++) f[i].weapon = [165, 0.9];
    },
    (f) => {
      f[5].weaponAngle = 0;
    },
    (f) => {
      f[13].cut = true;
    },
  ]) {
    const sample = coveredSwing(15);
    edit(sample);
    assert.equal(shaftSequence(sample).y(13), 1);
  }
});

test('A fast turn beside a dropout is still visible at sparse capture rates', () => {
  for (const rate of [5, 6]) {
    const frames = coveredSwing(3);
    assert.ok(shaftSequence(frames, { rate }).x(7) > 0.99);
    for (const i of [4, 10]) {
      const shot = coveredSwing(3);
      shot[i].weapon = [166, 0.9];
      assert.equal(shaftSequence(shot, { rate }).y(7), 1);
    }
  }
});

test('A two-handed half-turn follows the visible wrists across the angle seam', () => {
  const angle = (i) => (Math.max(0, Math.min(1, (i - 7) / 5)) * 182 * Math.PI) / 180;
  const wrists = (i) => [0.4 * Math.cos(angle(i)), 0.4 * Math.sin(angle(i)), 0];
  const frames = Array.from({ length: 20 }, (_, i) => {
    const frame = gripSample(i < 8 ? [0, 0.65] : i >= 12 ? [182, 0.65] : undefined, true);
    const [x, y] = wrists(i);
    frame.image[15] = { x: 0.5 + x / 2, y: 0.5 - y / 2 };
    return frame;
  });
  for (const reverse of [false, true]) {
    const s = shaftSequence(frames, { wrists, reverse });
    assert.ok(s.y(9) * (reverse ? -1 : 1) > 0.9);
  }
  frames[7].weaponAngle = 0;
  assert.ok(shaftSequence(frames, { wrists }).y(9) < -0.9);
  delete frames[7].weaponAngle;
  for (let i = 8; i < 12; i++) frames[i].image[15].visibility = 0;
  assert.ok(shaftSequence(frames, { wrists }).y(9) < -0.9);
});

test('Reverse negates the entire half-turn when neither hand is visible', () => {
  for (const angle of [6, 64, 170, 290]) {
    const frames = Array.from({ length: 13 }, (_, i) => ({
      weapon: i <= 4 ? [angle, 0.9] : i >= 8 ? [(angle + 180) % 360, 0.9] : undefined,
    }));
    const normal = shaftSequence(frames),
      flipped = shaftSequence(frames, { reverse: true });
    for (let i = 0; i < frames.length; i++)
      assert.ok(Math.hypot(normal.x(i) + flipped.x(i), normal.y(i) + flipped.y(i)) < 1e-6);
  }
});
