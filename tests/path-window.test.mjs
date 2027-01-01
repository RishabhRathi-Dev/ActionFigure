import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { beginAutoPose } from '../apps/studio/auto-pose.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { pathBounds } from '../apps/studio/path-window.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes),
  scratch = new Core(bytes);
const options = (falloff, shape = 'smooth') => ({ path: true, falloff, shape });
const near = (a, b, epsilon = 1e-6) =>
  assert.ok(a.distanceTo(b) <= epsilon, a.toArray() + ' vs ' + b.toArray());
const pads = (pose) => pose.joints.flatMap((j, i) => (j.foot ? [i] : []));
const sample = (engine, i) => engine.sample(i / steps);
function clipDrag(source, keys, step, selected, opts) {
  return beginClipAutoPose(
    core,
    { source, keys, step, evaluator: compileClipKeys(source, keys) },
    selected.at(-1),
    selected,
    opts,
  );
}

test('Swing edits across rigs end before the next foot plant and keep the stance at every frame', () => {
  for (const species of rigs.keys()) {
    const take = core.load(fresh(species));
    const feet = pads(sample(core, 0));
    const foot = feet.at(-1);
    const swing = Array.from({ length: steps }, (_, i) => sample(core, i).joints[foot].p.y);
    const step = swing.indexOf(Math.max(...swing));
    const edit = beginAutoPose(
      core,
      scratch,
      take,
      step,
      foot,
      null,
      [foot],
      options(0.8, 'broad'),
    )(new Vector3(0, 0.04, 0));
    scratch.checkAutoPose(edit.take);
    const { first, last } = edit.guide.falloff;
    assert.ok(swing[first] < 0.0005 && swing[last] < 0.0005);
    assert.ok(sample(scratch, step).joints[foot].p.y - swing[step] > 0.01);
    for (let i = 0; i < steps; i++) {
      const a = sample(core, i),
        b = sample(scratch, i);
      for (const j of feet) {
        if (j === foot && !a.joints[j].planted) continue;
        for (const index of [j, j + 1]) near(a.joints[index].p, b.joints[index].p);
      }
    }
  }
});

test('Changing falloff spreads a two-hand drag through the seam without stretching the grip', () => {
  const take = core.load(fresh());
  const hands = [11, 20],
    delta = new Vector3(0.012, 0.06, 0.015);
  const changes = [];
  for (const shape of ['focused', 'smooth', 'broad']) {
    const {
      take: edit,
      guide: { falloff },
    } = beginAutoPose(core, scratch, take, 90, 20, null, hands, options(0.32, shape))(delta);
    assert.ok(falloff.last < 90);
    scratch.checkAutoPose(edit);
    for (let i = 0; i < steps; i++) {
      const a = sample(core, i),
        b = sample(scratch, i);
      const shift = hands.map((j) => b.joints[j].p.clone().sub(a.joints[j].p));
      near(...shift, 0.008);
      if (i === 90) near(shift[0], delta, 0.0005);
      if (!falloff.weight(i)) for (const v of shift) assert.ok(v.length() < 1e-6);
      if (i === 108) changes.push(shift[0].y);
    }
  }
  assert.ok(changes[1] > changes[0] + 0.004 && changes[2] > changes[1] + 0.004);
});

test('A second pull reuses draft support knots and protects edited poses and review boundaries', () => {
  const take = core.load({ ...fresh(), plantFeet: true });
  const d = new Vector3(0, -0.04, 0);
  const move = (take, step, radius) =>
    beginAutoPose(core, scratch, take, step, 0, null, [0], options(radius))(d);
  const a = core.load(move(take, 90, 0.32).take);
  const b = move(a, 90, 0.32);
  assert.equal(b.take.keys.length, a.keys.length);
  assert.equal(b.guide.falloff.first, 54);
  assert.equal(b.guide.falloff.last, 6);
  const edited = core.load(b.take);
  const c = move(edited, 82, 0.15);
  assert.equal(c.guide.falloff.last, 90);
  scratch.checkAutoPose(c.take);
  for (let i = 0; i < steps; i++) {
    if (c.guide.falloff.weight(i)) continue;
    near(sample(core, i).joints[0].p, sample(scratch, i).joints[0].p, 0.0005);
  }
  const manual = { joint: 0, step: 78, degrees: [0, 0, 0], offset: [0, -0.025, 0] };
  const keys = edited.keys.map((k) => (k.step === 78 && k.joint === 0 ? manual : k));
  const stops = pathBounds(keys, 90).stops;
  assert.ok(stops.includes(78));
  const reviewed = { ...core.load({ ...take, keys: [manual] }), review: { lock: { start: 102, end: 108 } } };
  const next = move(reviewed, 90, 0.4);
  assert.equal(next.guide.falloff.first, 78);
  assert.equal(next.guide.falloff.last, 101);
  assert.deepEqual(
    next.take.keys.find((k) => k.joint === 0 && k.step === 78),
    manual,
  );
  for (let i = 102; i <= 108; i++) near(sample(core, i).joints[0].p, sample(scratch, i).joints[0].p);
});

test('Overlapping hand drags retain the earlier peak and its outgoing motion', () => {
  const take = core.load(fresh());
  const frames = Array.from({ length: steps + 1 }, (_, i) => sample(core, i));
  const source = trialMotion(core, { take, frames }, 0);
  const hand = 20;
  for (const clip of [false, true]) {
    function edit(keys, at, radius, delta) {
      const solve = clip
        ? clipDrag(source, keys, at, [hand], options(radius))
        : beginAutoPose(
            core,
            scratch,
            core.load({ ...take, keys, plantFeet: true }),
            at,
            hand,
            null,
            [hand],
            options(radius),
          );
      const result = solve(delta);
      const curve = clip && compileClipKeys(source, result.take.keys);
      if (!clip) scratch.checkAutoPose(result.take);
      const path = Array.from(
        { length: steps },
        (_, i) => (clip ? curve.pose(i, true) : sample(scratch, i)).joints[hand].p,
      );
      return { keys: result.take.keys, path, span: result.guide.falloff };
    }
    const first = edit([], 90, 0.32, new Vector3(0, 0.05, 0));
    for (const at of [50, 84, 89, 91, 95]) {
      const next = edit(first.keys, at, 0.15, new Vector3(0.01, 0.05, 0));
      assert.ok(next.path[at].distanceTo(first.path[at]) > 0.02);
      near(next.path[90], first.path[90]);
      for (let i = 0; i < steps; i++) if (!next.span.weight(i)) near(next.path[i], first.path[i], 0.001);
    }
  }
});

test('Irregular recording clocks preserve the requested falloff through save, reopen and another edit', async () => {
  const source = newMotion(core, fresh());
  source.variableTime = true;
  source.times[48] -= 0.002;
  source.times[67] += 0.003;
  source.pinSteps = [43, 74];
  const delta = new Vector3(0.02, -0.05, 0.01);
  const before = compileClipKeys(source, []);
  for (const shape of ['focused', 'smooth', 'broad']) {
    const {
      take,
      guide: { falloff },
    } = clipDrag(source, [], 60, [0], options(0.5, shape))(delta);
    assert.equal(falloff.first, 43);
    assert.equal(falloff.last, 74);
    const curve = compileClipKeys(source, take.keys);
    curve.validate();
    for (let i = 0; i < source.count; i++) {
      const a = before.pose(i),
        b = curve.pose(i, true);
      near(b.joints[0].p, a.joints[0].p.clone().addScaledVector(delta, falloff.weight(i)));
      for (const j of pads(a)) near(b.joints[j].p, a.joints[j].p);
    }
    const file = saveVideoMotion({ ...source, editorKeys: take.keys }, 'Falloff');
    const { sequence } = await openVideoMotion(core, file);
    assert.deepEqual(sequence.editorKeys, take.keys);
    const again = clipDrag(sequence, sequence.editorKeys, 60, [0], options(0.5, shape))(delta);
    assert.equal(again.take.keys.length, take.keys.length);
  }
});

test('The two hands follow a recorded walk and the original packed recording is unchanged', () => {
  const take = core.load(fresh());
  const frames = Array.from({ length: steps + 1 }, (_, i) => sample(core, i));
  const source = trialMotion(core, { take, frames }, 0);
  const raw = source.track.positions.slice();
  const before = compileClipKeys(source, []);
  const d = new Vector3(0.012, 0.06, 0.015);
  const {
    take: edit,
    guide: { falloff },
  } = clipDrag(source, [], 90, [11, 20], options(0.32, 'broad'))(d);
  const curve = compileClipKeys(source, edit.keys);
  curve.validate();
  for (let i = 0; i < source.count; i++) {
    const a = before.pose(i),
      b = curve.pose(i, true);
    for (const j of [11, 20])
      near(b.joints[j].p, a.joints[j].p.clone().addScaledVector(d, falloff.weight(i)), 0.006);
    for (const j of pads(a)) near(b.joints[j].p, a.joints[j].p);
  }
  assert.deepEqual(source.track.positions, raw);
});
