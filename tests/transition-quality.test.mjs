import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { composeGraph, connect, emptyGraph } from '../apps/studio/state-graph.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const strideOf = ({ rig }) => 3 * (rig.joints.length + Number(!!rig.prop));

function path(...sources) {
  const clips = sources.map((source, i) => ({ id: 'c' + i, name: 'Asset ' + i, source }));
  const nodes = clips.map(({ id, source }, i) => ({
    id: 's' + i,
    clip: id,
    x: i * 190,
    y: 30,
    first: 0,
    last: source.count - 1,
  }));
  const graph = { ...emptyGraph(), clips, nodes, start: 's0' };
  for (let i = 1; i < nodes.length; i++) connect(graph, nodes[i - 1].id, nodes[i].id).seconds = 0.35;
  return graph;
}

function starters(species, acting = false) {
  const config = { ...fresh(species), acting, travel: true };
  const idle = newMotion(core, config, 1);
  const take = core.load(config);
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const walk = trialMotion(core, { take, frames }, 0);
  const jump = trialMotion(core, core.simulate(config, { movement: 1 }), 0);
  return { idle, walk, jump };
}
function velocity(source, p, j, i) {
  const stride = strideOf(source);
  const k = i * stride + 3 * j;
  const seconds = source.times[i] - source.times[i - 1];
  return [0, 1, 2].map((d) => (p[k + d] - p[k + d - stride]) / seconds);
}
function dv(source, p, j, i) {
  const left = velocity(source, p, j, i),
    right = velocity(source, p, j, i + 1);
  return Math.hypot(...left.map((v, k) => v - right[k]));
}

function preview(graph) {
  const { source, sections } = composeGraph(core, graph);
  const settings = {
    strength: 1,
    friction: source.take.physics?.friction ?? defaults.friction,
    influence: 1,
    autoPhysics: true,
  };
  const { positions: p } = solveEditedClip(core, { source, keys: [], settings });
  const stride = strideOf(source);
  return { source, p, stride, edges: sections.filter((s) => s.edge) };
}

// The graph preview follows the pelvis in X and switches sample rates at
// both joins. Measure the RMS velocity change on screen in metres/second.
function visibleVelocityChange({ source, p }, i) {
  const before = source.rig.joints.map((_, j) => velocity(source, p, j, i));
  const after = source.rig.joints.map((_, j) => velocity(source, p, j, i + 1));
  const camera = after[0][0] - before[0][0];
  let sum = 0;
  for (const [j, [x, y, z]] of after.entries()) {
    const [a, b, c] = before[j];
    sum += (x - a - camera) ** 2 + (y - b) ** 2 + (z - c) ** 2;
  }
  return Math.sqrt(sum / after.length);
}

function checkSeams(clip) {
  const { source, p, stride, edges } = clip;
  const joints = source.rig.joints;
  const pads = joints.flatMap((b, j) => (b.foot ? [j] : []));
  const forelimb = joints.findIndex((b) => b.name === 'Left hand' || b.name === 'Left paw');
  const contact = (i, j) => {
    const k = i * stride + 3 * j;
    return Math.min(p[k + 1], p[k + 4]) < 0.0005;
  };
  for (const { start, end } of edges) {
    for (const i of [start, end]) {
      const change = visibleVelocityChange(clip, i);
      assert.ok(change < 0.26, 'visible RMS velocity change ' + change + ' m/s at ' + i);
      const hand = dv(source, p, forelimb, i);
      assert.ok(hand < 0.65, 'hand or paw velocity changed ' + hand + ' m/s at ' + i);
      // Catch a velocity spike shifted a frame or two inside the blend.
      for (let k = i - 4; k <= i + 4; k++)
        assert.ok(visibleVelocityChange(clip, k) < 0.95, 'whole-pose jolt at ' + k);
    }
    for (let i = start; i <= end; i++) {
      assert.ok(
        pads.some((j) => contact(i, j)),
        'no grounded support at ' + i,
      );
      for (const j of pads) {
        if (!(contact(i - 1, j) && contact(i, j) && contact(i + 1, j))) continue;
        const k = i * stride + 3 * j;
        const slip = Math.hypot(p[k] - p[k - stride], p[k + 2] - p[k + 2 - stride]);
        assert.ok(slip < 0.001, 'sliding ' + joints[j].name + ' at ' + i + ' by ' + slip + ' m');
      }
    }
  }
}
for (const [species, [name]] of rigs.entries()) {
  test(name + ' starter path carries motion across both joins while retaining support', () => {
    for (const loaded of [false, true]) {
      const { idle, walk, jump } = starters(species, loaded);
      const clip = preview(path(idle, walk, jump));
      checkSeams(clip);
      const launch = clip.edges.at(-1).end;
      const height = (i) => clip.p[i * clip.stride + 1];
      assert.ok(height(launch) < height(0) - 0.005, 'returned to rest before starting the jump');
      assert.ok(height(launch - 2) > height(launch + 2), 'lost the descending motion at the join');
    }
  });
}

test('Human transfers weight before stepping and follows the arm swing through the final stride', () => {
  const { idle, walk, jump } = starters(0);
  const {
    source,
    p,
    stride,
    edges: [go, launch],
  } = preview(path(idle, walk, jump));
  const joint = (name) => source.rig.joints.findIndex((j) => j.name === name);
  const left = joint('Left foot'),
    right = joint('Right foot');
  let liftoff = go.start;
  while (liftoff < go.end && p[liftoff * stride + 3 * left + 1] < 0.001) liftoff++;
  assert.ok(liftoff < go.end);
  const stance = (i) => Math.abs(p[i * stride + 2] - p[i * stride + 3 * right + 2]);
  assert.ok(stance(go.start) - stance(liftoff - 1) > 0.001, 'pelvis did not move toward the support');
  const hand = joint('Left hand');
  const swing = (i) => p[i * stride + 3 * hand] - p[i * stride];
  assert.ok(swing(launch.start + 2) < swing(launch.start) - 0.003, 'arm snapped back to neutral');
});

test('Keys and locks near a transition survive the entire compose and physics pipeline', () => {
  const { idle, walk, jump } = starters(0, true);
  idle.editorKeys = [{ joint: 10, step: 58, degrees: [0, 0, 15] }];
  walk.pinSteps = [3, 117];
  walk.editorKeys = [{ joint: 10, step: 118, degrees: [0, 0, -15] }];
  jump.pinSteps = [4];
  const graph = path(idle, walk, jump);
  const original = graph.clips.map((c) => c.source.track.positions.slice());
  const {
    source,
    p,
    stride,
    edges: [go, launch],
  } = preview(graph);
  for (const [n, { source: input }] of graph.clips.entries()) {
    assert.deepEqual(input.track.positions, original[n]);
    const first = [0, go.end, launch.end][n];
    const authored = compileClipKeys(input, input.editorKeys ?? []).bake().track.positions;
    for (const i of [...(input.pinSteps ?? []), ...(input.editorKeys ?? []).map((k) => k.step)]) {
      const step = first + i;
      assert.ok(source.pinSteps.includes(step));
      const k = stride * step;
      assert.deepEqual(p.subarray(k, k + stride), source.track.positions.subarray(k, k + stride));
      // World alignment only turns around the vertical axis. Check actual
      // keyed joint heights including the payload, beyond mere pin metadata.
      for (let j = 1; j < stride; j += 3) assert.ok(Math.abs(p[k + j] - authored[i * stride + j]) < 1e-5);
    }
  }
});

test('Two instances of a traveling walk continue forward through the shared pose', () => {
  for (const [species, [name]] of rigs.entries()) {
    const { walk } = starters(species);
    const graph = path(walk);
    graph.nodes.push({ ...graph.nodes[0], id: 'repeat', x: 250 });
    connect(graph, graph.start, 'repeat').seconds = 0.35;
    const {
      source,
      p,
      stride,
      edges: [edge],
    } = preview(graph);
    const { start, end } = edge;
    const pace = (walk.track.positions.at(-stride) - walk.track.positions[0]) / walk.rig.duration;
    const expected = pace * (source.times[end] - source.times[start]);
    const travel = p[end * stride] - p[start * stride];
    assert.ok(travel > 0.6 * expected && travel < 1.4 * expected, name + ' stopped or surged');
    if (species === 0) {
      const feet = source.rig.joints.flatMap((j, k) => (j.foot ? [3 * k] : []));
      const [trailing, leading] = feet.sort((a, b) => p[start * stride + a] - p[start * stride + b]);
      const swing = (start + 3) * stride;
      assert.ok(
        p[swing + trailing + 1] > 0.001 && p[swing + leading + 1] < 0.0005,
        'the foot that just landed immediately swung ahead again',
      );
    }
    for (let i = start + 1; i <= end; i++) {
      const vx = velocity(source, p, 0, i)[0];
      assert.ok(vx > 0.15 * pace, name + ' stalled at sample ' + i);
    }
  }
});
