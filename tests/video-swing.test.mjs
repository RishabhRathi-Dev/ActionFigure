import { easeSwingDepth, liftProjection } from '../apps/studio/video-aim.js';
import { clearTrackedTip } from '../apps/studio/video-weapon.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swingTracker, swingLines } from '../apps/studio/video-swing.js';
import { refineSwing } from '../apps/studio/video-direction.js';
import { correctLandmark } from '../apps/studio/video-track.js';

const mark = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
const body = () => ({
  11: mark(0.6, 0.25),
  12: mark(0.4, 0.25),
  23: mark(0.6, 0.55),
  24: mark(0.4, 0.55),
  14: mark(0.25, 0.5),
  15: mark(0.8, 0.65),
  16: mark(0.5, 0.5),
  20: mark(0.55, 0.5),
});
function capture({ cut, edit, still, seek, reverse, dark } = {}) {
  const side = 200,
    frames = [],
    next = swingTracker(side, side, 1, 30);
  const pixels = new Uint8Array(side * side);
  for (let i = 0; i < 21; i++) {
    const f = {
      time: i / 30 + (i >= seek ? 0.25 : 0),
      image: body(),
      world: body(),
      cut: i === cut,
      poseEdited: i === edit,
    };
    pixels.fill(125);
    // A stronger static seam passes through the same hand.
    for (let j = 0; j < side; j++) pixels[j * side + 100] = 255;
    if (i === 10 || still)
      for (let y = 98; y <= 102; y++)
        for (let x = 12; x <= 88; x++) pixels[y * side + 100 + (reverse ? -x : x)] = dark ? 56 : 194;
    next(f, pixels);
    pixels.fill(0); // emulate a decoder immediately reusing its buffer
    frames.push(f);
  }
  return frames;
}
test('A moving shaft separates from a static seam in either direction and contrast', () => {
  for (const dark of [true, false])
    for (const reverse of [true, false]) {
      const frames = capture({ reverse, dark });
      const rays = swingLines(frames, 10, 0, 21);
      assert.ok(rays?.length > 0 && rays.length <= 4);
      assert.ok(Math.cos((rays[0].angle * Math.PI) / 180) * (reverse ? -1 : 1) > 0.99);
      assert.ok(rays[0].clean > 18);
      assert.ok(!frames.some((f) => f.weaponAngle != null));
      assert.equal(swingLines(frames, 10, 1, 21), undefined);
      assert.equal(swingLines(frames, 10, 0, 20), undefined);
      assert.ok(correctLandmark(frames[10], 16, 0.4, 0.55, 1));
      assert.equal(frames[10].swing, undefined);
    }
});
test('Cuts, seeks, stationary lines, edits and unsupported rates yield no motion cue', () => {
  for (const options of [{ still: true }, { edit: 12 }, { cut: 3 }, { seek: 14 }]) {
    assert.ok(capture(options).every((f) => !f.swing));
  }
  assert.equal(swingTracker(800, 450, 1, 10), undefined);
  assert.equal(swingTracker(4000, 4000, 1, 30), undefined);
  const a = capture();
  a[10].swing.lines[0].angle = NaN;
  assert.equal(swingLines(a, 10, 0, 21), undefined);
});
function solve(frames, reverse = false) {
  const positions = new Float64Array(75 * frames.length);
  for (let i = 0; i < frames.length; i++) positions.set(reverse ? [1, 0, 0] : [-1, 0, 0], 75 * i + 72);
  const before = positions.slice();
  refineSwing(
    { frames, positions, rate: 30, stride: 75, start: 0, end: frames.length, reverse },
    { aspect: 1, single: true },
  );
  for (let i = 0; i < frames.length; i++) {
    const p = i * 75;
    assert.deepEqual(positions.subarray(p, p + 72), before.subarray(p, p + 72));
    assert.ok(Math.abs(Math.hypot(...positions.subarray(p + 72, p + 75)) - 1) < 1e-7);
  }
  return positions;
}
test('Motion evidence fits rapid projected changes in depth without creating artist marks', () => {
  const frames = capture();
  frames[10].weapon = [0, 0.25];
  const copy = structuredClone(frames);
  const a = solve(frames),
    b = solve(frames, true);
  assert.deepEqual(frames, copy);
  assert.ok(a[10 * 75 + 72] > 0 && a[10 * 75 + 72] < 0.5);
  assert.ok(a.every((v, i) => Math.abs(v + b[i]) < 1e-10));
  for (let i = 1; i < frames.length; i++) {
    const k = 75 * i + 72;
    const dot = [0, 1, 2].reduce((s, j) => s + a[k + j] * a[k + j - 75], 0);
    assert.ok(dot >= Math.cos(16 / 30) - 1e-6);
  }
  frames[9].weaponAngle = 0;
  assert.equal(solve(frames)[10 * 75 + 72], -1);
});
test('A one-hand crossing needs finger, forearm and repeated line agreement', () => {
  function cross() {
    return Array.from({ length: 15 }, (_, i) => {
      const image = body();
      if (i < 7) {
        image[14].x = 0.75;
        image[20].x = 0.45;
      }
      return { image, weapon: [i < 7 ? 180 : 0, 0.22] };
    });
  }
  const k = 7 * 75 + 72;
  assert.ok(solve(cross())[k] > 0);
  for (const change of [
    (f) => (f[6].weaponAngle = 90),
    (f) => (f[5].poseEdited = true),
    (f) => delete f[5].weapon,
    (f) => delete f[7].image[20],
    (f) => (f[7].weapon = [180, 0.5]),
  ]) {
    const frames = cross();
    change(frames);
    assert.ok(solve(frames)[k] < 0);
  }
});
test('A silhouette cue needs sustained overlap, far-side depth and a separated free hand', () => {
  const frames = Array.from({ length: 10 }, () => {
    const image = body(),
      world = body();
    image[16] = { ...mark(0.4, 0.45), visibility: 0.55 };
    image[15] = mark(0.85, 0.15);
    world[16].z = 0.6;
    return { image, world, weapon: [-90, 0.25, 120, 0.24] };
  });
  const k = 5 * 75 + 72;

  assert.ok(solve(frames)[k + 1] > 0.7);
  frames[5].world[16].z = -0.3;
  assert.equal(solve(frames)[k + 1], 0);
});

test('A sleeve needs outward rays on both sides of the turn, independent of grip reversal', () => {
  function run(change = () => {}, reverse = false, automatic = false) {
    const positions = new Float64Array(18 * 75);
    const frames = Array.from({ length: 18 }, (_, i) => {
      const image = { 12: mark(0.4, 0.2), 14: mark(0.4, 0.4), 16: mark(0.4, 0.6), 15: mark(0.8, 0.6) };
      const heading = i <= 6 ? 7 * (6 - i) : Math.min(80, 38 * (i - 6));
      const a = (heading * Math.PI) / 180,
        sign = reverse ? -1 : 1;
      positions.set([sign * Math.cos(a), sign * Math.sin(a), 0], i * 75 + 72);
      return { image, weapon: [heading, 0.29, i % 2 ? 178 : -178, 0.21] };
    });
    change(frames);
    const copy = structuredClone(frames);
    refineSwing(
      { frames, positions, start: 0, end: frames.length, stride: 75, rate: 30, reverse },
      { aspect: 1, paired: true, automatic },
    );
    assert.deepEqual(frames, copy);
    return positions;
  }
  const k = 6 * 75 + 72;
  const normal = run(),
    flipped = run(undefined, true);
  assert.ok(normal[k] < 0 && normal[k - 75] > 0);
  assert.ok(normal.every((v, i) => Math.abs(v + flipped[i]) < 1e-9));
  assert.equal(run(undefined, false, true)[k], 1);
  for (const change of [
    (f) => {
      for (const row of f.slice(0, 6)) row.weapon.length = 2;
    },
    (f) => {
      for (const row of f.slice(7)) row.weapon.length = 2;
    },
    (f) => {
      f[6].weapon[1] = 0.6;
    },
    (f) => {
      f[6].image[14] = mark(0.15, 0.4);
    },
    (f) => {
      f[6].weaponAngle = 90;
    },
    (f) => {
      f[5].poseEdited = true;
    },
  ])
    assert.equal(run(change)[k], 1);
});

test('A small clearance excess cannot buy a faster turn than the reachable angular budget', () => {
  const rig = { prop: { joint: 0, length: 1 } };
  for (const front of [false, true]) {
    const positions = new Float32Array(18);
    for (let i = 0; i < 3; i++) positions.set([0, i === 1 ? Math.cos(0.54) : 1.2, 0, 0, -1, 0], i * 6);
    assert.equal(clearTrackedTip({ positions, rig, stride: 6, start: 0, end: 3, rate: 30 }, front), 1);
    const d = front ? 0 : 2;
    assert.ok(positions[7] + positions[10] >= -1e-6);
    for (const k of [3, 15]) {
      const dot = positions[k + 1] * positions[10] + positions[k + d] * positions[9 + d];
      assert.ok(dot >= Math.cos(16 / 30) - 1e-6);
    }
  }
});

test('Camera pan alone is not shaft motion, but a crossing blade is still visible', () => {
  for (const dx of [-2, 2])
    for (const blade of [false, true]) {
      const size = 200,
        track = swingTracker(size, size, 1, 30);
      const frames = Array.from({ length: 21 }, (_, j) => {
        const x = 100 + (j - 10) * dx;
        const image = {
          11: mark(0.6, 0.25),
          12: mark(0.4, 0.25),
          23: mark(0.6, 0.55),
          24: mark(0.4, 0.55),
          16: mark(x / size, 0.5),
        };
        const frame = { image, time: j / 30, pan: dx / size };
        const pixels = new Uint8Array(size * size).fill(100);
        for (let y = 12; y < 89; y++) pixels.fill(240, y * size + x - 2, y * size + x + 3);
        if (blade && j === 10)
          for (let y = 98; y <= 102; y++) pixels.fill(195, y * size + 113, y * size + 188);
        track(frame, pixels);
        return frame;
      });
      const rays = swingLines(frames, 10, 0, 21);
      if (blade) assert.ok(Math.cos((rays[0].angle * Math.PI) / 180) > 0.99);
      else assert.equal(rays, undefined);
    }
});

test('Depth easing keeps a measured bearing and bypasses trims and manual marks', () => {
  const frames = capture();
  function run(start) {
    const positions = new Float64Array(21 * 75);
    for (let j = 0; j < 21; j++) {
      const z = j === 10 ? 0.3 : 0,
        length = Math.sqrt(1 - z * z);
      positions.set([length * 0.8, length * 0.6, z], j * 75 + 72);
    }
    const k = 10 * 75 + 72;
    easeSwingDepth({ frames, positions, start, end: 21, stride: 75, rate: 30 }, 0.6);
    assert.ok(Math.abs(positions[k] * 0.75 - positions[k + 1]) < 1e-8);
    assert.ok(Math.abs(Math.hypot(...positions.slice(k, k + 3)) - 1) < 1e-8);
    return positions[k + 2];
  }
  assert.ok(run(0) < 0.2);
  assert.equal(run(1), 0.3);
  frames[11].weaponAngle = -90;
  assert.equal(run(0), 0.3);
});

test('A fast close grip follows consecutive blur exposures and ignores isolated lines', () => {
  function run(change) {
    const frames = Array.from({ length: 14 }, (_, i) => {
      const image = body(),
        x = 0.11 + 0.064 * i;
      image[14] = mark(x - 0.12, 0.5);
      image[15] = mark(x + 0.01, 0.51);
      image[16] = mark(x, 0.5);
      const line = { score: 0.72, angle: 0, clean: 7, offset: 1, background: 0.19 };
      return {
        image,
        time: i / 30,
        weapon: [180, 0.21, 0, 0.2],
        swing: { from: (i - 1) / 30, to: (i + 1) / 30, lines: [line] },
      };
    });
    change?.(frames);
    const positions = new Float64Array(75 * frames.length);
    for (let i = 0; i < frames.length; i++) positions[i * 75 + 72] = -1;
    refineSwing(
      { frames, positions, start: 0, end: 14, stride: 75, rate: 30 },
      { aspect: 1, automatic: true, paired: true },
    );
    return positions[6 * 75 + 72];
  }
  assert.ok(run() > 0);
  assert.equal(
    run((f) => (f[6].weaponAngle = 160)),
    -1,
  );
  assert.equal(
    run((f) =>
      f.forEach((v, i) => {
        if (i !== 6) delete v.swing;
      }),
    ),
    -1,
  );
});

test('A foreshortened reversal regains projected length only with sustained support and available tilt', () => {
  const run = (reverse, change) => {
    const frames = [],
      positions = new Float64Array(13 * 75),
      sign = reverse ? -1 : 1;
    for (let i = 0; i < 13; i++) {
      const crossing = i >= 4 && i < 10;
      const lines = [{ angle: 0, score: 1.2, offset: 1, clean: 18, background: 0.04 }];
      frames.push({
        time: i / 30,
        swing: crossing ? { from: (i - 2) / 30, to: (i + 2) / 30, lines } : undefined,
      });
      const span = 0.2;
      positions.set([sign * (crossing ? span : -span), 0, sign * Math.sqrt(1 - span ** 2)], i * 75 + 72);
    }
    change?.(frames);
    liftProjection({ positions, frames, stride: 75, start: 0, end: 13, rate: 30, reverse }, 0.6);
    for (let i = 1; i < 13; i++) {
      const k = i * 75 + 72;
      assert.ok(Math.abs(Math.hypot(...positions.slice(k, k + 3)) - 1) < 1e-7);
      assert.equal(Math.abs(positions[k + 1]), 0);
      assert.ok(
        positions[k] * positions[k - 75] + positions[k + 2] * positions[k - 73] >= Math.cos(16 / 30) - 1e-7,
      );
    }
    return positions;
  };
  const a = run(false),
    b = run(true),
    k = 6 * 75 + 72;
  assert.ok(a[k] > 0.4);
  assert.ok(a.every((v, i) => Math.abs(v + b[i]) < 1e-7));
  assert.equal(run(false, (f) => (f[4].weaponAngle = 0))[k], 0.2);
  assert.equal(run(false, (f) => delete f[7].swing)[k], 0.2);
});

test('Compact rays survive a foreshortened reversal but cannot flip an extended sleeve', () => {
  const side = 200,
    next = swingTracker(side, side, 1, 30);
  const frames = Array.from({ length: 25 }, (_, i) => {
    const image = {
      11: mark(0.6, 0.25),
      12: mark(0.4, 0.25),
      23: mark(0.6, 0.55),
      24: mark(0.4, 0.55),
      14: mark(0.3, 0.6),
      16: mark(0.5, 0.5),
      15: mark(0.7, 0.8),
    };
    const f = { time: i / 30, image, weapon: [i < 12 ? 180 : 0, 0.22] };
    const pixels = new Uint8Array(side * side).fill(120);
    if (i >= 10 && i <= 14)
      for (let y = 98; y <= 102; y++)
        for (let x = 12; x < 54; x++) pixels[y * side + 100 + (i < 12 ? -x : x)] = 223;
    next(f, pixels);
    return f;
  });
  for (let i = 10; i <= 14; i++) {
    assert.ok(Math.cos((frames[i].swing.compact * Math.PI) / 180) * (i < 12 ? -1 : 1) > 0.95);
    // Isolate the compact cue by withholding full-shaft confirmation.
    frames[i].swing.lines = [{ angle: 90, score: 0.5, clean: 4, offset: 0, background: 0.2 }];
  }
  function run(change = () => {}, reverse = false) {
    const input = structuredClone(frames);
    change(input);
    const positions = new Float64Array(75 * input.length);
    for (let i = 0; i < input.length; i++) positions[i * 75 + 72] = reverse ? 1 : -1;
    refineSwing(
      { frames: input, positions, start: 0, end: input.length, stride: 75, rate: 30, reverse },
      { aspect: 1, single: true },
    );
    return positions[12 * 75 + 72];
  }
  assert.ok(run() > 0);
  assert.ok(run(undefined, true) < 0);
  assert.ok(
    run((f) => {
      f[9].weaponAngle = 45;
    }) < 0,
  );
  assert.ok(run((f) => delete f[13].swing.compact) < 0);
  assert.ok(
    run((f) => {
      f[12].weaponAngle = 45;
    }) < 0,
  );
  assert.ok(
    run((f) => {
      f[12].image[12] = mark(0.85, 0.5);
      f[12].image[14] = mark(0.7, 0.5);
    }) < 0,
  );
});
