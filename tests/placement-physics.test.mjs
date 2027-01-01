import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { stabilizePlants } from '../apps/studio/auto-plants.js';
import { contactSource, markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { fitClipSupports } from '../apps/studio/clip-support.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotionFrames, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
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
const solve = (source, keys, options) =>
  solveEditedClip(core, { source, keys, settings: { ...settings, ...options } });
const up = new Vector3(0, 1, 0);

function performer(species, custom) {
  const take = custom ? newSkeleton(core, species, 'Performer', false) : fresh(species);
  if (custom) {
    take.design.size = 1.1;
    take.design.bones[6].name = 'Support';
  }
  return { ...take, acting: true, travel: true };
}

function retimed(source, step) {
  return retimePath(
    source,
    pathTiming({ times: source.times, stops: pathAnchors(source), step, target: step + 4 }),
  );
}

function center(source, positions, i) {
  const input = {
    rig: source.rig,
    stride: positions.length / source.count,
    positions,
    masses: core.mocapMasses(),
  };
  return new Vector3().fromArray(massCenter(input, i));
}

function verify(source, interval, edit, result) {
  const { count, rig } = source;
  const { joint, first, last } = interval;
  const { positions } = result;
  const stride = positions.length / count;
  const point = (p, i, j) => new Vector3().fromArray(p, i * stride + 3 * j);
  const raw = source.track.positions;
  const authored = compileClipKeys(source, edit.keys);
  const resolved = { ...settings, positions };
  const evaluator = withCorrection(source, authored, resolved);
  const contacts = contactSource({ source, keys: edit.keys, evaluator, resolved });
  const direction = (p) => point(p, first, joint + 1).sub(point(p, first, joint));
  assert.ok(direction(raw).applyAxisAngle(up, edit.yaw).distanceTo(direction(positions)) < 1e-5);
  for (let i = 0; i < count; ++i) {
    const pose = authored.pose(i, true);
    for (const [j, bone] of rig.joints.entries()) {
      if (!j) continue;
      const span = (p) => point(p, i, j).distanceTo(point(p, i, bone.parent));
      assert.ok(Math.abs(span(positions) - span(raw)) < 0.00002);
      if (!bone.foot) continue;
      for (const index of [j, j + 1]) {
        const p = point(positions, i, index);
        if (j !== joint || (i >= first && i <= last)) assert.ok(p.distanceTo(pose.joints[index].p) < 0.00001);
        if (j === joint && i >= first && i <= last)
          assert.ok(p.distanceTo(point(positions, first, index)) < 0.0005);
      }
    }
    if (i >= first && i <= last)
      assert.ok(markClipContacts(contacts, i, evaluator.pose(i)).joints[joint].planted);
  }
}

test('Moving a footprint carries the body toward its new support while every planted pad stays fixed', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const source = newMotionFrames(core, performer(species, custom), 121);
      const [interval] = footContacts(source);
      const edit = beginFootPlacement({ source }, interval, 60)({ dx: 0.035, dz: -0.03, yaw: 0.12 });
      const result = solve(source, edit.keys);
      assert.equal(result.stats.slipAfter, 0);
      const authored = compileClipKeys(source, edit.keys).bake().track.positions;
      const shift = center(source, result.positions, 60).sub(center(source, authored, 60));
      const delta = new Vector3(edit.dx, 0, edit.dz);
      assert.ok(delta.length() > 0.01);
      assert.ok(shift.dot(delta) > 0.05 * delta.lengthSq());
      verify(source, interval, edit, result);
    }
});

test('A heel-bearing yaw follows the loaded heel, with no sideways impulse from small drags or zero grip', () => {
  const source = newMotionFrames(core, performer(0, false), 121);
  const [span] = footContacts(source);
  const drag = beginFootPlacement({ source }, span, 60);
  const stride = source.track.positions.length / source.count;
  for (const yaw of [-0.26, 0.26]) {
    const edit = drag({ dx: 0, dz: 0, yaw });
    const result = solve(source, edit.keys);
    verify(source, span, edit, result);
    const z = stride * 60 + 3 * span.joint + 2;
    const heel = result.positions[z] - source.track.positions[z];
    const shift = center(source, result.positions, 60).sub(center(source, source.track.positions, 60));
    assert.ok(
      Math.abs(heel) > 0.01 &&
        Math.abs(heel + result.positions[z + 3] - source.track.positions[z + 3]) < 1e-5,
    );
    assert.ok(shift.z / heel > 0.25 && shift.z / heel < 0.75);
    assert.equal(solve(source, edit.keys, { friction: 0 }).stats.weightShift, 0);
  }
  const small = drag({ dx: 0.001, dz: 0, yaw: 0 });
  assert.ok(solve(source, small.keys).stats.weightShift < 0.001);
});

test('A placed foot rolling on its toe bears weight without flattening the free heel', () => {
  const source = newMotionFrames(core, performer(0, true), 121);
  const stride = source.track.positions.length / source.count;
  const heel = source.rig.joints[6].p;
  const length = heel.distanceTo(source.rig.joints[7].p);
  const toe = heel.clone().add(new Vector3(length, 0, 0));
  for (let i = 0; i < source.count; ++i) {
    const frame = trackedPose(source, i),
      next = trackedPose(source, i);
    const pitch = 0.08 + 0.17 * Math.sin((Math.PI * i) / 120) ** 2;
    const axis = new Vector3(Math.cos(pitch), -Math.sin(pitch), 0).multiplyScalar(length);
    frame.joints[7].p.copy(heel).add(axis);
    const offsets = [];
    offsets[6] = toe.clone().sub(axis).sub(heel);
    assert.ok(fitClipSupports(frame, next, offsets));
    next.joints.forEach((j, k) => j.p.toArray(source.track.positions, i * stride + 3 * k));
  }
  const [span] = footContacts(source);
  assert.equal(span.plantSite, 'toe');
  const edit = beginFootPlacement({ source }, span, 60)({ dx: 0.025, dz: 0, yaw: 0.1 });
  const authored = compileClipKeys(source, edit.keys).bake().track.positions;
  const { stance } = stabilizePlants(source, authored, edit.keys);
  assert.ok(stance.every((mask) => mask === 3));
  const { positions } = solve(source, edit.keys);
  const point = (i, j) => new Vector3().fromArray(positions, i * stride + 3 * j);
  assert.ok(point(60, 6).y > point(0, 6).y + 0.02);
  for (let i = 0; i < source.count; ++i) assert.ok(point(i, 7).distanceTo(point(0, 7)) < 1e-5);
  assert.ok(center(source, positions, 60).x > center(source, authored, 60).x + 0.001);
});

test('Moving a retimed walk plant preserves the preceding contact and protected poses on loaded rigs', () => {
  for (const species of [0, 3]) {
    const take = core.load(performer(species, true));
    const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const raw = trialMotion(core, { take, frames }, 0, () => false);
    raw.pinSteps = [5];
    const source = retimed(raw, 63);
    const span = footContacts(source).find((s) => s.first === 60);
    const edit = beginFootPlacement({ source }, span, 80)({ dx: -0.025, dz: 0.01, yaw: -0.07 });
    const result = solve(source, edit.keys);
    assert.ok(edit.dx < -0.005);
    verify(source, span, edit, result);
    const stride = result.positions.length / source.count;
    for (const i of [0, 5])
      assert.deepEqual(
        result.positions.subarray(i * stride, (i + 1) * stride),
        source.track.positions.subarray(i * stride, (i + 1) * stride),
      );
    for (let i = 0; i <= 10; i++) {
      const k = i * stride + 3 * span.joint;
      assert.deepEqual(result.positions.subarray(k, k + 6), source.track.positions.subarray(k, k + 6));
    }
  }
});

test('Live footprint moves reuse the worker and a long cropped stance follows its off-screen keys', async (t) => {
  globalThis.self = {};
  t.after(() => delete globalThis.self);
  await import('../apps/studio/worker.js');
  const request = (data) => {
    let reply;
    self.postMessage = (payload, transfer) => (reply = structuredClone(payload, { transfer }));
    self.onmessage({ data: structuredClone(data) });
    assert.ok(reply.recording, reply.error);
    return reply.recording;
  };
  for (const count of [121, 921]) {
    const step = (count - 1) / 2;
    const source = retimed(newMotionFrames(core, performer(0, true), count), step);
    const original = structuredClone(source);
    const [span] = footContacts(source);
    const drag = beginFootPlacement({ source }, span, step);
    const first = drag({ dx: 0.015, dz: 0, yaw: 0 });
    request({ bytes, clip: { source, settings }, keys: first.keys, step });
    const { keys } = drag({ dx: -0.035, dz: 0.02, yaw: 0.18 });
    const preview = request({ keys, step });
    const full = solve(source, keys);
    assert.deepEqual(structuredClone(source), original);
    if (count === 121) assert.deepEqual(preview, full);
    else {
      assert.equal(preview.first, step - 270);
      assert.ok(preview.stats.weightShift > 0.005);
      const stride = full.positions.length / count;
      for (let i = step - 90; i <= step + 90; ++i)
        for (let j = 0; j < stride; ++j)
          assert.ok(
            Math.abs(preview.positions[(i - preview.first) * stride + j] - full.positions[i * stride + j]) <
              0.0005,
          );
    }
  }
});
