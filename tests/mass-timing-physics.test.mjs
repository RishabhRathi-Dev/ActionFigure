import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newMotionFrames } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { beginMassEdit } from '../apps/studio/mass-edit.js';
import { massPath } from '../apps/studio/motion-path.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { timingPhysics } from '../apps/studio/timing-physics.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { massMotion } from '../apps/studio/weight-guide.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes);
const settings = {
  autoPhysics: true,
  strength: 1,
  friction: 0.8,
  influence: 0,
  secondary: defaultSecondary(),
};
const solve = (source) => solveEditedClip(core, { source, keys: source.editorKeys, settings });
const timing = (source, step, target) =>
  pathTiming({ times: source.times, step, target, stops: pathAnchors(source) });

// Use the browser worker's real entry point, with only the transport in process.
test.before(async () => {
  globalThis.self = {};
  await import('../apps/studio/worker.js');
});
test.after(() => delete globalThis.self);

function createWorker() {
  return {
    postMessage(data) {
      self.postMessage = (reply, transfer) => this.onmessage({ data: structuredClone(reply, { transfer }) });
      self.onmessage({ data: structuredClone(data) });
    },
    terminate() {},
  };
}

function crouch(species, count = 121) {
  const take = newSkeleton(core, species, 'Performer', false);
  take.design.size = 1.1;
  take.design.bones[0].name = 'Body';
  const source = newMotionFrames(core, { ...take, acting: true }, count);
  const step = (count - 1) / 2;
  source.pinSteps = [step - 30, step + 30];
  const joint = source.rig.joints.findIndex((j) => j.name === 'Head');
  const keys = [-1, 1].map((sign) => ({ joint, step: step + sign * 25, degrees: [sign * 2, 0, 0] }));
  const drag = beginMassEdit(core, { source, step, keys }, { falloff: 0.32 });
  source.editorKeys = drag(new Vector3(0.02, -0.05, 0.03)).take.keys;
  source.resolved = { ...settings, positions: solve(source).positions };
  return source;
}

function earlier(source) {
  const { editorKeys: keys, resolved, count } = source;
  const center = (count - 1) / 2;
  const step = center - 5;
  const evaluator = withCorrection(source, compileClipKeys(source, keys), resolved);
  const clip = { source, step, keys, evaluator, resolved };
  const states = [];
  const live = timingPhysics({
    bytes,
    clip,
    settings,
    createWorker,
    redraw() {},
    status: (...s) => states.push(s),
  });
  // Reverse direction in the same gesture to exercise worker reuse.
  live.request(timing(source, step, step - 3));
  const warp = timing(source, step, center);
  live.request(warp);
  const feet = source.rig.joints.filter((j) => j.foot).length;
  assert.deepEqual(states.at(-1), ['live', 'Live physics · ' + feet + ' feet planted']);
  const view = live.display(clip);
  assert.equal(view.source.times[center], source.times[step]);
  assert.equal(view.source.poseTimes, source.poseTimes ?? source.times);
  return { view, clip, ...live.finish(warp) };
}

// Time integral of squared COM acceleration on nonuniform intervals.
// Weigh each joint and the prop midpoint just as the viewport does.
function dynamics({ source, evaluator }, times) {
  const { count, poseTimes } = source;
  const frames = Array.from({ length: count }, (_, i) => evaluator.pose(i));
  const { points } = massPath(core, frames, false);
  let previous,
    integral = 0;
  for (let i = 1; i < count; ++i) {
    const v = points[i]
      .clone()
      .sub(points[i - 1])
      .divideScalar(times[i] - times[i - 1]);
    if (previous) integral += v.distanceToSquared(previous) / ((times[i] - times[i - 2]) / 2);
    previous = v;
  }
  const clock = { count, times, poseTimes, duration: times.at(-1) };
  const vertical = (i) => massMotion(points, i, clock).velocity.y;
  return { integral, down: -vertical(52), up: vertical(68) };
}

test('Live weight timing carries momentum through an edited crouch with exact planted feet across custom rigs', () => {
  for (const species of rigs.keys()) {
    const source = crouch(species);
    const before = structuredClone(source);
    const { view, clip, result } = earlier(source);
    assert.deepEqual(structuredClone(source), before);
    assert.deepEqual(result, solve(view.source));
    assert.equal(result.stats.slipAfter, 0);
    const authored = compileClipKeys(source, source.editorKeys).bake().track.positions;
    const { positions } = result;
    const stride = positions.length / source.count;
    for (const step of [...source.pinSteps, ...source.editorKeys.map((k) => k.step)]) {
      const row = (bank) => bank.subarray(step * stride, (step + 1) * stride);
      assert.deepEqual(row(positions), row(authored));
    }
    for (const [j, joint] of source.rig.joints.entries())
      if (joint.foot)
        for (let k = 3 * j; k < positions.length; k += stride)
          assert.deepEqual(positions.subarray(k, k + 6), authored.subarray(3 * j, 3 * j + 6));

    const original = dynamics(clip, source.times);
    const stale = dynamics(clip, view.source.times);
    const live = dynamics(view, view.source.times);
    assert.ok(live.down > original.down * 1.1 && live.up < original.up * 0.9);
    assert.ok(live.integral < stale.integral * 0.85);
  }
});

test('An already retimed long weight path previews the same central poses after reopening', async () => {
  const source = crouch(3, 921);
  const timed = retimePath(source, timing(source, 470, 472));
  timed.resolved = { ...settings, positions: solve(timed).positions };
  const { sequence } = await openVideoMotion(core, saveVideoMotion(timed, 'Weight shift'));
  const { view, preview, result } = earlier(sequence);
  assert.equal(result, undefined);
  assert.ok(preview.first > 0);
  assert.deepEqual(view.source.poseTimes, source.times);
  const full = solve(view.source);
  assert.equal(full.stats.slipAfter, 0);
  const stride = full.positions.length / source.count;
  for (let i = 370; i <= 550; ++i) {
    const pose = view.evaluator.pose(i);
    for (const [j, joint] of pose.joints.entries()) {
      const p = new Vector3().fromArray(full.positions, i * stride + 3 * j);
      assert.ok(joint.p.distanceTo(p) < 0.0005);
    }
  }
});

test('A timing cut cannot lend a foot plant or pressure impulse to its neighbour', () => {
  const source = newMotionFrames(core, fresh(), 121);
  const stride = source.track.positions.length / source.count;
  for (let i = 60; i < source.count; ++i) source.times[i] += 0.1;
  source.rig.duration = source.times.at(-1);
  source.variableTime = true;
  // Sample 59 touches down alone before a 117 ms shot boundary.
  for (let i = 0; i < 59; ++i)
    for (let j = 0; j < source.rig.joints.length; ++j) source.track.positions[i * stride + j * 3 + 1] += 0.05;
  const timed = retimePath(source, timing(source, 35, 38));
  const pose = compileClipKeys(timed, []).pose(59);
  assert.equal(
    markClipContacts(timed, 59, pose).joints.some((j) => j.planted),
    false,
  );
  assert.throws(() => beginMassEdit(core, { source: timed, step: 59 }), /planted/);

  const first = 53;
  const points = Array.from(
    timed.times.slice(first, 67),
    (t, i) => new Vector3(2 * t + (i + first >= 60 ? 6 : 0), 1, 0),
  );
  for (const step of [59, 60]) {
    const clock = { ...timed, first, duration: timed.rig.duration };
    const motion = massMotion(points, step - first, clock);
    assert.ok(Math.abs(motion.velocity.x - 2) < 1e-8);
    assert.equal(motion.acceleration, undefined);
  }
});

test('Stretching playback cannot turn a sliding pad into a new support', () => {
  const source = newMotionFrames(core, fresh(), 121);
  const stride = source.track.positions.length / source.count;
  for (let i = 0; i < source.count; ++i)
    for (let j = 0; j < source.rig.joints.length; ++j)
      source.track.positions[i * stride + 3 * j] += i * 0.004;
  const timed = retimePath(source, timing(source, 55, 60));
  assert.ok(timed.times[67] - timed.times[66] > 0.025);
  const pose = compileClipKeys(timed, []).pose(67);
  assert.equal(
    markClipContacts(timed, 67, pose).joints.some((j) => j.planted),
    false,
  );
});
