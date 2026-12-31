import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync('build/studio.wasm'));
const settings = { strength: 0.7, friction: 1.34, influence: 0.88 };
const save = (clip) => saveVideoMotion(clip, 'Resolve');
const open = async (file) => (await openVideoMotion(core, file)).sequence;

function fixture(species = 0, acting = true, custom = false, keyed = true) {
  const input = { ...fresh(species), acting };
  if (custom) input.design = { ...core.rigTemplate(species), name: 'Performer', size: 1.17 };
  const take = core.load(input);
  const rig = core.stance();
  const count = 16;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const times = Float64Array.from({ length: count }, (_, i) => i / 64);
  if (custom) times[count - 1] -= 0.002317;
  rig.duration = times.at(-1);
  const positions = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    for (const [j, { p }] of rig.joints.entries())
      positions.set([p.x + i / 10, p.y, p.z], i * stride + 3 * j);
    if (rig.prop) rig.prop.axis.toArray(positions, (i + 1) * stride - 3);
  }
  const clip = { sourceMotion: true, tracked: true, take, rig, count, times, track: { positions } };
  if (custom) {
    clip.variableTime = true;
    clip.before = positions.slice();
    for (let j = 0; j < rig.joints.length; ++j) clip.before[3 * j] -= 0.02;
  }
  if (keyed)
    clip.editorKeys = [
      { step: 0, joint: 0, degrees: [0, 0, 0] },
      { step: 9, joint: 0, degrees: [0, 0, 20] },
      { step: 9, joint: rig.prop?.joint ?? 1, degrees: [2, 3, 4] },
      { step: count - 1, joint: 0, degrees: [0, 0, 0] },
    ];
  const resolved = compileClipKeys(clip, clip.editorKeys ?? [])
    .bake()
    .track.positions.slice();
  // A free sample may be corrected independently of the capture and keys.
  for (let j = 0; j < rig.joints.length; ++j) resolved[2 * stride + 3 * j] += 0.03;
  clip.resolved = { ...settings, positions: resolved };
  return clip;
}

async function unpack(file) {
  const length = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
  const header = JSON.parse(await file.slice(8, 8 + length).text());
  const banks = file.slice(8 + Math.ceil(length / 4) * 4);
  function replace(patch) {
    const json = new TextEncoder().encode(JSON.stringify({ ...header, ...patch }));
    const prefix = new Uint8Array(8 + Math.ceil(json.length / 4) * 4);
    prefix.set([65, 70, 86, 77]);
    new DataView(prefix.buffer).setUint32(4, json.length, true);
    prefix.set(json, 8);
    return new Blob([prefix, banks]);
  }
  return { header, banks, replace };
}

test('AFVM v3 appends editor physics without changing the source, comparison, keys or exact clock', async () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true])
        for (const keyed of [false, true]) {
          const clip = fixture(species, acting, custom, keyed);
          const base = save({ ...clip, resolved: undefined });
          const legacy = await unpack(base);
          assert.equal(legacy.header.version, custom || keyed ? 2 : 1);
          const file = save(clip);
          const { header, banks } = await unpack(file);
          assert.equal(header.version, 3);
          assert.deepEqual(header.resolved, settings);
          assert.deepEqual(
            await banks.slice(0, legacy.banks.size).arrayBuffer(),
            await legacy.banks.arrayBuffer(),
          );
          assert.equal(banks.size, legacy.banks.size + clip.resolved.positions.byteLength);
          const loaded = await open(file);
          assert.deepEqual(loaded.resolved, clip.resolved);
          assert.deepEqual(loaded.editorKeys, clip.editorKeys);
          assert.deepEqual(loaded.before, clip.before);
          assert.deepEqual(loaded.track.positions, clip.track.positions);
          assert.deepEqual(loaded.times, clip.times);
          assert.deepEqual(await save(loaded).arrayBuffer(), await file.arrayBuffer());
          delete loaded.resolved;
          assert.deepEqual(await save(loaded).arrayBuffer(), await base.arrayBuffer());
        }
});

test('AFVM v4 validates Auto physics settings and full-pose protection, even after toggling off', async () => {
  const clip = fixture();
  clip.pinSteps = [0, 1, 3, 8];
  clip.resolved.autoPhysics = true;
  const file = save(clip);
  const { header, replace } = await unpack(file);
  assert.equal(header.version, 4);
  assert.deepEqual((await open(file)).resolved, clip.resolved);
  assert.deepEqual((await open(save({ ...clip, resolved: undefined }))).pinSteps, clip.pinSteps);
  for (const pinSteps of [[], [3, 3], [2], [4, 1], [-1], [0, 2.5], [clip.count], {}, null]) {
    assert.throws(() => save({ ...clip, pinSteps }));
    await assert.rejects(open(replace({ pinSteps })));
  }
  for (const autoPhysics of [false, 0, 1, null, 'true']) {
    assert.throws(() => save({ ...clip, resolved: { ...clip.resolved, autoPhysics } }));
    await assert.rejects(open(replace({ resolved: { ...settings, autoPhysics } })));
  }
  await assert.rejects(open(replace({ version: 3 })));
});

test('AFVM enforces the version, layout and bounded physics controls on save and reopen', async () => {
  const clip = fixture();
  const file = save(clip);
  const { replace } = await unpack(file);
  for (const resolved of [null, false, [], {}]) {
    assert.throws(() => save({ ...clip, resolved }));
    await assert.rejects(open(replace({ resolved })));
  }
  for (const [key, max] of Object.entries({ strength: 1, friction: 2, influence: 1 })) {
    for (const value of [0, max]) {
      const resolved = { ...clip.resolved, [key]: value };
      assert.deepEqual((await open(save({ ...clip, resolved }))).resolved, resolved);
    }
    for (const value of [-0.01, max + 0.01, '0.5', true, undefined, NaN, Infinity]) {
      assert.throws(() => save({ ...clip, resolved: { ...clip.resolved, [key]: value } }));
      await assert.rejects(open(replace({ resolved: { ...settings, [key]: value } })));
    }
  }
  for (const patch of [
    { version: 2 },
    { version: 4 },
    { resolved: undefined },
    { resolved: { ...settings, positions: [] } },
  ])
    await assert.rejects(open(replace(patch)));
  await assert.rejects(open(new Blob([file, new Uint8Array(4)])));
  await assert.rejects(open(file.slice(0, -4)));
  const legacy = await unpack(save({ ...clip, resolved: undefined }));
  await assert.rejects(open(legacy.replace({ resolved: settings })));
  await assert.rejects(open(legacy.replace({ version: 3, resolved: settings })));
  const bank = clip.resolved.positions;
  for (const positions of [undefined, new Float64Array(bank), bank.slice(1), Array.from(bank)])
    assert.throws(() => save({ ...clip, resolved: { ...settings, positions } }));
});

test('AFVM rejects invalid links, axes and changes to any joint or prop on a keyed frame', async () => {
  const clip = fixture(0, true, true);
  const file = save(clip);
  const bank = clip.resolved.positions;
  const stride = bank.length / clip.count;
  async function reject(change) {
    const positions = bank.slice();
    change(positions);
    assert.throws(() => save({ ...clip, resolved: { ...settings, positions } }));
    await assert.rejects(open(new Blob([file.slice(0, -bank.byteLength), positions])));
  }
  await reject((p) => (p[stride] = NaN));
  await reject((p) => (p[stride + 3] += 0.3));
  await reject((p) => p.fill(0, 2 * stride - 3, 2 * stride));
  for (const step of [0, 9, clip.count - 1]) {
    // These perturbations preserve every link length and axis norm.
    await reject((p) => {
      for (let i = step * stride; i < (step + 1) * stride - 3; i += 3) {
        p[i] += 0.00015;
        p[i + 1] += 0.00015;
      }
    });
    await reject((p) => {
      for (let i = (step + 1) * stride - 3; i < (step + 1) * stride; ++i) p[i] *= -1;
    });
  }
  await reject((p) => p.set(clip.track.positions.slice(9 * stride, 10 * stride), 9 * stride));
});

test('AFVM checks keyed pelvis and paw placements on self-authored motion', async () => {
  const clip = fixture(3, true, true, false);
  delete clip.resolved;
  clip.selfAnimated = true;
  const paw = clip.rig.joints.findIndex((j) => j.foot);
  clip.editorKeys = [
    { joint: 0, step: 7, degrees: [0, 1, 0], offset: [0.002, -0.012, 0.001] },
    { joint: paw, step: 7, degrees: [0, 0, 0], offset: [0.004, 0.025, 0.001] },
  ];
  const positions = compileClipKeys(clip, clip.editorKeys).bake().track.positions;
  clip.resolved = { ...settings, positions };
  const file = save(clip);
  const loaded = await open(file);
  assert.equal(loaded.selfAnimated, true);
  assert.deepEqual(loaded.editorKeys, clip.editorKeys);
  assert.deepEqual(loaded.resolved.positions, positions);
  clip.editorKeys[1].offset[1] += 0.001;
  assert.throws(() => save(clip));
  const { replace } = await unpack(file);
  await assert.rejects(open(replace({ editorKeys: clip.editorKeys })));
});

test('AFVM protects the two endpoints even with no explicit keys', () => {
  for (const tail of [false, true]) {
    const clip = fixture(0, true, false, false);
    const start = tail ? ((clip.count - 1) * clip.resolved.positions.length) / clip.count : 0;
    for (let j = 0; j < clip.rig.joints.length; ++j) clip.resolved.positions[start + 3 * j] += 0.002;
    assert.throws(() => save(clip));
  }
});
