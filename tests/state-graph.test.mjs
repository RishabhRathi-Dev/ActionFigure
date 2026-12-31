import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { openGraph, saveGraph } from '../apps/studio/graph-file.js';
import {
  compatible,
  composeGraph,
  connect,
  emptyGraph,
  routeGraph,
  validateGraph,
} from '../apps/studio/state-graph.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b);

function reused(core) {
  const source = newMotion(core, fresh());
  source.variableTime = true;
  for (let i = 1; i < source.count - 1; i++) source.times[i] = 2 * (i / (source.count - 1)) ** 1.3;
  source.pinSteps = [4, 11, 31, 67, 80, 116];
  source.editorKeys = [
    { joint: 19, step: 19, degrees: [0, 8, 0] },
    { joint: 19, step: 80, degrees: [0, 18, 0] },
  ];
  const trims = [
    ['entry', 7, 34],
    ['hold', 60, 93],
    ['exit', 95, 115],
  ];
  const graph = {
    ...emptyGraph(),
    auto: false,
    name: 'Pose → reach',
    start: 'entry',
    clips: [{ id: 'arm', name: 'Arm étude', source }],
    nodes: trims.map(([id, first, last], i) => ({ id, clip: 'arm', first, last, x: 65 * i, y: 25 })),
  };
  connect(graph, 'entry', 'hold').seconds = 0.37;
  connect(graph, 'entry', 'exit').seconds = 0.23;
  connect(graph, 'hold', 'entry').seconds = 0.41;
  return graph;
}

test('One clip can drive several trims with exact sample clocks, independent pins and a closed cycle', async () => {
  const core = new Core(bytes);
  const graph = reused(core);
  const original = await saveGraph(graph).arrayBuffer();
  const { source: asset } = graph.clips[0];
  const input = compileClipKeys(asset, asset.editorKeys).bake().track.positions;
  const { source, sections, step } = composeGraph(core, graph);
  const { count, times, track, pinSteps } = source;
  const stride = track.positions.length / count;
  assert.equal(count, 108);
  assert.equal(source.loop, true);
  assert.equal(step, 38);
  assert.deepEqual(
    sections.map((s) => [s.id, s.edge, s.start, s.end]),
    [
      ['entry', false, 0, 27],
      ['e1', true, 27, 49],
      ['hold', false, 49, 82],
      ['e3', true, 82, 107],
    ],
  );
  assert.deepEqual(pinSteps, [0, 4, 12, 24, 27, 49, 56, 69, 82, 107]);
  for (const [first, last, start] of [
    [7, 34, 0],
    [60, 93, 49],
  ]) {
    for (let i = first; i <= last; i++)
      close(times[start + i - first] - times[start], asset.times[i] - asset.times[first]);
    // An identity world-space alignment can change a signed zero.
    assert.ok(
      track.positions
        .subarray(start * stride, (start + last - first + 1) * stride)
        .every((v, i) => v === input[first * stride + i]),
    );
  }
  close(times[49] - times[27], 0.37);
  close(times[107] - times[82], 0.41);
  close(
    source.rig.duration,
    asset.times[34] - asset.times[7] + 0.37 + asset.times[93] - asset.times[60] + 0.41,
  );
  assert.ok(times.every((v, i) => !i || v > times[i - 1]));
  assert.ok(track.positions.subarray(0, stride).every((v, i) => v === track.positions.at(i - stride)));
  track.positions.fill(0);
  times.fill(0);
  pinSteps.length = 0;
  assert.deepEqual(await saveGraph(graph).arrayBuffer(), original);
  const loaded = await openGraph(core, new Blob([original]));
  assert.equal(loaded.auto, false);
  assert.equal(loaded.name, graph.name);
  assert.deepEqual(loaded.nodes, graph.nodes);
  assert.deepEqual(loaded.edges, graph.edges);
  assert.equal(loaded.clips.length, 1);
  assert.equal(loaded.clips[0].name, graph.clips[0].name);
  assert.deepEqual(loaded.clips[0].source.times, asset.times);
  assert.deepEqual(loaded.clips[0].source.editorKeys, asset.editorKeys);
  assert.deepEqual(loaded.clips[0].source.pinSteps, asset.pinSteps);
});

test('Changing the active branch or the start reroutes without duplicating assets or repeated states', () => {
  const core = new Core(bytes);
  const graph = reused(core);
  const route = () => routeGraph(graph).map(({ node }) => node.id);
  const [primary, alternative, back] = graph.edges;
  assert.equal(connect(graph, 'entry', 'hold'), primary);
  assert.equal(graph.edges.length, 3);
  assert.deepEqual(route(), ['entry', 'hold']);
  graph.edges = [alternative, primary, back];
  assert.deepEqual(route(), ['entry', 'exit']);
  const { source } = composeGraph(core, graph);
  assert.equal(source.count, 62);
  assert.equal(source.loop, false);
  assert.deepEqual(source.pinSteps, [0, 4, 12, 24, 27, 41, 61]);
  graph.start = 'hold';
  assert.deepEqual(route(), ['hold', 'entry', 'exit']);
  connect(graph, 'exit', 'entry');
  assert.deepEqual(route(), ['hold', 'entry', 'exit']);
  assert.equal(composeGraph(core, graph).source.loop, false);
  assert.equal(graph.clips.length, 1);
});

function starters(core, species, custom) {
  const draft = custom ? newSkeleton(core, species, 'Puppet', false) : fresh(species);
  if (custom) {
    draft.design.size = 1.05;
    draft.design.bones[1].name = 'Bridge';
  }
  const take = core.load({ ...draft, acting: true, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const walk = trialMotion(core, { take, frames }, 0, (step) => step === 30);
  const idle = newMotion(core, take, 1);
  const jump = trialMotion(core, core.simulate(take, { ...defaults, movement: 1 }), 0);
  const clips = [
    { id: 'rest', name: 'Idle', source: idle },
    { id: 'gait', name: 'Walk', source: walk },
    { id: 'leap', name: 'Jump', source: jump },
  ];
  const nodes = clips.map((c, i) => ({
    id: 'n' + i,
    clip: c.id,
    first: 0,
    last: c.source.count - 1,
    x: 150 * i,
    y: 20,
  }));
  const graph = { ...emptyGraph(), clips, nodes, start: 'n0' };
  connect(graph, 'n0', 'n1');
  connect(graph, 'n1', 'n2');
  return graph;
}

test('Loaded idle, walk and jump states round-trip and solve on every stock and scaled custom rig', async () => {
  const core = new Core(bytes);
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const graph = starters(core, species, custom);
      assert.equal(graph.auto, true);
      const original = saveGraph(graph);
      const { source: expected } = composeGraph(core, graph);
      const restored = await openGraph(core, original);
      assert.equal(restored.auto, true);
      const { source } = composeGraph(core, restored);
      assert.ok(source.rig.prop);
      assert.equal(source.count, 343);
      assert.deepEqual(source.pinSteps, [0, 60, 81, 111, 201, 222, 342]);
      assert.deepEqual(source.times, expected.times);
      assert.deepEqual(source.track.positions, expected.track.positions);
      const { positions } = solveEditedClip(core, { source, keys: [], settings });
      const stride = positions.length / source.count;
      for (const i of source.pinSteps)
        assert.deepEqual(
          positions.slice(i * stride, (i + 1) * stride),
          source.track.positions.slice(i * stride, (i + 1) * stride),
        );
      const file = saveVideoMotion({ ...source, resolved: { ...settings, positions } }, 'Path');
      const { sequence } = await openVideoMotion(core, file);
      assert.deepEqual(sequence.resolved.positions, positions);
      assert.deepEqual(sequence.times, source.times);
      assert.deepEqual(sequence.pinSteps, source.pinSteps);
      assert.deepEqual(await saveGraph(graph).arrayBuffer(), await original.arrayBuffer());
    }
});

test('A return to Start with world travel retains the closing transition without a playback jump', () => {
  const core = new Core(bytes);
  const graph = starters(core, 0, false);
  const edge = connect(graph, 'n2', 'n0');
  const { source, sections } = composeGraph(core, graph);
  assert.equal(sections.at(-1).id, edge.id);
  const stride = source.track.positions.length / source.count;
  const x = (i) => source.track.positions[stride * i];
  assert.ok(Math.abs(x(0) - x(source.count - 1)) > 1);
  assert.equal(source.loop, false);
});

test('A solved library asset keeps its raw bank, reference and displayed correction separate', async () => {
  const core = new Core(bytes);
  const graph = reused(core);
  const asset = graph.clips[0].source;
  asset.before = asset.track.positions.slice();
  const { positions } = solveEditedClip(core, { source: asset, keys: asset.editorKeys, settings });
  asset.resolved = { ...settings, positions };
  const restored = await openGraph(core, saveGraph(graph));
  const copy = restored.clips[0].source;
  assert.deepEqual(copy.track.positions, asset.track.positions);
  assert.deepEqual(copy.before, asset.before);
  assert.deepEqual(copy.resolved, asset.resolved);
  const { source } = composeGraph(core, restored);
  const stride = positions.length / asset.count;
  assert.deepEqual(source.track.positions.slice(0, 28 * stride), positions.slice(7 * stride, 35 * stride));
  assert.equal(source.resolved, undefined);
  assert.equal(source.editorKeys, undefined);
});

test('Matching rigs bypass transfer while different bone lengths can connect automatically', () => {
  const core = new Core(bytes);
  const graph = reused(core);
  const draft = newSkeleton(core, 0, 'Actor', false);
  draft.design.bones[2].name = 'Torso';
  const asset = graph.clips[0].source;
  assert.ok(compatible(asset, newMotion(core, draft)));
  assert.equal(compatible(asset, newMotion(core, { ...draft, acting: true })), false);
  draft.design.size = 1.2;
  graph.clips.push({ id: 'big', name: 'Giant', source: newMotion(core, draft) });
  graph.nodes.push({ id: 'other', clip: 'big', x: 10, y: 10, first: 1, last: 40 });
  assert.ok(!compatible(asset, graph.clips[1].source));
  connect(graph, 'entry', 'other');
  assert.equal(graph.edges.length, 4);
  assert.equal(validateGraph(graph), graph);
});

test('Empty, excessively long, very short and clipped flight paths are rejected before playback', async () => {
  const core = new Core(bytes);
  const empty = emptyGraph();
  assert.deepEqual(await openGraph(core, saveGraph(empty)), empty);
  assert.throws(() => composeGraph(core, empty), /animation/);
  const graph = reused(core);
  graph.edges = [];
  graph.nodes[0].last = 8;
  assert.throws(() => composeGraph(core, graph), /0.2/);
  graph.nodes[0].last = 25;
  graph.clips[0].source.landing = { first: 10, last: 30, edge: 1, height: 0.12, direction: 1 };
  assert.throws(() => composeGraph(core, graph), /flight/);
  const source = newMotion(core, fresh(), 60);
  const nodes = Array.from({ length: 31 }, (_, i) => ({
    id: 'n' + i,
    clip: 'long',
    first: 0,
    last: source.count - 1,
    x: i,
    y: 0,
  }));
  const edges = nodes.slice(1).map(({ id }, i) => ({ id: 'e' + i, from: nodes[i].id, to: id, seconds: 0.1 }));
  const large = { ...emptyGraph(), start: 'n0', clips: [{ id: 'long', name: 'Long', source }], nodes, edges };
  assert.throws(() => composeGraph(core, large), /Trim/);
});

function rewrite(file, mutate) {
  const prefix = file.slice(0, 8);
  const view = new DataView(prefix);
  const end = 8 + view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(file.slice(8, end)));
  mutate(header);
  const json = new TextEncoder().encode(JSON.stringify(header));
  view.setUint32(4, json.length, true);
  return new Blob([prefix, json, file.slice(end)]);
}

test('Untrusted graph metadata cannot introduce dangling references, invalid trims or duplicate routes', async () => {
  const core = new Core(bytes);
  const file = await saveGraph(reused(core)).arrayBuffer();
  for (const change of [
    (g) => (g.version = 3),
    (g) => (g.version = 2),
    (g) => (g.target = fresh(3)),
    (g) => Object.assign(g, { version: 2, target: { ...fresh(), design: { bones: [] } } }),
    (g) => Object.assign(g, { version: 2, target: { ...fresh(), species: 80 } }),
    (g) =>
      Object.assign(g, {
        version: 2,
        target: { ...fresh(), keys: [{ step: 2, joint: 5, degrees: [0, 1, 2] }] },
      }),
    (g) => (g.auto = 'false'),
    (g) => (g.name = ' '),
    (g) => (g.start = 'nowhere'),
    (g) => (g.clips[0].id = 'not valid'),
    (g) => g.clips[0].size++,
    (g) => (g.clips[0].size = -1),
    (g) => (g.clips[0].size = 1.5),
    (g) => (g.nodes[0].clip = 'missing'),
    (g) => (g.nodes[0].id = g.nodes[1].id),
    (g) => (g.nodes[0].first = -1),
    (g) => (g.nodes[0].first = g.nodes[0].last),
    (g) => (g.nodes[0].last = 121),
    (g) => (g.nodes[0].x = 10001),
    (g) => (g.nodes[0].y = null),
    (g) => (g.edges[0].from = 'missing'),
    (g) => (g.edges[0].to = 'missing'),
    (g) => (g.edges[0].seconds = 0.09),
    (g) => (g.edges[0].seconds = 1.51),
    (g) => g.edges.push({ ...g.edges[0], id: 'duplicate' }),
    (g) => (g.edges[1].id = g.edges[0].id),
  ])
    await assert.rejects(() => openGraph(core, rewrite(file, change)), String(change));
  // A file may declare only graph metadata and bounded AFVM clips.
  const restored = await openGraph(
    core,
    rewrite(file, (g) => {
      g.clips[0].source = { track: { positions: [0, 0, 0] } };
      g.nodes[0].rig = { joints: [] };
      g.edges[0].script = 'unused';
    }),
  );
  assert.equal(restored.clips[0].source.count, 121);
  assert.equal(restored.nodes[0].rig, undefined);
  assert.equal(restored.edges[0].script, undefined);
});

test('Truncated, oversized and corrupted files fail at the graph and embedded clip boundaries', async () => {
  const core = new Core(bytes);
  const file = await saveGraph(reused(core)).arrayBuffer();
  const start = 8 + new DataView(file).getUint32(4, true);
  const corrupt = (offset, value) => {
    const copy = file.slice(0);
    new DataView(copy).setUint32(offset, value, true);
    return new Blob([copy]);
  };
  for (const bad of [
    { size: 512 * 1024 * 1024 + 1 },
    new Blob([file.slice(0, 7)]),
    new Blob([file.slice(0, start - 1)]),
    new Blob([file.slice(0, -1)]),
    new Blob([file, new Uint8Array(1)]),
    corrupt(0, 0),
    corrupt(4, 0xffffffff),
    corrupt(8, 0xffffffff),
    corrupt(start, 0),
    corrupt(start + 4, 0xffffffff),
    corrupt(file.byteLength - 4, 0x7fc00000),
  ])
    await assert.rejects(() => openGraph(core, bad));
});
