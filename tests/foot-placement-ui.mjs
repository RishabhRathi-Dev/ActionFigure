import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Vector3 } from 'three';
import { Core } from '../apps/studio/core.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
const foot = 15;
const plant = 60;

// Evaluate the actual saved heel and toe, independently of the contact
// keys. A visible turn of the handle must rotate the entire stance.
function inspect(before, after, { turn = 0, orbit = false } = {}) {
  const { resolved, editorKeys: keys, ...source } = after;
  assert.ok(resolved?.autoPhysics);
  assert.deepEqual(source.times, before.times);
  assert.deepEqual(source.poseTimes, before.poseTimes);
  assert.deepEqual(source.track.positions, before.track.positions, 'Replaced the captured motion');
  assert.ok(keys?.length && keys.every((k) => k.contact && k.joint === foot));
  const { positions, ...settings } = resolved;
  core.load(source.take);
  const expected = solveEditedClip(core, { source, keys, settings });
  assert.deepEqual(positions, expected.positions, 'Saved a stale preview');

  const { count, track, rig } = source;
  const stride = positions.length / count;
  const prior = before.resolved?.positions ?? track.positions;
  const point = (bank, i, j) => new Vector3().fromArray(bank, stride * i + 3 * j);
  function sole(bank, i) {
    const heel = point(bank, i, foot);
    const toe = point(bank, i, foot + 1);
    const center = heel.clone().lerp(toe, 0.5);
    const yaw = (Math.atan2(toe.z - heel.z, toe.x - heel.x) * 180) / Math.PI;
    return { heel, toe, center, yaw };
  }
  const old = sole(prior, plant);
  const anchor = sole(positions, plant);
  const shift = anchor.center.clone().sub(old.center);
  if (turn) assert.ok(shift.length() < 0.0005, 'Turning moved the center of the footprint');
  else {
    assert.ok(shift.length() > 0.005, 'The footprint did not move');
    if (orbit) assert.ok(shift.x < -0.005 && shift.z > 0.005, 'Wrong ground-plane direction');
  }
  assert.ok(Math.abs(shift.y) < 0.0005);
  assert.ok(Math.abs(anchor.yaw - old.yaw - turn) < 0.1, 'Unexpected heading ' + anchor.yaw);
  let balance = 0;
  for (let i = 0; i < count; i++) {
    // Check the full planted interval, including both boundaries and the
    // end of the take. Preserve the previous step on the same foot too.
    if (i >= plant) {
      const { heel, toe } = sole(positions, i);
      assert.ok(heel.distanceTo(anchor.heel) < 0.0005, 'Heel slipped at ' + i);
      assert.ok(toe.distanceTo(anchor.toe) < 0.0005, 'Toe slipped at ' + i);
      assert.ok(Math.abs(heel.y) < 0.0005 && toe.y >= -0.0005);
      assert.ok(Math.abs(heel.distanceTo(toe) - old.heel.distanceTo(old.toe)) < 0.0001);
      balance = Math.max(balance, point(positions, i, 0).distanceTo(point(prior, i, 0)));
    }
    for (const [j, joint] of rig.joints.entries()) {
      if (!joint.foot || (j === foot && i >= plant) || Math.abs(point(prior, i, j).y) > 0.0001) continue;
      for (const site of [j, j + 1])
        assert.ok(
          point(positions, i, site).distanceTo(point(prior, i, site)) < 0.0005,
          'A different support moved at ' + i,
        );
    }
  }
  if (!turn) assert.ok(balance > 0.001, 'The body did not adjust to the new support');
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
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  async function idle() {
    await el('clipExit').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
    await render();
  }
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    return readFile(await file.path());
  }
  async function open(buffer) {
    await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
  }
  const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;
  const save = async () => read(await download());
  async function choose(prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    const bar = el(id('contactBar'));
    if (!(await pressed(id('contacts')))) await click(id('contacts'));
    await render();
    const button = (name) => bar.locator('..').locator('.' + name + '[data-joint="' + foot + '"]');
    await button('footPin').click();
    await render();
    assert.equal(await bar.getAttribute('data-joint'), String(foot));
    assert.equal(await bar.getAttribute('data-first'), String(plant));
    assert.equal(await bar.getAttribute('data-last'), '120');
    const move = button('footprintMove');
    const turn = button('footprintTurn');
    for (const handle of [move, turn]) {
      assert.ok(await handle.isVisible());
      assert.ok(await handle.isEnabled());
      assert.ok(await handle.getAttribute('aria-label'));
    }
    return { bar, move, turn, axis: bar.locator('..').locator('.footprintAxis') };
  }
  async function center(button) {
    const b = await button.boundingBox();
    assert.ok(b?.width && b.height, 'Missing footprint control');
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  const device = await page.context().newCDPSession(page);
  const touch = (type, point) =>
    device.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  async function drag(panel, mode, dx, mobile = false) {
    const { bar } = panel;
    const button = panel[mode];
    await button.click({ trial: true });
    const { x, y } = await center(button);
    const prior = await center(panel.move);
    const direction = await panel.axis.getAttribute('d');
    if (mobile) {
      await touch('touchStart', { x, y });
      await touch('touchMove', { x: x + dx, y });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 5 });
    }
    const id = await bar.getAttribute('id');
    await page.locator('#' + id + '[data-drag="' + mode + '"][data-physics="live"]').waitFor();
    await render();
    const label = await bar.locator('.contactRange').textContent();
    assert.match(label, mode === 'move' ? /cm/ : /°/);
    assert.notEqual(await panel.axis.getAttribute('d'), direction, 'The projected foot did not change');
    assert.match(await bar.locator('..').locator('.footprintBefore').getAttribute('d'), /^M/);
    const shown = await center(panel.move);
    if (mode === 'move') assert.ok(shown.x < prior.x - 3, 'Preview did not move the footprint');
    else assert.ok(Math.hypot(shown.x - prior.x, shown.y - prior.y) < 1, 'Turning shifted the pivot');
    return shown;
  }
  async function release({ bar }, mobile = false) {
    if (mobile) await touch('touchEnd');
    else await page.mouse.up();
    await idle();
    assert.ok(await pressed('autoPhysics'));
    assert.equal(await bar.getAttribute('data-drag'), null);
    assert.notEqual(await bar.getAttribute('data-physics'), 'live');
    return save();
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await el('travel').locator('..').click();
  const draft = JSON.parse(await download());
  await page.locator('#tracks .contactLabel', { hasText: 'Right foot' }).click();
  assert.equal(await step(), plant);
  if (!(await pressed('weight'))) await click('weight');
  const main = await choose();
  await main.move.click();
  await main.turn.click();
  assert.ok(await el('clipExit').isHidden());
  assert.deepEqual(JSON.parse(await download()), draft, 'A click changed the draft');
  // Compare the same pose before, during and after the gesture. Moving
  // only the footprint overlay would leave the projected mass unchanged.
  const massX = () =>
    page.locator('#motionGuides .weightCentre').evaluate((path) => path.getPointAtLength(0).x);
  const startX = await massX();
  const preview = await drag(main, 'move', -11);
  const liveX = await massX();
  assert.ok(startX - liveX > 2, 'No weight transfer before release');
  assert.ok(await el('clipExit').isHidden(), 'Left the draft before release');
  const moved = await release(main);
  assert.equal(await step(), plant);
  assert.equal(await massX(), liveX, 'The body moved on release');
  assert.deepEqual(await center(main.move), preview, 'The footprint jumped on release');
  await click('undo');
  await idle();
  assert.ok(await el('undo').isDisabled(), 'A drag created multiple history entries');
  inspect(await save(), moved, { orbit: true });
  await click('redo');
  await idle();
  assert.deepEqual(await save(), moved);

  // Pick the ghost of the next planted position during the preceding
  // swing. Cancelling must restore the playhead and the moved stance.
  await click('motionTab');
  await el('clipChangeSeek').fill('48');
  await choose();
  assert.ok(await main.bar.locator('..').locator('.footprint.away .footprintMove').isVisible());
  await drag(main, 'turn', -20);
  assert.equal(await step(), plant);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await step(), 48);
  assert.equal(await main.bar.getAttribute('data-drag'), null);
  assert.deepEqual(await save(), moved, 'Escape kept the turn');

  await el('clipChangeSeek').fill('90');
  await choose();
  await drag(main, 'turn', 22);
  const direction = await main.axis.getAttribute('d');
  const turned = await release(main);
  assert.equal(await main.axis.getAttribute('d'), direction, 'The heading changed on release');
  inspect(moved, turned, { turn: 22 });
  const bytes = await download();
  await click('undo');
  await idle();
  assert.deepEqual(await save(), moved, 'Undo lost the translation');
  await click('redo');
  await idle();
  assert.deepEqual(await save(), turned);
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download()), draft);
  await open(bytes);
  await click('recordingEdit');
  await idle();
  assert.deepEqual(await save(), turned, 'Reopening lost the footprint');
  await click('motionTab');
  await el('clipChangeSeek').fill('90');
  const reopened = await choose();
  await reopened.turn.press('Shift+ArrowLeft');
  await idle();
  inspect(turned, await save(), { turn: -5 });
  await click('undo');
  await idle();
  assert.deepEqual(await save(), turned);
  await click('clipExit');

  for (const prefix of ['graph', 'recording']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    const mobile = prefix === 'recording';
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(bytes);
    } else {
      await click('createRig');
      await el('rigStart').selectOption('copy');
      await el('newRigName').fill('Walking puppet');
      await click('buildRig');
      await click('finishRig');
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill('90');
    const panel = await choose(prefix);
    await drag(panel, mobile ? 'turn' : 'move', mobile ? -16 : -8, mobile);
    assert.ok(await el('clipExit').isHidden(), 'Left preview before release');
    const copy = await release(panel, mobile);
    if (!mobile) assert.equal(copy.take.design.name, 'Walking puppet');
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    inspect(await save(), copy, { turn: mobile ? -16 : 0 });
    await click('clipExit');
  }
  // In a short landscape view the timing bar shares the same vertical
  // space as the projected foot. The entire gold handle must stay clear.
  await page.setViewportSize({ width: 568, height: 320 });
  await page.reload();
  await el('rig5').waitFor();
  await click('home');
  await el('camera').selectOption('top');
  await el('travel').locator('..').click();
  await page.locator('#tracks .contactLabel', { hasText: 'Right foot' }).click();
  const short = await choose();
  const box = await short.bar.boundingBox();
  for (const button of [short.move, short.turn]) {
    await button.click({ trial: true });
    const p = await button.boundingBox();
    assert.ok(
      p.x + p.width <= box.x ||
        box.x + box.width <= p.x ||
        p.y + p.height <= box.y ||
        box.y + box.height <= p.y,
      'The timing bar covers part of a footprint control',
    );
  }
  assert.deepEqual(errors, []);
  console.log('Footprint move, turn, live physics, Escape, Undo, save, custom graph and touch passed.');
} finally {
  await browser.close();
}
