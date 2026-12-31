import { checkRecording, checkedLanding } from './glb.js';
import { maxRecordingSamples } from './recording-limits.js';
import { compileClipKeys } from './clip-keys.js';
import { blendTransition } from './state-blend.js';
import { anticipateLoad } from './transition-load.js';
import { alignState, plantTransition } from './state-support.js';
import { flatExit, rebaseApproach, restoreStage } from './state-landing.js';
import { fresh, rigs } from './core.js';
import { motionRig } from './custom-motion.js';
import { transferPose } from './retarget-pose.js';
import { fitRetargetSupports } from './retarget-support.js';
import { checkedSecondary } from './secondary-settings.js';
import { solveEditedClip } from './clip-solve.js';

export const emptyGraph = () => ({
  name: 'Motion study',
  auto: true,
  clips: [],
  nodes: [],
  edges: [],
  start: null,
});
export const nextId = (items, prefix) => {
  let i = 1;
  while (items.some((a) => a.id === prefix + i)) ++i;
  return prefix + i;
};

function valid(ok) {
  if (!ok) throw new Error('Invalid animation graph. Check the clips, states and transitions.');
}

// A target is just a rig configuration. Do not carry the current motion's
// edits, muscle commands or indexed channels into other animations.
export function targetTake({ species, acting, design, physics }) {
  return { ...fresh(species), acting, ...(design && { design }), ...(physics && { physics }) };
}

// Only skip the fit for identical geometry. Two custom branches can have
// equal lengths while pointing in different directions at rest.
export function compatible(a, b) {
  const x = a.rig,
    y = b.rig;
  return (
    a.take.species === b.take.species &&
    x.joints.length === y.joints.length &&
    x.prop?.joint === y.prop?.joint &&
    x.prop?.length === y.prop?.length &&
    x.joints.every(
      (j, i) =>
        j.parent === y.joints[i].parent &&
        !!j.foot === !!y.joints[i].foot &&
        (a.take.design?.bones[i].source ?? i) === (b.take.design?.bones[i].source ?? i) &&
        j.p.distanceTo(y.joints[i].p) < 1e-6,
    )
  );
}
export function validateGraph(graph) {
  const { name, clips, nodes, edges, start } = graph;
  const label = (v) => typeof v === 'string' && v.trim().length && v.length <= 100;
  const ids = (items, max) => {
    valid(Array.isArray(items) && items.length <= max);
    const set = new Set();
    for (const item of items) {
      valid(typeof item?.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(item.id) && !set.has(item.id));
      set.add(item.id);
    }
  };
  valid(label(name) && typeof graph.auto === 'boolean');
  const { target } = graph;
  if (target !== undefined)
    valid(
      target?.version === 1 &&
        Number.isInteger(target.species) &&
        !!rigs[target.species] &&
        typeof target.acting === 'boolean' &&
        target.speed === 1 &&
        target.travel === false &&
        Array.isArray(target.keys) &&
        !target.keys.length &&
        target.muscles === undefined &&
        (target.design === undefined || Array.isArray(target.design?.bones)),
    );
  ids(clips, 64);
  ids(nodes, 128);
  ids(edges, 256);
  const assets = new Map(clips.map((c) => [c.id, c]));
  for (const c of clips) {
    valid(label(c.name) && c.source?.sourceMotion);
    checkRecording(c.source);
  }
  const states = new Map();
  for (const n of nodes) {
    const source = assets.get(n.clip)?.source;
    valid(
      source &&
        Number.isInteger(n.first) &&
        Number.isInteger(n.last) &&
        n.first >= 0 &&
        n.first < n.last &&
        n.last < source.count &&
        [n.x, n.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 10000),
    );
    states.set(n.id, source);
  }
  valid(nodes.length ? states.has(start) : start === null);
  if (graph.secondary !== undefined) checkedSecondary(graph.secondary, !target && states.get(start));
  const seen = new Set();
  for (const edge of edges) {
    const pair = edge.from + '>' + edge.to;
    valid(
      states.has(edge.from) &&
        states.has(edge.to) &&
        !seen.has(pair) &&
        Number.isFinite(edge.seconds) &&
        edge.seconds >= 0.1 &&
        edge.seconds <= 1.5,
    );
    seen.add(pair);
  }
  return graph;
}

export function connect(graph, from, to) {
  const existing = graph.edges.find((e) => e.from === from && e.to === to);
  if (existing) return existing;
  const edge = { id: nextId(graph.edges, 'e'), from, to, seconds: 0.35 };
  validateGraph({ ...graph, edges: [...graph.edges, edge] });
  graph.edges.push(edge);
  return edge;
}

// The first outgoing edge is the active branch. Stop at the first
// repeated entry, retaining its transition so a return to Start loops.
export function routeGraph(graph) {
  const route = [],
    seen = new Set();
  let at = graph.start;
  while (at && !seen.has(at)) {
    seen.add(at);
    const node = graph.nodes.find((n) => n.id === at);
    const edge = graph.edges.find((e) => e.from === at);
    const clip = graph.clips.find((c) => c.id === node.clip);
    route.push({ node, edge, clip });
    at = edge?.to;
  }
  return route;
}

// Authoring keys and applied correction stay in the asset. The composed
// take works on detached world rows and preserves the actual source clock.
function crop(clip, node, replaceSecondary, core) {
  const { source } = clip;
  const { first, last } = node;
  const landing = checkedLanding(source.landing, source.count);
  if (landing?.height && (first > landing.first || last < landing.last))
    throw new Error('Include the full flight from takeoff through the raised landing in this trim.');
  const keys = source.editorKeys ?? [];
  // Apply follow-through once in destination space, continuously through
  // transitions. Recover the primary solve if this asset already had it.
  let bank = source.resolved?.positions;
  if (replaceSecondary && source.resolved?.secondary) {
    const { secondary, secondaryOnly, positions, ...settings } = source.resolved;
    bank = secondaryOnly ? undefined : solveEditedClip(core, { source, keys, settings }).positions;
  }
  bank ??= compileClipKeys(source, keys).bake().track.positions;
  const stride = bank.length / source.count;
  const times = source.times.slice(first, last + 1);
  for (let i = 1; i < times.length; i++) times[i] -= times[0];
  times[0] = 0;
  const pins = [...new Set([...(source.pinSteps ?? []), ...keys.map((k) => k.step)])]
    .filter((i) => i >= first && i <= last)
    .map((i) => i - first)
    .sort((a, b) => a - b);
  const { muscles, ...take } = source.take;
  return {
    take,
    rig: { ...source.rig, duration: times.at(-1) },
    roles: source.roles,
    sourceMotion: true,
    tracked: true,
    mode: 'body',
    variableTime: true,
    count: times.length,
    times,
    pinSteps: pins,
    ...(landing?.height && {
      landing: { ...landing, first: landing.first - first, last: landing.last - first },
    }),
    track: { positions: bank.slice(first * stride, (last + 1) * stride) },
  };
}

// Fit before aligning states. Every bridge and subsequent physics pass
// then sees exactly one skeleton, one payload and one set of point masses.
function retarget(source, target, masses) {
  const result = {
    ...source,
    take: target.take,
    roles: target.roles,
    rig: { ...target.rig, duration: source.rig.duration, travel: 0 },
  };
  if (compatible(source, target)) return result;
  const transfer = transferPose(source, target);
  result.track = { positions: transfer.positions };
  if (source.landing) {
    const { height, edge } = source.landing;
    result.landing = checkedLanding(
      {
        ...source.landing,
        height: Math.min(0.4, height * transfer.scale),
        edge: edge * transfer.scale,
      },
      source.count,
    );
  }
  fitRetargetSupports(source, result, transfer, masses);
  return result;
}

export function composeGraph(core, graph) {
  validateGraph(graph);
  const path = routeGraph(graph);
  if (!path.length) throw new Error('Add an animation to start a path.');
  const total = path.reduce(
    (n, { node, edge }) => n + node.last - node.first + (edge ? Math.round(edge.seconds * 60) : 0),
    1,
  );
  if (total > maxRecordingSamples)
    throw new Error('Trim the path to fit ' + maxRecordingSamples.toLocaleString() + ' samples.');
  const state = ({ clip, node }) => crop(clip, node, graph.secondary, core);
  const firstClip = state(path[0]);
  const target = graph.target ? motionRig(core, graph.target) : firstClip;
  if (graph.secondary) checkedSecondary(graph.secondary, target);
  if (!graph.target) core.load(target.take);
  const masses = core.mocapMasses();
  const base = retarget(firstClip, target, masses);
  const stride = base.track.positions.length / base.count;
  const positions = new Float32Array(total * stride),
    times = new Float64Array(total);
  const pins = new Set(),
    locked = new Set(),
    sections = [];
  function append(bank, clock, start, id, edge = false) {
    const t = times[start];
    for (let i = 1; i < clock.length; i++) times[start + i] = t + clock[i];
    // Keep the exact source row already written at the start of a bridge.
    if (edge) positions.set(bank.subarray(stride), (start + 1) * stride);
    else positions.set(bank, start * stride);
    const end = start + clock.length - 1;
    // A generated join is a passing pose for secondary motion. Explicit
    // source keys, review locks, flight marks and path ends stay pinned.
    if (!graph.secondary || start === 0) pins.add(start);
    if (!graph.secondary || end === total - 1) pins.add(end);
    sections.push({ id, edge, start, end });
    return end;
  }
  let previous = base,
    landing,
    stageEnd,
    end = 0;
  for (const { node, clip, edge } of path) {
    for (const i of previous.pinSteps) {
      pins.add(end + i);
      locked.add(end + i);
    }
    end = append(previous.track.positions, previous.times, end, node.id);
    if (previous.landing) {
      const start = end + 1 - previous.count;
      const level = previous.landing;
      landing = { ...level, first: start + level.first, last: start + level.last };
      pins.add(landing.first).add(landing.last);
      stageEnd = end;
      previous = flatExit(previous);
    }
    if (!edge) break;
    const next = path.find((item) => item.node.id === edge.to);
    const incoming = next === path[0] ? base : retarget(state(next), target, masses);
    if (incoming.landing && landing) throw new Error('Only one raised landing fits on a path.');
    const aligned = alignState(
      previous,
      incoming.landing ? { ...incoming, landing: undefined } : incoming,
      edge.seconds,
    );
    const bridge = blendTransition(previous, aligned, edge.seconds);
    plantTransition(previous, aligned, bridge, masses);
    end = append(bridge.positions, bridge.times, end, edge.id, true);
    if (incoming.landing) {
      rebaseApproach(positions.subarray(0, (end + 1) * stride), aligned, incoming);
      previous = incoming;
    } else previous = aligned;
  }
  valid(end === total - 1);
  if (
    graph.secondary &&
    path.some(({ clip }) => clip.source.resolved?.secondary && !clip.source.resolved.secondaryOnly)
  )
    core.load(target.take);
  if (landing) restoreStage(positions, base.rig, landing, stageEnd);
  if (times[end] < 0.2) throw new Error('Extend the path to at least 0.2 seconds.');
  if (!positions.every((v) => Math.abs(v) <= 1000))
    throw new Error('This route travels outside the stage. Shorten the path.');
  const loop =
    path.at(-1).edge?.to === graph.start &&
    positions.subarray(0, stride).every((v, i) => Math.abs(v - positions[end * stride + i]) < 0.0002);
  const source = {
    ...base,
    rig: { ...base.rig, duration: times[end] },
    loop,
    count: total,
    times,
    track: { positions },
    ...(landing && { landing }),
    pinSteps: [...pins].sort((a, b) => a - b),
  };
  if (graph.auto && !landing) anticipateLoad(source, sections, locked);
  checkRecording(source);
  const first = sections.find((s) => s.edge);
  return { source, sections, step: first ? Math.round((first.start + first.end) / 2) : 0 };
}
