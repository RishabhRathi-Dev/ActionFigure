import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { composeGraph, connect, emptyGraph } from '../apps/studio/state-graph.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const up = new Vector3(0, 1, 0);

function path(direction, surrounded = true, acting = true) {
  const idle = newMotion(core, { ...fresh(), acting }, 1);
  const jump = newMotion(core, idle.take, 1);
  const {
    rig,
    count,
    track: { positions: p },
  } = jump;
  const stride = p.length / count;
  const angle = direction === 1 ? 0.48 : Math.PI - 0.36;
  const first = 10,
    last = 50,
    height = 0.163;
  jump.landing = { first, last, height, direction, edge: 2.5 + direction };
  jump.pinSteps = [4, 30, 55];
  jump.variableTime = true;
  for (let i = 0; i < count; i++) {
    jump.times[i] += (i % 2) * 0.002;
    const t = Math.max(0, Math.min(1, (i - first) / (last - first)));
    for (let j = 0; j < stride; j += 3) {
      const k = i * stride + j;
      const v = new Vector3().fromArray(p, k).applyAxisAngle(up, angle);
      if (j < rig.joints.length * 3)
        v.add(new Vector3(2.5 + 2 * t * direction, t * (height + 2 * (1 - t)), 0.7));
      v.toArray(p, k);
    }
  }
  const node = (id, clip = id) => ({ id, clip, x: 0, y: 0, first: 0, last: count - 1 });
  const graph = {
    ...emptyGraph(),
    start: surrounded ? 'in' : 'jump',
    clips: [
      { id: 'idle', name: 'Rest', source: idle },
      { id: 'jump', name: 'Leap', source: jump },
    ],
    nodes: surrounded ? [node('in', 'idle'), node('jump'), node('out', 'idle')] : [node('jump')],
  };
  if (surrounded) {
    graph.nodes[1].first = 3;
    graph.nodes[1].last = 57;
    connect(graph, 'in', 'jump').seconds = 0.37;
    connect(graph, 'jump', 'out').seconds = 0.31;
  }
  return { graph, jump, stride };
}

test('A single jump retains the captured support, prop, pins and variable clock in either direction', () => {
  for (const direction of [-1, 1])
    for (const acting of [true, false]) {
      const { graph, jump } = path(direction, false, acting);
      const { source } = composeGraph(core, graph);
      assert.deepEqual(source.landing, jump.landing);
      assert.deepEqual(source.times, jump.times);
      assert.deepEqual(source.track.positions, jump.track.positions);
      assert.deepEqual(source.pinSteps, [0, 4, 10, 30, 50, 55, 60]);
    }
});

test('Idle → trimmed jump → idle stays in the measured frame, including a turned prop and both bridge heights', async () => {
  for (const direction of [-1, 1]) {
    const { graph, jump, stride: d } = path(direction);
    const original = jump.track.positions.slice();
    const { source, sections } = composeGraph(core, graph);
    const { start, end } = sections[2];
    const offset = start - 3;
    assert.deepEqual(source.landing, { ...jump.landing, first: offset + 10, last: offset + 50 });
    assert.deepEqual(source.pinSteps, [
      0,
      60,
      start,
      offset + 4,
      offset + 10,
      offset + 30,
      offset + 50,
      offset + 55,
      end,
      end + 19,
      end + 79,
    ]);
    assert.deepEqual(jump.track.positions, original);
    const p = source.track.positions;
    assert.deepEqual(p.slice(start * d, (end + 1) * d), original.slice(3 * d, 58 * d));
    for (let i = start; i <= end; i++)
      assert.ok(
        Math.abs(source.times[i] - source.times[start] - (jump.times[i - offset] - jump.times[3])) < 1e-12,
      );
    for (let i = 0; i < source.count; i++) {
      if (i >= start && i <= end) continue;
      const pose = i < start ? start : end;
      for (let j = 0; j < d; j++) assert.ok(Math.abs(p[i * d + j] - p[pose * d + j]) < 2e-6);
    }
    const { sequence } = await openVideoMotion(core, saveVideoMotion(source, 'Step'));
    assert.deepEqual(sequence.landing, source.landing);
    assert.deepEqual(sequence.pinSteps, source.pinSteps);
    assert.deepEqual(sequence.track.positions, p);
    const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
    const { positions } = solveEditedClip(core, { source: sequence, keys: [], settings });
    for (const i of source.pinSteps)
      assert.deepEqual(positions.slice(i * d, (i + 1) * d), p.slice(i * d, (i + 1) * d));
  }
});

test('A second stage, a cut takeoff or landing, and movement back off the platform are refused', () => {
  const { graph, stride } = path(-1);
  graph.nodes[1].first = 11;
  assert.throws(() => composeGraph(core, graph), /flight/);
  graph.nodes[1].first = 3;
  graph.nodes[1].last = 49;
  assert.throws(() => composeGraph(core, graph), /flight/);
  graph.nodes[1].last = 57;
  graph.nodes[2].clip = 'jump';
  assert.throws(() => composeGraph(core, graph), /one raised/);
  graph.nodes[2].clip = 'idle';
  const p = graph.clips[0].source.track.positions;
  for (let k = p.length - stride; k < p.length - 3; k += 3) p[k] -= 3;
  assert.throws(() => composeGraph(core, graph), /landing edge/);
});

test('A resized target scales the ledge, keeps the measured flight clock and lands the following state', async () => {
  for (const direction of [-1, 1]) {
    const { graph, jump } = path(direction);
    const original = composeGraph(core, graph).source;
    const target = newSkeleton(core, 0, 'Long stride', false);
    target.design.size = 1.25;
    target.design.bones[2].name = 'Body';
    graph.target = target;
    const { source } = composeGraph(core, graph);
    assert.deepEqual(source.times, original.times);
    assert.deepEqual(source.pinSteps, original.pinSteps);
    assert.equal(source.landing.direction, direction);
    assert.ok(Math.abs(source.landing.height - jump.landing.height * 1.25) < 1e-6);
    assert.ok(Math.abs(source.landing.edge - jump.landing.edge * 1.25) < 1e-6);
    const { first, last, height } = source.landing;
    const { positions } = source.track;
    const stride = positions.length / source.count;
    for (const [j, joint] of source.rig.joints.entries()) {
      if (!joint.foot) continue;
      const y = (i) => positions[i * stride + j * 3 + 1];
      assert.ok(Math.abs(y(first)) < 1e-6);
      assert.ok(y((first + last) / 2) > height);
      for (let i = last; i < source.count; ++i) assert.ok(Math.abs(y(i) - height) < 1e-6);
    }
    const { sequence } = await openVideoMotion(core, saveVideoMotion(source, 'Step up'));
    assert.deepEqual(sequence.landing, source.landing);
    assert.deepEqual(sequence.take.design, target.design);
  }
});
