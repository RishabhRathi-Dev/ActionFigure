import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { composeGraph, connect, emptyGraph } from '../apps/studio/state-graph.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
function gait(species) {
  const take = core.load({ ...fresh(species), travel: true, acting: false });
  return trialMotion(core, { take, frames: Array.from({ length: 121 }, (_, i) => core.sample(i / 120)) }, 0);
}
function join(a, b) {
  const clips = [
    { id: 'a', name: 'Entry', source: a },
    { id: 'b', name: 'Exit', source: b },
  ];
  const nodes = clips.map(({ id, source }) => ({
    id,
    clip: id,
    x: 0,
    y: 0,
    first: 0,
    last: source.count - 1,
  }));
  const graph = { ...emptyGraph(), start: 'a', clips, nodes };
  connect(graph, 'a', 'b').seconds = 0.35;
  const { source, sections } = composeGraph(core, graph);
  const {
    times,
    track: { positions: p },
  } = source;
  const d = p.length / source.count;
  const point = (i, j) => new Vector3().fromArray(p, i * d + 3 * j);
  const velocity = (i, j) =>
    point(i + 1, j)
      .sub(point(i, j))
      .divideScalar(times[i + 1] - times[i]);
  return { point, velocity, ...sections[1] };
}

test('A repeated walk lifts the trailing foot first and keeps the leading foot still until handoff', () => {
  for (const species of [0, 1]) {
    const walk = gait(species);
    const { point, start, end } = join(walk, walk);
    const [back, front] = [6, 15].sort((a, b) => point(start, a).x - point(start, b).x);
    const early = start + Math.floor((end - start) / 4),
      late = end - (early - start);
    assert.ok(point(early, back).y > 0.01);
    assert.ok(point(early, front).distanceTo(point(start, front)) < 1e-5);
    assert.ok(point(late, front).y > 0.01);
    assert.ok(point(late, back).distanceTo(point(end, back)) < 1e-5);
  }
});

test('A retargeted fast stride keeps a bend in the load-bearing knee through the join', () => {
  for (const species of [0, 5]) {
    const idle = newMotion(core, { ...fresh(species), acting: true }, 1);
    const { point, velocity, start, end } = join(idle, gait(3));
    for (let i = start + 1; i < end; i++) {
      const hip = point(i, 3),
        knee = point(i, 4),
        ankle = point(i, 5);
      const reach = hip.distanceTo(knee) + knee.distanceTo(ankle);
      assert.ok(hip.distanceTo(ankle) < 0.999 * reach);
      assert.ok(velocity(i, 4).distanceTo(velocity(i - 1, 4)) < 3);
    }
  }
});
