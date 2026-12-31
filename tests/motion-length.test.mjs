import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createClipMuscleSamples } from '../apps/studio/clip-muscle.js';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { resizeMotion, resizeMuscles } from '../apps/studio/motion-length.js';
import { maxRecordingSamples } from '../apps/studio/recording-limits.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b);

function recording(core) {
  const design = { ...core.rigTemplate(0), name: 'Performer', size: 1.15 };
  const source = newMotion(core, { ...fresh(), design, acting: true });
  const { count, times, track, rig } = source;
  const stride = track.positions.length / count;
  const before = track.positions.slice();
  // Two different travelling banks. The prop axis is a direction.
  for (let i = 0; i < count; ++i) {
    for (let j = 0; j < rig.joints.length; ++j) {
      track.positions[i * stride + 3 * j] += i * 0.002;
      before[i * stride + 3 * j] += i * 0.003;
    }
  }
  times[count - 2] = 1.975;
  return {
    ...source,
    before,
    variableTime: true,
    selfAnimated: false,
    editorKeys: [{ joint: 1, step: 90, degrees: [3, 1, 4] }],
    landing: { first: 15, last: 38, height: 0.12, direction: 1, edge: 1.5 },
    pinSteps: [12, 64],
    resolved: { positions: before.slice(), strength: 1 },
  };
}

test('An irregular recording grows at the latest cadence with independent raw and comparison holds', async () => {
  const core = new Core(bytes);
  const source = recording(core);
  const snapshot = structuredClone(source);
  const next = resizeMotion(source, 353);
  assert.equal(next.count, 353);
  assert.equal(next.variableTime, true);
  assert.equal(next.resolved, undefined);
  assert.deepEqual(next.times.slice(0, source.count), source.times);
  for (let i = source.count; i < next.count; ++i) near(next.times[i], 2 + (i - 120) * 0.025);
  assert.equal(next.rig.duration, next.times.at(-1));
  const stride = source.track.positions.length / source.count;
  for (const [bank, original] of [
    [next.track.positions, source.track.positions],
    [next.before, source.before],
  ]) {
    assert.equal(bank.length, next.count * stride);
    assert.notEqual(bank.buffer, original.buffer);
    assert.deepEqual(bank.subarray(0, original.length), original);
    const hold = original.subarray(-stride);
    for (let i = source.count; i < next.count; ++i)
      assert.deepEqual(bank.subarray(i * stride, (i + 1) * stride), hold);
  }
  const { sequence } = await openVideoMotion(core, saveVideoMotion(next, 'Long motion'));
  for (const field of ['editorKeys', 'pinSteps', 'landing', 'roles'])
    assert.deepEqual(sequence[field], source[field]);
  assert.deepEqual(sequence.times, next.times);
  assert.deepEqual(sequence.track.positions, next.track.positions);
  assert.deepEqual(sequence.before, next.before);
  assert.deepEqual(structuredClone(source), snapshot);
});

test('Uniform extensions preserve the original clock exactly, including awkward duration rounding', async () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh());
  // Multiplying 1/60 by 481 then dividing by 481 changes the low bit.
  for (const count of [241, 482]) {
    const next = resizeMotion(source, count);
    assert.equal(next.pinSteps, undefined);
    assert.equal(next.selfAnimated, true);
    assert.deepEqual(next.times.subarray(0, source.count), source.times);
    near(next.rig.duration, (count - 1) / 60);
    const { sequence } = await openVideoMotion(core, saveVideoMotion(next, 'Exact timing'));
    assert.deepEqual(sequence.times, next.times);
    const back = resizeMotion(sequence, source.count);
    assert.deepEqual(back.track.positions, source.track.positions);
    assert.deepEqual(back.times, source.times);
  }
});

test('Trimming retains the last protected frame and refuses to remove a key, pin or landing', () => {
  const source = recording(new Core(bytes));
  assert.throws(() => resizeMotion(source, 90), /pose keys/);
  const unkeyed = { ...source, editorKeys: [] };
  assert.throws(() => resizeMotion(unkeyed, 64), /protected/);
  assert.throws(() => resizeMotion({ ...unkeyed, pinSteps: [] }, 38), /landing/);
  const next = resizeMotion(source, 91);
  assert.equal(next.rig.duration, source.times[90]);
  assert.deepEqual(next.times, source.times.slice(0, 91));
  assert.deepEqual(next.editorKeys, source.editorKeys);
  assert.deepEqual(next.landing, source.landing);
  assert.deepEqual(next.pinSteps, source.pinSteps);
  const end = (91 * source.track.positions.length) / source.count;
  assert.deepEqual(next.track.positions, source.track.positions.slice(0, end));
  assert.deepEqual(next.before, source.before.slice(0, end));
  assert.equal(next.resolved, undefined);
});

function clock(times) {
  const count = times.length;
  return {
    sourceMotion: true,
    take: fresh(),
    count,
    times: Float64Array.from(times),
    rig: { joints: [{ parent: -1 }, { parent: 0 }], duration: times.at(-1) },
    track: { positions: new Float32Array(count * 6) },
  };
}

test('Length limits include the final frame and enforce saveable duration at any cadence', () => {
  const coarse = clock([0, 0.2, 0.4]);
  assert.equal(resizeMotion(coarse, 2).rig.duration, 0.2);
  assert.throws(() => resizeMotion(clock([0, 0.19, 0.4]), 2), /0\.2 seconds/);
  for (const wrong of [0, 1, 2.5, NaN, Infinity, '4', maxRecordingSamples + 1])
    assert.throws(() => resizeMotion(coarse, wrong), /frame count/);
  const longest = resizeMotion(coarse, maxRecordingSamples);
  assert.equal(longest.times.length, maxRecordingSamples);
  assert.equal(longest.track.positions.length, maxRecordingSamples * 6);
  assert.equal(longest.rig.duration, (maxRecordingSamples - 1) * 0.2);
});

test('Malformed banks, collapsed clocks and excessive extension durations fail before publication', () => {
  const good = clock([0, 0.1, 0.2]);
  assert.throws(() => resizeMotion({ ...good, sourceMotion: false }, 8), /editable motion/);
  assert.throws(() => resizeMotion({ ...good, before: new Float32Array(2) }, 8), /sample data/);
  assert.throws(
    () => resizeMotion({ ...good, track: { positions: new Float32Array(19) } }, 8),
    /sample data/,
  );
  assert.throws(() => resizeMotion(clock([0, 0.15, 0.14, 0.2]), 8), /increasing/);
  assert.throws(() => resizeMotion(clock([0, 1, 86400]), 4), /length/);
  // The source samples survive float32 conversion. Two appended ones collide.
  assert.throws(() => resizeMotion(clock([0, 8191.9995, 8192]), 5), /increasing/);
});

test('Resizing preserves a muscle pulse in seconds and refuses a partial or complete cut', () => {
  const core = new Core(bytes);
  const pulse = { ...core.musclePresets(0)[0], onset: 0.25, release: 0.625, excitation: 0.75 };
  const preset = core.musclePresets(0)[1];
  const source = newMotion(core, { ...fresh(), muscles: [pulse, preset] });
  const prior = structuredClone(source.take);
  const next = resizeMotion(source, 241);
  next.take = resizeMuscles(source.take, 2, next.rig.duration);
  assert.equal(next.take.muscles[0].onset, 0.125);
  assert.equal(next.take.muscles[0].release, 0.3125);
  assert.deepEqual(next.take.muscles[1], prior.muscles[1]);
  const original = createClipMuscleSamples(core, source);
  const longer = createClipMuscleSamples(core, next);
  for (const i of [20, 30, 38, 70, 75, 90, 120])
    near(original(i).muscles[0].activation, longer(i).muscles[0].activation);
  assert.deepEqual(resizeMuscles(next.take, 4, 2), prior);
  assert.equal(resizeMuscles(next.take, 4, 1.25).muscles[0].release, 1);
  for (const duration of [0.4, 0.5, 1.2])
    assert.throws(() => resizeMuscles(next.take, 4, duration), /muscle pulse/);
  assert.deepEqual(source.take, prior);
});
