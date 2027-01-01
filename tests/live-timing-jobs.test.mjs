import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { pathTiming } from '../apps/studio/path-timing.js';
import { timingPhysics } from '../apps/studio/timing-physics.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { correctionPreview } from '../apps/studio/clip-results.js';

function gesture(count = 121) {
  const times = Float64Array.from({ length: count }, (_, i) => i / 60);
  const step = (count - 1) / 2;
  const source = {
    sourceMotion: true,
    take: { speed: 1, travel: false },
    count,
    times,
    rig: { duration: times.at(-1), joints: [{ p: new Vector3() }, { p: new Vector3() }] },
    track: { positions: new Float32Array(6 * count) },
    resolved: { positions: new Float32Array(6 * count) },
    before: new Float32Array(6 * count),
  };
  const settings = { autoPhysics: true };
  const clip = { source, keys: [], evaluator: { pose: (i) => trackedPose(source, i) } };
  const messages = [],
    states = [];
  let closed = 0,
    redraws = 0;
  const worker = {
    postMessage(request) {
      messages.push(request);
    },
    terminate() {
      ++closed;
    },
  };
  const live = timingPhysics({
    bytes: new Uint8Array(2),
    clip,
    settings,
    createWorker: () => worker,
    redraw: () => ++redraws,
    status: (state) => states.push(state),
  });
  function reply(value, first) {
    const positions = new Float32Array(6 * (first === undefined ? count : 541)).fill(value);
    const recording = { positions, first, stats: {} };
    worker.onmessage({ data: { recording } });
    return recording;
  }
  return {
    live,
    clip,
    worker,
    messages,
    states,
    reply,
    closed: () => closed,
    redraws: () => redraws,
    warp: (delta) => pathTiming({ times, step, target: step + delta, radius: 0.32 }),
  };
}

test('rapid timing changes coalesce and a reversed solve cannot flash or commit', () => {
  const { live, clip, messages, states, reply, closed, warp, redraws } = gesture();
  const end = warp(-4);
  live.request(warp(5));
  live.request(warp(6));
  live.request(end);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].clip.source.resolved, undefined);
  assert.equal(messages[0].clip.source.before, undefined);
  reply(1);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].clip, undefined);
  assert.equal(messages[1].step, 56);
  assert.equal(messages[1].timing[56], end.time(56));
  assert.equal(live.display(clip), clip);
  assert.equal(redraws(), 0);
  const result = reply(2);
  assert.equal(states.at(-1), 'live');
  const shown = live.display(clip);
  assert.equal(shown.evaluator.pose(56).joints[0].p.x, 2);
  assert.equal(shown.source.poseTimes, clip.source.times);
  assert.equal(live.finish(end).result, result);
  assert.equal(closed(), 1);
  assert.equal(states.at(-1), undefined);
  assert.equal(live.display(clip), clip);
  assert.equal(clip.source.resolved.positions[0], 0);
});

test('an early release, cancellation or failure never promotes an outdated solve', () => {
  for (const reason of ['early', 'cancel', 'error']) {
    const { live, worker, states, reply, closed, warp, redraws } = gesture();
    live.request(warp(3));
    reply(1);
    const latest = warp(6);
    live.request(latest);
    if (reason === 'error') {
      worker.onerror();
      assert.equal(states.at(-1), 'deferred');
    }
    const result = live.finish(reason === 'cancel' ? undefined : latest);
    assert.ok(result.settings.autoPhysics);
    assert.equal(result.result, undefined);
    assert.equal(result.preview, undefined);
    const before = redraws();
    reply(2);
    assert.equal(redraws(), before);
    assert.equal(closed(), 1);
  }
});

test('a local preview indexes absolute samples and can never become the final bank', () => {
  const { live, clip, warp, reply } = gesture(901);
  const latest = warp(2);
  live.request(latest);
  reply(3, 182);
  const { evaluator } = live.display(clip);
  for (const i of [0, 181, 723, 900]) assert.equal(evaluator.pose(i).joints[0].p.x, 0);
  for (const i of [182, 452, 722]) assert.equal(evaluator.pose(i).joints[0].p.x, 3);
  const finish = live.finish(latest);
  const controls = { ...clip.evaluator, angles: () => [1, 2, 3] };
  const reopened = correctionPreview(clip.source, controls, finish.preview);
  assert.deepEqual(reopened.evaluator.angles(0, 452), [1, 2, 3]);
  assert.equal(reopened.evaluator.pose(452).joints[0].p.x, 3);
  assert.equal(finish.result, undefined);
});
