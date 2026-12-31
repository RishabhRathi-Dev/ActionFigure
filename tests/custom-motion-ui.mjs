import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { chromium } from 'playwright';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, fresh } from '../apps/studio/core.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { videoMotion } from '../apps/studio/video-motion.js';

const core = new Core(await readFile('build/studio.wasm'));
const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;

// A non-static marker recording with planted feet, long enough that the
// editor displays a moving window of guide samples.

function recording(core) {
  const frames = Array.from({ length: 241 }, (_, i) => {
    const angle = 1.4 + 0.2 * Math.sin(i / 34);
    return {
      time: i / 60,
      pair: [
        { x: 230, y: 180 },
        { x: 230 + 80 * Math.cos(angle), y: 180 - 80 * Math.sin(angle) },
      ],
    };
  });
  return videoMotion(core, fresh(), frames, {
    mode: 'side',
    markerHeight: 360,
    aspect: 16 / 9,
    joint: 2,
    seconds: frames.at(-1).time,
    physics: true,
  });
}

function checkRest(sequence, seconds) {
  assert.equal(sequence.selfAnimated, true);
  assert.equal(sequence.count, seconds * 60 + 1);
  assert.equal(sequence.rig.duration, seconds);
  assert.equal(sequence.rig.travel, 0);
  assert.equal(sequence.editorKeys?.length ?? 0, 0);
  core.load(sequence.take);
  const neutral = core.stance();
  const row = Float32Array.from(neutral.joints.flatMap(({ p }) => p.toArray()));
  const positions = sequence.track.positions;
  for (let i = 0; i < sequence.count; i++) {
    assert.deepEqual(
      positions.subarray(i * row.length, (i + 1) * row.length),
      row,
      'A new motion must begin at rest throughout the timeline',
    );
  }
}

// Decode the downloaded GLB with a separate player. Every composed world
// transform, including the last sample, must match the reopened corrections.
async function checkPlayback(bytes, sequence) {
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
  assert.deepEqual(times, Float32Array.from(sequence.times));
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const evaluator = compileClipKeys(sequence, sequence.editorKeys);
  for (const [i, time] of times.entries()) {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    for (const { name, p } of evaluator.pose(i, true).joints) {
      const actual = nodes.get(name).getWorldPosition(new Vector3());
      assert.ok(actual.distanceTo(p) < 1e-5, 'GLB missed ' + name + ' at ' + i);
    }
  }
}

await mkdir('build/screens', { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  downloadsPath: resolve('build/downloads'),
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-gpu-compositing',
    '--num-raster-threads=1',
  ],
});
try {
  const page = await browser.newPage({
    acceptDownloads: true,
    offline: true,
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const played = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const guide = (name) => page.locator('#motionGuides .' + name);
  const path = (name) => guide(name).first().getAttribute('d');
  async function visible(...names) {
    await render();
    for (const name of names) {
      const d = await path(name);
      assert.ok(d?.startsWith('M') && !/NaN|Infinity/.test(d), 'Missing or invalid ' + name);
    }
  }
  async function toggle(id, on) {
    assert.ok(await el(id).isVisible(), id);
    if ((await el(id).getAttribute('aria-pressed')) !== String(on)) await click(id);
    assert.equal(await el(id).getAttribute('aria-pressed'), String(on));
  }
  async function download(id, suffix) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    assert.ok(file.suggestedFilename().endsWith(suffix));
    return readFile(await file.path());
  }
  const save = () => download('save', '.afvideo');
  async function preview(buffer, step) {
    await el('file').setInputFiles({ name: 'Pose.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
    await el('recordingScrub').fill(String(step));
    assert.equal(await el('recordingPlay').textContent(), 'Play');
  }
  async function open(buffer, step) {
    await preview(buffer, step);
    assert.ok(await el('recordingDataPanel').isHidden());
    await click('recordingDataTab');
    assert.ok(await el('recordingMassHeight').isVisible());
    await click('recordingDataTab');
    await click('recordingEdit');
    await el('clipExit').waitFor();
    assert.equal(await played(), step);
  }
  // A drag on a paused preview should transfer the original motion and
  // one undoable gesture into the editor without baking the correction in.
  async function previewDrag(buffer, source) {
    const step = Math.floor(source.count / 2);
    const hand = source.rig.joints.findIndex((j) => j.name === 'Right hand');
    await preview(buffer, step);
    await toggle('recordingAutoPose', true);
    await toggle('recordingWeight', true);
    await render();
    const ring = page.locator('#recordingMotionGuides .autoHandle[data-joint="' + hand + '"]');
    const box = await ring.boundingBox();
    assert.ok(box, 'Missing hand controller on the paused recording');
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 21, y - 23, { steps: 4 });
    await render();
    assert.ok(await el('recording').isVisible(), 'Preview closed before the pointer was released');
    for (const name of ['weightShift', 'weightSupport']) {
      const d = await page.locator('#recordingMotionGuides .' + name).getAttribute('d');
      assert.ok(d?.startsWith('M') && !/NaN|Infinity/.test(d), 'Preview lost ' + name);
    }
    await page.screenshot({ path: 'build/screens/custom-motion-preview.png' });
    await page.mouse.up();
    await el('recording').waitFor({ state: 'hidden' });
    await el('clipExit').waitFor();
    assert.equal(await played(), step);
    const edited = await read(await save());
    assert.deepEqual(edited.track.positions, source.track.positions);
    assert.ok(edited.editorKeys.some((key) => key.step === step && key.joint === 0 && key.offset));
    const initial = compileClipKeys(source, []).pose(step);
    const reached = compileClipKeys(edited, edited.editorKeys).pose(step, true);
    assert.ok(reached.joints[hand].p.distanceTo(initial.joints[hand].p) > 0.03);
    await click('undo');
    assert.ok(await el('undo').isDisabled());
    const restored = await read(await save());
    assert.equal(restored.editorKeys?.length ?? 0, 0);
    assert.deepEqual(restored.track.positions, source.track.positions);
    await click('clipExit');
    assert.equal(await played(), 1);
  }
  async function drag(id, dx, dy, capture) {
    const ring = guide('autoHandle[data-joint="' + id + '"]');
    await render();
    const before = await ring.boundingBox();
    assert.ok(before, 'Missing controller ' + id);
    const x = before.x + before.width / 2,
      y = before.y + before.height / 2;
    const weight = await path('weightCentre');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await visible('weightShift', 'weightSupport', 'weightCentre');
    assert.notEqual(await path('weightCentre'), weight, 'Frozen centre of mass');
    if (capture) await page.screenshot({ path: 'build/screens/custom-motion-' + capture + '.png' });
    await page.mouse.up();
    await render();
    assert.equal(await path('weightShift'), '');
    assert.equal(Number(await el('joint').inputValue()), id);
    const after = await ring.boundingBox();
    assert.ok(
      Math.hypot(after.x - before.x - dx, after.y - before.y - dy) < Math.hypot(dx, dy) / 2,
      'Missed controller ' + id,
    );
    await click('undo');
    await render();
    const restored = await ring.boundingBox();
    assert.ok(Math.hypot(restored.x - before.x, restored.y - before.y) < 1, 'Incomplete gesture undo');
    await click('redo');
    await render();
    const redone = await ring.boundingBox();
    assert.ok(Math.hypot(redone.x - after.x, redone.y - after.y) < 1, 'Incomplete gesture redo');
  }

  async function exercise(label, source, handName, padName, draftStep) {
    const step = Math.floor(source.count / 2);
    assert.equal(await played(), step);
    assert.equal(Number(await el('scrub').getAttribute('aria-valuemax')), source.count - 1);
    await el('camera').selectOption('orbit');
    await toggle('autoPose', true);
    await toggle('weight', false);
    await toggle('paths', false);
    assert.equal(await guide('arcLine').count(), 0);
    await toggle('paths', true);
    await visible('arcLine');
    await toggle('onions', true);
    await toggle('weight', true);
    await visible('previousPose', 'nextPose', 'weightCentre', 'weightSupport');

    const joint = (name) => source.rig.joints.findIndex((j) => j.name === name);
    const hand = joint(handName),
      pad = joint(padName),
      support = joint('Left foot');
    const start = compileClipKeys(source, []).pose(step);
    await drag(hand, 24, -22);
    const reached = await read(await save());
    const handPose = compileClipKeys(reached, reached.editorKeys).pose(step, true);
    assert.ok(handPose.joints[hand].p.distanceTo(start.joints[hand].p) > 0.035, 'Hand did not move');
    for (const i of [pad, support]) assert.ok(handPose.joints[i].p.distanceTo(start.joints[i].p) < 1e-5);
    await drag(pad, 5, -21, label);
    const saved = await save();
    const edited = await read(saved);
    assert.deepEqual(edited.track.positions, source.track.positions, 'Original motion overwritten');
    assert.deepEqual(edited.before, source.before);
    assert.deepEqual(edited.take, source.take);
    assert.equal(!!edited.selfAnimated, !!source.selfAnimated);
    for (const i of [0, pad])
      assert.ok(edited.editorKeys.some((k) => k.step === step && k.joint === i && k.offset?.some(Math.abs)));
    const pose = compileClipKeys(edited, edited.editorKeys).pose(step, true);
    assert.ok(pose.joints[pad].p.y - start.joints[pad].p.y > 0.03, 'Foot did not lift');
    assert.ok(pose.joints[support].p.distanceTo(start.joints[support].p) < 1e-5, 'Support slipped');
    assert.ok(pose.joints[0].p.distanceTo(start.joints[0].p) > 0.01, 'No body translation');
    assert.ok(await el('placement').isVisible());
    await el('posePad').press('ArrowDown');
    assert.equal(await played(), step);
    const adjusted = await read(await save());
    const after = compileClipKeys(adjusted, adjusted.editorKeys).pose(step, true);
    assert.ok(Math.abs(after.joints[pad].p.z - pose.joints[pad].p.z - 0.01) < 1e-5);
    assert.ok(after.joints[support].p.distanceTo(pose.joints[support].p) < 1e-5);
    await click('undo');
    assert.deepEqual((await read(await save())).editorKeys, edited.editorKeys);
    // The inspector should report this clip and this exact pose, even when
    // the parked draft has a different rig, duration and number of keys.
    const masses = core.mocapMasses();
    const height =
      pose.joints.reduce((sum, { p }, i) => sum + p.y * masses[i], 0) / masses.reduce((a, b) => a + b);
    assert.ok(await el('dataPanel').isHidden());
    await click('dataTab');
    for (const id of ['duration', 'distance', 'massHeight', 'keyCount'])
      assert.ok(await el(id).isVisible(), id);
    assert.equal(parseFloat(await el('duration').textContent()), source.rig.duration);
    assert.equal(Number(await el('keyCount').textContent()), edited.editorKeys.length);
    assert.ok(Math.abs(parseFloat(await el('massHeight').textContent()) - height) < 0.00051);
    await click('dataTab');
    const glb = await download('export', '.glb');
    await checkPlayback(glb, edited);
    const controls = await guide('autoHandle').count();
    for (const tab of ['motionTab', 'muscleTab', 'physicsTab', 'poseTab']) {
      await click(tab);
      await render();
      assert.equal(await guide('autoHandle').count(), controls);
      assert.ok(await el('autoPose').isVisible());
      assert.equal(await played(), step);
      if (tab === 'motionTab') {
        const d = await el('clipChangeCurve').getAttribute('d');
        assert.ok(d?.startsWith('M') && !/NaN|Infinity/.test(d));
        await el('clipChangeSeek').fill(String(step - 1));
        assert.equal(await played(), step - 1);
        await el('clipChangeSeek').fill(String(step));
      }
      if (tab === 'physicsTab' && label === 'human') {
        await click('clipCorrect');
        await el('clipSlip').waitFor();
        assert.ok(await el('clipReport').isHidden());
        await page.screenshot({ path: 'build/screens/custom-motion-physics.png' });
        await click('dataTab');
        assert.ok(await el('clipReport').isVisible());
        assert.match(await el('clipReport').textContent(), /contact slip/i);
        await click('dataTab');
        await click('undo');
        assert.ok(await el('clipSlip').isHidden());
      }
    }
    assert.ok(await el('placement').isVisible());
    await click('clipExit');
    assert.equal(await played(), draftStep, 'Draft playhead changed');
    await open(saved, step);
    assert.ok((await download('export', '.glb')).equals(glb), 'Reopened clip exported different movement');
    await click('clipExit');
    assert.equal(await played(), draftStep);
    console.log(label + ' passed with ' + source.count + ' samples');
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await el('rig5').waitFor({ timeout: 30000 });
  await el('motionDuration').selectOption('2');
  for (const custom of [false, true]) {
    if (custom) {
      await click('createRig');
      await el('rigStart').selectOption('copy');
      await el('newRigName').fill('Studio puppet');
      await click('buildRig');
      for (const [old, name] of [
        ['Right hand', 'Glove'],
        ['Right foot', 'Sole'],
      ]) {
        await el('boneList').getByRole('button', { name: old, exact: true }).click();
        await el('boneName').fill(name);
        await el('boneName').press('Tab');
      }
      await click('finishRig');
      await el('motionDuration').selectOption('4');
    }
    await click('home');
    await click('next');
    await click('newMotion');
    await el('clipExit').waitFor();
    assert.equal(await played(), 0);
    const blank = await save();
    const source = await read(blank);
    checkRest(source, custom ? 4 : 2);
    if (custom) assert.equal(source.take.design.name, 'Studio puppet');
    await el('scrub').click();
    await exercise(
      custom ? 'puppet' : 'human',
      source,
      custom ? 'Glove' : 'Right hand',
      custom ? 'Sole' : 'Right foot',
      1,
    );
    if (!custom) await previewDrag(blank, source);
  }

  // Use the preview hand-off on a different rig from the parked draft.
  const source = recording(core);
  const bytes = Buffer.from(await saveVideoMotion(source, 'Marker').arrayBuffer());
  await open(bytes, Math.floor(source.count / 2));
  await exercise('recording', source, 'Right hand', 'Right foot', 1);
  assert.equal(await el('myRig').locator('option:checked').textContent(), 'Studio puppet');

  // New motion sits below the fold on phones. Entering it should bring the
  // figure back into view before the first gesture, without manual scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  await click('newMotion');
  await el('clipExit').waitFor();
  await render();
  const view = await el('view').boundingBox();
  assert.ok(view.y >= 0 && view.y + view.height <= 844, 'New motion opened offscreen');
  await el('scrub').click();
  const hand = (await el('joint').locator('option').allTextContents()).indexOf('Glove');
  await drag(hand, 12, -13, 'mobile');
  await click('undo');
  await click('clipExit');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
