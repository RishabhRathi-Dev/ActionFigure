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

// Capture with uneven frame timing, a user edit and 3 mm of planted foot drift.
// Both feet remain grounded, so their entire path length measures sliding.
function recording(core) {
  const frames = Array.from({ length: 121 }, (_, i) => {
    const angle = 1.4 + 0.2 * Math.sin(i / 34);
    return {
      time: i / 60,
      pair: [
        { x: 230, y: 180 },
        { x: 230 + 80 * Math.cos(angle), y: 180 - 80 * Math.sin(angle) },
      ],
    };
  });
  const source = videoMotion(core, fresh(), frames, {
    mode: 'side',
    markerHeight: 360,
    aspect: 16 / 9,
    joint: 2,
    seconds: frames.at(-1).time,
    physics: true,
  });

  source.variableTime = true;
  source.editorKeys = [{ joint: 2, step: 53, degrees: [0, 4, 0] }];
  const { positions } = source.track;
  const stride = positions.length / source.count;
  for (let i = 0; i < source.count; i++) {
    if (i % 2) source.times[i] += 0.00021;
    const drift = 0.003 * Math.sin((16 * Math.PI * i) / (source.count - 1));
    for (let j = 0; j < stride; j += 3) positions[stride * i + j] += drift;
  }
  return source;
}

function footPath(sequence, bank) {
  const stride = bank.length / sequence.count;
  let distance = 0;
  for (const [j, joint] of sequence.rig.joints.entries()) {
    if (!joint.foot) continue;
    for (let i = 1; i < sequence.count; i++) {
      const k = i * stride + 3 * j;
      assert.ok(Math.abs(bank[k + 1]) < 0.001, 'Lost ground contact');
      distance += Math.hypot(bank[k] - bank[k - stride], bank[k + 2] - bank[k - stride + 2]);
    }
  }
  return distance;
}

function sameSource(actual, source) {
  for (const field of ['times', 'editorKeys', 'pinSteps', 'before', 'loop', 'selfAnimated'])
    assert.deepEqual(actual[field], source[field], 'Changed ' + field);
  assert.deepEqual(actual.track.positions, source.track.positions, 'Overwrote input poses');
}

// Use the original keyed poses for the comparison, not the worker result.
function inspect(sequence, label) {
  assert.equal(sequence.resolved?.autoPhysics, true, label + ' missing Auto physics');
  const {
    count,
    editorKeys = [],
    pinSteps = [],
    resolved: { positions },
  } = sequence;
  const before = compileClipKeys(sequence, editorKeys).bake().track.positions;
  const stride = before.length / count;
  const pins = new Set([0, count - 1, ...editorKeys.map((k) => k.step), ...pinSteps]);
  let peak = 0,
    step = 0,
    rootShift = 0;
  for (let i = 0; i < count; i++) {
    const k = i * stride;
    if (pins.has(i))
      assert.deepEqual(
        positions.subarray(k, k + stride),
        before.subarray(k, k + stride),
        'Changed protected pose ' + i,
      );
    for (let j = k; j < k + stride; j += 3) {
      const d = Math.hypot(
        positions[j] - before[j],
        positions[j + 1] - before[j + 1],
        positions[j + 2] - before[j + 2],
      );
      if (j === k) rootShift = Math.max(rootShift, d);
      if (label === 'walk' && sequence.rig.joints[(j - k) / 3]?.foot && before[j + 1] < 0.0001)
        assert.ok(d < 0.0001, 'Weight transfer moved a planted foot at sample ' + i);
      if (d > peak) {
        peak = d;
        step = i;
      }
    }
  }
  console.log(
    label,
    count + ' samples, ' + pins.size + ' protected, ' + (peak * 1000).toFixed(2) + ' mm peak change',
  );
  if (label === 'walk') assert.ok(rootShift > 0.001, 'Body weight did not shift over the walk');
  if (label === 'recording') {
    const a = footPath(sequence, before);
    const b = footPath(sequence, positions);
    console.log('Planted foot travel', a, 'to', b, 'm');
    assert.ok(a > 0.1 && b < a * 0.8, 'Foot slide did not improve');
  }
  if (label === 'puppet') {
    // At a passing key the chest should turn through the pose. Measure the
    // neck vector relative to the chest to exclude pelvis translation.
    const offset = (name) => 3 * sequence.rig.joints.findIndex((j) => j.name === name);
    const neck = offset('Neck'),
      chest = offset('Chest');
    const turn = (bank, i) =>
      new Vector3().fromArray(bank, i * stride + neck).sub(new Vector3().fromArray(bank, i * stride + chest));
    const motion = (bank) => turn(bank, 41).distanceTo(turn(bank, 43));
    assert.ok(motion(positions) > 2 * motion(before), 'Passing key still eases to a stop');
  }
  return step;
}

// Decode the downloaded GLB independently. Compare every world joint to the
// saved output bank at the original sample times, including both endpoints.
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
  const positions =
    sequence.resolved?.positions ??
    compileClipKeys(sequence, sequence.editorKeys ?? []).bake().track.positions;
  const stride = positions.length / sequence.count;
  const expected = new Vector3(),
    actual = new Vector3();
  for (const [i, time] of times.entries()) {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    for (const [j, { name }] of sequence.rig.joints.entries()) {
      nodes.get(name).getWorldPosition(actual);
      expected.fromArray(positions, i * stride + j * 3);
      assert.ok(actual.distanceTo(expected) < 1e-5, 'Export missed ' + name + ' at ' + i);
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
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const cursor = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const snap = async (label) => {
    // On phones the save notification covers the body and both feet.
    if (page.viewportSize().width < 900) await el('notice').waitFor({ state: 'hidden' });
    await render();
    await page.screenshot({ path: 'build/screens/auto-physics-' + label + '.png' });
  };
  async function toolbar(id) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await render();
    const covered = await el(id)
      .locator('button')
      .evaluateAll((buttons) =>
        buttons
          .filter((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          })
          .map((b) => b.id),
      );
    assert.deepEqual(covered, [], 'Viewport controls covered or clipped');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const ready = () => page.locator('#trialStatus[data-state=ready]').waitFor();
  async function download(id, suffix) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    assert.ok(file.suggestedFilename().endsWith(suffix));
    return readFile(await file.path());
  }
  const save = () => download('save', '.afvideo');
  const draft = async () => JSON.parse(await download('save', '.af.json'));
  const glb = () => download('export', '.glb');
  async function idle(active) {
    await el('clipExit').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
    assert.equal(await pressed('autoPhysics'), active, await el('clipStatus').textContent());
    assert.equal(await el('export').isEnabled(), true);
  }
  async function seek(step) {
    await click('motionTab');
    await el('clipChangeSeek').fill(String(step));
    assert.equal(await cursor(), step);
  }
  async function preview(buffer, step) {
    await el('file').setInputFiles({ name: 'Motion.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
    await el('recordingScrub').fill(String(step));
    assert.equal(await el('recordingPlay').textContent(), 'Play');
  }
  async function apply(label, step, source) {
    const button = label === 'recording' ? 'recordingAutoPhysics' : 'autoPhysics';
    assert.equal(await pressed(button), false);
    await click(button);
    await idle(true);
    assert.equal(await cursor(), step, 'Lost playhead on entry');
    const bytes = await save();
    const solved = await read(bytes);
    if (source) sameSource(solved, source);
    const peak = inspect(solved, label);
    // The overlay should show authored keys without the correction even
    // when the original recording also has a separate tracking pass.
    await seek(peak);
    await click('clipEditedRow');
    assert.equal(await el('clipEdited').isChecked(), true);
    await page.waitForFunction(() => !document.querySelector('#ghost').hasAttribute('hidden'));
    await click('weight');
    await page.waitForFunction(() =>
      document.querySelector('#motionGuides .weightBefore')?.getAttribute('d')?.includes('L'),
    );
    await toolbar('motionTools');
    await snap(label);
    await click('weight');
    await click('clipEditedRow');
    const exported = await glb();
    await checkPlayback(exported, solved);
    await click('undo');
    await idle(false);
    const original = await read(await save());
    assert.equal(original.resolved, undefined, 'Undo retained the physics result');
    sameSource(original, solved);
    await click('redo');
    await idle(true);
    const redone = await read(await save());
    sameSource(redone, solved);
    assert.deepEqual(redone.resolved, solved.resolved, 'Redo changed the physics result');
    await click('clipExit');
    return { solved, bytes, exported };
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await el('rig5').waitFor();
  await click('poseTab');
  await el('joint').selectOption({ label: 'Chest' });
  await click('home');
  await el('axis1').fill('-3');
  await el('scrub').click();
  await el('axis1').fill('17');
  await click('reviewTab');
  await el('lockStart').fill('46');
  await el('lockEnd').fill('48');
  await click('protectRange');
  await click('closeReview');
  const walk = await draft();
  const { solved: copy } = await apply('walk', 60);
  assert.equal(copy.loop, true);
  assert.equal(copy.editorKeys?.length ?? 0, 0);
  for (const step of [46, 47, 48, 60])
    assert.ok(copy.pinSteps?.includes(step), 'Omitted protected sample ' + step);
  core.load(walk);
  const row = copy.track.positions.length / copy.count;
  for (const [j, { p }] of core.sample(0.5).joints.entries()) {
    const actual = new Vector3().fromArray(copy.track.positions, 60 * row + j * 3);
    assert.ok(actual.distanceTo(p) < 1e-5, 'Copy shifted the selected pose');
  }
  assert.equal(await cursor(), 60);
  assert.deepEqual(await draft(), walk, 'Auto physics modified the source draft');

  await click('reviewTab');
  await click('unlock');
  await click('closeReview');
  await click('reset');
  await click('physicsTab');
  await ready();
  await click('trialJump');
  await ready();
  await el('flightSteps').getByRole('button', { name: 'Apex' }).click();
  const apex = await cursor();
  const status = await el('trialStatus').textContent();
  const { solved: jump } = await apply('jump', apex);
  assert.equal(jump.loop, false);
  await ready();
  assert.equal(await cursor(), apex);
  assert.equal(await el('trialStatus').textContent(), status);
  await click('motionTab');

  // Self-authored movement on a renamed rig, including three consecutive
  // turns and an actual Auto pose drag which also keys the pelvis.
  await click('createRig');
  await el('rigStart').selectOption('copy');
  await el('newRigName').fill('Studio puppet');
  await click('buildRig');
  await el('boneList').getByRole('button', { name: 'Right hand', exact: true }).click();
  await el('boneName').fill('Glove');
  await el('boneName').press('Tab');
  await click('finishRig');
  await el('motionDuration').selectOption('2');
  await click('newMotion');
  await el('clipExit').waitFor();
  for (const [step, angle] of [
    [18, -14],
    [42, 3],
    [66, 20],
  ]) {
    await seek(step);
    await click('poseTab');
    await el('joint').selectOption({ label: 'Chest' });
    await el('axis1').fill(String(angle));
  }
  await seek(90);
  if (!(await pressed('autoPose'))) await click('autoPose');
  await render();
  const box = await page.locator('#motionGuides .autoHandle[data-joint="20"]').boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 26, y - 25, { steps: 4 });
  await page.mouse.up();
  const keyed = await read(await save());
  assert.equal(keyed.selfAnimated, true);
  assert.equal(keyed.rig.joints[20].name, 'Glove');
  assert.ok(keyed.editorKeys.some((k) => k.step === 90 && k.joint === 0 && k.offset?.some(Math.abs)));
  const puppet = await apply('puppet', 90, keyed);
  await preview(puppet.bytes, 37);
  assert.ok(await pressed('recordingAutoPhysics'));
  await click('recordingEdit');
  await idle(true);
  assert.equal(await cursor(), 37);
  assert.ok((await glb()).equals(puppet.exported), 'Reopening changed exported animation');
  await click('clipExit');

  // Start the pass from recording playback on a narrow display, with
  // the custom rig still parked in the background.
  await page.setViewportSize({ width: 390, height: 844 });
  const markers = Buffer.from(await saveVideoMotion(recording(core), 'Markers').arrayBuffer());
  await preview(markers, 37);
  await toolbar('recordingMotionTools');
  await snap('preview');
  const recordingResult = await apply('recording', 37, await read(markers));
  await preview(recordingResult.bytes, 53);
  assert.ok(await pressed('recordingAutoPhysics'));
  await click('recordingEdit');
  await idle(true);
  assert.equal(await cursor(), 53);
  await toolbar('motionTools');
  await click('autoPhysics');
  await idle(false);

  // Dispatch both clicks in one browser task so even fast workers cannot
  // finish first. A cancelled solve must never reach either download.
  const pending = await page.evaluate(() => {
    document.querySelector('#autoPhysics').click();
    const blocked =
      document.querySelector('#clipActions').getAttribute('aria-busy') === 'true' &&
      document.querySelector('#save').disabled &&
      document.querySelector('#export').disabled;
    document.querySelector('#undo').click();
    return blocked;
  });
  assert.ok(pending, 'Allowed a stale export while calculating');
  await idle(false);
  const cancelled = await read(await save());
  assert.equal(cancelled.resolved, undefined);
  sameSource(cancelled, recordingResult.solved);
  await checkPlayback(await glb(), cancelled);
  await click('undo');
  await idle(true);
  assert.deepEqual((await read(await save())).resolved, recordingResult.solved.resolved);

  await page.setViewportSize({ width: 844, height: 390 });
  await toolbar('motionTools');
  await snap('landscape');
  await page.setViewportSize({ width: 740, height: 360 });
  await toolbar('motionTools');
  await click('clipExit');
  assert.deepEqual(errors, []);
  console.log('Auto physics passed on walk, jump, custom keys and recorded motion.');
} finally {
  await browser.close();
}
