import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newMotion, trialMotion } from '../apps/studio/custom-motion.js';
import { blendTransition } from '../apps/studio/state-blend.js';
import { alignState, plantTransition } from '../apps/studio/state-support.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(wasm),
  scratch = new Core(wasm);
function motions(species = 0, custom = false, acting = false) {
  const config = { ...fresh(species), acting };
  if (custom) config.design = { ...core.rigTemplate(species), name: 'Scaled', size: 1.13 };
  const take = core.load(config);
  const frames = Array.from({ length: 121 }, (_, i) => core.sample(i / 120));
  const walk = trialMotion(scratch, { take, frames }, 0);
  const stand = newMotion(scratch, take, 1);
  return { walk, stand, masses: scratch.mocapMasses() };
}

function piece(clip, first, last) {
  const { count, times, rig, track } = clip;
  const d = track.positions.length / count;
  return {
    ...clip,
    rig: { ...rig, duration: times[last] - times[first] },
    count: last - first + 1,
    times: times.slice(first, last + 1).map((t) => t - times[first]),
    track: { positions: track.positions.slice(first * d, (last + 1) * d) },
  };
}

function transform(clip, yaw, translation) {
  const positions = clip.track.positions.slice();
  const stride = positions.length / clip.count;
  const up = new Vector3(0, 1, 0);
  for (let k = 0; k < positions.length; k += 3) {
    const i = Math.floor(k / stride);
    const p = new Vector3().fromArray(positions, k).applyAxisAngle(up, yaw(i));
    if (!clip.rig.prop || k % stride !== stride - 3) p.add(translation(i));
    p.toArray(positions, k);
  }
  return { ...clip, track: { ...clip.track, positions } };
}

test('World alignment restores a turned, translated start while preserving the incoming path, turn and prop axis', () => {
  for (const id of rigs.keys()) {
    const { stand } = motions(id, true, true);
    const canonical = transform(
      stand,
      (i) => Math.max(0, i - 2) * 0.02,
      (i) => new Vector3(Math.max(0, i - 2) * 0.01, 0, 0),
    );
    const placed = transform(
      canonical,
      () => -2.9,
      () => new Vector3(3, 0, -2),
    );
    const before = placed.track.positions.slice();
    const aligned = alignState(stand, placed, 0.35);
    assert.notEqual(aligned.track, placed.track);
    assert.notEqual(aligned.track.positions.buffer, placed.track.positions.buffer);
    assert.deepEqual(placed.track.positions, before);
    assert.deepEqual(aligned.times, canonical.times);
    assert.ok(aligned.track.positions.every((x, k) => Math.abs(x - canonical.track.positions[k]) < 4e-6));
  }
});

const span = (p, a, b) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
function checkBridge(from, to, masses, seconds = 0.35) {
  const left = from.track.positions.slice(),
    right = to.track.positions.slice();
  const aligned = alignState(from, to, seconds);
  const before = aligned.track.positions.slice();
  const bridge = blendTransition(from, aligned, seconds);
  const { count, positions: p } = bridge;
  const d = p.length / count,
    original = p.slice(),
    times = bridge.times.slice();
  plantTransition(from, aligned, bridge, masses);
  assert.deepEqual(bridge.times, times);
  assert.equal(bridge.count, count);
  assert.equal(bridge.positions, p);
  assert.deepEqual(p.subarray(0, d), left.subarray(-d));
  assert.deepEqual(p.subarray(-d), before.subarray(0, d));
  assert.deepEqual(from.track.positions, left);
  assert.deepEqual(to.track.positions, right);
  assert.deepEqual(aligned.track.positions, before);
  for (let i = 0; i < count; i++) {
    const row = i * d;
    if (from.rig.prop)
      assert.deepEqual(p.subarray(row + d - 3, row + d), original.subarray(row + d - 3, row + d));
    for (const [j, joint] of from.rig.joints.entries()) {
      const k = row + 3 * j,
        parent = row + 3 * joint.parent;
      assert.ok(p[k + 1] >= -1e-6);
      if (joint.parent >= 0) assert.ok(Math.abs(span(p, k, parent) - span(original, k, parent)) < 2e-6);
    }
  }
  return { count, p, d, original };
}

function checkGrounded({ rig }, { count, p, d }) {
  const pads = rig.joints.flatMap((j, k) => (j.foot ? [3 * k] : []));
  const last = (count - 1) * d;
  const shared = pads.filter((k) => p[k + 1] < 0.0005 && span(p, k, last + k) < 0.0005);
  for (let i = 1; i < count; i++) {
    const row = i * d;
    assert.ok(pads.some((k) => p[row + k + 1] < 0.0005));
    for (const k of shared) assert.ok(span(p, k, row + k) < 0.0005);
    for (const k of pads) {
      const a = row + k,
        b = a - d;
      if (Math.max(p[a + 1], p[b + 1]) < 0.0005) assert.ok(span(p, a, b) < 0.001);
    }
  }
  return shared.length;
}

test('Walk, stop and restart preserve planted supports and limb lengths across stock and custom bodies', () => {
  for (const id of rigs.keys())
    for (const custom of [false, true]) {
      const { walk, stand, masses } = motions(id, custom, custom);
      for (const [a, b] of [
        [walk, stand],
        [stand, walk],
        [walk, walk],
      ]) {
        const bridge = checkBridge(a, b, masses);
        const shared = checkGrounded(a, bridge);
        if (a !== b) assert.ok(shared > 0);
        else {
          for (let i = 1; i < bridge.count; i++)
            assert.ok(bridge.p[i * bridge.d] > bridge.p[(i - 1) * bridge.d]);
        }
      }
    }
});

test('Opposite supports hand off weight without losing contact or stopping travel', () => {
  const { walk, masses } = motions();
  const a = piece(walk, 0, 24),
    b = piece(walk, 78, 120);
  const result = checkBridge(a, b, masses);
  assert.equal(checkGrounded(walk, result), 0);
  const { count, p, d, original } = result;
  assert.ok(p[(count - 1) * d] - p[0] > 0.25);
  for (let i = 1; i < count; i++) assert.ok(p[i * d] > p[(i - 1) * d]);
  const side = (positions, i) => massCenter({ rig: walk.rig, positions, masses, stride: d }, i)[2];
  assert.ok(side(p, 4) < side(original, 4) - 0.001);
  assert.ok(side(p, count - 5) > side(original, count - 5) + 0.001);
});

test('Uneven gait trims retain at least one support when limbs start at different phases', () => {
  for (const [species, end, start, seconds] of [
    [3, 40, 54, 0.35],
    [3, 100, 54, 0.35],
    [0, 12, 18, 0.5],
    [4, 40, 0, 0.9],
  ]) {
    const { walk, masses } = motions(species);
    const bridge = checkBridge(piece(walk, 0, end), piece(walk, start, 120), masses, seconds);
    checkGrounded(walk, bridge);
  }
});

test('Airborne motion gains no artificial planted feet, and the shortest blend never edits its boundaries', () => {
  const { walk, stand } = motions();
  const airborne = transform(
    walk,
    () => 0,
    () => new Vector3(0, 0.5, 0),
  );
  for (const { p, original } of [
    checkBridge(stand, walk, undefined, 0.01),
    checkBridge(piece(airborne, 0, 24), piece(airborne, 78, 120)),
  ])
    assert.deepEqual(p, original);
});
