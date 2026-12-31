import assert from 'node:assert/strict';
import test from 'node:test';
import { inversion, inversionWindows, unwind } from '../apps/studio/video-inversion.js';
import { packLandmarks, landmarkIds, landmark, setLandmark } from '../apps/studio/retarget.js';

// Whole-body rotation in image space, with a fixed aspect-correct
// skeleton, a parabolic hip path and distinct supported endpoints.
function flip({ direction = 1, aspect = 1.5, scale = 0.15, turns = 1, rate = 30, packed = true } = {}) {
  const first = Math.round(0.7 * rate),
    last = first + Math.round(0.6 * rate);
  const frames = Array.from({ length: last + Math.round(0.6 * rate) }, (_, i) => {
    const t = Math.max(0, Math.min(1, (i - first) / (last - first)));
    const a = direction * turns * 2 * Math.PI * t,
      c = Math.cos(a),
      s = Math.sin(a);
    const x = 0.5 + (0.12 * (t - 0.5)) / aspect,
      y = 0.55 - 0.65 * scale * 4 * t * (1 - t);
    const image = [],
      world = [];
    for (const j of landmarkIds) {
      const horizontal = (j % 2 ? 1 : -1) * 0.12;
      const vertical =
        j === 11 || j === 12
          ? -1
          : j === 23 || j === 24
            ? 0
            : j === 27 || j === 28
              ? 1.45
              : j === 31 || j === 32
                ? 1.55
                : -0.6;
      const u = c * horizontal - s * vertical,
        v = s * horizontal + c * vertical;
      image[j] = { x: x + (scale * u) / aspect, y: y + scale * v, z: 0.01 * j, visibility: 1 };
      world[j] = { x: 0.4 * u, y: 0.4 * v, z: 0.02 * j, visibility: 0.9 };
    }
    return {
      image: packed ? packLandmarks(image) : image,
      world: packed ? packLandmarks(world) : world,
      weapon: new Float32Array([
        (35 - (a * 180) / Math.PI + 720) % 360,
        0.92,
        (310 - (a * 180) / Math.PI + 720) % 360,
        0.45,
      ]),
      swing: new Float32Array([1, 2]),
      accent: new Float32Array([1, 2]),
      time: i / rate,
    };
  });
  return { frames, aspect, scale, first, last, rate };
}
const close = (x, y, tolerance = 1e-6) => assert.ok(Math.abs(x - y) < tolerance, `expected ${x} near ${y}`);
const solve = ({ frames, aspect, rate }) => inversion(frames, aspect, 0, frames.length, rate);
const mark = (f, id, patch) => setLandmark(f.image, id, { ...landmark(f.image, id), ...patch });

for (const direction of [1, -1]) {
  test(
    (direction > 0 ? 'Clockwise' : 'Anticlockwise') +
      ' turn unwraps across ±π with the same contact times at different scales',
    () => {
      for (const rate of [15, 24, 30, 36])
        for (const [aspect, scale] of [
          [0.75, 0.105],
          [1.8, 0.2],
        ]) {
          const { frames, first, last } = flip({ aspect, rate, scale, direction });
          const windows = inversionWindows(frames, aspect, rate);
          assert.equal(windows.length, 1);
          const { start, end } = windows[0];
          assert.ok(start > 0 && start <= first - 2 && end > last + 2 && end <= frames.length);
          const turn = inversion(frames, aspect, start, end, rate);
          assert.equal(turn.first, first);
          assert.equal(turn.last, last);
          assert.equal(turn.angle.length, last - first + 1);
          assert.equal(turn.angle[0], 0);
          assert.equal(turn.angle.at(-1), direction * 2 * Math.PI);
          for (const [i, angle] of turn.angle.entries())
            close(angle, (direction * 2 * Math.PI * i) / (last - first));
        }
    },
  );
  test(
    (direction > 0 ? 'Clockwise' : 'Anticlockwise') +
      ' unwinding preserves the hip, positive-up weapon rays and input ownership',
    () => {
      for (const packed of [false, true]) {
        const x = flip({ direction, packed, aspect: 0.8 });
        const { frames, first, last, aspect, scale } = x,
          copy = structuredClone(frames);
        const local = frames.slice();
        unwind(local, aspect, solve(x));
        assert.deepEqual(frames, copy);
        for (const [i, f] of frames.entries()) {
          const out = local[i];
          if (i <= first || i >= last) {
            assert.equal(out, f);
            continue;
          }
          assert.notEqual(out, f);
          for (const key of ['image', 'world', 'weapon']) {
            assert.notEqual(f[key], out[key]);
            if (ArrayBuffer.isView(f[key])) assert.notEqual(f[key].buffer, out[key].buffer);
          }
          assert.equal(out.time, f.time);
          assert.equal(out.swing, undefined);
          assert.equal(out.accent, undefined);
          close(out.weapon[0], 35, 1e-4);
          close(out.weapon[2], 310, 1e-4);
          assert.equal(out.weapon[1], f.weapon[1]);
          assert.equal(out.weapon[3], f.weapon[3]);
          const t = (i - first) / (last - first);
          const hipX = 0.5 + (0.12 * (t - 0.5)) / aspect,
            hipY = 0.55 - 0.65 * scale * 4 * t * (1 - t);
          for (const id of landmarkIds) {
            const image = landmark(out.image, id),
              world = landmark(out.world, id);
            const rest = landmark(frames[first].world, id);
            close(world.x, rest.x);
            close(world.y, rest.y);
            close(image.x, hipX + (rest.x * scale) / (0.4 * aspect));
            close(image.y, hipY + (rest.y * scale) / 0.4);
            for (const k of ['z', 'visibility']) {
              close(world[k], landmark(f.world, id)[k]);
              close(image[k], landmark(f.image, id)[k]);
            }
          }
        }
      }
    },
  );
}
test('dropped samples smooth across the branch cut without moving either contact', () => {
  const scene = flip(),
    { frames, first, last } = scene;
  const i = (first + last) / 2;
  frames[i] = { ...frames[i - 1], time: frames[i].time };
  const turn = solve(scene);
  assert.equal(turn.first, first);
  assert.equal(turn.last, last);
  const expected = (2 * Math.PI) / (last - first);
  const k = i - first;
  close(turn.angle[k], (k - 0.5) * expected);
  close(turn.angle[k + 1], (k + 0.75) * expected);
  for (let n = 1; n < turn.angle.length; n++) assert.ok(turn.angle[n] > turn.angle[n - 1]);
});
test('a lone inversion, partial turn, double turn or ambiguous reversal is not a single flip', () => {
  for (const turns of [0, 0.5, 2, -2]) assert.equal(solve(flip({ turns })), undefined);
  const still = flip({ turns: 0 }),
    motion = flip();
  const i = (motion.first + motion.last) / 2;
  still.frames[i] = motion.frames[i];
  assert.deepEqual(inversionWindows(still.frames, still.aspect, still.rate), []);
  const backwards = flip();
  // Every local increment stays below the aliasing limit, but one
  // sample points forty degrees backwards through the tuck.
  backwards.frames[i] = { ...backwards.frames[i - 3], time: backwards.frames[i].time };
  assert.equal(solve(backwards), undefined);
});
test('edits, cuts and gaps protect the source, including a horizontal torso', () => {
  for (const reason of [
    'cut',
    'manual angle',
    'pose edit',
    'missing world',
    'missing image',
    'weak hip',
    'collapsed torso',
    'lost support',
  ]) {
    const scene = flip(),
      { frames, first, aspect, rate } = scene;
    const f = frames[first + 4];
    if (reason === 'cut') f.cut = true;
    if (reason === 'manual angle') f.weaponAngle = 0;
    if (reason === 'pose edit') f.poseEdited = true;
    if (reason === 'missing world') f.world = undefined;
    if (reason === 'missing image') f.image = undefined;
    if (reason === 'weak hip') mark(f, 23, { visibility: 0.1 });
    if (reason === 'collapsed torso') for (const j of [11, 12]) mark(f, j, landmark(f.image, j + 12));
    if (reason === 'lost support')
      for (const r of frames) for (const j of [27, 28, 31, 32]) mark(r, j, { visibility: 0 });
    assert.equal(solve(scene), undefined, reason);
    if (reason === 'cut') assert.deepEqual(inversionWindows(frames, aspect, rate), []);
  }
  const valid = flip();
  valid.frames[0].cut = true;
  assert.ok(solve(valid));
});
test('elevated ankles and floor evidence must be visible', () => {
  for (const reason of ['one hidden ankle', 'both weak', 'hidden toe']) {
    const scene = flip(),
      { frames, first, last } = scene;
    for (const [i, f] of frames.entries()) {
      if (reason === 'one hidden ankle') mark(f, 27, { visibility: 0.05 });
      if (reason === 'both weak') for (const j of [27, 28]) mark(f, j, { visibility: 0.35 });
      if (reason === 'hidden toe' && (i <= first + 1 || i >= last - 1)) {
        for (const id of [27, 28, 32]) mark(f, id, { y: 0.51 });
        mark(f, 31, { visibility: 0 });
      }
    }
    assert.equal(solve(scene), undefined, reason);
  }
});

test('cropped or extrapolated points never supply missing evidence', () => {
  for (const reason of ['shoulder', 'hip', 'ankle', 'floor']) {
    const scene = flip();
    for (const f of scene.frames) {
      if (reason === 'shoulder') mark(f, 11, { x: -0.01 });
      if (reason === 'hip') mark(f, 24, { y: 1.01 });
      if (reason === 'ankle') mark(f, 28, { x: 1.01 });
      if (reason === 'floor') for (const j of [27, 31, 32]) mark(f, j, { x: -0.01 });
    }
    assert.equal(solve(scene), undefined, reason);
  }
});

test('validates shot ranges, aspect and sampling before unwrapping', () => {
  const { frames, aspect, rate } = flip();
  for (const [start, end] of [
    [0, 0],
    [-1, frames.length],
    [0, frames.length + 1],
    [0.5, frames.length],
  ]) {
    assert.equal(inversion(frames, aspect, start, end, rate), undefined);
  }
  for (const hz of [NaN, 0, 12, 45]) {
    assert.deepEqual(inversionWindows(frames, aspect, hz), []);
    assert.equal(inversion(frames, aspect, 0, frames.length, hz), undefined);
  }
  for (const ratio of [NaN, 0, Infinity]) {
    assert.equal(inversion(frames, ratio, 0, frames.length, rate), undefined);
  }
});

test('two opposite turns keep their own subranges on either side of a cut', () => {
  const a = flip(),
    b = flip({ direction: -1 });
  b.frames[0].cut = true;
  const frames = [...a.frames, ...b.frames];
  const ranges = inversionWindows(frames, a.aspect, a.rate);
  assert.equal(ranges.length, 2);
  const turns = ranges.map(({ start, end }) => inversion(frames, a.aspect, start, end, a.rate));
  assert.equal(turns[0].last, a.last);
  assert.equal(turns[0].angle.at(-1), 2 * Math.PI);
  assert.equal(turns[1].first, a.frames.length + b.first);
  assert.equal(turns[1].angle.at(-1), -2 * Math.PI);
  assert.equal(inversion(frames, a.aspect, 0, frames.length, a.rate), undefined);
});

test('a hard landing that immediately rebounds keeps the first touch, unlike an ongoing descent', () => {
  for (const direction of [1, -1]) {
    const data = flip({ direction });
    const { frames, last, scale } = data;
    const shift = (i, amount) => {
      for (const j of [27, 28, 31, 32])
        mark(frames[i], j, { y: landmark(frames[i].image, j).y + scale * amount });
    };
    shift(last - 1, -0.53);
    shift(last + 1, 0.25);
    shift(last + 2, 0.08);
    assert.equal(solve(data).last, last);
    shift(last + 2, 0.17);
    assert.equal(solve(data).last, last + 1);
  }
});
