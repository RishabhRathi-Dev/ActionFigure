import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core } from '../apps/studio/core.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
// On the default walk the right foot lands at 60 while the left stays
// grounded through 72. Both edits leave a period of double support.
const plant = { joint: 15, edge: 'plant', from: 60, to: 55 };
const lift = { joint: 6, edge: 'lift', from: 72, to: 67 };

function inspect(before, after, { joint, edge, from, to }) {
  const { resolved, editorKeys: keys, ...source } = after;
  assert.ok(resolved?.autoPhysics, 'Editing a contact did not apply Auto physics');
  assert.deepEqual(source.times, before.times, 'A contact edit changed playback timing');
  assert.deepEqual(source.poseTimes, before.poseTimes);
  assert.deepEqual(source.track.positions, before.track.positions, 'Overwrote the captured motion');
  assert.ok(keys?.length && keys.every((k) => k.joint === joint && k.offset && k.contact));
  assert.ok(
    keys.some((k) => k.offset.some(Boolean)),
    'Only identity offsets were saved',
  );
  const { positions, ...settings } = resolved;
  core.load(source.take);
  const expected = solveEditedClip(core, { source, keys, settings });
  assert.deepEqual(positions, expected.positions, 'Saved positions differ from a fresh solve');

  const { count, rig, track } = source;
  const raw = track.positions;
  const stride = raw.length / count;
  const at = (i, j) => i * stride + 3 * j;
  const height = (bank, i) => bank[at(i, joint) + 1];
  const changed = edge === 'plant' ? to : from;
  const raised = edge === 'plant' ? raw : positions;
  const grounded = edge === 'plant' ? positions : raw;
  assert.ok(height(raised, changed) > 0.003, 'The swing foot did not clear the floor');
  assert.ok(Math.abs(height(grounded, changed)) < 0.0005, 'Missing contact at the edited boundary');
  const swing = to + (edge === 'plant' ? -1 : 1);
  assert.ok(height(positions, swing) > 0.0005, 'The contact continued past its new boundary');
  const prior = before.resolved?.positions ?? raw;
  const root = at(to, 0);
  const shift = Math.hypot(...[0, 1, 2].map((axis) => positions[root + axis] - prior[root + axis]));
  assert.ok(shift > 0.001, 'The pelvis did not adjust to the new support');
  let supports = 0;
  for (const [pad, bone] of rig.joints.entries()) {
    if (!bone.foot) continue;
    for (let i = 0; i < count; ++i) {
      const edited = pad === joint && i >= to && i <= from;
      if (edited && edge === 'lift' && i > to) continue;
      if (!edited && Math.abs(raw[at(i, pad) + 1]) > 0.0001) continue;
      if (pad !== joint && i >= to && i <= from) supports++;
      // The heel and toe must both stay at the existing world-space
      // anchor, including the newly grounded part of an extended hold.
      for (const site of [pad, pad + 1]) {
        const k = at(i, site);
        const a = at(edited ? from : i, site);
        const slip = Math.hypot(
          positions[k] - raw[a],
          positions[k + 1] - raw[a + 1],
          positions[k + 2] - raw[a + 2],
        );
        assert.ok(slip < 0.0005, rig.joints[site].name + ' slipped at sample ' + i);
      }
    }
  }
  assert.equal(supports, from - to + 1, 'The opposite foot must support the entire edit');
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
  const read = async (buffer) => (await openVideoMotion(core, new Blob([buffer]))).sequence;
  const save = async () => read(await download());
  async function open(buffer) {
    await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
  }
  function panel(prefix = '', mobile = false) {
    const bar = el(prefix ? prefix + 'ContactBar' : 'contactBar');
    return {
      mobile,
      toggle: prefix ? prefix + 'Contacts' : 'contacts',
      bar,
      pin: (joint) => bar.locator('..').locator('.footPin[data-joint="' + joint + '"]'),
    };
  }
  const main = panel();
  async function choose({ toggle, bar, pin }, { joint, edge, from }) {
    if (!(await pressed(toggle))) await click(toggle);
    await render();
    await pin(joint).click();
    await render();
    assert.equal(await pin(joint).getAttribute('aria-pressed'), 'true');
    assert.equal(await bar.getAttribute('data-joint'), String(joint));
    const field = edge === 'plant' ? 'data-first' : 'data-last';
    assert.equal(await bar.getAttribute(field), String(from));
    return bar.locator('[data-edge="' + edge + '"]');
  }
  const device = await page.context().newCDPSession(page);
  const touch = (type, point) =>
    device.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  async function drag(panel, edit) {
    const { bar } = panel;
    const handle = await choose(panel, edit);
    const { start, end } = await bar.evaluate((el) => ({ ...el.dataset }));
    const rail = await bar.locator('.contactRail').boundingBox();
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const dx = ((edit.to - edit.from) * rail.width) / (end - start);
    assert.ok(Math.abs(dx) > 3, 'Not enough travel to drag the contact');
    if (panel.mobile) {
      await touch('touchStart', { x, y });
      await touch('touchMove', { x: x + dx, y });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 4 });
    }
    await page.locator('#' + (await bar.getAttribute('id')) + '[data-physics="live"]').waitFor();
    await render();
    assert.match(await bar.locator('.contactState').textContent(), /live physics/i);
    const field = edit.edge === 'plant' ? 'data-first' : 'data-last';
    assert.equal(await bar.getAttribute(field), String(edit.to));
  }
  async function release({ bar, mobile }) {
    if (mobile) await touch('touchEnd');
    else await page.mouse.up();
    await idle();
    assert.ok(await pressed('autoPhysics'));
    assert.notEqual(await bar.getAttribute('data-physics'), 'live');
    return save();
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  const draft = JSON.parse(await download());
  await page.locator('#tracks .contactLabel', { hasText: 'Right foot' }).click();
  assert.equal(await step(), plant.from);
  const handle = await choose(main, plant);
  await handle.click();
  await render();
  assert.ok(await el('clipExit').isHidden());
  assert.deepEqual(JSON.parse(await download()), draft, 'A click changed the walk');
  await drag(main, lift);
  assert.ok(await el('clipExit').isHidden(), 'Left the draft before release');
  const lifted = await release(main);
  assert.equal(await page.locator('#tracks .clipPoint').count(), 0, 'Generated contacts clutter pose keys');
  await click('undo');
  await idle();
  assert.ok(await el('undo').isDisabled(), 'One gesture created multiple history entries');
  const raw = await download();
  inspect(await read(raw), lifted, lift);

  // Compare the right foot at the same sample on a solved clip. The live
  // overlay should show the sole reaching the ground before pointerup.
  if (!(await pressed('autoPhysics'))) await click('autoPhysics');
  await idle();
  const original = await save();
  await click('motionTab');
  await el('clipChangeSeek').fill(String(plant.to));
  if (!(await pressed('contacts'))) await click('contacts');
  await render();
  const pinY = () => main.pin(plant.joint).evaluate((button) => parseFloat(button.style.top));
  const prior = await pinY();
  await el('clipChangeSeek').fill('48');
  await drag(main, plant);
  assert.equal(await step(), plant.to);
  assert.ok((await pinY()) - prior > 1, 'The preview did not lower the foot');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await step(), 48, 'Escape did not restore the playhead');
  assert.notEqual(await main.bar.getAttribute('data-physics'), 'live');
  assert.deepEqual(await save(), original, 'Escape committed a contact');
  await drag(main, plant);
  const shown = await pinY();
  const planted = await release(main);
  assert.equal(await pinY(), shown, 'The foot moved on release');
  inspect(original, planted, plant);
  const supports = page.locator('#tracks .lane', { hasText: 'Right foot' }).locator('.strip');
  assert.equal(await supports.last().getAttribute('data-start'), String(plant.to));
  const edited = await download();
  await click('undo');
  await idle();
  assert.deepEqual(await save(), original, 'Undo did not restore the original plant and Auto physics');
  await click('redo');
  await idle();
  assert.deepEqual(await save(), planted);
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download()), draft);
  await open(edited);
  await click('recordingEdit');
  await idle();
  assert.deepEqual(await save(), planted, 'Opening the recording lost contact constraints');
  await click('motionTab');
  await el('clipChangeSeek').fill(String(plant.to));
  const reopened = await choose(main, { ...plant, from: plant.to });
  await reopened.press('Shift+ArrowRight');
  await idle();
  assert.equal(await main.bar.getAttribute('data-first'), String(plant.from));
  await click('undo');
  await idle();
  assert.deepEqual(await save(), planted, 'A second edit destroyed the saved plant');
  await click('clipExit');

  for (const prefix of ['graph', 'recording']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    const mobile = prefix === 'recording';
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(raw);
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
    await el(prefix + 'Scrub').fill('60');
    const preview = panel(prefix, mobile);
    await drag(preview, plant);
    assert.ok(await el('clipExit').isHidden(), 'Left preview before release');
    const copy = await release(preview);
    if (prefix === 'graph') assert.equal(copy.take.design.name, 'Walking puppet');
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    inspect(await save(), copy, plant);
    await click('clipExit');
  }

  // An uninterrupted stance is longer than the 181 samples cached for
  // drawing trails. Both actual boundaries must be usable from the middle.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  await click('motionTab');
  await el('clipChangeSeek').fill('300');
  const first = await choose(main, { joint: 6, edge: 'plant', from: 0 });
  assert.equal(await main.bar.getAttribute('data-last'), '600');
  assert.ok(await first.isEnabled());
  assert.ok(await main.bar.locator('[data-edge="lift"]').isEnabled());
  assert.deepEqual(errors, []);
  console.log('Foot plants, lift, live physics, Escape, Undo, recording and graph contacts passed.');
} finally {
  await browser.close();
}
