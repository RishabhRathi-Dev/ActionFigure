import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, defaults, fresh, RecordingError } from '../apps/studio/core.js';
import { runRecording } from '../apps/studio/recording-player.js';

const bytes = readFileSync('build/studio.wasm');
const core = new Core(bytes);
function pulse(species, bone, axis, angle, count = 25) {
  const take = {
    ...fresh(species),
    acting: true,
    physics: { ...defaults, assisted: false, muscleOnly: true, movement: 1 },
  };
  const joint = core.rigTemplate(species).bones.findIndex((j) => j.name === bone);
  const rotations = Array.from({ length: count }, (_, i) => {
    const a = i === (count - 1) / 2 ? angle / 2 : 0;
    const q = [0, 0, 0, Math.cos(a)];
    q[axis] = Math.sin(a);
    return q;
  }).flat();
  return { take, track: { seconds: 2, joints: [joint], rotations, jumps: [] } };
}

test('Recording retries are limited to the three physical solver failures', () => {
  for (const status of [1, 2, 6, 7, 99]) assert.equal(new RecordingError(status).retryable, false);
  for (const status of [3, 4, 5]) assert.equal(new RecordingError(status).retryable, true);
});

test('The solver and worker agree on retryable recording failures', async (t) => {
  // Use the real worker entry point and WASM. Only the transport runs in
  // process so the test works without a browser or a generated HTML file.
  globalThis.self = {};
  globalThis.AF_WORKER = '';
  globalThis.Worker = class {
    postMessage(data) {
      self.postMessage = (reply) => this.onmessage({ data: structuredClone(reply) });
      self.onmessage({ data: structuredClone(data) });
    }
    terminate() {}
  };
  t.after(() => {
    delete globalThis.Worker;
    delete globalThis.AF_WORKER;
    delete globalThis.self;
  });
  await import('../apps/studio/worker.js');
  const signal = new AbortController().signal;
  const { take, track } = pulse(0, 'Right elbow', 1, 0);
  const overlap = [1, 1.01].map((apex) => ({ apex, lift: 1 }));
  for (const [input, message, retry] of [
    [pulse(2, 'Spine', 0, 1.4, 3), /cannot reach/, true],
    [pulse(0, 'Spine', 0, 2.8), /Could not balance/, true],
    [pulse(0, 'Right elbow', 1, 2.8), /lost contact/, true],
    [{ take, track: { ...track, jumps: overlap } }, /takeoff and landing/, false],
    [{ take, track: { ...track, joints: [0] } }, /recording channels/, false],
    [{ take, track: null }, /Invalid recording data/, false],
    [{ take, track: { ...track, rotations: [] } }, /Invalid recording data/, false],
  ]) {
    const verify = (error) => {
      assert.match(error.message, message);
      assert.equal(error.retryable === true, retry);
      return true;
    };
    assert.throws(() => core.solveRecording(input.take, input.track), verify);
    await assert.rejects(runRecording(bytes, input.take, input.track, signal), verify);
  }
  const result = await runRecording(bytes, take, track, signal);
  assert.equal(result.count, 121);
  await assert.rejects(
    runRecording(bytes, take, track, AbortSignal.abort()),
    (error) => error.name === 'AbortError' && !error.retryable,
  );
  globalThis.Worker.prototype.postMessage = function () {
    this.onmessageerror();
  };
  await assert.rejects(
    runRecording(bytes, take, track, signal),
    (error) => /unavailable/.test(error.message) && !error.retryable,
  );
});
