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
const left = 6;
const right = 15;
const landing = 120;

function inspect(before, after, joint) {
  const { resolved, editorKeys: keys = [], ...source } = after;
  assert.deepEqual(source.track.positions, before.track.positions, 'Overwrote the source');
  assert.deepEqual(source.times, before.times);
  assert.deepEqual(source.poseTimes, before.poseTimes);
  assert.ok(resolved?.autoPhysics, 'A footstep did not enable Auto physics');
  assert.ok(keys.every((k) => k.joint === joint && k.contact));
  core.load(source.take);
  const { positions, ...settings } = resolved;
  const fresh = solveEditedClip(core, { source, keys, settings });
  assert.deepEqual(positions, fresh.positions, 'Committed a stale physics result');
  const stride = positions.length / source.count;
  const point = (i, j, bank = positions) => new Vector3().fromArray(bank, i * stride + j * 3);
  const opposite = joint === left ? right : left;
  let checks = 0;
  for (let i = 0; i < source.count; ++i) {
    const raw = source.track.positions;
    if (Math.abs(point(i, opposite, raw).y) > 0.0001) continue;
    for (const site of [opposite, opposite + 1])
      assert.ok(point(i, site).distanceTo(point(i, site, raw)) < 0.0005, 'Support slipped at ' + i);
    checks++;
  }
  assert.ok(checks > 0);
  return point;
}

// The left sole leaves a still stance, clears the ground and arrives
// at a different point. Check every planted sample after touchdown.
function added(base, clip) {
  const point = inspect(base, clip, left);
  const start = point(0, left);
  const end = point(landing, left);
  assert.ok(start.distanceTo(end) > 0.015, 'No step was taken');
  let clearance = 0;
  for (let i = 0; i < landing; ++i) {
    const height = Math.min(point(i, left).y, point(i, left + 1).y);
    assert.ok(height >= -0.0005);
    clearance = Math.max(height, clearance);
  }
  assert.ok(clearance > 0.01, 'The new step slid along the floor');
  assert.ok(point(landing - 1, left).y > 0.0005, 'Touched down too early');
  assert.ok(Math.abs(end.y) < 0.0005, 'Missed the requested touchdown');
  for (let i = landing; i < clip.count; ++i)
    for (const site of [left, left + 1])
      assert.ok(point(i, site).distanceTo(point(landing, site)) < 0.0005, 'Planned foot drifted at ' + i);
  return end;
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
  const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;
  const save = async () => read(await download());
  async function open(buffer) {
    await el('file').setInputFiles({ name: 'Steps.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
  }
  async function select(joint, prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    if (!(await pressed(id('contacts')))) await click(id('contacts'));
    await render();
    const bar = el(id('contactBar'));
    const overlay = bar.locator('..');
    const match = '[data-joint="' + joint + '"]';
    await overlay.locator('.footPin' + match).click();
    await render();
    assert.equal(await bar.getAttribute('data-joint'), String(joint));
    const add = bar.locator('[data-plan="add"]');
    const remove = bar.locator('[data-plan="remove"]');
    for (const button of [add, remove]) {
      assert.ok(await button.isVisible());
      assert.ok(await button.getAttribute('aria-label'));
    }
    return {
      bar,
      add,
      remove,
      move: overlay.locator('.footprintMove' + match),
      marker: (first) => overlay.locator('.footstepMarker' + match + '[data-first="' + first + '"]:visible'),
      trail: overlay.locator('.stepTrail'),
      removed: overlay.locator('.stepRemoved'),
      live: (mode) =>
        page.locator('#' + id('contactBar') + '[data-drag="' + mode + '"][data-physics="live"]'),
    };
  }
  async function center(node) {
    const box = await node.boundingBox();
    assert.ok(box?.width && box.height, 'Missing ' + node);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const device = await page.context().newCDPSession(page);
  const touch = (type, point) =>
    device.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  async function down(node, mobile) {
    await node.click({ trial: true });
    const p = await center(node);
    if (mobile) await touch('touchStart', p);
    else {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
    }
    return p;
  }
  async function live(panel, mode) {
    await panel.live(mode).waitFor();
    await render();
    assert.equal(await panel.move.isVisible(), mode !== 'remove');
    if (mode === 'remove') assert.match(await panel.removed.getAttribute('d'), /^M/);
  }
  async function release(panel, mobile) {
    if (mobile) await touch('touchEnd');
    else await page.mouse.up();
    await idle();
    assert.equal(await panel.bar.getAttribute('data-drag'), null);
    assert.ok(await pressed('autoPhysics'));
    assert.equal(await page.locator('#tracks .clipPoint').count(), 0, 'Generated steps cluttered pose keys');
    return save();
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  await click('motionTab');
  await el('clipChangeSeek').fill(String(landing));
  const raw = await download();
  const base = await read(raw);
  assert.equal(base.count, 601);
  const main = await select(left);
  const lane = page.locator('#tracks [data-foot="' + left + '"]');
  const stance = await center(main.move);
  await down(main.add);
  await live(main, 'add');
  assert.equal(await lane.getAttribute('data-adjust'), 'plant');
  const proposed = await center(main.move);
  assert.ok(Math.hypot(proposed.x - stance.x, proposed.y - stance.y) > 3, 'No visible step proposal');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await lane.getAttribute('data-adjust'), null);
  assert.equal(await step(), landing);
  assert.deepEqual(await center(main.move), stance);
  assert.deepEqual(await save(), base, 'Escape changed the motion');

  // Moving the pointer while holding Add adjusts the proposed destination.
  const start = await down(main.add);
  await live(main, 'add');
  await page.mouse.move(start.x - 5, start.y, { steps: 3 });
  await live(main, 'add');
  assert.ok((await center(main.move)).x < proposed.x - 2);
  // Once the pointer leaves the bar, place the foot under it in the scene.
  const drop = { x: proposed.x - 8, y: proposed.y };
  await page.mouse.move(drop.x, drop.y);
  await live(main, 'add');
  const shown = await center(main.move);
  assert.ok(Math.hypot(shown.x - drop.x, shown.y - drop.y) < 1, 'The sole missed the drop point');
  const planned = await release(main);
  const anchor = added(base, planned);
  assert.deepEqual(await center(main.move), shown, 'The step moved on release');
  assert.equal(await main.bar.getAttribute('data-first'), String(landing));
  assert.match(await main.trail.getAttribute('d'), /^M.*L/);
  await click('undo');
  await idle();
  assert.ok(await el('undo').isDisabled());
  assert.deepEqual(await save(), base);
  await click('redo');
  await idle();
  assert.deepEqual(await save(), planned);

  // Click to inspect the old footprint, then drag the later one directly
  // without a prior selection click. Only the second gesture is an edit.
  assert.equal(await page.locator('.footstepMarker:visible').count(), 1);
  await main.marker(0).click();
  await render();
  assert.equal(await step(), 0);
  assert.equal(await main.bar.getAttribute('data-first'), '0');
  assert.deepEqual(await save(), planned, 'Marker selection changed the motion');
  const old = await down(main.marker(landing));
  await page.mouse.move(old.x - 8, old.y, { steps: 4 });
  await live(main, 'move');
  assert.equal(await step(), landing);
  const moved = await release(main);
  assert.ok(added(base, moved).distanceTo(anchor) > 0.005, 'Marker drag did not change the step');
  const bytes = await download();
  await click('undo');
  await idle();
  assert.deepEqual(await save(), planned);
  await click('redo');
  await idle();
  assert.deepEqual(await save(), moved);
  await click('clipExit');

  await open(bytes);
  await el('recordingScrub').fill(String(landing));
  await click('recordingEdit');
  await idle();
  assert.deepEqual(await save(), moved, 'The planned stance did not survive reopening');
  await select(left);
  await down(main.remove);
  await live(main, 'remove');
  assert.equal(await lane.getAttribute('data-adjust'), 'release');
  const removed = await release(main);
  const point = inspect(base, removed, left);
  for (let i = 0; i < removed.count; ++i)
    for (const site of [left, left + 1])
      assert.ok(point(i, site).distanceTo(point(0, site)) < 0.0005, 'A stray step remained at ' + i);
  assert.equal(await page.locator('.footstepMarker:visible').count(), 0);
  await click('undo');
  await idle();
  assert.deepEqual(await save(), moved, 'Undo failed to restore the removed step');
  await click('clipExit');

  // Remove a real walking contact on a custom rig, and add a step by
  // touch in the recording player. Both preview windows transfer on release.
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
      await el('newRigName').fill('Step puppet');
      await click('buildRig');
      await click('finishRig');
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill(mobile ? String(landing) : '0');
    const panel = await select(mobile ? left : right, prefix);
    const mode = mobile ? 'add' : 'remove';
    await down(panel[mode], mobile);
    await live(panel, mode);
    assert.ok(await el('clipExit').isHidden(), 'Left preview before release');
    const copy = await release(panel, mobile);
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    const original = await save();
    if (mobile) added(original, copy);
    else {
      assert.equal(copy.take.design.name, 'Step puppet');
      const pose = inspect(original, copy, right);
      assert.ok(pose(6, right).y > 0.001, 'Original right plant was not removed');
    }
    await click('clipExit');
  }

  // Repeated keyboard activation commits immediately. Older markers
  // should yield screen space as the plan grows or the viewport shrinks.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  for (const joint of [left, right, left, right, left, right]) {
    const panel = await select(joint);
    const prior = await step();
    await panel.add.press('Enter');
    await idle();
    assert.ok((await step()) > prior, 'The next step did not advance');
  }
  const markers = page.locator('.footstepMarker:visible');
  const desktop = await markers.count();
  assert.ok(desktop > 1 && desktop <= 5);
  await page.setViewportSize({ width: 320, height: 568 });
  await render();
  const compact = await markers.all();
  assert.ok(compact.length > 0 && compact.length <= 2);
  for (const marker of compact) await marker.click({ trial: true });
  assert.deepEqual(errors, []);
  console.log('Planned steps, direct placement, live add/remove, Escape, Undo, graph and touch passed.');
} finally {
  await browser.close();
}
