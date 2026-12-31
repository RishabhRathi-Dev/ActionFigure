import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { maxClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(readFileSync('build/studio.wasm'));

function recording(species = 0, acting = true, custom = false) {
  const source = { ...fresh(species), acting };
  if (custom) source.design = { ...core.rigTemplate(species), name: 'Performer', size: 1.12 };
  const take = core.load(source);
  const rig = core.stance();
  rig.duration = 5.293;
  const count = 158;
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const dt = rig.duration / (count - 1);
  const times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? rig.duration : i * dt));
  const positions = new Float32Array(count * stride);
  const before = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    for (const [j, joint] of rig.joints.entries()) {
      const offset = i * stride + j * 3;
      joint.p.toArray(before, offset);
      positions.set([joint.p.x + i / count, joint.p.y, joint.p.z], offset);
    }
    if (rig.prop) for (const bank of [positions, before]) rig.prop.axis.toArray(bank, (i + 1) * stride - 3);
  }
  return {
    sourceMotion: true,
    tracked: true,
    take,
    rig,
    count,
    times,
    track: { positions },
    before: custom ? before : undefined,
    mode: 'front',
    loop: !custom,
    editorKeys: [
      { step: 0, joint: 1, degrees: [0, 0, 0] },
      { step: 126, joint: 1, degrees: [7.5, 5, -30] },
      { step: count - 1, joint: rig.joints.length - 1, degrees: [0, 90, 0] },
    ],
  };
}

async function unpack(file) {
  const length = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
  const header = JSON.parse(await file.slice(8, 8 + length).text());
  const start = 8 + 4 * Math.ceil(length / 4);
  const banks = file.slice(start);
  function replace(patch) {
    const json = new TextEncoder().encode(JSON.stringify({ ...header, ...patch }));
    const prefix = new Uint8Array(8 + 4 * Math.ceil(json.length / 4));
    prefix.set([65, 70, 86, 77]);
    new DataView(prefix.buffer).setUint32(4, json.length, true);
    prefix.set(json, 8);
    return new Blob([prefix, banks]);
  }
  return { header, replace, start };
}

test('AFVM keeps clip keys beyond one cycle separate from both pose banks on every rig', async () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const source = recording(species, acting, custom);
        const original = source.track.positions.slice();
        const reference = source.before?.slice();
        const file = saveVideoMotion(source, 'Travel');
        const { header } = await unpack(file);
        assert.equal(header.version, 2);
        const { sequence } = await openVideoMotion(core, file);
        assert.deepEqual(sequence.editorKeys, source.editorKeys);
        assert.deepEqual(sequence.take.keys, []);
        assert.deepEqual(sequence.times, source.times);
        assert.equal(sequence.loop, source.loop);
        assert.equal(sequence.mode, source.mode);
        assert.deepEqual(sequence.track.positions, original);
        assert.deepEqual(sequence.before, reference);
        const again = await openVideoMotion(core, saveVideoMotion(sequence, 'Travel'));
        assert.deepEqual(again.sequence.editorKeys, sequence.editorKeys);
        assert.deepEqual(again.sequence.track.positions, original);
        assert.deepEqual(again.sequence.before, reference);
      }
});

test('removing every edit restores the original version 1 file without flattened keys', async () => {
  const source = recording(2, true, true);
  const save = (editorKeys) => saveVideoMotion({ ...source, editorKeys }, 'Strike');
  const original = save(undefined);
  const { header } = await unpack(original);
  assert.equal(header.version, 1);
  assert.ok(!('editorKeys' in header));
  const { sequence } = await openVideoMotion(core, original);
  assert.ok(!('editorKeys' in sequence));
  assert.deepEqual(await save([]).arrayBuffer(), await original.arrayBuffer());
  const edited = await openVideoMotion(core, save(source.editorKeys));
  edited.sequence.editorKeys = [];
  const cleared = saveVideoMotion(edited.sequence, 'Strike');
  assert.deepEqual(await cleared.arrayBuffer(), await original.arrayBuffer());
});

test('AFVM validates key layout and version on both sides of the file boundary', async () => {
  const source = recording();
  const { replace } = await unpack(saveVideoMotion(source, 'Check'));
  const key = source.editorKeys[0];
  for (const editorKeys of [
    null,
    {},
    [null],
    [key, key],
    [{ ...key, step: source.count }],
    [{ ...key, joint: source.rig.joints.length }],
    [{ ...key, degrees: [0, 1, Infinity] }],
    Array.from({ length: maxClipKeys + 1 }, (_, i) => ({
      ...key,
      joint: 1 + Math.floor(i / source.count),
      step: i % source.count,
    })),
  ]) {
    assert.throws(() => saveVideoMotion({ ...source, editorKeys }, 'Check'));
    await assert.rejects(openVideoMotion(core, replace({ editorKeys })));
  }
  for (const patch of [{ version: 1 }, { version: 3 }, { editorKeys: undefined }, { editorKeys: [] }])
    await assert.rejects(openVideoMotion(core, replace(patch)));
  const editorKeys = [{ ...key, extra: 'Discard this field' }];
  const loaded = await openVideoMotion(core, replace({ editorKeys }));
  assert.deepEqual(loaded.sequence.editorKeys, [key]);
  const { header } = await unpack(saveVideoMotion({ ...source, editorKeys }, 'Check'));
  assert.deepEqual(header.editorKeys, [key]);
});

function simulation(custom) {
  // A solved 60 Hz take can finish with a shorter final interval.
  const clip = recording(5, true, custom);
  const { count, rig } = clip;
  rig.duration = (count - 1.3) / 60;
  clip.times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? rig.duration : i / 60));
  clip.variableTime = true;
  return clip;
}

test('AFVM keeps exact simulation times before both pose banks, with and without editor keys', async () => {
  for (const custom of [false, true])
    for (const keyed of [false, true]) {
      const clip = simulation(custom);
      if (!keyed) delete clip.editorKeys;
      const file = saveVideoMotion(clip, 'Clock');
      const { header, start } = await unpack(file);
      assert.equal(header.version, 2);
      assert.equal(header.variableTime, true);
      const clock = new DataView(await file.slice(start, start + 8 * clip.count).arrayBuffer());
      for (const [i, t] of clip.times.entries()) assert.equal(clock.getFloat64(8 * i, true), t);
      const { sequence } = await openVideoMotion(core, file);
      assert.equal(sequence.variableTime, true);
      assert.deepEqual(sequence.times, clip.times);
      assert.deepEqual(sequence.editorKeys, clip.editorKeys);
      assert.deepEqual(sequence.track.positions, clip.track.positions);
      assert.deepEqual(sequence.before, clip.before);
      assert.deepEqual(await saveVideoMotion(sequence, 'Clock').arrayBuffer(), await file.arrayBuffer());
    }
});

test('an exact clock requires its flag, layout, increasing finite times and exact endpoint', async () => {
  const clip = simulation(true);
  const file = saveVideoMotion(clip, 'Clock');
  const { replace, start } = await unpack(file);
  for (const flag of [false, undefined, 1, 'true', null]) {
    assert.throws(() => saveVideoMotion({ ...clip, variableTime: flag }, 'Clock'));
    await assert.rejects(openVideoMotion(core, replace({ variableTime: flag })));
  }
  await assert.rejects(openVideoMotion(core, replace({ version: 1, editorKeys: undefined })));
  await assert.rejects(openVideoMotion(core, file.slice(0, -8)));
  assert.throws(() => saveVideoMotion({ ...clip, times: undefined }, 'Clock'));
  for (const [i, t] of [
    [0, 0.001],
    [2, NaN],
    [3, Infinity],
    [4, clip.times[3]],
    [5, clip.times[4] + 1e-7],
    [clip.count - 1, clip.rig.duration - 1e-10],
  ]) {
    const times = clip.times.slice();
    times[i] = t;
    assert.throws(() => saveVideoMotion({ ...clip, times }, 'Clock'));
    const bytes = await file.arrayBuffer();
    new DataView(bytes).setFloat64(start + 8 * i, t, true);
    await assert.rejects(openVideoMotion(core, new Blob([bytes])));
  }
});
