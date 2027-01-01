import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotionFrames, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstepRoute } from '../apps/studio/footstep-route.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes);
const settings = {
  autoPhysics: true,
  strength: 1,
  friction: 0.8,
  influence: 0,
  secondary: defaultSecondary(),
};
const solve = (source, keys, previewAt) => solveEditedClip(core, { source, keys, settings, previewAt });
const up = new Vector3(0, 1, 0);

function custom(species) {
  const draft = newSkeleton(core, species, 'Carrier', false);
  draft.design.size = 1.1;
  draft.design.bones[6].name = 'Support';
  return { ...draft, acting: true, travel: true };
}
function recorded(species) {
  const take = core.load(custom(species));
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0, () => false);
}

function feet(pose) {
  return pose.joints.flatMap((j, i) => (j.foot ? [i] : []));
}

// Rigidly redirect a whole walk as an independent reference. Supply
// only targets for the heels and foot yaw. The rest must follow via IK.
function redirect(source, angle, samples) {
  const feetList = feet(source.rig);
  const origin = new Vector3();
  for (const j of feetList) origin.add(source.rig.joints[j].p);
  origin.divideScalar(feetList.length);
  const delta = new Vector3(1.25, 0, -0.5);
  const transform = (p, yaw = angle) => p.clone().sub(origin).applyAxisAngle(up, yaw).add(origin).add(delta);
  const keys = [];
  for (const step of samples) {
    const pose = trackedPose(source, step);
    const yaw = typeof angle === 'function' ? angle(step) : angle;
    for (const joint of feetList) {
      const p = pose.joints[joint].p;
      keys.push({
        joint,
        step,
        offset: transform(p, yaw).sub(p).toArray(),
        degrees: [0, 0, 0],
        contact: true,
        footstep: true,
        yaw,
        heading: yaw,
      });
    }
  }
  return { keys, transform };
}

test('A turned stance carries the complete rig, prop and bend planes without a spurious balance correction', () => {
  for (const species of rigs.keys()) {
    const source = newMotionFrames(core, custom(species), 121);
    const angle = 2.22;
    const { keys, transform } = redirect(source, angle, [0, 120]);
    const input = trackedPose(source, 60);
    const pose = compileClipKeys(source, keys).pose(60, true);
    for (const [i, joint] of input.joints.entries()) {
      assert.ok(pose.joints[i].p.distanceTo(transform(joint.p)) < 1e-6);
    }
    if (input.prop)
      assert.ok(pose.prop.axis.distanceTo(input.prop.axis.clone().applyAxisAngle(up, angle)) < 1e-6);
    const { stats } = solve(source, keys);
    assert.equal(stats.slipAfter, 0);
    assert.equal(stats.weightShift, 0);
  }
});

test('Reorienting a captured walk rotates the solved transfer with the character on each rig', () => {
  for (const species of rigs.keys()) {
    const source = recorded(species);
    const { keys, transform } = redirect(source, 1.2, source.times.keys());
    const prior = solve(source, []);
    const result = solve(source, keys);
    const stride = result.positions.length / source.count;
    const point = new Vector3();
    for (let i = 0; i < source.count; i++)
      for (let j = 0; j < source.rig.joints.length; j++) {
        const k = i * stride + 3 * j;
        const expected = transform(point.fromArray(prior.positions, k));
        assert.ok(point.fromArray(result.positions, k).distanceTo(expected) < 0.00001);
      }
    assert.ok(result.stats.slipAfter < prior.stats.slipAfter + 0.00001);
  }
});

test('Facing crosses the angle seam continuously and turning a footprint does not turn the entire body', () => {
  const source = newMotionFrames(core, { ...fresh(), acting: true }, 121);
  const { keys } = redirect(source, (i) => (i === 0 ? Math.PI - 0.04 : -Math.PI + 0.04), [0, 120]);
  const path = compileClipKeys(source, keys);
  let previous;
  for (let i = 0; i < source.count; i++) {
    const pose = path.pose(i, true);
    const side = pose.joints[12].p.clone().sub(pose.joints[3].p).normalize();
    assert.ok(side.z < -0.99);
    if (previous) assert.ok(side.angleTo(previous) < 0.003);
    previous = side;
    assert.ok(Math.abs(path.heading(6, i)) > 3);
  }
  const parked = redirect(source, 0.85, [0, 120]);
  const interval = footContacts({ ...source, editorKeys: parked.keys })[0];
  const edit = beginFootPlacement({ source, keys: parked.keys }, interval, 60)({ yaw: 0.31 });
  const placed = compileClipKeys(source, edit.keys);
  assert.ok(Math.abs(placed.yaw(6, 60) - 1.16) < 1e-6);
  const pose = placed.pose(60, true);
  const side = pose.joints[12].p.clone().sub(pose.joints[3].p).normalize();
  assert.ok(side.distanceTo(new Vector3(0, 0, 1).applyAxisAngle(up, 0.85)) < 1e-6);
  const guards = redirect(source, 0, [0, 120]).keys;
  const zero = compileClipKeys(source, guards);
  assert.equal(zero.heading(6, 0), 0);
  assert.equal(zero.heading(6, 60), 0);
});

function draw(
  source,
  start = 0,
  points = [
    [0.32, -0.01],
    [0.63, -0.12],
    [0.82, -0.35],
  ],
) {
  const plan = beginFootstepRoute({ source }, 6, start);
  const path = points.map(([x, z]) => plan.origin.clone().add(new Vector3(x, 0, z)));
  return plan.adjust(path);
}

test('A curved route transfers weight smoothly without rotating any planted heel or toe', () => {
  for (const species of rigs.keys()) {
    const source = newMotionFrames(core, custom(species), 301);
    const edit = draw(source);
    const curve = compileClipKeys(source, edit.keys);
    const { positions, stats } = solve(source, edit.keys);
    const stride = positions.length / source.count;
    const point = (i, j = 0) => new Vector3().fromArray(positions, i * stride + j * 3);
    const dt = (i) => source.times[i] - source.times[i - 1];
    const velocity = (i) =>
      point(i)
        .sub(point(i - 1))
        .divideScalar(dt(i));
    const heading = (i) => curve.route(i).heading;
    const turn = (i) => {
      const delta = heading(i) - heading(i - 1);
      return Math.atan2(Math.sin(delta), Math.cos(delta)) / dt(i);
    };
    assert.ok(edit.landings.length >= 4);
    assert.equal(stats.slipAfter, 0);
    assert.ok(stats.weightShift > 0.001);
    assert.ok(heading(source.count - 1) > 0.75);
    for (const { joint, first, last } of edit.landings) {
      for (let i = first; i <= last; i++)
        for (const j of [joint, joint + 1]) assert.ok(point(i, j).distanceTo(point(first, j)) < 0.00001);
    }
    for (let i = 1; i < source.count - 1; i++) {
      const elapsed = (dt(i + 1) + dt(i)) / 2;
      const acceleration =
        velocity(i + 1)
          .sub(velocity(i))
          .length() / elapsed;
      assert.ok(acceleration < 10);
      assert.ok(Math.abs(turn(i + 1) - turn(i)) / elapsed < 12);
      for (const [j, bone] of source.rig.joints.entries()) {
        if (!j) continue;
        const span = bone.p.distanceTo(source.rig.joints[bone.parent].p);
        assert.ok(Math.abs(point(i, j).distanceTo(point(i, bone.parent)) - span) < 0.00002);
      }
    }
  }
});

test('A rerouted elephant keeps its last two-sample touchdown after the physics solve', () => {
  const source = recorded(5);
  const edit = draw(source, 0, [
    [0.5, 0],
    [1, 0.2],
    [1.25, 0.6],
    [1.3, 1],
  ]);
  const { positions } = solve(source, edit.keys);
  const contacts = footContacts({ ...source, track: { ...source.track, positions } });
  for (const { joint, first, last } of edit.landings) {
    assert.ok(contacts.some((h) => h.joint === joint && h.first <= first && h.last >= last));
  }
  assert.ok(contacts.some((h) => h.joint === 6 && h.first === 119 && h.last === 120));
});

test('A cropped route preview on a retimed quadruped matches the released transfer', () => {
  const original = newMotionFrames(core, custom(3), 921);
  const source = retimePath(original, pathTiming({ times: original.times, step: 466, target: 469 }));
  const { step, keys } = draw(source, 419);
  const preview = solve(source, keys, step);
  const result = solve(source, keys);
  const stride = result.positions.length / source.count;
  assert.equal(preview.first, step - 270);
  assert.equal(result.stats.slipAfter, 0);
  for (let i = (step - 90) * stride; i < (step + 91) * stride; i++)
    assert.ok(Math.abs(result.positions[i] - preview.positions[i - preview.first * stride]) < 0.0005);
});

test('The start of a route respects adjacent early pins and a long final hold stays sparse', () => {
  const source = newMotionFrames(core, custom(0), 100001);
  source.pinSteps = [1, 3];
  const edit = draw(source, 3);
  assert.ok(edit.keys.length < 150);
  const curve = compileClipKeys(source, edit.keys);
  const redirected = redirect(source, 0.15, [3, source.count - 1]);
  const other = compileClipKeys(source, redirected.keys);
  assert.deepEqual(other.pose(1, true).joints, trackedPose(source, 1).joints);
  const start = solve(source, edit.keys, 3);
  assert.equal(start.first, 0);
  const stride = source.track.positions.length / source.count;
  for (const step of source.pinSteps) {
    const original = trackedPose(source, step);
    assert.deepEqual(
      curve.pose(step, true).joints.map((j) => j.p),
      original.joints.map((j) => j.p),
    );
    const row = (p) => p.subarray(step * stride, (step + 1) * stride);
    assert.deepEqual(row(start.positions), row(source.track.positions));
  }
  const end = solve(source, edit.keys, source.count - 1);
  assert.equal(end.positions.length, 541 * stride);
  const rest = curve.pose(source.count - 1, true);
  for (const [i, { p }] of rest.joints.entries()) {
    const at = new Vector3().fromArray(end.positions, 270 * stride + 3 * i);
    assert.ok(at.distanceTo(p) < 0.00001);
  }
});
