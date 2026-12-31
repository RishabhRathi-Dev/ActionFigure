import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };

// Set the hip-to-ankle distance just inside full extension without
// lengthening either leg. The authored lower body then holds still.
function extendedStance(core, spread, reserve) {
  const source = newMotion(core, fresh(), 2);
  const base = trackedPose(source, 0);
  const frame = trackedPose(source, 0);
  const [hip, knee, ankle] = base.joints.slice(3, 6).map((j) => j.p);
  const reach = hip.distanceTo(knee) + knee.distanceTo(ankle) - reserve;
  const lift = ankle.y + Math.sqrt(reach ** 2 - spread ** 2) - hip.y;
  for (const { p } of frame.joints) p.y += lift;
  const offsets = [];
  offsets[6] = new Vector3(-spread, 0, 0);
  offsets[15] = new Vector3(spread, 0, 0);
  assert.ok(fitClipSupports(base, frame, offsets));
  const row = frame.joints.flatMap(({ p }) => p.toArray());
  for (let i = 0; i < source.count; i++) source.track.positions.set(row, i * row.length);
  return source;
}

function response(spread, joint, period, angles, reserve = 1e-6) {
  const core = new Core(bytes);
  const source = extendedStance(core, spread, reserve);
  const keys = [];
  for (let step = 0; step < source.count; step += period)
    keys.push({ step, joint, degrees: [0, angles[keys.length % 2], 0] });
  const authored = compileClipKeys(source, keys).bake();
  const { positions, stats } = solveEditedClip(core, { source, keys, settings });
  const solved = { ...source, track: { positions } };
  const stride = positions.length / source.count;
  const row = (p, i) => p.subarray(i * stride, (i + 1) * stride);
  for (const { step } of keys) assert.deepEqual(row(positions, step), row(authored.track.positions, step));

  const history = [];
  let kneeShift = 0,
    stepShift = 0,
    secondDifference = 0;
  for (let i = 0; i < source.count; i++) {
    const raw = trackedPose(authored, i).joints,
      frame = trackedPose(solved, i).joints;
    for (const j of [5, 6, 7, 14, 15, 16])
      assert.ok(frame[j].p.distanceTo(raw[j].p) < 1e-6, 'Foot slipped at sample ' + i);
    for (const j of [4, 5, 13, 14]) {
      const length = (pose) => pose[j].p.distanceTo(pose[pose[j].parent].p);
      assert.ok(Math.abs(length(raw) - length(frame)) < 1e-6, 'Leg stretched at sample ' + i);
    }
    for (const j of [0, 4, 13]) {
      const shift = frame[j].p.clone().sub(raw[j].p);
      if (j !== 0) kneeShift = Math.max(kneeShift, shift.length());
      const prior = history[j];
      const change = prior && shift.clone().sub(prior.shift);
      if (change) stepShift = Math.max(stepShift, change.length());
      if (prior?.change) secondDifference = Math.max(secondDifference, change.distanceTo(prior.change));
      history[j] = { shift, change };
    }
  }
  return { kneeShift, stepShift, secondDifference, balanced: stats.balanced };
}

test('An elbow swing does not pop a nearly straight standing knee at a protected pose', () => {
  const peaks = response(0, 18, 30, [-15, 65]);
  assert.ok(peaks.kneeShift <= 0.04, JSON.stringify(peaks));
  assert.ok(peaks.stepShift < 0.003, JSON.stringify(peaks));
  assert.ok(peaks.secondDifference < 0.002, JSON.stringify(peaks));
});

test('A wide split stance limits balance continuously as either leg reaches full extension', () => {
  for (const reserve of [1e-6, 0.01]) {
    const peaks = response(0.72, 1, 20, [-40, 40], reserve);
    // With a centimetre of reach left, a useful correction is possible.
    if (reserve === 0.01) assert.ok(peaks.balanced > 0 && peaks.kneeShift > 0.001);
    assert.ok(peaks.kneeShift <= 0.04, JSON.stringify(peaks));
    assert.ok(peaks.stepShift < 0.012, JSON.stringify(peaks));
    assert.ok(peaks.secondDifference < 0.006, JSON.stringify(peaks));
  }
});
