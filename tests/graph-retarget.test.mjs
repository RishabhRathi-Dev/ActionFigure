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
import { massCenter } from '../apps/studio/video-flight-fit.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(wasm),
  reference = new Core(wasm);
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 1 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b);
const archive = async (graph) => Buffer.from(await saveGraph(graph).arrayBuffer());
const distance = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);

function walk(config) {
  const take = reference.load({ ...config, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => reference.sample(i / steps));
  return trialMotion(reference, { take, frames }, 0, (i) => i === 30 || i === 90);
}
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

// Compare against a separately loaded destination. A correct row width
// alone cannot detect a stale mass table or a prop attached to the wrong hand.
function targetRig(config, source) {
  const take = reference.load(config);
  const rest = reference.stance(take.physics?.load);
  assert.equal(source.take.species, take.species);
  assert.deepEqual(source.take.design, take.design);
  assert.equal(source.take.acting, take.acting);
  assert.deepEqual(core.mocapMasses(), reference.mocapMasses(), 'Solver retained the source masses');
  const topology = (rig) => rig.joints.map((j) => [j.name, j.parent, j.foot]);
  assert.deepEqual(topology(source.rig), topology(rest));
  assert.equal(source.rig.prop?.joint, rest.prop?.joint);
  assert.equal(source.rig.prop?.length, rest.prop?.length);
  assert.equal(source.rig.travel, 0);
  return rest;
}
function geometry(source, rest, bank = source.track.positions) {
  const stride = 3 * (rest.joints.length + Number(!!rest.prop));
  assert.equal(bank.length, stride * source.count);
  assert.ok(bank.every(Number.isFinite));
  let low = Infinity,
    error = 0;
  for (const [j, joint] of rest.joints.entries()) {
    const parent = joint.parent;
    const length = j ? joint.p.distanceTo(rest.joints[parent].p) : 0;
    for (let k = 3 * j; k < bank.length; k += stride) {
      low = Math.min(low, bank[k + 1]);
      if (j) error = Math.max(error, Math.abs(distance(bank, k, k + 3 * (parent - j)) - length));
    }
  }
  assert.ok(error < 0.0002, 'Changed destination link length by ' + error + ' m');
  assert.ok(low >= -0.0001, 'Joint went below the ground by ' + -low + ' m');
  if (rest.prop) {
    const { joint, length } = rest.prop;
    for (let k = stride - 3; k < bank.length; k += stride) {
      assert.ok(Math.abs(Math.hypot(bank[k], bank[k + 1], bank[k + 2]) - 1) < 0.0002, 'Invalid prop axis');
      const grip = k + 3 - stride + joint * 3;
      assert.ok(bank[grip + 1] + length * bank[k + 1] >= -0.0001, 'Prop tip went below the floor');
    }
  }
}

function reach({ rig: { joints } }) {
  const lengths = joints.flatMap(({ foot }, i) => {
    if (!foot) return [];
    const ankle = joints[i - 1],
      bend = joints[ankle.parent];
    return [ankle.p.distanceTo(bend.p) + bend.p.distanceTo(joints[bend.parent].p)];
  });
  return lengths.reduce((a, b) => a + b, 0) / lengths.length;
}

// A biped's opposite step drives each added forepaw. Check the actual
// contact clock for every transferred foot, even if another foot is down.
function gait(input, source, start, bank = source.track.positions) {
  const before = input.track.positions;
  const src = before.length / input.count,
    dst = bank.length / source.count;
  const flat = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]);
  const touch = (p, k) => Math.min(p[k + 1], p[k + 4]) <= 0.0005;
  const roles = input.rig.joints.map((j, i) => input.roles?.[i] ?? j.name);
  // Allow the support fit to shorten the nominal stride slightly.
  const length = reach(source);
  const expected = (flat(before, 0, before.length - src) * length) / reach(input);
  const actual = flat(bank, start * dst, bank.length - dst);
  assert.ok(Math.abs(actual - expected) < 0.1 * expected, 'Walk lost the destination stride');
  for (let i = start - 20; i <= start; i++)
    assert.ok(distance(bank, i * dst, (i - 1) * dst) < 0.1 * length, 'Root discontinuity in the transition');
  for (const [j, joint] of source.rig.joints.entries()) {
    if (!joint.foot) continue;
    const name = source.roles?.[j] ?? joint.name;
    const driver = roles.indexOf(
      roles.includes(name) ? name : name === 'Left paw' ? 'Right foot' : 'Left foot',
    );
    assert.ok(driver >= 0);
    let held = 0;
    for (let i = 0; i < input.count; i++) {
      const a = i * src + 3 * driver,
        b = (start + i) * dst + 3 * j;
      const down = touch(before, a);
      assert.equal(touch(bank, b), down, name + ' contact timing differs at sample ' + i);
      if (!down || !i || !touch(before, a - src) || flat(before, a, a - src) > 0.0001) continue;
      assert.ok(flat(bank, b, b - dst) < 0.001, name + ' slid at sample ' + i);
      held++;
    }
    assert.ok(held > 0, 'No hold checked for ' + name);
  }
}

async function solve(source, rest) {
  const { positions } = solveEditedClip(core, { source, keys: [], settings });
  geometry(source, rest, positions);
  const stride = positions.length / source.count;
  for (const i of source.pinSteps) {
    const row = (bank) => bank.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(positions), row(source.track.positions), 'Physics changed protected sample ' + i);
  }
  const file = saveVideoMotion({ ...source, resolved: { ...settings, positions } }, 'Transfer');
  const { sequence } = await openVideoMotion(reference, file);
  assert.deepEqual(sequence.resolved.positions, positions);
  assert.deepEqual(sequence.pinSteps, source.pinSteps);
  assert.deepEqual(sequence.times, source.times);
  return positions;
}

const stock = (species) => ({
  ...fresh(species),
  acting: species % 2 === 0,
  physics: { ...defaults, load: 1.35 },
});
for (const [target, [name]] of rigs.entries()) {
  test('Mixed graph uses ' + name + ' for incoming walks from all six rigs', async () => {
    const config = stock(target);
    const idle = newMotion(reference, config, 1);
    for (const [species, [from]] of rigs.entries()) {
      try {
        const incoming = walk(stock(species));
        const graph = path(idle, incoming);
        const original = await archive(graph);
        const { source, sections, step } = composeGraph(core, graph);
        const rest = targetRig(config, source);
        assert.equal(step, 71);
        assert.equal(source.count, 202);
        assert.deepEqual(source.pinSteps, [0, 60, 81, 111, 171, 201]);
        assert.deepEqual(
          sections.map((s) => [s.start, s.end, s.edge]),
          [
            [0, 60, false],
            [60, 81, true],
            [81, 201, false],
          ],
        );
        for (const [i, t] of incoming.times.entries()) near(source.times[81 + i], 1.35 + t);
        assert.ok(source.times.every((t, i) => i === 0 || t > source.times[i - 1]));
        assert.deepEqual(
          source.track.positions.subarray(0, idle.track.positions.length),
          idle.track.positions,
        );
        geometry(source, rest);
        gait(incoming, source, 81);
        const solved = await solve(source, rest);
        gait(incoming, source, 81, solved);
        assert.ok(original.equals(await archive(graph)), 'Composition modified a library asset');
        const reopened = await openGraph(reference, new Blob([original]));
        const rebuilt = composeGraph(core, reopened).source;
        assert.deepEqual(rebuilt.track.positions, source.track.positions);
        assert.deepEqual(rebuilt.times, source.times);
      } catch (error) {
        throw new Error(from + ' to ' + name + ' | ' + error.message, { cause: error });
      }
    }
  });
}

function puppet() {
  const take = newSkeleton(reference, 0, 'Courier', false);
  const { design } = take;
  design.size = 1.09;
  design.bones[2].mass *= 1.2;
  design.bones[2].name = 'Torso';
  design.bones[15].name = 'Sole';
  design.bones[19].name = 'Cuff';
  design.bones[19].scale = 1.18;
  design.bones[20].name = 'Glove';
  design.bones[20].scale = 0.82;
  design.grip = 11;
  design.bones.push({
    name: 'Plume',
    source: -1,
    parent: 22,
    offset: [0.08, 0.02, 0.16],
    mass: 0.08,
    radius: 0.012,
    scale: 1,
  });
  return { ...take, acting: true, physics: { ...defaults, load: 1.8 } };
}

test('A loaded dinosaur shifts weight toward the supporting foot on either human leg lift', async () => {
  const target = { ...stock(1), acting: true };
  for (const [moving, support] of [
    [6, 15],
    [15, 6],
  ]) {
    const lift = newMotion(reference, fresh(), 2);
    lift.editorKeys = [20, 60, 100].map((step) => ({
      joint: moving,
      step,
      degrees: [0, 0, 0],
      offset: [0, step === 60 ? 0.12 : 0, 0],
    }));
    const graph = path(newMotion(reference, target, 1), lift);
    const { source, sections } = composeGraph(core, graph);
    const rest = targetRig(target, source);
    const masses = reference.mocapMasses();
    const before = source.track.positions;
    const after = await solve(source, rest);
    const stride = before.length / source.count;
    const { start, end } = sections.at(-1);
    const center = (positions, i) => massCenter({ rig: rest, positions, masses, stride }, start + i)[2];
    const stance = start * stride + 3 * support;
    const gap = (bank, i) => Math.abs(center(bank, i) - before[stance + 2]);
    assert.ok(gap(before, 60) < gap(before, 0) - 0.01, 'Transfer missed the incoming weight shift');
    for (const i of [40, 80])
      assert.ok(gap(after, i) < gap(before, i) - 0.01, 'No supporting shift between keys');
    assert.ok(after[(start + 60) * stride + 3 * moving + 1] > 0.1, 'Lifted foot stayed down');
    for (const bank of [before, after])
      for (let i = start; i <= end; i++) {
        const heel = i * stride + 3 * support;
        assert.ok(Math.min(bank[heel + 1], bank[heel + 4]) < 0.0005);
        for (const offset of [0, 3])
          assert.ok(distance(bank, stance + offset, heel + offset) < 0.0001, 'Supporting heel or toe moved');
      }
  }
});

test('Turning into a crocodile keeps the takeoff and landing supports while the tail clears the floor', async () => {
  // In the deep preload the longer tail used to raise the entire trunk,
  // releasing both rear feet for two samples before takeoff.
  for (const [species, acting] of [
    [0, false],
    [1, false],
    [1, true],
  ]) {
    const target = { ...stock(2), acting };
    const trial = reference.simulate({ ...stock(species), acting: false }, { movement: 2 });
    const incoming = trialMotion(reference, trial, 0);
    const { source, sections } = composeGraph(core, path(newMotion(reference, target, 1), incoming));
    const rest = targetRig(target, source);
    geometry(source, rest);
    const raw = source.track.positions,
      solved = await solve(source, rest);
    const before = incoming.track.positions,
      src = before.length / incoming.count,
      dst = raw.length / source.count;
    const { start } = sections.at(-1);
    const down = (bank, k) => Math.min(bank[k + 1], bank[k + 4]) <= 0.0005;
    // Each additional front paw follows the opposite hind leg.
    for (const [pad, driver] of [
      [6, 6],
      [11, 15],
      [16, 15],
      [21, 6],
    ]) {
      let held = 0,
        flight = 0;
      for (let i = 1; i < incoming.count; i++) {
        const a = i * src + 3 * driver,
          b = (start + i) * dst + 3 * pad;
        if (!down(before, a)) flight++;
        for (const bank of [raw, solved]) {
          assert.equal(down(bank, b), down(before, a), 'Support changed at sample ' + i);
          if (!down(before, a) || !down(before, a - src)) continue;
          for (const offset of [0, 3]) {
            if (distance(before, a + offset, a + offset - src) > 0.0001) continue;
            assert.ok(
              distance(bank, b + offset, b + offset - dst) < 0.001,
              'Heel or toe slipped at sample ' + i,
            );
            held++;
          }
        }
      }
      assert.ok(held && flight, 'Expected a planted phase and a flight');
    }
  }
});

test('A standalone output rig controls proportions, renamed roles, extra branch, prop socket and payload', async () => {
  const graph = path(walk(stock(1)), walk(stock(3)));
  const config = puppet();
  graph.target = config;
  const restored = await openGraph(reference, saveGraph(graph));
  const original = await archive(restored);
  assert.deepEqual(restored.target, config);
  const { source } = composeGraph(core, restored);
  const rest = targetRig(config, source);
  assert.equal(source.rig.joints.at(-1).name, 'Plume');
  assert.equal(source.rig.prop.joint, 11);
  assert.deepEqual(source.roles, newMotion(reference, config, 1).roles);
  geometry(source, rest);
  gait(graph.clips[1].source, source, 141);
  await solve(source, rest);
  assert.ok(original.equals(await archive(restored)), 'Changing the output affected a library asset');
  // Switching the target leaves both library animations untouched.
  delete restored.target;
  const natural = composeGraph(core, restored).source;
  targetRig(stock(1), natural);
  assert.ok(!natural.rig.prop);
  assert.deepEqual(natural.times, source.times);
  assert.deepEqual(
    restored.clips.map((c) => c.source.take.species),
    [1, 3],
  );
});

function keyedSource() {
  const actor = newSkeleton(reference, 0, 'Performer', false);
  actor.design.bones[18].scale = 0.93;
  actor.design.bones[19].name = 'Pivot';
  actor.design.bones[20].name = 'Mitten';
  const source = newMotion(reference, actor, 2);
  source.variableTime = true;
  for (let i = 1; i < source.count - 1; i += 2) source.times[i] += 0.00091;
  source.pinSteps = [10, 96];
  const key = (step, angle) => ({ joint: 19, step, degrees: [0, angle, 0] });
  source.editorKeys = [key(24, -10), key(84, 10)];
  // A visible correction between the saved keys. This differs from both
  // the input pose bank and the result of applying just the two keys.
  const poses = compileClipKeys(source, [...source.editorKeys, key(42, 35)]).bake().track.positions;
  source.resolved = { ...settings, positions: poses };
  return source;
}

test('Transfer uses the displayed correction once and preserves trimmed irregular clocks and all edit pins', async () => {
  const graph = path(keyedSource());
  const config = puppet();
  graph.target = config;
  Object.assign(graph.nodes[0], { first: 5, last: 112 });
  const loaded = await openGraph(reference, saveGraph(graph));
  const original = await archive(loaded);
  const input = loaded.clips[0].source;
  const { source } = composeGraph(core, loaded);
  const rest = targetRig(config, source);
  geometry(source, rest);
  assert.deepEqual(source.pinSteps, [0, 5, 19, 79, 91, 107]);
  for (const [i, t] of source.times.entries()) near(t, input.times[i + 5] - input.times[5]);
  const { resolved, editorKeys, ...unedited } = input;
  function transfer(asset) {
    return composeGraph(core, { ...loaded, clips: [{ ...loaded.clips[0], source: asset }] }).source.track
      .positions;
  }
  const flat = transfer({
    ...unedited,
    track: { positions: resolved.positions },
    pinSteps: [10, 24, 84, 96],
  });
  const keysOnly = transfer({ ...unedited, editorKeys });
  const neutral = transfer(unedited);
  assert.deepEqual(source.track.positions, flat, 'Applied the edit twice or ignored the correction');
  const d = source.track.positions.length / source.count;
  const hand = 3 * source.rig.joints.findIndex((j) => j.name === 'Glove');
  const movement = (a, b, i) => {
    const k = i * d + hand;
    return Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1], a[k + 2] - b[k + 2]);
  };
  assert.ok(movement(keysOnly, neutral, 19) > 0.001, 'Lost the wrist key on the renamed hand');
  assert.ok(movement(flat, keysOnly, 37) > 0.001, 'Dropped the between-key correction');
  await solve(source, rest);
  assert.ok(original.equals(await archive(loaded)), 'Transfer modified the original edits');
});
