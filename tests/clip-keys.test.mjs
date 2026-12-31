import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { compileClipKeys, maxClipKeys, validateClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const close = (a, b, epsilon = 1e-9) =>
  assert.ok(a.distanceTo(b) < epsilon, a.toArray() + ' vs ' + b.toArray());
const yaw = (step, angle, joint = 1) => ({ step, joint, degrees: [0, 0, angle] });
const zero = [0, 0, 0];
function clip(rig, take) {
  rig.duration = 2;
  const count = 33;
  const times = Float64Array.from({ length: count }, (_, i) => i / 16);
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const positions = new Float32Array(count * stride);
  for (const [i, t] of times.entries()) {
    for (const [j, { p }] of rig.joints.entries()) positions.set([p.x + t, p.y, p.z], i * stride + 3 * j);
    rig.prop?.axis.toArray(positions, (i + 1) * stride - 3);
  }
  return {
    sourceMotion: true,
    tracked: true,
    take,
    rig,
    count,
    times,
    track: { positions },
    before: positions.slice(),
    landing: { first: 20, last: 29, height: 0.1, edge: 1.5, direction: 1 },
  };
}

function branch() {
  return clip({
    joints: [
      { parent: -1, p: new Vector3(0, 1, 0) },
      { parent: 0, p: new Vector3(1, 1, 0) },
      { parent: 1, p: new Vector3(2, 1, 0) },
      { parent: 0, p: new Vector3(-1, 1, 0) },
    ],
    prop: { joint: 2, axis: new Vector3(1, 0, 0) },
  });
}

test('clip keys validate untrusted input and isolate the stored correction from its caller', () => {
  const key = yaw(32, -180);
  const clean = validateClipKeys([{ ...key, extra: 'omit' }], 4, 33);
  assert.deepEqual(clean, [key]);
  key.degrees[2] = 23;
  assert.equal(clean[0].degrees[2], -180);
  for (const bad of [
    null,
    undefined,
    '[]',
    {},
    [null],
    [key, key],
    new Array(3),
    new Array(maxClipKeys + 1),
    [yaw(-1, 0)],
    [yaw(33, 0)],
    [yaw(1.5, 0)],
    [yaw(1, 0, 4)],
    [yaw(1, 0, -1)],
    [yaw(1, 0, 1.5)],
    [yaw(0, 181)],
    [yaw(0, -181)],
    [yaw(0, Infinity)],
    [yaw(0, NaN)],
    [yaw(0, '5')],
    [{ ...key, degrees: new Array(3) }],
    [{ ...key, degrees: [1, 2] }],
  ])
    assert.throws(() => validateClipKeys(bad, 4, 33));
  assert.throws(() => validateClipKeys([], 0, 33));
  assert.throws(() => validateClipKeys([], 4, 1));
  assert.equal(
    validateClipKeys(
      Array.from({ length: maxClipKeys }, (_, i) => yaw(i, 0)),
      4,
      maxClipKeys,
    ).length,
    maxClipKeys,
  );
  const input = branch();
  const empty = compileClipKeys(input, []);
  assert.equal(empty.bake(), input);
  assert.throws(() => empty.pose(33));
  assert.throws(() => empty.angles(4, 10));
  assert.throws(() => empty.angles(1, -1));
  assert.throws(() =>
    compileClipKeys({ ...input, track: { positions: input.track.positions.subarray(1) } }, []),
  );
});

test('clip corrections rotate the incoming bone and descendants about a moving parent in model ZYX', () => {
  const input = branch();
  const keys = [yaw(16, 90), { step: 16, joint: 2, degrees: [0, 90, 0] }];
  const corrected = compileClipKeys(input, keys);
  keys[0].degrees[2] = 0;
  const pose = corrected.pose(16);
  close(pose.joints[0].p, new Vector3(1, 1, 0));
  close(pose.joints[1].p, new Vector3(1, 1, -1));
  close(pose.joints[2].p, new Vector3(1, 0, -1));
  close(pose.joints[3].p, new Vector3(0, 1, 0));
  close(pose.prop.axis, new Vector3(0, -1, 0));
  pose.joints[1].p.setScalar(555);
  pose.prop.axis.setScalar(999);
  corrected.angles(1, 16)[2] = 0;
  assert.deepEqual(corrected.angles(1, 16), [0, 0, 90]);
  close(corrected.pose(16).joints[1].p, new Vector3(1, 1, -1));
  close(corrected.pose(16).prop.axis, new Vector3(0, -1, 0));
  assert.deepEqual(input, branch());
  input.rig.prop.joint = 0;
  const root = compileClipKeys(input, [yaw(16, 90, 0)]).pose(16);
  close(root.joints[0].p, new Vector3(1, 1, 0));
  close(root.joints[3].p, new Vector3(1, 1, 1));
  close(root.prop.axis, new Vector3(0, 0, -1));
});

test('shortest swing, quarter-second fade and inclusive endpoints never cross the clip seam', () => {
  const seq = { ...branch(), loop: true };
  const keys = compileClipKeys(seq, [yaw(20, -170), yaw(12, 170)]);
  assert.deepEqual(keys.angles(1, 8), zero);
  assert.ok(Math.abs(keys.angles(1, 10)[2] - 85) < 1e-9);
  assert.ok(Math.abs(Math.abs(keys.angles(1, 16)[2]) - 180) < 1e-9);
  assert.deepEqual(keys.angles(1, 20), [0, 0, -170]);
  assert.deepEqual(keys.angles(1, 24), zero);
  const source = seq.track.positions;
  const baked = keys.bake().track.positions;
  assert.notEqual(baked, source);
  assert.deepEqual(baked.slice(0, 9 * 15), source.slice(0, 9 * 15));
  assert.deepEqual(baked.slice(24 * 15), source.slice(24 * 15));
  const start = compileClipKeys(seq, [yaw(0, 40)]);
  assert.deepEqual(start.angles(1, 0), [0, 0, 40]);
  assert.deepEqual(start.angles(1, 32), zero);
  const end = compileClipKeys(seq, [yaw(32, -40)]);
  assert.deepEqual(end.angles(1, 32), [0, 0, -40]);
  assert.deepEqual(end.angles(1, 0), zero);
});

test('nonuniform samples interpolate and fade in seconds, with uniform fallback', () => {
  const seq = branch();
  seq.variableTime = true;
  seq.times.set([0, 0.125, 0.25, 0.5, 0.625, 0.75, 0.875, 1], 0);
  for (let i = 8; i < seq.count; i++) seq.times[i] = 1 + (i - 7) / (seq.count - 8);
  const sparse = compileClipKeys(seq, [yaw(2, 30), yaw(5, 90)]);
  assert.ok(Math.abs(sparse.angles(1, 1)[2] - 15) < 1e-9);
  assert.ok(Math.abs(sparse.angles(1, 3)[2] - 60) < 1e-9);
  assert.ok(Math.abs(sparse.angles(1, 6)[2] - 45) < 1e-9);
  assert.deepEqual(sparse.angles(1, 7), zero);
  const uniform = compileClipKeys({ ...seq, times: undefined }, [yaw(8, 30)]);
  assert.ok(Math.abs(uniform.angles(1, 6)[2] - 15) < 1e-9);
});

test('baking a reopened clip consumes the correction metadata even after clearing all keys', () => {
  const saved = { ...branch(), editorKeys: [yaw(4, 35)] };
  const restored = compileClipKeys(saved, []).bake();
  assert.equal(restored.track.positions, saved.track.positions);
  assert.equal(restored.editorKeys, undefined);
  const edited = compileClipKeys(saved, saved.editorKeys).bake();
  assert.equal(edited.editorKeys, undefined);
  assert.notDeepEqual(edited.track.positions, saved.track.positions);
  assert.deepEqual(saved.editorKeys, [yaw(4, 35)]);
});

test('all stock and edited rigs preserve sample timing, link lengths, props and landing on export', async () => {
  const core = new Core(readFileSync('build/studio.wasm'));
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const source = { ...fresh(species), acting };
        if (custom) source.design = { ...core.rigTemplate(species), name: 'Clip test', size: 1.15 };
        const take = core.load(source);
        const input = clip(core.stance(), take);
        const originals = input.track.positions.slice();
        const keys = [yaw(2, 20, 0), { joint: input.rig.prop?.joint ?? 1, step: 16, degrees: [-46, 17, 23] }];
        const edits = compileClipKeys(input, keys);
        const baked = edits.bake();
        assert.equal(baked.before, input.before);
        assert.equal(baked.landing, input.landing);
        assert.equal(baked.times, input.times);
        assert.deepEqual(input.track.positions, originals);
        assert.deepEqual(input.before, originals);
        assert.deepEqual(take.keys, []);
        assert.ok(bakeTracked(baked).byteLength > 0);
        const { sequence } = await openVideoMotion(core, saveVideoMotion(baked, 'Clip test'));
        for (const i of [0, 2, 16, 19, 32]) {
          const expected = edits.pose(i),
            saved = trackedPose(sequence, i),
            original = trackedPose(input, i);
          for (const [j, { p, parent }] of expected.joints.entries()) {
            close(p, saved.joints[j].p, 1e-6);
            if (parent >= 0) {
              const length = p.distanceTo(expected.joints[parent].p);
              const old = original.joints[j].p.distanceTo(original.joints[parent].p);
              assert.ok(Math.abs(length - old) < 1e-9);
            }
          }
          if (acting) {
            close(expected.prop.axis, saved.prop.axis, 1e-6);
            assert.ok(Math.abs(expected.prop.axis.length() - 1) < 1e-9);
          }
        }
      }
});
