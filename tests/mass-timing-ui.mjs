import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core } from '../apps/studio/core.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
const start = 80;
const target = 90;

function checkTiming(before, after, live) {
  const { resolved, editorKeys = [], ...source } = after;
  const { times, count, track, rig } = source;
  assert.deepEqual(track.positions, before.track.positions, 'Timing changed an authored pose');
  assert.deepEqual(editorKeys, before.editorKeys ?? [], 'Sliding the weight path wrote position keys');
  assert.deepEqual(source.poseTimes, before.times);
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), before.times.at(-1));
  assert.equal(times[10], before.times[10]);
  assert.ok(times.every((t, i) => !i || t > times[i - 1]));
  assert.ok(Math.abs(times[target] - before.times[start]) < 0.002, 'Wrong arrival time');
  if (!live) {
    assert.equal(resolved, undefined, 'The clock enabled Auto physics');
    return;
  }

  // Recompute the edited trajectory from the unmodified samples. The
  // preview must never leave an older physics result on the new clock.
  assert.ok(resolved?.autoPhysics);
  const { positions, ...settings } = resolved;
  core.load(source.take);
  const expected = solveEditedClip(core, { source, keys: editorKeys, settings });
  assert.deepEqual(positions, expected.positions, 'Saved the wrong physics result');
  const stride = positions.length / count;
  const masses = core.mocapMasses();
  const centerX = (positions) => massCenter({ rig, masses, stride, positions }, target)[0];
  assert.ok(centerX(before.resolved.positions) - centerX(positions) > 0.005, 'No mass transfer');
  let contacts = 0;
  for (const [j, joint] of rig.joints.entries()) {
    if (!joint.foot) continue;
    for (let i = 0; i < count; i++) {
      const k = i * stride + j * 3;
      if (Math.abs(track.positions[k + 1]) > 0.0001) continue;
      if (i === target) contacts++;
      const slip = Math.hypot(
        positions[k] - track.positions[k],
        positions[k + 1] - track.positions[k + 1],
        positions[k + 2] - track.positions[k + 2],
      );
      assert.ok(slip < 0.0005, joint.name + ' slipped at sample ' + i);
    }
  }
  assert.ok(contacts, 'The edited sample has no support foot');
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
    hasTouch: true,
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
  const selected = () => el('view').getAttribute('data-selected');
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    return readFile(await file.path());
  }
  const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;
  const save = async () => read(await download());
  async function idle() {
    await el('clipExit').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
    await render();
  }
  async function weightOnly(prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    for (const [name, on] of [
      ['autoPose', false],
      ['paths', false],
      ['weight', true],
      ['timePaths', true],
    ]) {
      if ((await pressed(id(name))) !== on) await click(id(name));
      assert.equal(await pressed(id(name)), on);
    }
    await render();
    assert.ok(await el(id('pathFalloff')).isVisible());
    assert.ok(!(await pressed(id('paths'))), 'Using the clock re-enabled bone trails');
    return el(id('motionGuides'));
  }
  async function point(layer, i) {
    // Use the rendered vertex even where the compact graph omits the
    // corresponding handle for space.
    return layer.locator('.massPath .arcLine').evaluate((path, index) => {
      const row = path.getAttribute('d').match(/[ML][^ML]+/g)[index];
      const [x, y] = row.slice(1).split(',').map(Number);
      const screen = new DOMPoint(x, y).matrixTransform(path.getScreenCTM());
      return { x: screen.x, y: screen.y };
    }, i);
  }
  async function slide(layer, live = false) {
    await render();
    const a = await point(layer, start);
    const b = await point(layer, target);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 7, 'Trail is too short to slide');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    if (live) await layer.locator('css=:scope[data-timing-physics="live"] .timingPhysics').waitFor();
    await render();
    assert.match(await layer.locator('.pathFrame').textContent(), /earlier/);
    assert.match(await layer.locator('.spacingDots').getAttribute('d'), /M.*M/);
    if (!live) assert.equal(await layer.getAttribute('data-timing-physics'), null);
  }
  async function release(layer) {
    await page.mouse.up();
    await idle();
    assert.equal(await step(), target);
    assert.equal(await layer.getAttribute('data-timing-physics'), null);
    assert.equal(await layer.locator('.spacingDots').getAttribute('d'), null);
    return save();
  }
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  const guides = await weightOnly();
  assert.ok(!(await selected()), 'The unselected draft acquired a bone');
  await page.setViewportSize({ width: 320, height: 568 });
  await render();
  await el('timePaths').tap();
  await render();
  assert.ok(await guides.locator('.massGrip').isVisible(), 'Clock did not return to weight placement');
  await el('timePaths').tap();
  assert.ok(await pressed('timePaths'), 'Weight clock is inaccessible on a phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  await render();
  const draft = JSON.parse(await download());
  const dot = guides.locator('.massPath .pathHandle[data-step="' + start + '"]');
  assert.ok(await dot.isVisible());
  // A point between two displayed markers should be pickable as well.
  const p = await point(guides, start + 4);
  await page.mouse.click(p.x, p.y);
  await render();
  assert.equal(await step(), start + 4);
  assert.ok(await el('clipExit').isHidden());
  assert.deepEqual(JSON.parse(await download()), draft, 'A click edited the draft');
  await click('home');
  await slide(guides);
  assert.ok(await el('clipExit').isHidden());
  const timed = await release(guides);
  for (const name of ['spacingFast', 'spacingSlow'])
    assert.match(await guides.locator('.massPath .' + name).getAttribute('d'), /^M.*L/);
  await click('undo');
  await idle();
  assert.ok(await el('undo').isDisabled());
  const raw = await download();
  checkTiming(await read(raw), timed, false);

  // Keep a hand selected but its bone trail hidden. Compare the body
  // at the same sample to distinguish the live weight shift from a seek.
  await click('poseTab');
  await el('joint').selectOption({ label: 'Right hand' });
  const hand = await selected();
  assert.ok(hand);
  await click('autoPhysics');
  await idle();
  await weightOnly();
  const solved = await download();
  const original = await read(solved);
  await click('motionTab');
  await el('clipChangeSeek').fill(String(target));
  await render();
  const massX = () => guides.locator('.weightCentre').evaluate((path) => path.getPointAtLength(0).x);
  const prior = await massX();
  await click('home');
  await slide(guides, true);
  assert.equal(await step(), target);
  const shift = prior - (await massX());
  assert.ok(shift > 1 && shift < 15, 'The live centre of mass did not adjust');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await guides.getAttribute('data-timing-physics'), null);
  assert.deepEqual(await save(), original, 'Escape kept a preview edit');
  assert.equal(await selected(), hand);
  await slide(guides, true);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => document.querySelector('#pathFalloff').valueAsNumber > 0.32);
  await guides.locator('css=:scope[data-timing-physics="live"] .timingPhysics').waitFor();
  await render();
  const shown = await massX();
  const corrected = await release(guides);
  checkTiming(original, corrected, true);
  assert.ok(corrected.times[42] < original.times[42], 'Wheel range did not reach the saved clock');
  assert.equal(await massX(), shown, 'Mass centre jumped on release');
  assert.equal(await selected(), hand, 'Timing changed the active bone');
  await click('undo');
  await idle();
  assert.deepEqual(await save(), original, 'One Undo did not restore both time and physics');
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download()), draft);

  // Unselected preview windows transfer timing only on release. Use the
  // saved correction in the player and an unsolved custom rig in the graph.
  for (const [prefix, buffer] of [
    ['recording', raw],
    ['recording', solved],
    ['graph', null],
  ]) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    if (buffer) {
      await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
      await el('recordingEdit').waitFor();
    } else {
      await click('createRig');
      await el('rigStart').selectOption('copy');
      await el('newRigName').fill('Timing puppet');
      await click('buildRig');
      await click('finishRig');
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
      if (await pressed('graphAutoPhysics')) await click('graphAutoPhysics');
    }
    await el(prefix + 'Scrub').fill('25');
    const layer = await weightOnly(prefix);
    const canvas = el(prefix === 'graph' ? 'graphView' : 'recordingCanvas');
    assert.ok(!(await canvas.getAttribute('data-selected')));
    const live = buffer === solved;
    assert.equal(await pressed(prefix + 'AutoPhysics'), live);
    await slide(layer, live);
    assert.ok(await el('clipExit').isHidden(), 'Preview closed before release');
    const copy = await release(layer);
    if (!buffer) assert.equal(copy.take.design.name, 'Timing puppet');
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    checkTiming(await save(), copy, live);
    await click('clipExit');
  }

  // Every weight sample of a blank motion projects to one pixel. Pick
  // the current sample, not an endpoint of the 181-sample display cache.
  await page.reload();
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  await click('motionTab');
  await el('clipChangeSeek').fill('60');
  await weightOnly();
  const stationary = await save();
  const anchor = await point(guides, 60);
  await page.mouse.move(anchor.x, anchor.y);
  await render();
  assert.match(await guides.locator('.pathExtent').textContent(), /left or right/i);
  await page.mouse.down();
  assert.equal(await step(), 60, 'Overlapping samples jumped to a distant tick');
  await page.mouse.move(anchor.x + 32, anchor.y, { steps: 4 });
  await page.mouse.up();
  await idle();
  const shifted = await save();
  assert.deepEqual(shifted.track.positions, stationary.track.positions);
  assert.deepEqual(shifted.poseTimes, stationary.times);
  assert.ok(Math.abs(shifted.times[66] - stationary.times[60]) < 0.002, 'Horizontal drag did not retime');
  await click('undo');
  await idle();
  assert.deepEqual(await save(), stationary);
  assert.deepEqual(errors, []);
  console.log('Mass timing, live physics, wheel, pinned feet, Escape, Undo and preview transfers passed.');
} finally {
  await browser.close();
}
