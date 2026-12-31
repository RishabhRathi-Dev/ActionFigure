import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh } from '../apps/studio/core.js';
import { landmark, packLandmarks, setLandmark } from '../apps/studio/retarget.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import { correctLandmark } from '../apps/studio/video-track.js';

const core = new Core(readFileSync('build/studio.wasm'));
const aspect = 16 / 9;

// A tracking camera sees the close wrist following the opposite ankle.
// Keep the hidden elbow and hand stationary to reproduce a detector
// that holds a single pose for the entire recording.
function walk({
  rate = 30,
  period = 1,
  far = 0,
  view = 'side',
  hold = false,
  visible = false,
  samples = 4 * rate + 1,
} = {}) {
  return Array.from({ length: samples }, (_, i) => {
    const time = i / rate,
      phase = Math.sin((2 * Math.PI * time) / period);
    const world = [];
    const put = (id, x, y, z, visibility = 0.96) => {
      world[id] = { x: far ? -x : x, y, z, visibility };
    };
    put(0, 0.11, -0.69, 0);
    for (const side of [0, 1]) {
      const hidden = side === far;
      const s = hidden ? 1 : -1;
      const lateral = view === 'side' ? 0 : 0.2 * s;
      const z = view === 'side' ? 0.2 * s : 0;
      const arm = hidden || hold ? 0 : -0.22 * s * phase;
      const leg = 0.34 * s * phase;
      const score = hidden && !visible ? 0.06 : 0.98;
      put(7 + side, 0, -0.71, 0.4 * z);
      put(11 + side, lateral, -0.46, z);
      put(13 + side, lateral + 0.65 * arm, -0.21, 1.15 * z, score);
      put(15 + side, lateral + arm + 0.08, 0.015, 1.12 * z, score);
      for (const j of [17, 19, 21]) put(j + side, lateral + arm + 0.11, 0.055, 1.12 * z, score);
      put(23 + side, lateral / 2, 0, z / 2);
      put(25 + side, lateral / 2 + 0.5 * leg + 0.07, 0.42, z / 2 + 0.06);
      put(27 + side, lateral / 2 + leg, 0.81, z / 2 + 0.18);
      put(29 + side, lateral / 2 + leg - 0.03, 0.89, z / 2 + 0.18);
      put(31 + side, lateral / 2 + leg + 0.14, 0.91, z / 2 + 0.18);
    }
    const image = world.map((p) => ({
      ...p,
      x: 0.5 + 0.05 * Math.sin(time) + (p.x * 0.4) / aspect,
      y: 0.46 + p.y * 0.4,
      z: (p.z * 0.4) / aspect,
    }));
    return { time, world: packLandmarks(world), image: packLandmarks(image) };
  });
}

function capture(frames, options = {}, acting = false) {
  return videoMotion(core, { ...fresh(), acting }, frames, {
    aspect,
    seconds: frames.at(-1).time,
    jumps: [],
    ...options,
  });
}
function wrist(m, side, p = m.track.positions) {
  const stride = p.length / m.count;
  return Array.from(m.times, (_, i) => {
    const j = i * stride + 3 * (10 + side * 9);
    return p[j] - p[j - 6];
  });
}
const range = (x) => Math.max(...x) - Math.min(...x);

test('side walks recover alternating arms at the measured cadence in either direction', () => {
  for (const far of [0, 1])
    for (const [rate, period] of [
      [30, 1.2],
      [15, 0.8],
      [12, 1],
    ]) {
      const frames = walk({ rate, period, far });
      const original = structuredClone(frames);
      const off = capture(frames, { profileWalk: false });
      const m = capture(frames);
      assert.match(m.quality.message, far ? /Right arm estimated/ : /Left arm estimated/);
      assert.deepEqual(frames, original);
      assert.deepEqual(m.times, off.times);
      const near = wrist(m, 1 - far),
        other = wrist(m, far);
      assert.deepEqual(wrist(m, 1 - far, m.before), wrist(off, 1 - far, off.before));
      assert.ok(range(other) > range(near) * 0.7);
      assert.ok(range(other) > 3 * range(wrist(off, far)));
      // Same time mirroring puts both arms forward at once.
      assert.ok(range(near.map((v, i) => v + other[i])) < 0.4 * range(near));
      for (let i = 0; i < m.count; i++) {
        const t = i * 72;
        assert.equal(m.before[t], off.before[t]);
        assert.equal(m.before[t + 2], off.before[t + 2]);
        for (const j of [6, 7, 15, 16]) assert.ok(m.track.positions[t + 3 * j + 1] > -1e-6);
      }
    }
});

test('side gait leaves visible gestures, intentional grips and quiet or frontal footage alone', () => {
  for (const frames of [
    walk({ hold: true }),
    walk({ view: 'front' }),
    walk({ samples: 14 }),
    walk({ period: 10 / 30 }),
  ]) {
    const m = capture(frames);
    assert.doesNotMatch(m.quality.message, /Side-view walk/);
    assert.deepEqual(m.track.positions, capture(frames, { profileWalk: false }).track.positions);
  }
  for (const [frames, grip] of [
    [walk({ visible: true }), 'rig'],
    [walk(), 'both'],
  ]) {
    const off = capture(frames, { grip, profileWalk: false }, true);
    const m = capture(frames, { grip }, true);
    assert.doesNotMatch(m.quality.message, /arm estimated/);
    assert.deepEqual(wrist(m, 0, m.before), wrist(off, 0, off.before));
  }
  assert.throws(() => capture(walk(), { profileWalk: 1 }), /Invalid video motion settings/);
});

test('profile estimation tolerates brief dropouts and never borrows across a cut', () => {
  const frames = walk();
  for (let i = 15; i < frames.length; i += 30)
    for (let j = i; j < i + 3; j++) frames[j] = { time: frames[j].time };
  const m = capture(frames);
  assert.ok(range(wrist(m, 0)) > 0.7 * range(wrist(m, 1)));
  const tail = walk({ samples: 20, far: 1 }).map((f, i) => ({
    ...f,
    time: (frames.length + i) / 30,
    cut: i === 0,
  }));
  const joined = capture([...frames, ...tail]);
  assert.deepEqual(
    joined.track.positions.slice(frames.length * 72),
    capture(tail.map((f, i) => ({ ...f, time: i / 30 }))).track.positions,
  );
});

test('manual corrections and jump peaks retain the unassisted fit at their keys', () => {
  for (const joint of [15, 27]) {
    const frames = walk();
    const p = landmark(frames[60].image, joint);
    assert.ok(correctLandmark(frames[60], joint, p.x - 0.04, p.y, aspect));
    const old = capture(frames, { profileWalk: false });
    const m = capture(frames);
    assert.deepEqual(m.before.slice(60 * 72, 61 * 72), old.before.slice(60 * 72, 61 * 72));
    assert.match(m.quality.message, /Left arm estimated/);
  }
  const frames = walk();
  const jumps = [{ apex: 2, lift: 0.9 }];
  const off = capture(frames, { profileWalk: false, jumps });
  assert.deepEqual(
    capture(frames, { jumps }).before.slice(56 * 72, 65 * 72),
    off.before.slice(56 * 72, 65 * 72),
  );
});

test('a single looping stride can recover the back arm without using cached weapon data', () => {
  const frames = walk({ samples: 31, far: 1 });
  const m = capture(frames, { loop: true });
  assert.match(m.quality.message, /Right arm estimated/);
  assert.ok(range(wrist(m, 1)) > 0.7 * range(wrist(m, 0)));
  for (const frame of frames) {
    frame.weaponAngle = 30;
    frame.weapon = [30, 0.9];
  }
  assert.deepEqual(m.track.positions, capture(frames, { loop: true }).track.positions);
  const tracked = capture(frames, { loop: true, grip: 'track' }, true);
  assert.doesNotMatch(tracked.quality.message, /Right arm estimated/);
});

test('invalid image confidence cannot suppress arm recovery across the take', () => {
  const frames = walk();
  for (const f of frames)
    for (const id of [13, 15]) {
      const p = landmark(f.image, id);
      setLandmark(f.image, id, { ...p, x: 1.2, visibility: 0.99 });
    }
  setLandmark(frames[60].image, 15, { ...landmark(frames[60].image, 15), x: 0.5, visibility: NaN });
  const m = capture(frames);
  assert.match(m.quality.message, /Left arm estimated/);
  assert.ok(range(wrist(m, 0)) > 0.7 * range(wrist(m, 1)));
});

test('intermittent weapon evidence limits arm recovery without snapping the hand', () => {
  const frames = walk({ far: 1 });
  for (let i = 0; i < frames.length; i += 5) frames[i].weapon = [90, 0.57];
  const m = capture(frames, { grip: 'track', smoothing: 0 }, true);
  assert.match(m.quality.message, /Right arm estimated/);
  const path = wrist(m, 1, m.before);
  assert.ok(Math.max(...path.slice(1).map((x, i) => Math.abs(x - path[i]))) < 0.09);
});

test('a single fast stride can be shorter than a second in loop mode', () => {
  for (const far of [0, 1]) {
    const frames = walk({ samples: 25, period: 0.8, far });
    const m = capture(frames, { loop: true });
    assert.match(m.quality.message, far ? /Right arm estimated/ : /Left arm estimated/);
    assert.ok(range(wrist(m, far)) > 0.7 * range(wrist(m, 1 - far)));
    assert.doesNotMatch(capture(frames).quality.message, /Side-view walk/);
  }
});

test('a slow looping stride keeps one timing estimate across the entire trim', () => {
  const m = capture(walk({ period: 1.9, samples: 58 }), { loop: true });
  assert.ok(
    !m.quality.message.includes('arm estimated') || m.quality.message.includes('estimated on 58 samples'),
  );
});

test('a short leg identity swap is repaired from neighbouring strides in either direction', () => {
  for (const far of [0, 1]) {
    const frames = walk({ far, samples: 181 });
    const reference = capture(frames);
    for (const i of [92, 93]) {
      for (const group of [frames[i].image, frames[i].world]) {
        for (const id of [25, 27, 29, 31]) {
          const a = landmark(group, id),
            b = landmark(group, id + 1);
          setLandmark(group, id, b);
          setLandmark(group, id + 1, a);
        }
      }
    }
    const snapshot = structuredClone(frames);
    const off = capture(frames, { profileWalk: false }),
      on = capture(frames);
    const distance = (m) =>
      [5, 14].reduce((error, j) => {
        const at = 93 * 72 + 3 * j;
        return error + Math.abs(m.before[at] - reference.before[at]);
      }, 0);
    assert.ok(distance(on) < distance(off) * 0.5, JSON.stringify({ off: distance(off), on: distance(on) }));
    assert.deepEqual(frames, snapshot);
  }
});

test('auto camera is inactive for loops and missing or stationary floor estimates', () => {
  const frames = walk();
  const fixed = capture(frames, { camera: 'fixed' });
  for (const frame of frames) frame.pan = 0;
  assert.deepEqual(capture(frames).track.positions, fixed.track.positions);
  for (const frame of frames) frame.pan = -0.006;
  const loop = capture(frames, { loop: true });
  assert.deepEqual(loop.track.positions, capture(frames, { loop: true, camera: 'fixed' }).track.positions);
  assert.throws(() => capture(frames, { camera: 'bad' }), /Invalid video/);
});
