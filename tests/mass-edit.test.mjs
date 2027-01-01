import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { jumpMoments } from '../apps/studio/jump-phases.js';
import { beginMassEdit } from '../apps/studio/mass-edit.js';
import { massPath } from '../apps/studio/motion-path.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 0 };
const clipAt = (source, step, keys = [], resolved) => ({
  source,
  step,
  keys,
  resolved,
  evaluator: withCorrection(source, compileClipKeys(source, keys), resolved),
});
const mass = (pose) => massPath(core, [pose, pose], false).points[0];
const shifted = (s, step, target) => retimePath(s, pathTiming({ step, target, times: s.times }));
const near = (a, b, tolerance = 1e-6) => assert.ok(a.distanceTo(b) < tolerance, a.distanceTo(b) + ' m');
const move = new Vector3(0.02, -0.02, 0.012);

test('The weight handle targets the loaded mass, including the prop, on every stock and custom rig', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const draft = custom ? newSkeleton(core, species, 'Performer', false) : fresh(species);
      if (custom) {
        draft.design.size = 1.15;
        draft.design.bones[0].name = 'Body';
      }
      const source = newMotion(core, { ...draft, acting: true });
      const snapshot = structuredClone(source);
      const clip = clipAt(source, 60);
      const solve = beginMassEdit(core, clip);
      const before = clip.evaluator.pose(60);
      const { take, guide } = solve(move);
      assert.ok(guide.mass && guide.supported && !guide.limited && !guide.flight);
      near(guide.start, mass(before));
      near(guide.goal, mass(before).add(move));
      const curve = compileClipKeys(source, take.keys);
      const after = curve.pose(60, true);
      near(guide.center, mass(after));
      near(guide.goal, guide.center, 0.0005);
      assert.equal(take.keys.length, 3);
      assert.ok(take.keys.every((k) => k.joint === 0 && k.offset));
      for (const step of [42, 52, 60, 68, 78]) {
        const frame = curve.pose(step, true);
        for (const [i, j] of frame.joints.entries())
          if (j.foot) {
            near(j.p, before.joints[i].p);
            near(frame.joints[i + 1].p, before.joints[i + 1].p);
          }
      }
      solve(move.clone().multiplyScalar(0.4));
      assert.deepEqual(solve(move).take.keys, take.keys);
      assert.equal(solve(new Vector3()).take.keys, clip.keys);
      assert.deepEqual(structuredClone(source), snapshot);
    }
});

test('Adjustable falloff remains local and respects both neighbouring and distant protected poses', () => {
  const source = newMotion(core, fresh());
  const drag = (shape) => beginMassEdit(core, clipAt(source, 60), { falloff: 0.4, shape })(move);
  const reach = (shape) => {
    const { take, guide } = drag(shape);
    const { first, last } = guide.falloff;
    assert.deepEqual([first, last], [36, 84]);
    const curve = compileClipKeys(source, take.keys);
    for (const i of [0, first - 1, first, last, last + 1, 120]) near(mass(curve.pose(i)), guide.start);
    return mass(curve.pose(48)).distanceTo(guide.start);
  };
  const smooth = reach('smooth');
  assert.ok(reach('focused') < smooth && reach('broad') > smooth);
  source.pinSteps = [28, 31, 38, 44, 75, 77, 98];
  const keys = [
    { joint: 0, step: 20, degrees: [0, 0, 0], offset: [0.02, -0.01, 0] },
    { joint: 0, step: 100, degrees: [0, 0, 0], offset: [0, -0.05, 0] },
  ];
  const before = structuredClone(keys);
  const clip = clipAt(source, 60, keys);
  const { take, guide } = beginMassEdit(core, clip, { falloff: 0.7 })(move);
  assert.deepEqual([guide.falloff.first, guide.falloff.last], [44, 75]);
  const curve = compileClipKeys(source, take.keys);
  for (const step of [...source.pinSteps, 20, 100])
    assert.deepEqual(curve.pose(step, true), clip.evaluator.pose(step, true));
  assert.deepEqual(keys, before);
  assert.throws(() => beginMassEdit(core, clipAt(source, 44, keys)), /protected/);
});

test('A retimed noisy capture keeps the visible solved anchors through refinement and a new physics pass', async () => {
  const source = newMotion(core, fresh());
  const d = source.track.positions.length / source.count;
  for (let i = 1; i < source.count; i += 2)
    for (let j = 0; j < source.rig.joints.length; j++) source.track.positions[i * d + 3 * j + 2] += 0.003;
  const moved = shifted(source, 60, 65);
  const solved = solveEditedClip(core, { source: moved, keys: [], settings });
  const resolved = { ...settings, positions: solved.positions };
  const clip = clipAt(moved, 39, [], resolved);
  const { take, guide } = beginMassEdit(core, clip)(move);
  near(guide.start, mass(clip.evaluator.pose(39)));
  near(guide.center, guide.goal, 0.0005);
  const next = solveEditedClip(core, { source: moved, keys: take.keys, settings });
  assert.equal(next.stats.slipAfter, 0);
  assert.equal(next.stats.plants, 2);
  const file = saveVideoMotion(
    { ...moved, editorKeys: take.keys, resolved: { ...settings, positions: next.positions } },
    'Weight transfer',
  );
  const { sequence } = await openVideoMotion(core, file);
  assert.deepEqual(sequence.editorKeys, take.keys);
  const edit = clipAt(sequence, 39, sequence.editorKeys, sequence.resolved);
  near(mass(edit.evaluator.pose(39)), guide.goal, 0.0005);
  for (const i of [6, 7, 15, 16])
    near(clip.evaluator.pose(39).joints[i].p, edit.evaluator.pose(39).joints[i].p);
});

test('A single planted leg stays anchored and short, low-friction drags disclose the achieved limit', () => {
  const source = newMotion(core, fresh());
  const keys = [20, 60, 100].map((step) => ({
    joint: 6,
    step,
    degrees: [0, 0, 0],
    offset: [0, step === 60 ? 0.12 : 0, 0],
  }));
  const clip = clipAt(source, 40, keys);
  const { take, guide } = beginMassEdit(core, clip)(move);
  const curve = compileClipKeys(source, take.keys);
  near(guide.goal, guide.center, 0.0005);
  for (let i = 20; i <= 60; i++) {
    const pose = curve.pose(i, true);
    for (const j of [15, 16]) near(pose.joints[j].p, source.rig.joints[j].p);
    near(pose.joints[6].p, clip.evaluator.pose(i).joints[6].p);
  }
  const model = { solve: true, settings: { ...settings, friction: 0.2 } };
  const limited = beginMassEdit(core, { ...clip, model }, { falloff: 0.15 })(new Vector3(0.3, -0.025, 0));
  assert.equal(limited.guide.limited, true);
  const shift = limited.guide.center.clone().sub(limited.guide.start);
  assert.ok(shift.setY(0).length() <= (0.2 * 9.81 * 0.15 ** 2) / 6 + 0.0005);
  compileClipKeys(source, limited.take.keys).validate();
});

test('Reversing a crouch into a blocked shift restores the original keys', () => {
  const source = newMotion(core, fresh());
  const clip = clipAt(source, 60);
  const model = { solve: true, settings: { ...settings, friction: 0 } };
  const solve = beginMassEdit(core, { ...clip, model });
  assert.notEqual(solve(new Vector3(0, -0.04, 0)).take.keys, clip.keys);
  const blocked = solve(new Vector3(0.25, 0, 0));
  assert.ok(blocked.guide.limited);
  assert.equal(blocked.take.keys, clip.keys);
  near(blocked.guide.start, blocked.guide.center);
});

test('A walking draft keeps its moving foot paths, protected poses and existing arm animation', () => {
  const take = core.load(fresh());
  const frames = Array.from({ length: 121 }, (_, i) => core.sample(i / 120));
  const source = trialMotion(core, { take, frames }, 90, (i) => i === 66);
  const arm = { step: 90, joint: 19, degrees: [0, 10, 0] };
  const clip = clipAt(source, 90, [arm]);
  const solve = beginMassEdit(core, clip);
  const { take: next, guide } = solve(new Vector3(0, -0.04, 0));
  const edited = compileClipKeys(source, next.keys);
  near(guide.goal, guide.center, 0.0005);
  assert.deepEqual(edited.angles(19, 90), arm.degrees);
  assert.equal(guide.falloff.first, 66);
  for (let i = 0; i < source.count; ++i) {
    const frame = edited.pose(i, true);
    const before = clip.evaluator.pose(i);
    if (i <= 66) assert.deepEqual(frame, before);
    for (const [pad, joint] of frame.joints.entries())
      if (joint.foot) for (const j of [pad, pad + 1]) near(frame.joints[j].p, before.joints[j].p);
  }
  assert.throws(() => solve(new Vector3(NaN, 0, 0)), /Invalid/);
});

test('Dragging in the air edits the existing authored or retimed solver arc without splitting it', () => {
  for (const recorded of [true, false]) {
    const raw = recorded
      ? trialMotion(core, core.simulate(fresh(), { movement: 1 }), 0)
      : newMotion(core, fresh());
    const keys = recorded
      ? []
      : beginClipAutoPose(core, clipAt(raw, 60), 0)(new Vector3(0, 0.25, 0)).take.keys;
    const jump = raw.track.trialJump ?? jumpMoments(keys, raw.rig.joints, false)[0];
    const source = shifted(raw, 54, 57);
    const step = jump.apex - 5;
    const clip = clipAt(source, step, keys);
    const { take, guide } = beginMassEdit(core, clip)(new Vector3(0.02, 0.03, 0.01));
    assert.ok(guide.flight && !guide.supported);
    near(guide.center, guide.goal, 0.0005);
    assert.deepEqual(jumpMoments(take.keys, source.rig.joints, false), [jump]);
    assert.ok(!take.keys.some((k) => !k.joint && k.step === step));
    const next = compileClipKeys(source, take.keys);
    const before = clip.evaluator.pose(jump.takeoff),
      after = next.pose(jump.takeoff, true);
    for (const [i, j] of after.joints.entries()) near(j.p, before.joints[i].p);
    assert.throws(() => beginMassEdit(core, clipAt(source, jump.takeoff, keys)), /planted/);
  }
});
