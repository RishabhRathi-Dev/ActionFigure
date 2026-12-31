import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { compilePlacement } from '../apps/studio/clip-placement.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, PoseFitError, fresh, rigs, steps } from '../apps/studio/core.js';
import { beginClipAutoPose, newMotion, trialMotion } from '../apps/studio/custom-motion.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const launch = 36,
  apex = 58,
  landing = 83;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);

// Keep the actual leg motion, pelvis sway, forward travel and payload from
// a loaded walk. Uneven timestamps prevent index-based interpolation passing.
function walking(core, species) {
  const take = core.load({ ...fresh(species), travel: true, acting: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const source = trialMotion(core, { take, frames }, apex);
  for (let i = 1; i < source.count - 1; i++) source.times[i] += 0.002 * Math.sin(i);
  source.variableTime = true;
  return source;
}

function trajectory(source, tuck = 0.045) {
  const { times, count, track, rig } = source;
  const stride = track.positions.length / count;
  const raw = (i) => new Vector3().fromArray(track.positions, i * stride);
  const start = raw(launch),
    end = raw(landing).add(new Vector3(0.35, 0, -0.12));
  const peak = start.clone().lerp(end, (times[apex] - times[launch]) / (times[landing] - times[launch]));
  peak.y = raw(apex).y + 0.26;
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  const keys = [0, ...pads].flatMap((joint) =>
    [
      [launch, start],
      [apex, peak],
      [landing, end],
    ].map(([step, point]) => {
      const offset = point.clone().sub(raw(step));
      if (step === apex && joint) offset.y += tuck;
      return { joint, step, degrees: [0, 0, 0], offset: offset.toArray() };
    }),
  );
  return { keys, stride, pads, start, end, peak, raw };
}

test('World-space jumps cancel gait sway and keep a constant horizontal speed through Auto Physics', () => {
  const core = new Core(bytes);
  const settings = { autoPhysics: true, strength: 1, friction: 0.8, influence: 1 };
  for (const species of rigs.keys()) {
    const source = walking(core, species);
    const { keys, stride, pads, start, end, peak, raw } = trajectory(source);
    const { times, rig } = source;
    // An upper-body gesture pins that pose without splitting the path.
    const elbow = rig.joints.findIndex((j) => j.name === 'Left elbow');
    if (!species) keys.push({ joint: elbow, step: 49, degrees: [0, -12, 0] });
    const original = source.track.positions.slice();
    const curve = compileClipKeys(source, keys);
    const { positions } = solveEditedClip(core, { source, keys, settings });
    if (!species) assert.deepEqual(curve.angles(elbow, 49), [0, -12, 0]);
    for (let i = launch; i <= landing; i++) {
      const side = i < apex ? launch : landing;
      const v = (times[i] - times[apex]) / (times[side] - times[apex]);
      const u = (times[i] - times[launch]) / (times[landing] - times[launch]);
      const target = start.clone().lerp(end, u);
      target.y = peak.y + v * v * ((i < apex ? start : end).y - peak.y);
      const point = (j) => new Vector3().fromArray(positions, i * stride + 3 * j);
      close(curve.pose(i, true).joints[0].p.distanceTo(target), 0);
      close(
        raw(i)
          .add(new Vector3(...curve.offset(0, i)))
          .distanceTo(target),
        0,
      );
      close(point(0).distanceTo(target), 0);
      for (const [j, joint] of rig.joints.entries()) {
        if (!j) continue;
        close(point(j).distanceTo(point(joint.parent)), joint.p.distanceTo(rig.joints[joint.parent].p));
      }
      for (const pad of pads) {
        if (i > launch && i < landing) assert.ok(Math.min(point(pad).y, point(pad + 1).y) > 0);
        if (i === apex) close(curve.offset(pad, i)[1] - curve.offset(0, i)[1], 0.045);
      }
      close(point(rig.joints.length).length(), 1);
    }
    assert.deepEqual(source.track.positions, original);
  }
});

test('A recording with a sudden rise cannot pull the fitted feet below the floor', () => {
  const source = newMotion(new Core(bytes), fresh());
  const high = launch + 4;
  const crouch = [launch, high, apex, landing].map((step) => ({
    joint: 0,
    step,
    degrees: [0, 0, 0],
    offset: [0, step === high ? 0 : -0.16, 0],
  }));
  const recording = compileClipKeys(source, crouch).bake();
  const { keys, pads, raw } = trajectory(recording);
  const curve = compileClipKeys(recording, keys);
  curve.validate();
  const { joints } = curve.pose(high, true);
  for (const pad of pads) close(joints[pad].p.y, 0);
  for (const joint of joints) assert.ok(joint.p.y >= -1e-6);
  close(joints[0].p.y, raw(high).y + curve.offset(0, high)[1]);
});

test('Validating a long jump skips a rigid ground hold but still checks late turns and placements', () => {
  const core = new Core(bytes);
  const source = newMotion(core, fresh(), 20);
  const clip = { source, keys: [], evaluator: compileClipKeys(source, []), step: 60 };
  const { take } = beginClipAutoPose(core, clip, 0, [0])(new Vector3(0.12, 0.2, 0.03));
  const { keys } = take;
  const groups = source.rig.joints.map(() => []);
  for (const key of keys) groups[key.joint].push(key);
  for (const group of groups) group.sort((a, b) => a.step - b.step);
  const rotations = compileClipKeys(
    source,
    keys.filter((k) => !k.offset),
  );
  // Count real IK probes instead of relying on wall time in CI.
  const checked = [];
  const curve = compilePlacement(
    source,
    groups,
    {
      angles: rotations.angles,
      pose(i) {
        checked.push(i);
        return rotations.pose(i);
      },
    },
    (i) => source.times[i],
  );
  curve.validate();
  assert.ok(checked.includes(60) && checked.at(-1) < 180);
  const last = curve.pose(source.count - 1, true);
  for (const [i, joint] of last.joints.entries()) {
    const shift = joint.p.clone().sub(source.rig.joints[i].p);
    close(shift.distanceTo(new Vector3(0.24, 0, 0.06)), 0);
  }
  const toe = source.rig.joints.findIndex((j) => j.foot) + 1;
  for (const extra of [
    { joint: toe, step: 888, degrees: [0, 90, 0] },
    { joint: 0, step: 888, degrees: [0, 0, 0], offset: [0, 1.7, 0] },
  ])
    assert.throws(() => compileClipKeys(source, [...keys, extra]).validate(), PoseFitError);
});

test('Legacy rigid keys keep their additive arc and an intermediate root key splits only its own side', () => {
  const source = walking(new Core(bytes), 0);
  const { times } = source;
  const { keys: rigid, raw } = trajectory(source, 0);
  const i = 43;
  const u = (times[i] - times[launch]) / (times[apex] - times[launch]);
  const peak = rigid.find((k) => k.joint === 0 && k.step === apex).offset;
  const legacy = compileClipKeys(source, rigid).offset(0, i);
  close(legacy[0], peak[0] * u * u * (3 - 2 * u));
  close(legacy[1], peak[1] * u * (2 - u));
  const { keys, peak: top, end } = trajectory(source);
  const manual = { joint: 0, step: i, offset: [0.03, 0.08, 0.01], degrees: [0, 0, 0] };
  const curve = compileClipKeys(source, [...keys, manual]);
  assert.deepEqual(curve.offset(0, i), manual.offset);
  const down = 65;
  const v = (times[down] - times[apex]) / (times[landing] - times[apex]);
  close(raw(down).y + curve.offset(0, down)[1], top.y + (end.y - top.y) * v * v);
});
