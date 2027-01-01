import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { footprintDrag } from '../apps/studio/footprint-controls.js';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const width = 991,
  height = 613;
function view(x, y, z) {
  const camera = new PerspectiveCamera(32, width / height, 0.01, 200);
  const centre = new Vector3(0.24, 0.17, -0.09);
  camera.position.set(x, y, z);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  return { camera, centre, width, height };
}

test('Dragging a footprint follows the pointer in the floor plane from front, side, top and orbit', () => {
  for (const shot of [view(4, 1.3, 0), view(0, 1, 4), view(0.24, 5, -0.089), view(-3, 2, 2)]) {
    const { centre, camera } = shot;
    const drag = footprintDrag(shot, false);
    const start = centre.clone().project(camera);
    for (const [x, y] of [
      [14, -5],
      [-8, 6],
      [0, 0],
    ]) {
      const { dx, dz, yaw } = drag.pointer(x, y);
      const p = centre
        .clone()
        .add(new Vector3(dx, 0, dz))
        .project(camera);
      assert.ok(Math.abs(((p.x - start.x) * width) / 2 - x) < 1e-6);
      assert.ok(Math.abs(((start.y - p.y) * height) / 2 - y) < 1e-6);
      if (!x && !y) assert.ok(!dx && !dz);
      assert.equal(yaw, 0);
    }
  }
});
test('At the horizon a ground drag remains finite, arrow nudges are metric and a turn preserves the pivot', () => {
  const shot = view(3, 0.17, 4);
  const move = footprintDrag(shot, false);
  const { dx, dz } = move.pointer(3, -2);
  assert.ok(Math.hypot(dx, dz) > 0 && Math.hypot(dx, dz) < 0.1);
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
    const { dx, dz } = move.nudge(key, 5);
    assert.ok(Math.abs(Math.hypot(dx, dz) - 0.05) < 1e-8);
  }
  const turn = footprintDrag(shot, true);
  assert.deepEqual(turn.pointer(90, -81), { dx: 0, dz: 0, yaw: -Math.PI / 2 });
  assert.equal(turn.nudge('ArrowLeft', 5).yaw, (5 * Math.PI) / 180);
});

test('Only clips with a footprint turn require AFVM 8 and earlier versions cannot silently drop it', async () => {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  const source = newMotion(core, fresh(), 1);
  const key = { joint: 6, step: 30, offset: [0, 0, 0], degrees: [0, 0, 0], contact: true };
  const save = (k) => saveVideoMotion({ ...source, editorKeys: [k] }, 'Footprint');
  const header = async (file) => {
    const size = new DataView(await file.slice(0, 8).arrayBuffer()).getUint32(4, true);
    return JSON.parse(await file.slice(8, 8 + size).text());
  };
  assert.equal((await header(save(key))).version, 7);
  const rotated = { ...key, yaw: Math.PI / 12 };
  const file = save(rotated);
  assert.equal((await header(file)).version, 8);
  const { sequence } = await openVideoMotion(core, file);
  assert.deepEqual(sequence.editorKeys, [rotated]);
  const pose = compileClipKeys(sequence, sequence.editorKeys).pose(key.step, true);
  // The neutral toe has a slight upward pitch. Only its horizontal heading changes.
  const heading = (p) => p.joints[7].p.clone().sub(p.joints[6].p).setY(0);
  assert.ok(Math.abs(heading(pose).angleTo(heading(source.rig)) - rotated.yaw) < 1e-5);
  const wrong = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder().decode(wrong.slice(8, 55));
  const at = text.indexOf('"version":8');
  assert.ok(at >= 0);
  wrong[8 + at + '"version":'.length] = 55;
  await assert.rejects(openVideoMotion(core, new Blob([wrong])));
  for (const yaw of [Infinity, NaN, 4, '10', null]) assert.throws(() => save({ ...key, yaw }));
});
