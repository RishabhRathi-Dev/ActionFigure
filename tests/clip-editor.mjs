import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { chromium } from 'playwright';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { videoMotion } from '../apps/studio/video-motion.js';

const core = new Core(await readFile('build/studio.wasm'));
const yaw = 25;
const joint = 2;

// The two lengths straddle the ordinary editor's 120-step loop. A custom
// attachment also checks that descendants follow edits to their parent.
function recording(species, custom, acting) {
  const take = custom ? newSkeleton(core, species, 'Edited ' + rigs[species][0], true) : fresh(species);
  take.acting = acting;
  if (custom) {
    take.design.size = 1.1;
    take.design.grip = take.design.bones.length;
    take.design.bones.push({
      name: 'Socket',
      source: -1,
      parent: joint,
      offset: [0.14, 0.05, 0.09],
      scale: 1,
      mass: 0.25,
      radius: 0.03,
    });
  }
  const count = custom ? 145 : 31;
  const frames = Array.from({ length: count }, (_, i) => {
    const angle = 0.2 + i / count;
    const x = 200 + i;
    return {
      time: i / 30,
      pair: [
        { x, y: 180 },
        { x: x + 80 * Math.cos(angle), y: 180 - 80 * Math.sin(angle) },
      ],
    };
  });
  return videoMotion(core, take, frames, {
    mode: 'side',
    markerHeight: 360,
    aspect: 16 / 9,
    partialTravel: true,
    joint,
    seconds: frames.at(-1).time,
    physics: true,
  });
}

// Read the GLB as a player would. Compare against an independent world-space
// rotation, catching silent exports of the walk or a twice-applied correction.
async function checkExport(bytes, source) {
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  const nodes = new Map();
  scene.traverse((node) => nodes.set(node.userData.name, node));
  const [clip] = animations;
  const times = clip.tracks[0].times;
  assert.deepEqual(times, Float32Array.from(source.times));
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  for (const i of [0, source.count - 1]) {
    mixer.setTime(times[i]);
    scene.updateMatrixWorld(true);
    const { joints, prop } = trackedPose(source, i);
    const pivot = joints[joints[joint].parent].p;
    const up = new Vector3(0, 1, 0);
    const angle = i ? (yaw * Math.PI) / 180 : 0;
    for (const j of [0, joint, prop.joint]) {
      const expected = joints[j].p.clone();
      if (j) expected.sub(pivot).applyAxisAngle(up, angle).add(pivot);
      const actual = nodes.get(joints[j].name).getWorldPosition(new Vector3());
      assert.ok(actual.distanceTo(expected) < 1e-5, 'Wrong ' + joints[j].name + ' at sample ' + i);
    }
    const axis = up.clone().transformDirection(nodes.get('Prop ' + rigs[source.take.species][1]).matrixWorld);
    assert.ok(axis.distanceTo(prop.axis.applyAxisAngle(up, angle)) < 1e-5, 'Prop detached from the grip');
  }
}

const browser = await chromium.launch({
  downloadsPath: resolve('build/downloads'),
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});
try {
  const page = await browser.newPage({
    acceptDownloads: true,
    offline: true,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 0.75,
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  const downloads = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const cursor = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  async function selectChest() {
    if (!(await el('joint').isVisible())) await click('poseTab');
    await el('joint').selectOption(String(joint));
  }
  async function download(id, suffix) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    assert.ok(file.suggestedFilename().endsWith(suffix));
    return readFile(await file.path());
  }
  async function preview(buffer) {
    await el('file').setInputFiles({
      name: 'Performance.afvideo',
      mimeType: 'application/octet-stream',
      buffer,
    });
    await el('recordingEdit').waitFor();
  }
  async function enter(buffer, source, step) {
    await preview(buffer);
    await el('recordingScrub').fill(String(step));
    await click('recordingEdit');
    await el('recording').waitFor({ state: 'hidden' });
    await el('clipExit').waitFor();
    assert.equal(await cursor(), step, 'Editor lost preview playhead');
    assert.equal(Number(await el('step').textContent()), step + 1);
    assert.equal(Number(await el('intervalCount').textContent()), source.count);
    assert.equal(await el('scrub').getAttribute('aria-valuemax'), String(source.count - 1));
    assert.equal(await el('joint').locator('option').count(), source.rig.joints.length);
    await el('scrub').press('End');
    assert.equal(await cursor(), source.count - 1, 'Editor omitted the final sample');
  }
  async function exit() {
    await click('clipExit');
    assert.equal(await cursor(), 1);
    assert.ok(await el('acting').isChecked());
    assert.ok(await el('undo').isEnabled());
    assert.ok(await el('draft').textContent(), 'Original draft was marked saved');
  }
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await click('act');
  await click('home');
  await click('next');
  for (const [species, [name]] of rigs.entries()) {
    for (const custom of [false, true]) {
      for (const acting of [false, true]) {
        const source = recording(species, custom, acting);
        const file = saveVideoMotion(source, name);
        await enter(Buffer.from(await file.arrayBuffer()), source, 7);
        if (custom && acting && species === 0) {
          assert.deepEqual(downloads, [], 'Hand-off triggered a download');
          await selectChest();
          await el('axis2').fill(String(yaw));
          await click('undo');
          assert.equal(await el('axis2').inputValue(), '0');
          await click('redo');
          assert.equal(await el('axis2').inputValue(), String(yaw));
          const mark = page.locator('#tracks .clipPoint');
          const box = await mark.boundingBox();
          const track = await el('scrub').boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await page.mouse.move(track.x + track.width / 2, box.y + box.height / 2, { steps: 4 });
          await page.mouse.up();
          assert.equal(await cursor(), 72);
          assert.match(await mark.getAttribute('title'), /sample 73 /);
          await click('undo');
          await click('home');
          await click('clipNext');
          assert.equal(await cursor(), source.count - 1);
          await el('clipCompare').locator('..').click();
          await page.waitForFunction(() => !document.querySelector('#ghost').hasAttribute('hidden'));
          await el('clipCompare').locator('..').click();
          await exit();
          // Declining replacement must leave the original edits resumable.
          await preview(Buffer.from(await file.arrayBuffer()));
          const cancel = page.waitForEvent('dialog').then(async (dialog) => {
            await dialog.dismiss();
            assert.equal(dialog.type(), 'confirm');
          });
          await Promise.all([cancel, click('recordingEdit')]);
          assert.ok(await el('recording').isVisible());
          await click('recordingClose');
          await click('clipResume');
          assert.equal(await cursor(), source.count - 1);
          const saved = await download('save', '.afvideo');
          const { sequence } = await openVideoMotion(core, new Blob([saved]));
          assert.deepEqual(sequence.editorKeys, [{ step: source.count - 1, joint, degrees: [0, 0, yaw] }]);
          assert.deepEqual(sequence.track.positions, source.track.positions);
          assert.deepEqual(sequence.before, source.before);
          await exit();
          await enter(saved, source, 1);
          await selectChest();
          assert.equal(await el('axis2').inputValue(), String(yaw));
          await checkExport(await download('export', '.glb'), source);
        }
        await exit();
      }
    }
    console.log(name + ' · stock and edited clips, with and without props passed');
  }
  assert.equal(downloads.length, 2, 'Unexpected download during clip hand-off');
  await click('undo');
  assert.ok(!(await el('acting').isChecked()), 'Clip history leaked into the walk');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
