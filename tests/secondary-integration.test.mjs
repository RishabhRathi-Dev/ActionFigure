import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { openGraph, saveGraph } from '../apps/studio/graph-file.js';
import { composeGraph, connect, emptyGraph } from '../apps/studio/state-graph.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(wasm),
  solver = new Core(wasm);

const base = { strength: 1, friction: 0.8, influence: 1 };
const auto = { ...base, autoPhysics: true };
const secondary = { strength: 1, damping: 0.5, bones: [] };
const only = { ...base, secondaryOnly: true, secondary };
const solve = (source, settings) =>
  solveEditedClip(solver, { source, keys: source.editorKeys ?? [], settings });
const strideOf = ({ rig }) => 3 * (rig.joints.length + Number(!!rig.prop));
const distance = (a, b, i, j = i) => Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]);

function actor(species, kind = 'stock') {
  const draft =
    kind === 'stock' ? fresh(species) : newSkeleton(core, species, 'Actor ' + species, kind === 'bare');
  if (draft.design) {
    draft.design.size = 1.08;
    const { bones } = draft.design;
    bones.forEach((b, i) => (b.name = 'Part ' + i));
    const link = bones.length;
    bones.push(
      {
        name: 'Streamer',
        source: -1,
        parent: 2,
        offset: [-0.11, 0.08, 0.08],
        radius: 0.01,
        mass: 0.06,
        scale: 1,
      },
      {
        name: 'Fringe',
        source: -1,
        parent: link,
        offset: [-0.14, 0, 0.035],
        radius: 0.008,
        mass: 0.05,
        scale: 1,
      },
    );
  }
  return { ...draft, acting: true, physics: { ...defaults, load: 1.35 } };
}

function walk(config) {
  const take = core.load({ ...config, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const source = trialMotion(core, { take, frames }, 0, (i) => i === 20 || i === 96);
  source.editorKeys = [{ step: 61, joint: 2, degrees: [0, 0, 3] }];
  return source;
}

function same(a, b, label) {
  assert.equal(a.length, b.length, label);
  const at = a.findIndex((v, i) => v !== b[i]);
  assert.equal(at, -1, label + ' at ' + at + ' (' + a[at] + ' vs ' + b[at] + ')');
}

// Independent of names in the editor, a paw wrist is part of the load-bearing leg.
// A hard child of a moving link still inherits the rotation of its parent.
function movedBranches(source, secondary) {
  const changes = new Map(secondary.bones.map(({ joint, softness }) => [joint, softness]));
  const { rig, take, roles } = source;
  const moving = [];
  for (const [id, j] of rig.joints.entries()) {
    const role = roles?.[id] ?? j.name;
    const soft =
      /^(Tail |Trunk )| ear$|^Custom$/.test(role) || (take.species === 0 && / (wrist|hand)$/.test(role));
    moving.push(!!(secondary.strength && (moving[j.parent] || (changes.get(id) ?? soft))));
  }
  return moving;
}

// Measure the incremental pass against the same Auto physics (or editor) pose.
// A foot sliding together with its toes can pass every bone-length check.
function checkMotion(source, settings, { positions: p, stats }, before) {
  const { rig, count, pinSteps = [], editorKeys = [] } = source;
  const stride = strideOf(source);
  const moved = movedBranches(source, settings.secondary);
  assert.equal(p.length, count * stride);
  assert.ok(p.every(Number.isFinite));
  const pins = new Set([0, count - 1, ...pinSteps, ...editorKeys.map((k) => k.step)]);
  for (const step of pins) {
    const start = step * stride;
    same(
      p.subarray(start, start + stride),
      before.subarray(start, start + stride),
      'protected sample ' + step,
    );
  }
  const shifts = new Float64Array(rig.joints.length);
  let axisTurn = 0;
  for (let i = 0; i < count; i++) {
    const row = i * stride;
    for (const [joint, { parent }] of rig.joints.entries()) {
      const a = row + 3 * joint,
        b = row + 3 * parent;
      const drift = distance(p, before, a);
      shifts[joint] = Math.max(shifts[joint], drift);
      if (!moved[joint]) assert.equal(drift, 0, 'rigid joint ' + joint + ' sample ' + i);
      if (parent < 0) continue;
      assert.ok(
        Math.abs(distance(p, p, a, b) - distance(before, before, a, b)) < 2e-5,
        'stretched joint ' + joint + ' sample ' + i,
      );
      assert.ok(p[a + 1] >= Math.min(0, before[a + 1]) - 1e-5, 'floor at joint ' + joint + ' sample ' + i);
    }
    if (!rig.prop) continue;
    const { joint, length } = rig.prop;
    const axis = row + stride - 3,
      grip = row + 3 * joint,
      parent = row + 3 * rig.joints[joint].parent;
    const dot = (q) =>
      (q[grip] - q[parent]) * q[axis] +
      (q[grip + 1] - q[parent + 1]) * q[axis + 1] +
      (q[grip + 2] - q[parent + 2]) * q[axis + 2];
    const tipHeight = (q) => q[grip + 1] + length * q[axis + 1];
    assert.ok(Math.abs(Math.hypot(p[axis], p[axis + 1], p[axis + 2]) - 1) < 2e-5, 'unit prop direction');
    assert.ok(
      Math.abs(dot(p) - dot(before)) < 2e-5,
      'prop twisted independently of its socket at sample ' + i,
    );
    assert.ok(tipHeight(p) >= Math.min(0, tipHeight(before)) - 1e-5, 'prop hit the floor at sample ' + i);
    axisTurn = Math.max(axisTurn, distance(p, before, axis));
  }
  if (rig.prop && !moved[rig.prop.joint]) assert.equal(axisTurn, 0);
  assert.ok(Math.abs(stats.secondaryPeak - Math.max(...shifts)) < 1e-6, 'peak follow-through');
  assert.ok(Number.isInteger(stats.secondaryBones) && stats.secondaryBones >= 0);
  return { peak: Math.max(...shifts), shifts, axisTurn };
}

async function header(file) {
  const size = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
  return JSON.parse(await file.slice(8, 8 + size).text());
}

async function roundTrip(source, settings, positions) {
  const file = saveVideoMotion({ ...source, resolved: { ...settings, positions } }, 'Follow through');
  assert.equal((await header(file)).version, 5);
  const { sequence } = await openVideoMotion(core, file);
  const { positions: replayed, ...restored } = sequence.resolved;
  assert.deepEqual(restored, settings);
  assert.deepEqual(sequence.pinSteps, source.pinSteps);
  assert.deepEqual(sequence.editorKeys ?? [], source.editorKeys ?? []);
  same(sequence.times, source.times, 'sample clock');
  same(sequence.track.positions, source.track.positions, 'source track');
  same(replayed, positions, 'baked motion');
  same(solve(sequence, restored).positions, positions, 'reopened solve does not stack offsets');
  return sequence;
}

for (const [species, [name]] of rigs.entries()) {
  test(
    name + ' preserves contacts, locked poses and socket geometry across stock, renamed and pruned rigs',
    async () => {
      for (const kind of ['stock', 'renamed', 'bare']) {
        const source = walk(actor(species, kind));
        const native = source.track.positions.slice();
        const authored = compileClipKeys(source, source.editorKeys).bake().track.positions;
        for (const settings of [only, { ...auto, secondary }]) {
          const baseline = settings.autoPhysics ? solve(source, auto).positions : authored;
          const result = solve(source, settings);
          const { peak, shifts, axisTurn } = checkMotion(source, settings, result, baseline);
          assert.ok(
            peak > 1e-5 && result.stats.secondaryPeak > 0 && result.stats.secondaryBones > 0,
            kind + ' inert result',
          );
          if (kind !== 'stock') assert.ok(shifts.at(-1) > 1e-5, 'free branch responds');
          if (kind !== 'bare' && (species === 0 || species === 5))
            assert.ok(axisTurn > 1e-5, 'carried prop follows grip');
          if (kind === 'renamed' && settings.autoPhysics) await roundTrip(source, settings, result.positions);
          same(source.track.positions, native, 'untouched source');
        }
      }
    },
  );
}

function streamer() {
  const config = actor(0, 'bare');
  config.acting = false;
  config.design.bones.at(-2).offset = [0, 0, 0.2];
  config.design.bones.at(-1).offset = [0, 0, 0.14];
  const source = newMotion(core, config, 3);
  source.variableTime = true;
  for (let i = 1; i < source.count; i += 2) source.times[i] += 0.001;
  return source;
}
function shiftX(source, displacement) {
  const stride = strideOf(source);
  const p = source.track.positions;
  for (const [i, time] of source.times.entries()) {
    for (let j = 0; j < source.rig.joints.length; j++) p[i * stride + 3 * j] += displacement(time);
  }
}
function pulse(t) {
  const u = Math.max(0, Math.min(1, (t - 0.5) / 0.35));
  return 0.25 * u * u * (3 - 2 * u);
}

test('follow-through opposes acceleration, swings after the stop, and settles on an uneven sample clock', async () => {
  const rest = streamer();
  same(solve(rest, only).positions, rest.track.positions, 'rest');
  shiftX(rest, (t) => 0.1 * t);
  same(solve(rest, only).positions, rest.track.positions, 'constant velocity');

  const source = streamer();
  shiftX(source, pulse);
  function response(damping) {
    const settings = { ...only, secondary: { ...secondary, damping } };
    const result = solve(source, settings);
    checkMotion(source, settings, result, source.track.positions);
    const offsets = source.times.map((_, i) => {
      const x = (i + 1) * strideOf(source) - 3;
      return result.positions[x] - source.track.positions[x];
    });
    assert.ok(
      offsets.slice(0, 30).every((x) => x === 0),
      'no motion before the drive',
    );
    assert.ok(offsets[36] < -0.001, 'trails the moving attachment');
    assert.ok(offsets[54] > 0.001, 'swings forward after the stop');
    assert.ok(
      offsets.slice(150).every((x) => Math.abs(x) < 0.0005),
      'no sustained jitter',
    );
    return Math.max(...offsets.slice(66).map(Math.abs));
  }
  assert.ok(response(0) > response(1), 'damping reduces ringing');
  const settings = {
    ...only,
    secondary: { ...secondary, bones: [{ joint: source.rig.joints.length - 1, softness: 0.6 }] },
  };
  await roundTrip(source, settings, solve(source, settings).positions);
});

test('hard wrists lock exactly, while a hard hand on a soft wrist still carries the loaded socket', () => {
  const human = walk(actor(0));
  const hardHands = [10, 11, 19, 20].map((joint) => ({ joint, softness: 0 }));
  const authored = compileClipKeys(human, human.editorKeys).bake().track.positions;
  for (const profile of [
    { ...secondary, bones: hardHands },
    { ...secondary, strength: 0 },
  ]) {
    const result = solve(human, { ...only, secondary: profile });
    same(result.positions, authored, 'fully hard pose');
    assert.equal(result.stats.secondaryBones, 0);
    assert.equal(result.stats.secondaryPeak, 0);
  }
  const dino = walk(actor(1, 'renamed'));
  const settings = {
    ...only,
    secondary: {
      ...secondary,
      bones: [
        { joint: 19, softness: 1 },
        { joint: 20, softness: 0 },
      ],
    },
  };
  const before = compileClipKeys(dino, dino.editorKeys).bake().track.positions;
  const { shifts, axisTurn } = checkMotion(dino, settings, solve(dino, settings), before);
  assert.equal(shifts[10], 0);
  assert.ok(shifts[19] > 0.001 && shifts[20] > 0.001 && axisTurn > 0.001);
});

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

test('AAFG v3 replaces embedded follow-through once, preserving artist locks on a retargeted path', async () => {
  const a = walk(actor(0));
  const b = walk(actor(5, 'renamed'));
  const replace = { ...secondary, damping: 0.33, bones: [{ joint: 38, softness: 0.7 }] };
  const target = actor(5, 'renamed');
  const primary = solve(b, auto).positions;
  const baseline = {
    ...path(a, { ...b, resolved: { ...auto, positions: primary } }),
    target,
    secondary: replace,
  };
  const expected = composeGraph(core, baseline);
  const embedded = (source, settings) => ({
    ...source,
    resolved: { ...settings, positions: solve(source, settings).positions },
  });
  const graph = {
    ...path(embedded(a, only), embedded(b, { ...auto, secondary })),
    secondary: replace,
    target,
  };
  const file = saveGraph(graph);
  assert.equal((await header(file)).version, 3);
  const loaded = await openGraph(core, file);
  assert.deepEqual(loaded.secondary, replace);
  assert.deepEqual(loaded.clips[0].source.resolved.secondary, secondary);
  const { source, sections } = composeGraph(core, loaded);
  same(source.track.positions, expected.source.track.positions, 'no accumulated follow-through');
  const bridge = sections.find((s) => s.edge);
  const at = bridge.end;
  assert.deepEqual(source.pinSteps, [0, 20, 61, 96, at + 20, at + 61, at + 96, source.count - 1]);
  const settings = { ...auto, secondary: loaded.secondary };
  const result = solve(source, settings);
  const before = solve(source, auto).positions;
  checkMotion(source, settings, result, before);
  const stride = strideOf(source);
  assert.ok(
    [bridge.start, bridge.end].some((i) => distance(result.positions, before, i * stride + 38 * 3) > 0.0001),
    'the loaded trunk follows through a join',
  );
  await roundTrip(source, settings, result.positions);

  const invalid = { ...graph, secondary: { ...replace, bones: [{ joint: 19, softness: 1 }] } };
  assert.throws(() => composeGraph(core, invalid), /secondary/i);
  await assert.rejects(async () => openGraph(core, saveGraph(invalid)), /secondary/i);
});

test('reject support chains, ambiguous overrides and unsafe values before solving or saving', () => {
  const source = walk(actor(3, 'renamed'));
  const shape = (...joints) => ({ ...secondary, bones: joints.map((joint) => ({ joint, softness: 1 })) });
  for (const profile of [
    shape(0),
    shape(2),
    shape(6),
    shape(10),
    shape(11),
    shape(12),
    shape(29, 29),
    shape(79),
    { ...secondary, damping: NaN },
    { ...secondary, strength: 1.1 },
    { ...secondary, bones: [{ joint: 29, softness: -0.01 }] },
  ]) {
    const options = { ...only, secondary: profile };
    assert.throws(() => solve(source, options), /secondary/i);
    const resolved = { ...options, positions: source.track.positions };
    assert.throws(() => saveVideoMotion({ ...source, resolved }, 'Invalid'), /secondary/i);
    assert.throws(() => saveGraph({ ...path(source), secondary: profile }), /secondary/i);
  }
  assert.throws(() => solve(source, { ...auto, secondary, secondaryOnly: true }), /secondary/i);
  assert.throws(() => solve(source, { ...base, secondaryOnly: true }), /secondary/i);
});
