import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { stabilizePlants } from '../apps/studio/auto-plants.js';
import { contactSource, markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { correctionPreview } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotionFrames, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootstep } from '../apps/studio/footstep-plan.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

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

function performer(species) {
  const draft = newSkeleton(core, species, 'Carrier', false);
  draft.design.size = 1.1;
  draft.design.bones[6].name = 'Support';
  return { ...draft, acting: true, travel: true };
}

function retime(source, step) {
  return retimePath(
    source,
    pathTiming({ times: source.times, stops: pathAnchors(source), step, target: step + 4 }),
  );
}

function walk(draft) {
  const take = core.load(draft);
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0, () => false);
}

// Measure weight transfer independently of the mass of the edited foot.
// Both feet must still match their authored heel and toe trajectories.
function verify(source, keys, { positions }) {
  const { rig, count } = source,
    stride = positions.length / count;
  const authored = compileClipKeys(source, keys).bake().track.positions;
  const point = (p, i, j) => new Vector3().fromArray(p, i * stride + 3 * j);
  const masses = core.mocapMasses();
  const center = (positions, i) => new Vector3().fromArray(massCenter({ rig, positions, stride, masses }, i));
  for (let i = 0; i < count; i++) {
    for (const [j, bone] of rig.joints.entries()) {
      if (!j) continue;
      const span = (p) => point(p, i, j).distanceTo(point(p, i, bone.parent));
      assert.ok(Math.abs(span(positions) - span(authored)) < 0.00002);
      if (!bone.foot) continue;
      for (const k of [j, j + 1])
        assert.ok(point(positions, i, k).distanceTo(point(authored, i, k)) < 0.00001);
    }
  }
  for (const i of source.pinSteps ?? []) {
    const row = (p) => p.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(positions), row(authored));
  }
  return (i) => center(positions, i).sub(center(authored, i));
}

test('Added steps unload the travelling foot in advance, even when three paws still support the body', () => {
  for (const species of rigs.keys()) {
    const source = newMotionFrames(core, performer(species), 121);
    const { keys } = beginFootstep({ source }, 6, 60, 'add').adjust({});
    const [before, after] = footContacts({ ...source, editorKeys: keys }, { joint: 6 });
    const result = solve(source, keys);
    assert.equal(result.stats.slipAfter, 0);
    const shift = verify(source, keys, result);
    const mid = Math.round((before.last + after.first) / 2);
    assert.ok(shift(before.last - 3).z > 0.00025);
    assert.ok(shift(mid).z > shift(before.last - 3).z);
    assert.ok(shift(mid).z > shift(after.first + 8).z);
    const k = (after.first + 25) * (result.positions.length / source.count);
    assert.ok(result.positions[k] - source.track.positions[k] > 0.01);
  }
});

test('Ten alternating steps carry the pelvis steadily with no cumulative overcorrection', () => {
  const source = retime(newMotionFrames(core, performer(0), 301), 139);
  let keys = [],
    step = 0;
  for (let n = 0; n < 10; n++) {
    const plan = beginFootstep({ source, keys }, n % 2 ? 15 : 6, step, 'add');
    const edit = plan.adjust({});
    assert.ok(edit.step > step);
    keys = edit.keys;
    step = edit.step;
  }
  const result = solve(source, keys);
  assert.equal(result.stats.slipAfter, 0);
  verify(source, keys, result);
  const stride = result.positions.length / source.count;
  const x = (i) => result.positions[i * stride];
  const speed = (i) => (x(i) - x(i - 1)) / (source.times[i] - source.times[i - 1]);
  for (let i = 21; i < step - 12; i++) {
    assert.ok(speed(i) > 0.2 && speed(i) < 0.9);
    const acceleration = (2 * (speed(i + 1) - speed(i))) / (source.times[i + 1] - source.times[i - 1]);
    assert.ok(Math.abs(acceleration) < 5);
  }
  const settled = (step + 60) * stride;
  const travel = (j) => result.positions[settled + 3 * j] - source.track.positions[settled + 3 * j];
  assert.ok(travel(0) > 1);
  assert.ok(Math.abs(travel(0) - (travel(6) + travel(15)) / 2) < 0.01);
});

test('Adding a later step leaves an earlier keyed shift of the pelvis intact', () => {
  const source = newMotionFrames(core, performer(0), 301);
  const keys = [0, 45, 90].map((step) => ({
    joint: 0,
    step,
    degrees: [0, 0, 0],
    offset: step === 45 ? [0.045, -0.02, 0.021] : [0, 0, 0],
  }));
  const edit = beginFootstep({ source, keys }, 6, 180, 'add').adjust({});
  const before = solve(source, keys).positions;
  const after = solve(source, edit.keys).positions;
  const end = (before.length / source.count) * 91;
  assert.deepEqual(after.subarray(0, end), before.subarray(0, end));
});

test('Splitting an existing walk plant preserves support and does not add slip', () => {
  for (const species of rigs.keys()) {
    const source = walk(performer(species));
    const baseline = solve(source, []);
    const plan = beginFootstep({ source }, 6, 0, 'add');
    const { keys } = plan.adjust({ dx: 0.012, dz: 0.012, yaw: 0.12 });
    const result = solve(source, keys);
    verify(source, keys, result);
    const authored = compileClipKeys(source, keys).bake().track.positions;
    const { stance } = stabilizePlants(source, authored, keys);
    assert.ok(stance.subarray(plan.first, plan.last + 1).every((mask) => mask & 1));
    // The captured boundary can still rise inside its 0.5 mm floor band.
    assert.ok(result.stats.slipAfter <= baseline.stats.slipAfter + 0.00001);
  }
});

test('A new walk contact takes weight from the supporting leg and removal returns it', () => {
  const source = walk({ ...fresh(), acting: true, travel: true });
  const original = solve(source, []);
  const baseline = verify(source, [], original);
  const { keys, first, last } = beginFootstep({ source }, 15, 36, 'add').adjust({});
  const added = solve(source, keys);
  const shift = verify(source, keys, added);
  const mid = Math.round((first + last) / 2);
  assert.ok(shift(first - 3).z - baseline(first - 3).z > 0.001);
  assert.ok(shift(mid).z - baseline(mid).z > 0.003);
  const interval = footContacts({ ...source, editorKeys: keys }, { joint: 15 }).find(
    (h) => h.first === first,
  );
  const remove = beginFootstep({ source, keys }, 15, mid, 'remove', interval).adjust({});
  assert.deepEqual(solve(source, remove.keys).positions, original.positions);
  const native = footContacts(source, { joint: 15 })[0];
  const edit = beginFootstep({ source }, 15, 0, 'remove', native).adjust({});
  const unloaded = verify(source, edit.keys, solve(source, edit.keys));
  assert.ok(unloaded(native.last).z < baseline(native.last).z - 0.00025);
  assert.throws(() => beginFootstep({ source }, 6, 0, 'remove', footContacts(source)[0]), /support/);
});

test('A sparse planned touchdown in a stationary raised leg stays loaded between keys', () => {
  const source = newMotionFrames(core, performer(0), 121);
  const lift = [0, 120].map((step) => ({ joint: 6, step, degrees: [0, 0, 0], offset: [0, 0.032, 0] }));
  source.track.positions = compileClipKeys(source, lift).bake().track.positions;
  const { keys, first, last } = beginFootstep({ source }, 6, 60, 'add').adjust({});
  assert.ok(last > first + 1 && !keys.some((k) => k.step > first && k.step < last));
  const authored = compileClipKeys(source, keys);
  const positions = authored.bake().track.positions;
  const { stance } = stabilizePlants(source, positions, keys);
  const result = solve(source, keys);
  verify(source, keys, result);
  const resolved = { ...settings, positions: result.positions };
  for (const correction of [{ evaluator: authored }, correctionPreview(source, authored, resolved)]) {
    const clip = contactSource({ source, keys, ...correction });
    for (let i = first - 1; i <= last + 1; i++) {
      const bearing = i >= first && i <= last;
      assert.equal(stance[i], bearing ? 3 : 2);
      const pose = markClipContacts(clip, i, correction.evaluator.pose(i));
      assert.equal(pose.joints[6].planted, bearing);
      assert.equal(pose.joints[15].planted, true);
    }
  }
  // A regular foot placement in the middle cancels the sparse override.
  const mid = Math.round((first + last) / 2);
  const offset = keys.find((k) => k.step === first).offset;
  const ordinary = [...keys, { joint: 6, step: mid, degrees: [0, 0, 0], offset }];
  const reset = stabilizePlants(source, positions, ordinary);
  assert.equal(reset.stance[mid], 2);
});

test('A cropped solver keeps a lowered support when both contact keys are outside the preview', () => {
  const source = newMotionFrames(core, performer(0), 921);
  const channel = (height) =>
    [0, 920].map((step) => ({ joint: 6, step, degrees: [0, 0, 0], offset: [0, height, 0], contact: true }));
  source.track.positions = compileClipKeys(source, channel(0.032)).bake().track.positions;
  const keys = channel(-source.track.positions[3 * 6 + 1]);
  const full = solve(source, keys);
  const preview = solve(source, keys, 460);
  assert.equal(preview.stats.plants, 2);
  assert.equal(preview.stats.plants, full.stats.plants);
  const stride = full.positions.length / source.count;
  for (let k = 370 * stride; k < 551 * stride; k++)
    assert.ok(Math.abs(preview.positions[k - preview.first * stride] - full.positions[k]) < 0.0005);
});

test('Live added and redirected footsteps match release on short and cropped retimed recordings', async (t) => {
  globalThis.self = {};
  t.after(() => delete globalThis.self);
  await import('../apps/studio/worker.js');
  function request(data) {
    let reply;
    self.postMessage = (payload, transfer) => (reply = structuredClone(payload, { transfer }));
    self.onmessage({ data: structuredClone(data) });
    assert.ok(reply.recording, reply.error);
    return reply.recording;
  }
  for (const count of [121, 921]) {
    const center = (count - 1) / 2;
    const original = newMotionFrames(core, performer(0), count);
    original.pinSteps = [center - 30];
    const source = retime(original, center - 8);
    const before = structuredClone(source);
    const plan = beginFootstep({ source }, 6, center, 'add');
    const first = plan.adjust({});
    const preview = request({ bytes, clip: { source, settings }, keys: first.keys, step: first.step });
    const { keys, step } = plan.adjust({ dx: -0.025, dz: -0.02, yaw: 0.1 });
    const changed = request({ keys, step });
    assert.notDeepEqual(changed.positions, preview.positions);
    const finish = solve(source, keys);
    assert.equal(finish.stats.slipAfter, 0);
    verify(source, keys, finish);
    if (count === 121) assert.deepEqual(changed, finish);
    else {
      assert.equal(changed.first, center - 270);
      const stride = finish.positions.length / count;
      for (let k = (center - 90) * stride; k < (center + 91) * stride; k++)
        assert.ok(Math.abs(changed.positions[k - changed.first * stride] - finish.positions[k]) < 0.0005);
    }
    assert.deepEqual(structuredClone(source), before);
  }
});
