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
const feet = [6, 15];

// Read the actual contact sequence from the downloaded positions. Route
// dots alone cannot tell us if the supports stayed fixed or the body moved.
function inspect(before, after, expected) {
  const { resolved, editorKeys: keys, ...source } = after;
  assert.ok(resolved?.autoPhysics);
  assert.ok(keys?.length);
  assert.deepEqual(source.times, before.times);
  assert.deepEqual(source.poseTimes, before.poseTimes);
  assert.deepEqual(source.track.positions, before.track.positions);
  const { positions, ...settings } = resolved;
  core.load(source.take);
  const solve = solveEditedClip(core, { source, keys, settings });
  assert.equal(positions.length, solve.positions.length);
  const peak = positions.reduce((d, value, i) => Math.max(d, Math.abs(value - solve.positions[i])), 0);
  assert.equal(peak, 0, 'Saved route differs from a fresh physics solve');
  const stride = positions.length / source.count;
  const point = (i, j) => new Vector3().fromArray(positions, i * stride + 3 * j);
  const landings = [];
  const holds = new Map();
  const clearance = new Map();
  for (let i = 0; i < source.count; ++i) {
    for (const joint of feet) {
      const heel = point(i, joint);
      const toe = point(i, joint + 1);
      const y = Math.min(heel.y, toe.y);
      assert.ok(y >= -0.0005, 'Foot below the ground at ' + i);
      if (y > 0.0005) {
        holds.delete(joint);
        clearance.set(joint, Math.max(y, clearance.get(joint) ?? 0));
        continue;
      }
      const prior = holds.get(joint);
      if (prior) {
        assert.ok(heel.distanceTo(prior.heel) < 0.0005, 'Heel slipped at ' + i);
        assert.ok(toe.distanceTo(prior.toe) < 0.0005, 'Toe slipped at ' + i);
      } else {
        const hold = { joint, step: i, heel, toe };
        holds.set(joint, hold);
        if (i) {
          assert.ok(clearance.get(joint) > 0.005, 'Step did not clear the floor');
          landings.push(hold);
          clearance.delete(joint);
        }
      }
    }
    assert.ok(holds.size, 'Lost both supports at ' + i);
  }
  assert.deepEqual(
    landings.map(({ joint, step }) => ({ joint, step })),
    expected,
    'Footsteps differ from preview',
  );
  if (source.selfAnimated) {
    for (const [i, hold] of landings.entries()) assert.equal(hold.joint, feet[i % 2]);
    const travel = point(source.count - 1, 0).distanceTo(point(0, 0));
    assert.ok(travel > 0.1, 'The body stayed behind');
  }
  return landings;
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
    await el('file').setInputFiles({ name: 'Route.afvideo', mimeType: 'application/octet-stream', buffer });
    await el('recordingEdit').waitFor();
  }
  async function center(node) {
    const box = await node.boundingBox();
    assert.ok(box?.width && box.height, 'Missing ' + node);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const device = await page.context().newCDPSession(page);
  const touch = (type, point) =>
    device.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  async function controls(prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    if (!(await pressed(id('contacts')))) await click(id('contacts'));
    await render();
    const bar = el(id('contactBar'));
    const host = bar.locator('..');
    await host.locator('.footPin[data-joint="6"]').click();
    const button = bar.locator('[data-plan="route"]');
    assert.ok(await button.getAttribute('aria-label'));
    const canvas = host.locator('.routeCanvas');
    return {
      host,
      bar,
      button,
      canvas,
      soles: canvas.locator('.routeSole'),
      origin: canvas.locator('.routeOrigin'),
      live: (mode) =>
        page.locator('#' + id('contactBar') + '[data-drag="' + mode + '"][data-physics="live"]'),
    };
  }
  async function arm(panel, mobile = false) {
    if ((await panel.button.getAttribute('aria-pressed')) !== 'true') {
      if (mobile) await panel.button.tap();
      else await panel.button.click();
    }
    await panel.canvas.waitFor();
    await render();
    assert.equal(await panel.button.getAttribute('aria-pressed'), 'true');
    return center(panel.origin);
  }
  async function stroke(panel, dx, dy, mobile = false) {
    const start = await arm(panel, mobile);
    if (mobile) await touch('touchStart', start);
    else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
    }
    for (let i = 1; i <= 8; ++i) {
      const t = i / 8;
      const x = start.x + t * dx;
      const y = start.y + t * dy + 0.04 * dx * Math.sin(Math.PI * t);
      if (mobile) await touch('touchMove', { x, y });
      else await page.mouse.move(x, y);
    }
  }
  async function preview(panel) {
    await render();
    await panel.live('route').waitFor();
    await render();
    const count = Number(await panel.bar.getAttribute('data-steps'));
    assert.ok(count > 0);
    assert.equal(await panel.soles.count(), count);
    const marks = await panel.soles.evaluateAll((nodes) =>
      nodes.map((node) => ({
        joint: +node.dataset.joint,
        step: +node.dataset.step,
        path: node.getAttribute('d'),
      })),
    );
    for (const { path } of marks) assert.ok(path?.startsWith('M') && !/NaN|Infinity/.test(path));
    assert.match(await panel.canvas.locator('.routePath').getAttribute('d'), /^M.*L/);
    return marks.map(({ joint, step }) => ({ joint, step }));
  }
  async function release(panel, mobile = false) {
    if (mobile) await touch('touchEnd');
    else await page.mouse.up();
    await idle();
    assert.ok(await pressed('autoPhysics'));
    assert.ok(await panel.canvas.isHidden());
    assert.equal(await panel.bar.getAttribute('data-drag'), null);
    assert.equal(await page.locator('#tracks .clipPoint').count(), 0);
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  await el('camera').selectOption('top');
  const raw = await download();
  const base = await read(raw);
  const main = await controls();
  const ring = await arm(main);
  await page.mouse.click(ring.x, ring.y);
  await render();
  assert.ok(await el('undo').isDisabled(), 'A tap created a route');
  await stroke(main, 100, 6);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await step(), 0);
  assert.ok(await main.canvas.isHidden());
  assert.deepEqual(await save(), base, 'Cancelling changed the stance');

  await stroke(main, 272, 16);
  const initial = await preview(main);
  assert.ok(initial.length >= 3, 'Expected several steps');
  for (const stride of [90, 80, 70]) {
    await page.mouse.wheel(0, 120);
    await page.locator('#contactBar[data-stride="' + stride + '"]').waitFor();
  }
  const marks = await preview(main);
  assert.ok(marks.length > initial.length, 'Shortening stride did not add steps');
  const strikes = (joint) =>
    page
      .locator('#tracks [data-foot="' + joint + '"]')
      .evaluate((lane) => lane.style.getPropertyValue('--strikes'));
  for (const joint of feet) {
    const count = (await strikes(joint)).match(/linear-gradient/g)?.length;
    assert.equal(count, marks.filter((m) => m.joint === joint).length, 'Missing timeline preview');
  }
  await release(main);
  for (const joint of feet) assert.equal(await strikes(joint), '');
  const bytes = await download();
  const planned = await read(bytes);
  const landings = inspect(base, planned, marks);
  assert.equal(await step(), landings.at(-1).step);
  await click('undo');
  await idle();
  assert.ok(await el('undo').isDisabled());
  assert.deepEqual(await save(), base, 'One Undo did not remove the whole route');
  await click('redo');
  await idle();
  assert.deepEqual(await save(), planned);
  await click('clipExit');
  await open(bytes);
  await click('recordingEdit');
  await idle();
  assert.deepEqual(await save(), planned, 'Reopening lost the planned contacts');

  // A generated landing is an ordinary editable contact after reloading.
  await click('motionTab');
  await el('clipChangeSeek').fill(String(landings.at(-1).step));
  await el('camera').selectOption('top');
  const reopened = await controls();
  const marker = reopened.host.locator('.footstepMarker:not([data-first="0"]):visible').first();
  const at = Number(await marker.getAttribute('data-first'));
  const picked = landings.find((s) => s.step === at);
  assert.ok(picked);
  await marker.click();
  await render();
  assert.equal(await step(), at);
  const handle = reopened.host.locator('.footprintMove[data-joint="' + picked.joint + '"]');
  const p = await center(handle);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x - 7, p.y, { steps: 3 });
  await reopened.live('move').waitFor();
  await release(reopened);
  const moved = inspect(base, await save(), marks);
  for (const [i, hold] of moved.entries()) {
    const prior = landings[i];
    const delta = hold.heel.distanceTo(prior.heel);
    assert.ok(prior === picked ? delta > 0.005 : delta < 0.0005, 'Unexpected edit at ' + hold.step);
  }
  await click('undo');
  await idle();
  assert.deepEqual(await save(), planned);
  await click('clipExit');

  for (const prefix of ['graph', 'recording']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    const mobile = prefix === 'recording';
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 568 });
      await open(raw);
    } else {
      await click('createRig');
      await el('rigStart').selectOption('copy');
      await el('newRigName').fill('Route puppet');
      await click('buildRig');
      await click('finishRig');
      await click('animationLibrary');
      await click('graphWalk');
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill('0');
    const panel = await controls(prefix);
    if (mobile) {
      const origin = await arm(panel, true);
      const exposed = await panel.canvas.evaluate(
        (canvas, p) => canvas.contains(document.elementFromPoint(p.x, p.y)),
        origin,
      );
      assert.ok(exposed, 'Other controls cover the route origin on a small phone');
      await panel.bar.locator('.routeStride input').tap();
      await page.setViewportSize({ width: 390, height: 844 });
      await render();
    }
    await stroke(panel, 82, 25, mobile);
    const steps = await preview(panel);
    assert.ok(await el('clipExit').isHidden(), 'Left the preview during the stroke');
    await release(panel, mobile);
    const copy = await save();
    if (!mobile) assert.equal(copy.take.design.name, 'Route puppet');
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    inspect(await save(), copy, steps);
    await click('clipExit');
  }
  assert.deepEqual(errors, []);
  console.log('Route, live stride, foot support, cancellation, editable landings, graph and touch passed.');
} finally {
  await browser.close();
}
