import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core } from '../apps/studio/core.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion } from '../apps/studio/video-file.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const core = new Core(await readFile('build/studio.wasm'));
const sample = 90; // Midway through the right foot plant on this walk.

// Measure the saved whole body, independently of the overlay and the
// pelvis key. The unedited input to the gesture is available via Undo.
function checkWeight(label, before, after, sideways = false) {
  assert.deepEqual(after.times, before.times, label + ' changed the clock');
  assert.deepEqual(after.track.positions, before.track.positions, label + ' overwrote its input');
  assert.ok(after.editorKeys?.length, label + ' has no editable keys');
  core.load(before.take);
  const { rig, count } = before;
  const masses = core.mocapMasses();
  const stride = before.track.positions.length / count;
  const bank = (clip) =>
    clip.resolved?.positions ?? compileClipKeys(clip, clip.editorKeys ?? []).bake().track.positions;
  const original = bank(before);
  const edited = bank(after);
  const center = (positions, i) => massCenter({ rig, positions, stride, masses }, i);
  function displacement(i) {
    const a = center(original, i),
      b = center(edited, i);
    return sideways ? Math.hypot(b[0] - a[0], b[2] - a[2]) : a[1] - b[1];
  }
  const shift = displacement(sample);
  assert.ok(shift > 0.01, label + ' did not shift the centre of mass');
  if (sideways) assert.ok(Math.abs(center(edited, sample)[1] - center(original, sample)[1]) < 0.0005);
  for (const i of [sample - 2, sample + 2])
    assert.ok(displacement(i) > 0.4 * shift, label + ' made a single-frame spike');
  assert.ok(Math.abs(displacement(0)) < 0.0001, label + ' moved a distant sample');

  let contacts = 0;
  for (const [j, joint] of rig.joints.entries()) {
    if (!joint.foot) continue;
    for (let i = 0; i < count; i++) {
      // Test the foot pad and toe separately. A rolling toe can be in
      // the air while its pad is firmly planted, and vice versa.
      for (const site of [j, j + 1]) {
        const k = i * stride + site * 3;
        if (Math.abs(original[k + 1]) > 0.0001) continue;
        if (i === sample) contacts++;
        const slip = Math.hypot(
          edited[k] - original[k],
          edited[k + 1] - original[k + 1],
          edited[k + 2] - original[k + 2],
        );
        assert.ok(slip < 0.0005, label + ' moved ' + rig.joints[site].name + ' at ' + i + ' by ' + slip);
      }
    }
  }
  assert.ok(contacts, label + ' has no loaded foot at the edited sample');
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  downloadsPath: resolve('build/downloads'),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    offline: true,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    return readFile(await file.path());
  }
  const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;
  const save = async () => read(await download());
  async function seek(value) {
    await click('step');
    await el('frameValue').fill(String(value));
    await el('frameValue').press('Enter');
    await render();
  }
  async function showWeight(prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    for (const [name, on] of [
      ['paths', false],
      ['autoPose', false],
      ['weight', true],
    ]) {
      if ((await pressed(id(name))) !== on) await click(id(name));
      assert.equal(await pressed(id(name)), on);
    }
    await render();
    const layer = el(id('motionGuides'));
    assert.match(await layer.locator('.massPath .arcLine').getAttribute('d'), /^M.+L/);
    return layer;
  }
  async function grip(layer) {
    const circle = layer.locator('.massGrip');
    assert.equal(await circle.getAttribute('data-step'), String(sample));
    const box = await circle.boundingBox();
    assert.ok(box?.width && box.height, 'The mass grip is hidden');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function drag({ x, y }, surface = layer, dx = 0, dy = 16) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await render();
    const shown = await grip(surface);
    assert.ok(Math.hypot(shown.x - x - dx, shown.y - y - dy) < 1.5, 'The mass preview lost the pointer');
  }
  async function release(prefix) {
    await page.mouse.up();
    await el('clipExit').waitFor();
    await render();
    if (prefix) {
      const dialog = el(prefix === 'recording' ? 'recording' : 'stateGraph');
      assert.ok(await dialog.isHidden(), await el(prefix + 'Status').textContent());
    }
    assert.equal(await step(), sample);
    return save();
  }
  async function undo() {
    await click('undo');
    await render();
    assert.ok(await el('undo').isDisabled(), 'A gesture took more than one Undo');
    return download();
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  const layer = await showWeight();
  assert.ok(!(await el('view').getAttribute('data-selected')), 'The draft started with a selection');
  const draft = JSON.parse(await download());

  // Record a real screen point, then move the playhead away so the
  // same point tests the gold trail, well outside the current grip.
  await seek(sample);
  const point = await grip(layer);
  await page.mouse.click(point.x, point.y);
  await click('home');
  await render();
  await page.mouse.click(point.x, point.y);
  await render();
  assert.equal(await step(), sample, 'Clicking the gold path did not seek');
  assert.ok(await el('clipExit').isHidden(), 'A click converted the draft');
  assert.deepEqual(JSON.parse(await download()), draft);
  await click('home');
  await render();
  await drag(point);
  const fromDraft = await release();
  const buffer = await undo();
  const original = await read(buffer);
  checkWeight('Draft path', original, fromDraft);

  // Transfer load in the ground plane without asking the rig to crouch.
  await showWeight();
  await el('camera').selectOption('top');
  await render();
  await drag(await grip(layer), layer, 6, 6);
  checkWeight('Top view', original, await release(), true);
  assert.deepEqual(await read(await undo()), original);
  await el('camera').selectOption('side');

  // A grip gesture in Studio can be abandoned without leaving a key
  // or consuming history. Scroll during the next drag to widen it.
  await showWeight();
  await drag(await grip(layer));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await render();
  assert.deepEqual(await save(), original, 'Escape left a weight edit on the clip');
  assert.ok(await el('undo').isDisabled());
  const radius = el('pathFalloff');
  const prior = Number(await radius.inputValue());
  await drag(await grip(layer));
  const ruler = page.locator('#pathSpan path');
  const span = await ruler.getAttribute('d');
  assert.ok(span, 'Missing influence on the timeline');
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((n) => document.querySelector('#pathFalloff').valueAsNumber > n, prior);
  await render();
  assert.notEqual(await ruler.getAttribute('d'), span, 'Wheel did not resize the drag');
  const resized = await release();
  checkWeight('Studio grip', original, resized);
  const first = Math.min(...resized.editorKeys.filter((k) => k.joint === 0).map((k) => k.step));
  const width = resized.times[sample] - resized.times[first];
  assert.ok(Math.abs(width - Number(await radius.inputValue())) < 0.01, 'Saved keys ignored the wheel');
  assert.deepEqual(await read(await undo()), original);

  // The automatic pass can rebalance surrounding poses. It must keep
  // the exact mass placement shown at the edited sample during the drag.
  async function settled() {
    await page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
    await render();
    assert.ok(await pressed('autoPhysics'));
  }
  await click('autoPhysics');
  await settled();
  const solved = await save();
  await drag(await grip(layer));
  const previewGrip = await grip(layer);
  await page.mouse.up();
  await settled();
  const finalGrip = await grip(layer);
  assert.ok(
    Math.hypot(previewGrip.x - finalGrip.x, previewGrip.y - finalGrip.y) < 1,
    'Auto physics moved the mass grip on release',
  );
  const corrected = await save();
  assert.equal(corrected.resolved?.autoPhysics, true);
  checkWeight('Auto physics', solved, corrected);
  await click('undo');
  await settled();
  assert.deepEqual(await save(), solved);
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download()), draft, 'Editing the copy changed the draft');

  // In-place trials keep the selected sample aligned in world space.
  await el('travel').locator('..').click();
  await click('physicsTab');
  await page.locator('#trialStatus[data-state=ready]').waitFor();
  await click('home');
  await seek(sample);
  await showWeight();
  await drag(await grip(layer));
  const fromTrial = await release();
  checkWeight('Physics trial', await read(await undo()), fromTrial);
  await click('clipExit');
  await page.locator('#trialStatus[data-state=ready]').waitFor();

  // A draft's only pose key can be the exact sample being moved. Its
  // sampled copy must still save, reopen and undo without a phantom pin.
  await click('poseTab');
  await el('joint').selectOption({ label: 'Chest' });
  await seek(sample);
  await click('addKey');
  const keyed = JSON.parse(await download());
  assert.equal(keyed.keys.length, 1);
  await showWeight();
  await drag(await grip(layer));
  const fromKey = await release();
  checkWeight('Keyed draft', await read(await undo()), fromKey);
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download()), keyed);

  for (const prefix of ['recording', 'graph']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    if (prefix === 'recording') {
      await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
      await el('recordingEdit').waitFor();
    } else {
      // Exercise the graph handoff on a separate custom quadruped rig.
      await click('rig5');
      await click('createRig');
      await el('rigStart').selectOption('copy');
      await el('newRigName').fill('Mass test elephant');
      await click('buildRig');
      await click('finishRig');
      await click('home');
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill(String(sample));
    const preview = await showWeight(prefix);
    const circle = await grip(preview);
    await page.mouse.click(circle.x, circle.y);
    await render();
    assert.ok(await el('clipExit').isHidden(), prefix + ' transferred a click');
    await drag(circle, preview);
    assert.ok(await el('clipExit').isHidden(), prefix + ' closed during preview');
    const copy = await release(prefix);
    if (prefix === 'graph') assert.equal(copy.take.design?.name, 'Mass test elephant');
    checkWeight(prefix, await read(await undo()), copy);
    await click('clipExit');
  }
  assert.deepEqual(errors, []);
  console.log('Weight editing, planted feet, trail seek, wheel, Escape, Undo, trial and previews passed.');
} finally {
  await browser.close();
}
