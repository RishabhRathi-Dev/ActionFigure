import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateBytes } from 'gltf-validator';
import { Box3, Scene, Vector2, Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { landingSurface } from '../apps/studio/viewport.js';

const core = new Core(readFileSync('build/studio.wasm'));
const level = { first: 2, last: 6, height: 0.2, edge: 0.5, direction: 1 };

function recording(species = 0, acting = false, custom = false) {
  const source = { ...fresh(species), acting };
  if (custom) source.design = { ...core.rigTemplate(species), name: 'Jumper', size: 1.1 };
  const take = core.load(source);
  const rig = core.stance();
  rig.duration = 1;
  const count = 9;
  const times = Float64Array.from({ length: count }, (_, i) => i / (count - 1));
  const landing = { ...level };
  if (custom) Object.assign(landing, { edge: -0.5, direction: -1, height: 0.4 });
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const positions = new Float32Array(count * stride);
  const before = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    const t = Math.min(1, Math.max(0, (i - landing.first) / (landing.last - landing.first)));
    for (const [j, { p }] of rig.joints.entries()) {
      const k = i * stride + 3 * j;
      p.toArray(before, k);
      positions.set([p.x + t * landing.direction, p.y + t * (landing.height + 2 * (1 - t)), p.z], k);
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
    before,
    landing,
  };
}

const decode = (bytes, offset, length) =>
  JSON.parse(new TextDecoder().decode(bytes.subarray(offset, offset + length)));

test('AFVM and GLB preserve the raised root and the measured support without changing host markers', async () => {
  for (const species of rigs.keys())
    for (const acting of [false, true])
      for (const custom of [false, true]) {
        const original = recording(species, acting, custom);
        const file = saveVideoMotion(original, 'Landing');
        const { sequence } = await openVideoMotion(core, file);
        assert.deepEqual(sequence.landing, original.landing);
        assert.deepEqual(sequence.track.positions, original.track.positions);
        assert.deepEqual(sequence.before, original.before);
        assert.ok(sequence.quality.message.includes('+' + original.landing.height * 1000 + ' mm'));
        const bytes = bakeTracked(sequence);
        assert.deepEqual(bytes, bakeTracked(original));
        const n = new DataView(bytes.buffer).getUint32(12, true);
        const { asset, nodes, accessors, bufferViews, animations } = decode(bytes, 20, n);
        assert.deepEqual(asset.extras.actionFigureCapture, { version: 1, loop: false });
        assert.deepEqual(asset.extras.actionFigureLanding, original.landing);
        assert.equal(nodes.length, original.rig.joints.length + Number(acting));
        const { output } = animations[0].samplers[0];
        const start = 28 + n + bufferViews[accessors[output].bufferView].byteOffset;
        const root = new Float32Array(bytes.buffer, start, sequence.count * 3);
        assert.ok(Math.abs(root[3 * level.last + 1] - root[1] - original.landing.height) < 1e-6);
        assert.equal((await validateBytes(bytes)).issues.numErrors, 0);
      }
});

test('ordinary video files omit landing data and ignore untrusted extra fields', async () => {
  const original = recording();
  original.landing = undefined;
  const file = saveVideoMotion(original, 'Flat');
  const { sequence } = await openVideoMotion(core, file);
  assert.equal('landing' in sequence, false);
  assert.doesNotMatch(sequence.quality.message, /landing level/);
  const bytes = bakeTracked(sequence);
  const { asset } = decode(bytes, 20, new DataView(bytes.buffer).getUint32(12, true));
  assert.deepEqual(asset.extras, { actionFigureCapture: { version: 1, loop: false } });
  original.landing = { ...level, privateNotes: 'local' };
  const saved = await openVideoMotion(core, saveVideoMotion(original, 'Raised'));
  assert.deepEqual(saved.sequence.landing, level);
});

test('bounded landing indices, coordinates and directions are checked before load, save and export', async () => {
  const original = recording();
  const file = saveVideoMotion(original, 'Landing');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const n = new DataView(bytes.buffer).getUint32(4, true);
  const header = decode(bytes, 8, n);
  const poses = bytes.subarray(8 + 4 * Math.ceil(n / 4));
  const withLanding = (landing) => {
    const json = new TextEncoder().encode(JSON.stringify({ ...header, landing }));
    const prefix = new Uint8Array(8 + 4 * Math.ceil(json.length / 4));
    prefix.set(bytes.subarray(0, 4));
    new DataView(prefix.buffer).setUint32(4, json.length, true);
    prefix.set(json, 8);
    return new Blob([prefix, poses]);
  };
  await assert.rejects(openVideoMotion(core, file.slice(0, -1)));
  for (const landing of [
    null,
    [],
    {},
    { ...level, first: -1 },
    { ...level, first: 0.5 },
    { ...level, last: level.first },
    { ...level, last: original.count },
    { ...level, height: -0.1 },
    { ...level, height: 0.4001 },
    { ...level, height: '0.1' },
    { ...level, edge: NaN },
    { ...level, edge: -1001 },
    { ...level, edge: Infinity },
    { ...level, direction: true },
    { ...level, direction: 0 },
    { ...level, direction: '1' },
  ]) {
    assert.throws(() => saveVideoMotion({ ...original, landing }), /landing/);
    assert.throws(() => bakeTracked({ ...original, landing }), /landing/);
    await assert.rejects(openVideoMotion(core, withLanding(landing)), /landing/);
  }
});

test('the viewport ledge and both shadow halves follow the rig and release their resources', () => {
  for (const direction of [1, -1]) {
    const surface = landingSurface({ ...level, direction }, 3.5);
    const { box, upper } = surface;
    const scene = new Scene();
    scene.add(box, upper);
    const clip = new Vector2();
    const lower = {
      scale: new Vector3(2, 1, 1),
      position: new Vector3(),
      material: { uniforms: { clip: { value: clip } } },
    };
    for (const offset of [0, 3.25, -1.5, 0]) {
      surface.update(offset, lower);
      const { min, max } = new Box3().setFromObject(box);
      assert.equal(direction === 1 ? min.x : max.x, level.edge - offset);
      assert.equal(max.x - min.x, 4);
      assert.equal(min.y, 0);
      assert.equal(max.y, level.height);
      assert.equal(upper.position.y, level.height);
      assert.deepEqual(upper.scale, lower.scale);
      assert.deepEqual(clip.toArray(), [-direction, level.edge - offset]);
      assert.deepEqual(upper.material.uniforms.clip.value.toArray(), [direction, level.edge - offset]);
    }
    let disposals = 0;
    for (const node of [box, box.children[0], upper])
      for (const resource of [node.material, node.geometry])
        resource.addEventListener('dispose', () => disposals++);
    surface.dispose();
    assert.equal(disposals, 6);
    assert.equal(scene.children.length, 0);
  }
});
