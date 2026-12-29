import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh } from '../apps/studio/core.js';
import { assess, recordingPose } from '../apps/studio/recording.js';
import { recordMotion } from '../apps/studio/retarget.js';
import { tuneTake } from '../apps/studio/take-tuning.js';

test('Automatic tuning recovers a fast sword strike without losing the motion or adding a guide', async () => {
  const core = new Core(readFileSync('build/studio.wasm'));
  const source = { ...fresh(), acting: true };
  const joint = core.rigTemplate(0).bones.findIndex((bone) => bone.name === 'Right elbow');
  const seconds = 2;
  // A quarter-second attack at 12 Hz, bracketed by a quiet stance.
  const frames = Array.from({ length: 25 }, (_, i) => {
    const angle = Math.abs(i - 12) <= 1 ? (170 * Math.PI) / 180 : 0;
    return {
      pair: [
        { x: 200, y: 200 },
        { x: 200 + 100 * Math.sin(angle), y: 200 + 100 * Math.cos(angle) },
      ],
    };
  });
  function solve({ blend, smooth }) {
    const { take, track } = recordMotion(core, source, frames, {
      mode: 'side',
      joint,
      seconds,
      blend: blend / 100,
      smoothing: smooth / 100,
    });
    return core.solveRecording(take, track);
  }
  const initial = { blend: 65, smooth: 0 };
  const { settings, sequence, attempts, baseline } = await tuneTake({
    initial,
    auto: true,
    seconds,
    signal: new AbortController().signal,
    jumps: [],
    evaluate: solve,
  });
  assert.ok(baseline.error > 0.3 && baseline.slip > 0.2);
  assert.ok(attempts > 1);
  assert.equal(settings.blend, initial.blend, 'Smoothing alone suffices for this strike');
  assert.ok(settings.smooth > initial.smooth);
  assert.equal(assess(sequence, []).warning, false);
  assert.equal(sequence.rig.duration, seconds);
  assert.ok(sequence.rig.prop && sequence.take.physics.muscleOnly);
  assert.equal(sequence.peaks[3], 0);
  assert.ok(sequence.peaks[4] < 1e-7);
  for (let i = 0; i < sequence.count; ++i) assert.equal(recordingPose(sequence, i).stats.contacts, 2);
  // Saving the selected settings must reproduce the solver result exactly.
  assert.deepEqual(sequence.samples, solve(settings).samples);
  const arm = (i) => {
    const { joints } = recordingPose(sequence, i);
    return joints[joint].p.clone().sub(joints[joints[joint].parent].p);
  };
  assert.ok(arm(0).angleTo(arm(60)) > Math.PI / 4, 'The strike was flattened');
});
