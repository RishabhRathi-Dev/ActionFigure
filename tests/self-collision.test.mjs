import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Line3, Ray, Vector3 } from 'three';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { createSelfContact } from '../apps/studio/self-contact.js';
import { resolveSelfCollisions } from '../apps/studio/self-collision.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const auto = { strength: 1, influence: 1, friction: 0.8, autoPhysics: true };
const stride = (s) => s.track.positions.length / s.count;
const row = (p, d, i) => p.subarray(i * d, (i + 1) * d);
const point = (r, j) => new Vector3().fromArray(r, 3 * j);

function sweep(custom = false) {
  const config = custom ? newSkeleton(core, 0, 'Puppet', false) : fresh(0);
  if (custom) {
    config.design.size = 1.15;
    config.design.bones.forEach((b, j) => (b.name = 'Part ' + j));
    config.acting = true;
  }
  const source = newMotion(core, config, 2);
  const key = (step, inside) => ({ joint: 10, step, degrees: inside ? [-120, -16, 0] : [-120, 0, 20] });
  // Bake the movement as a recording so the interval of contact is editable.
  return compileClipKeys(source, [key(0, false), key(42, true), key(78, true), key(120, false)]).bake();
}

function chestDistance(r) {
  const elbow = point(r, 9),
    wrist = point(r, 10);
  const trunk = new Line3(point(r, 1), point(r, 2));
  const closest = new Vector3();
  const arm = new Ray(elbow, wrist.clone().sub(elbow).normalize());
  const squared = arm.distanceSqToSegment(trunk.start, trunk.end, closest);
  if (closest.distanceToSquared(elbow) <= wrist.distanceToSquared(elbow)) return Math.sqrt(squared);
  return trunk.closestPointToPoint(wrist, true, closest).distanceTo(wrist);
}

function resolve(source, strength = 1) {
  const { times, count, track, pinSteps = [] } = source;
  core.load(source.take);
  const positions = track.positions.slice();
  const pin = new Uint8Array(count);
  for (const i of [0, ...pinSteps, count - 1]) pin[i] = 1;
  const stats = resolveSelfCollisions(source, positions, {
    pin,
    times,
    strength,
    masses: core.mocapMasses(),
  });
  return { positions, stats };
}

function branch() {
  const take = newSkeleton(core, 0, 'Mantle', true);
  const { bones } = take.design;
  const first = bones.length;
  bones.push(
    { name: 'Clasp', source: -1, parent: 2, offset: [-0.19, 0, 0], radius: 0.018, mass: 0.035, scale: 1 },
    { name: 'Tassel', source: -1, parent: first, offset: [0, 0, -0.34], radius: 0.024, mass: 0.04, scale: 1 },
  );
  const source = newMotion(core, take, 2);
  const key = (step, angle) => ({ joint: first + 1, step, degrees: [0, angle, 0] });
  return compileClipKeys(source, [key(0, 0), key(42, -24), key(78, -24), key(120, 0)]).bake();
}

function totals(source, p) {
  const detect = createSelfContact(source);
  let depth = 0,
    peak = 0;
  for (let i = 0; i < source.count; i++) {
    for (const hit of detect(row(p, stride(source), i))) {
      depth += hit.depth;
      peak = Math.max(peak, hit.depth);
    }
  }
  return { depth, peak };
}

// Evaluate corrections relative to the captured path. This separates a sharp
// correction from an intentionally fast move in the original performance.
function checkCorrection(source, positions) {
  const {
    count,
    rig: { joints },
    track: { positions: input },
  } = source;
  const d = stride(source);
  const detect = createSelfContact(source);
  assert.ok(positions.every(Number.isFinite));
  for (const i of [0, ...(source.pinSteps ?? []), count - 1]) {
    assert.deepEqual(row(positions, d, i), row(input, d, i), 'changed pin at ' + i);
  }
  let peak = 0;
  for (let i = 0; i < count; i++) {
    const before = row(input, d, i),
      after = row(positions, d, i);
    const previousDepths = new Map(detect(before).map(({ a, b, depth }) => [a + '/' + b, depth]));
    for (const { a, b, depth } of detect(after))
      assert.ok(depth <= (previousDepths.get(a + '/' + b) ?? 0) + 2e-6, 'worsened contact at ' + i);
    for (const [j, bone] of joints.entries()) {
      const original = point(before, j),
        actual = point(after, j);
      const offset = actual.clone().sub(original);
      if (bone.foot || joints[bone.parent]?.foot || j <= 2)
        assert.equal(offset.lengthSq(), 0, 'moved support at ' + i);
      if (bone.parent >= 0) {
        const start = original.distanceTo(point(before, bone.parent));
        const end = actual.distanceTo(point(after, bone.parent));
        assert.ok(Math.abs(end - start) < 2e-6, 'stretched ' + bone.name + ' at ' + i);
      }
      assert.ok(actual.y >= -1e-6);
      if (i > 0) {
        const previous = point(row(positions, d, i - 1), j).sub(point(row(input, d, i - 1), j));
        peak = Math.max(peak, offset.distanceTo(previous));
      }
    }
  }
  assert.ok(peak < 0.03, 'abrupt correction ' + peak + ' m/sample');
}

for (const custom of [false, true]) {
  test(
    'A forearm sweeps across the chest on a ' + (custom ? 'renamed loaded custom' : 'stock') + ' Human',
    () => {
      const source = sweep(custom);
      const d = stride(source),
        input = source.track.positions.slice(),
        mid = row(input, d, 60);
      const hit = createSelfContact(source)(mid).find((h) => h.a === 2 && h.b === 10);
      assert.ok(hit && hit.depth > 0.04);
      // Compare the detected contact to a separate finite-segment distance
      // query and the actual inner capsule radii of the two links.
      const joints = source.rig.joints;
      const combined = 1.08 * joints[2].radius + 0.8 * joints[10].radius;
      assert.ok(Math.abs(hit.depth + chestDistance(mid) - combined) < 1e-6);
      const { positions, stats } = resolve(source);
      assert.ok(stats.selfContacts > 0 && stats.selfCorrections > 0);
      checkCorrection(source, positions);
      const before = totals(source, input),
        after = totals(source, positions);
      assert.ok(after.depth < 0.6 * before.depth, 'sustained torso penetration');
      assert.ok(
        chestDistance(row(positions, d, 60)) > chestDistance(mid) + 0.015,
        'forearm still intersects the chest',
      );
      assert.deepEqual(source.track.positions, input);
      assert.deepEqual(resolve(source).positions, positions);
    },
  );
}

test('A pruned custom rig can clear a swaying accessory while a locked collision remains untouched', () => {
  const source = branch();
  source.pinSteps = [60];
  const before = totals(source, source.track.positions);
  assert.ok(before.peak > 0.03);
  const { positions, stats } = resolve(source);
  assert.ok(stats.selfCorrections > 0);
  checkCorrection(source, positions);
  assert.ok(totals(source, positions).depth < 0.65 * before.depth);
  assert.deepEqual(resolve(source, 0).positions, source.track.positions);
});

test('Corrections ease into a locked contact and stop at recording gaps', () => {
  const source = sweep(true);
  source.pinSteps = [60];
  for (let i = 88; i < source.count; i++) source.times[i] += 0.25;
  source.rig.duration = source.times.at(-1);
  source.variableTime = true;
  const { positions } = resolve(source);
  checkCorrection(source, positions);
  for (const i of [87, 88]) {
    const clipRow = row(source.track.positions, stride(source), i);
    assert.ok(createSelfContact(source)(clipRow).length > 0);
    assert.deepEqual(row(positions, stride(source), i), clipRow);
  }
  assert.ok(totals(source, positions).depth < 0.6 * totals(source, source.track.positions).depth);
});

test('Auto physics handles a recorded collision without overriding authored keys or locks', () => {
  const source = sweep();
  source.pinSteps = [45];
  const keys = [{ joint: 10, step: 72, degrees: [0, 0, 0] }];
  const { positions, stats } = solveEditedClip(core, { source, settings: auto, keys });
  assert.ok(stats.selfContacts > 0 && stats.selfCorrections > 0);
  const input = source.track.positions,
    d = stride(source);
  for (const i of [0, 45, 72, source.count - 1]) assert.deepEqual(row(positions, d, i), row(input, d, i));
  assert.ok(totals(source, positions).depth < 0.8 * totals(source, input).depth);
  for (let i = 0; i < source.count; i++)
    for (const j of [6, 7, 15, 16]) {
      assert.ok(point(row(positions, d, i), j).distanceTo(point(row(input, d, i), j)) < 0.0005);
    }
});

function swordSweep(yaw) {
  const base = newMotion(core, { ...fresh(0), acting: true }, 2);
  const key = (step, angle) => ({ step, joint: 19, degrees: [0, 0, angle] });
  return compileClipKeys(base, [key(0, 90), key(42, yaw), key(78, yaw), key(120, 90)]).bake();
}

test('The sword rotates with the gripping hand during a chest correction', () => {
  const source = swordSweep(140);
  const { positions, stats } = resolve(source);
  assert.ok(stats.selfCorrections > 0);
  checkCorrection(source, positions);
  const { joint, length } = source.rig.prop;
  const parent = source.rig.joints[joint].parent;
  const axis = (r) => point(r, source.rig.joints.length);
  const angle = (r) => point(r, joint).sub(point(r, parent)).angleTo(axis(r));
  let turn = 0;
  for (let i = 0; i < source.count; i++) {
    const before = row(source.track.positions, stride(source), i);
    const after = row(positions, stride(source), i);
    assert.ok(Math.abs(axis(after).length() - 1) < 1e-6);
    assert.ok(Math.abs(angle(after) - angle(before)) < 1e-5);
    assert.ok(point(after, joint).addScaledVector(axis(after), length).y >= 0);
    turn = Math.max(turn, axis(after).angleTo(axis(before)));
  }
  assert.ok(turn > 0.02, 'socket orientation stayed behind');
});

test('A hand trapped between several links eases out without a single-frame kick', () => {
  const source = swordSweep(150);
  const input = source.track.positions;
  const hits = createSelfContact(source)(row(input, stride(source), 60));
  assert.ok(hits.length >= 3);
  const { positions } = resolve(source);
  checkCorrection(source, positions);
  assert.ok(totals(source, positions).depth < totals(source, input).depth);
});

test('Crossing giraffe legs can swivel clear without moving the pads', () => {
  const take = core.load({ ...fresh(4), acting: true, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const source = trialMotion(core, { take, frames }, 0);
  const before = totals(source, source.track.positions);
  const { positions, stats } = resolve(source);
  assert.ok(before.peak > 0.02 && stats.selfCorrections > 0);
  checkCorrection(source, positions);
  assert.ok(totals(source, positions).depth < 0.7 * before.depth);
});

test('Neutral poses with their original shells are unchanged on every stock rig', () => {
  for (const species of rigs.keys()) {
    const source = newMotion(core, { ...fresh(species), acting: true }, 1);
    const { positions, stats } = resolve(source);
    assert.equal(stats.selfCorrections, 0);
    assert.deepEqual(positions, source.track.positions);
  }
});
