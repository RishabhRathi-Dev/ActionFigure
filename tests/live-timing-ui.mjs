import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core } from '../apps/studio/core.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
const start = 90;
const target = 100;

// Recompute without the saved solve. A plausible-looking clock paired with
// a stale correction from a previous drag is still a broken save.
function checkSolve(before, after, to = target) {
  const { resolved, editorKeys = [], ...source } = after;
  assert.equal(resolved?.autoPhysics, true);
  assert.deepEqual(source.track.positions, before.track.positions, 'Overwrote the authored poses');
  assert.deepEqual(editorKeys, before.editorKeys ?? []);
  assert.deepEqual(source.poseTimes, before.times);
  assert.equal(source.times[0], 0);
  assert.equal(source.times.at(-1), before.times.at(-1));
  assert.ok(Math.abs(source.times[to] - before.times[start]) < 0.002, 'Wrong gesture committed');
  const { positions, ...settings } = resolved;
  const expected = solveEditedClip(core, { source, keys: editorKeys, settings });
  assert.deepEqual(positions, expected.positions, 'Saved physics differs from a fresh solve');
  const stride = positions.length / source.count;
  assert.ok(
    Math.abs(positions[to * stride] - before.resolved.positions[to * stride]) > 0.002,
    'Retiming did not transfer weight',
  );
  let contacts = 0;
  for (const [j, joint] of source.rig.joints.entries()) {
    if (!joint.foot) continue;
    for (let i = 0; i < source.count; i++) {
      const k = i * stride + 3 * j;
      const raw = source.track.positions;
      if (raw[k + 1] >= 0.0001) continue;
      contacts++;
      const slip = Math.hypot(
        positions[k] - raw[k],
        positions[k + 1] - raw[k + 1],
        positions[k + 2] - raw[k + 2],
      );
      assert.ok(slip < 0.0001, joint.name + ' slipped at sample ' + i);
    }
  }
  assert.ok(contacts > 0, 'No planted samples were checked');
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
  const idle = async () => {
    await el('clipExit').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
    assert.ok(await pressed('autoPhysics'), await el('clipStatus').textContent());
    await render();
  };
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    return readFile(await file.path());
  }
  const read = async (buffer) => (await openVideoMotion(core, new Blob([buffer]))).sequence;
  const save = async () => read(await download());
  async function centre(node) {
    const b = await node.boundingBox();
    assert.ok(b?.width && b.height, 'Missing ' + node);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  const move = ({ x, y }) => page.mouse.move(x, y);
  async function grab(layer) {
    await render();
    const marker = (i) =>
      centre(layer.locator('.pathHandle[data-joint="' + hand + '"][data-step="' + i + '"]'));
    const from = await marker(start);
    const earlier = await marker(target);
    const later = await marker(80);
    await move(from);
    await page.mouse.down();
    return { earlier, later };
  }
  async function live(layer) {
    await layer.locator('css=:scope[data-timing-physics="live"] .timingPhysics').waitFor();
    await render();
    assert.match(await layer.locator('.timingPhysics').textContent(), /live physics/i);
    assert.ok(await layer.locator('.spacingDots').getAttribute('d'));
  }
  async function release(layer) {
    await page.mouse.up();
    await idle();
    assert.equal(await layer.getAttribute('data-timing-physics'), null);
    return save();
  }
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  await click('poseTab');
  await el('joint').selectOption({ label: 'Right hand' });
  await click('autoPhysics');
  await idle();
  const buffer = await download();
  const original = await read(buffer);
  const hand = original.rig.joints.findIndex((j) => j.name === 'Right hand');
  const guides = el('motionGuides');
  const pelvis = () => centre(guides.locator('.autoHandle[data-joint="0"]'));
  await click('motionTab');
  await el('clipChangeSeek').fill(String(target));
  await click('poseTab');
  await el('joint').selectOption(String(hand));
  if (!(await pressed('weight'))) await click('weight');
  await click('timePaths');
  await render();
  assert.equal(await step(), target);
  const prior = await pelvis();
  const priorSpeed = await el('massSpeed').textContent();

  // Compare the same sample on both clocks. A plain seek would move
  // the character along the path without changing this projected pose.
  await click('home');
  const drag = await grab(guides);
  await move(drag.earlier);
  await live(guides);
  assert.equal(await step(), target);
  const shift = prior.x - (await pelvis()).x;
  assert.ok(shift > 2 && shift < 20, 'Unexpected live pelvis shift of ' + shift + ' px');
  assert.notEqual(await el('massSpeed').textContent(), priorSpeed);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await guides.getAttribute('data-timing-physics'), null);
  assert.deepEqual(await save(), original, 'Cancelling kept preview poses or timing');

  // Reverse a solved gesture, then resize while the pointer stays down.
  // Only the final range and direction may make it into the saved clip.
  const rapid = await grab(guides);
  await move(rapid.later);
  await live(guides);
  assert.equal(await step(), 80);
  await move(rapid.earlier);
  await move(rapid.later);
  await move(rapid.earlier);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => document.querySelector('#pathFalloff').valueAsNumber > 0.32);
  await live(guides);
  assert.equal(await step(), target);
  const preview = await pelvis();
  const speed = await el('massSpeed').textContent();
  const timed = await release(guides);
  checkSolve(original, timed);
  assert.ok(timed.times[52] < original.times[52], 'The widened range was lost');
  assert.deepEqual(await pelvis(), preview, 'Pose popped on release');
  assert.equal(await el('massSpeed').textContent(), speed, 'Speed changed on release');
  await click('undo');
  await idle();
  assert.deepEqual(await save(), original, 'One Undo must restore clock and physics together');
  await click('redo');
  await idle();
  assert.deepEqual(await save(), timed);
  await click('undo');
  await idle();

  // Release the reverse gesture immediately, without waiting for a preview.
  const fast = await grab(guides);
  await move(fast.later);
  checkSolve(original, await release(guides), 80);
  await click('undo');
  await idle();
  assert.deepEqual(await save(), original);
  await click('clipExit');

  // The preview windows also need a live solve, followed by one
  // undoable transfer into Studio when the pointer is released.
  for (const prefix of ['recording', 'graph']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    if (prefix === 'recording') {
      await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
      await el('recordingEdit').waitFor();
    } else {
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
      await click('graphPreview');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill('25');
    await render();
    assert.ok(await pressed(prefix + 'AutoPhysics'));
    const layer = el(prefix + 'MotionGuides');
    const ring = await centre(layer.locator('.autoHandle[data-joint="' + hand + '"]'));
    await page.mouse.click(ring.x, ring.y);
    await render();
    await click(prefix + 'TimePaths');
    const grabPreview = await grab(layer);
    await move(grabPreview.earlier);
    await live(layer);
    assert.ok(await el('clipExit').isHidden());
    const copy = await release(layer);
    await click('undo');
    await idle();
    checkSolve(await save(), copy);
    assert.ok(await el('undo').isDisabled());
    await click('clipExit');
  }
  assert.deepEqual(errors, []);
  console.log('Live timing physics, rapid drag and resize, Escape, Undo and both preview windows passed.');
} finally {
  await browser.close();
}
