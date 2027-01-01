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
const read = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;
function route(sequence) {
  const anchors = sequence.editorKeys.filter((k) => k.route);
  assert.equal(anchors.length, 1, 'Expected one editable centreline');
  return anchors[0].route;
}

// A route bend changes the stance and carries the body with it, without
// scheduling new swings or letting either end of a supporting foot skid.
function inspect(before, after, preview) {
  const saved = route(before),
    edited = route(after);
  assert.equal(edited.stride, saved.stride);
  assert.equal(edited.end, saved.end);
  assert.deepEqual(edited.points[0], saved.points[0]);
  assert.notDeepEqual(edited.points, saved.points, 'A new path was visible but not saved');
  const { resolved, editorKeys: keys, ...source } = after;
  assert.ok(resolved?.autoPhysics);
  assert.deepEqual(source.times, before.times);
  assert.deepEqual(source.track.positions, before.track.positions);
  const { positions, ...settings } = resolved;
  core.load(source.take);
  const fresh = solveEditedClip(core, { source, keys, settings });
  assert.equal(positions.length, fresh.positions.length);
  assert.ok(
    positions.every((v, i) => v === fresh.positions[i]),
    'Saved an older physics preview',
  );
  const stride = positions.length / source.count;
  const point = (i, j, bank = positions) => new Vector3().fromArray(bank, i * stride + j * 3);
  const old = before.resolved.positions;
  const holds = new Map(),
    landings = [];
  let pelvis = 0,
    travel = 0;
  for (let i = 0; i < source.count; ++i) {
    pelvis = Math.max(pelvis, point(i, 0).distanceTo(point(i, 0, old)));
    for (const joint of [6, 15]) {
      const height = (bank) => Math.min(point(i, joint, bank).y, point(i, joint + 1, bank).y);
      const grounded = height() <= 0.0005;
      assert.ok(height() >= -0.0005, 'Below floor at ' + i);
      assert.equal(grounded, height(old) <= 0.0005, 'Foot timing changed at ' + i);
      if (!grounded) {
        holds.delete(joint);
        continue;
      }
      const heel = point(i, joint),
        toe = point(i, joint + 1);
      if (holds.has(joint)) {
        const start = holds.get(joint);
        assert.ok(start.heel.distanceTo(heel) < 0.0005 && start.toe.distanceTo(toe) < 0.0005, 'Slip at ' + i);
      } else {
        holds.set(joint, { heel, toe });
        const delta = heel.distanceTo(point(i, joint, old));
        if (i) landings.push({ joint, step: i });
        else assert.ok(delta < 0.0005, 'Moved the starting stance');
        travel = Math.max(delta, travel);
      }
    }
    assert.ok(holds.size, 'Lost all support at ' + i);
  }
  assert.deepEqual(landings, preview, 'Landed on different steps than previewed');
  assert.ok(travel > 0.005 && pelvis > 0.001, 'The preview moved without the character');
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
    await page.locator('#clipActions[aria-busy="false"]').waitFor();
    await page.locator('#save:enabled').waitFor();
    await render();
  }
  async function download() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    return readFile(await file.path());
  }
  const save = async () => read(await download());
  const file = (buffer) => ({ name: 'Bend.afvideo', mimeType: 'application/octet-stream', buffer });
  async function center(node) {
    const b = await node.boundingBox();
    assert.ok(b?.width && b.height, 'Missing ' + node);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  const device = await page.context().newCDPSession(page);
  const touch = (type, p) => device.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  async function controls(prefix = '') {
    const id = (name) => (prefix ? prefix + name[0].toUpperCase() + name.slice(1) : name);
    if (!(await pressed(id('contacts')))) await click(id('contacts'));
    await render();
    const bar = el(id('contactBar'));
    const host = bar.locator('..');
    return {
      host,
      bar,
      curve: host.locator('.routeCurve'),
      points: host.locator('button.routePoint[data-point]:not(.endpoint):visible'),
      end: host.locator('button.routePoint.endpoint:visible'),
      live: (mode) =>
        page.locator('#' + id('contactBar') + '[data-drag="' + mode + '"][data-physics="live"]'),
    };
  }
  async function middle(panel) {
    await panel.points.first().waitFor();
    const point = panel.points.nth(Math.floor((await panel.points.count()) / 2));
    assert.ok(await point.getAttribute('aria-label'));
    return point;
  }
  async function drag(button, dx, dy, mobile = false) {
    await button.click({ trial: true });
    const p = await center(button);
    if (mobile) await touch('touchStart', p);
    else {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
    }
    for (let i = 1; i <= 6; i++) {
      const q = { x: p.x + (dx * i) / 6, y: p.y + (dy * i) / 6 };
      if (mobile) await touch('touchMove', q);
      else await page.mouse.move(q.x, q.y);
    }
  }
  async function reshape(panel, point, dx, dy, mobile = false) {
    const previous = await panel.curve.getAttribute('d');
    assert.match(previous, /^M/);
    await drag(point, dx, dy, mobile);
    await panel.live('reshape').waitFor();
    await render();
    assert.notEqual(await panel.curve.getAttribute('d'), previous, 'No curve update while dragging');
    assert.match(await panel.host.locator('.routeOriginal').getAttribute('d'), /^M/);
    const marks = await panel.host.locator('.routeSole:visible').evaluateAll((nodes) =>
      nodes.map((node) => ({
        joint: Number(node.dataset.joint),
        step: Number(node.dataset.step),
      })),
    );
    assert.ok(marks.length > 2);
    assert.equal(marks.length, Number(await panel.bar.getAttribute('data-steps')));
    return marks;
  }
  async function release(mobile = false) {
    if (mobile) await touch('touchEnd');
    else await page.mouse.up();
    await idle();
    assert.ok(await pressed('autoPhysics'));
    assert.equal(await el('contactBar').getAttribute('data-drag'), null);
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  await click('newMotion');
  await idle();
  await el('camera').selectOption('top');
  const main = await controls();
  assert.equal(await main.points.count(), 0);
  await main.host.locator('.footPin[data-joint="6"]').click();
  await main.bar.locator('[data-plan="route"]').click();
  await render();
  const start = await center(main.host.locator('.routeOrigin'));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 340, start.y + 12, { steps: 10 });
  await main.live('route').waitFor();
  await release();
  const initial = await save();
  await main.end.waitFor();
  // Pull past the reach limit repeatedly. Once the remaining displacement
  // is zero there is no new solve, but all preview soles must still draw.
  let extended = initial;
  let edits = 0;
  for (; edits < 6; ++edits) {
    await drag(main.end, 215, 0);
    await render();
    const limited = await main.bar.getAttribute('data-limited');
    assert.deepEqual(errors, []);
    const soles = await main.host.locator('.routeSole:visible').count();
    assert.ok(soles && soles === Number(await main.bar.getAttribute('data-steps')));
    await release();
    const next = await save();
    if (route(next).points.at(-1)[0] === route(extended).points.at(-1)[0]) {
      assert.notEqual(limited, null);
      assert.deepEqual(next, extended, 'Hard limit created a partial edit');
      break;
    }
    extended = next;
  }
  assert.ok(edits > 0 && edits < 6, 'Expected the endpoint to move and then stop');
  for (let i = 0; i < edits; ++i) {
    await click('undo');
    await idle();
  }
  await (await middle(main)).click();
  await idle();
  assert.deepEqual(await save(), initial, 'A click reshaped the route');

  // Cancel a fully solved drag from an arbitrary playhead position.
  await click('motionTab');
  await el('clipChangeSeek').fill('31');
  await render();
  const at = await step();
  await reshape(main, await middle(main), 0, -28);
  const broad = await main.curve.getAttribute('d');
  assert.equal(await main.bar.getAttribute('data-radius'), '100');
  for (const radius of [90, 80, 70, 60]) {
    await page.mouse.wheel(0, 120);
    await page.locator('#contactBar[data-radius="' + radius + '"]').waitFor();
  }
  await render();
  await main.live('reshape').waitFor();
  assert.notEqual(await main.curve.getAttribute('d'), broad, 'The falloff control had no effect');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await idle();
  assert.equal(await step(), at);
  assert.equal(await main.bar.getAttribute('data-radius'), null);
  assert.deepEqual(await save(), initial, 'Escape kept a partial route');

  const marks = await reshape(main, await middle(main), 0, 32);
  await release();
  const bent = await save();
  inspect(initial, bent, marks);
  await click('undo');
  await idle();
  assert.deepEqual(await save(), initial, 'Undo did not restore the drawn route');
  await click('redo');
  await idle();
  assert.deepEqual(await save(), bent);
  await main.end.press('ArrowRight');
  await idle();
  const nudged = await save();
  assert.notDeepEqual(route(nudged).points.at(-1), route(bent).points.at(-1));
  await click('undo');
  await idle();
  assert.deepEqual(await save(), bent, 'Undo of a nudge discarded the previous bend');

  // A manual adjustment must not discard the route's editing handles.
  const marker = main.host.locator('.footstepMarker:not([data-first="0"]):visible').first();
  await marker.click();
  await render();
  await drag(main.host.locator('.footprintMove'), -7, 0);
  await main.live('move').waitFor();
  await release();
  const bytes = await download();
  const placed = await read(bytes);
  assert.notDeepEqual(placed.editorKeys, bent.editorKeys);
  assert.deepEqual(route(placed), route(bent), 'A footprint move rewrote the centreline');
  await middle(main);
  await click('clipExit');

  // Both previews should leave the loaded motion untouched until release
  // and offer one Undo in Studio, including the hand-placed footprint.
  for (const prefix of ['graph', 'recording']) {
    const mobile = prefix === 'recording';
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await el('file').setInputFiles(file(bytes));
      await el('recordingEdit').waitFor();
    } else {
      await click('animationLibrary');
      await el('graphMotions').setInputFiles(file(bytes));
      await page.locator('#graphCards button[data-clip-id]').first().click();
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill('0');
    const panel = await controls(prefix);
    const point = mobile ? panel.end : await middle(panel);
    const preview = await reshape(panel, point, 12, -7, mobile);
    assert.ok(await el('clipExit').isHidden(), 'Editing left the preview before release');
    await release(mobile);
    const result = await save();
    await click('undo');
    await idle();
    assert.ok(await el('undo').isDisabled());
    const restored = await save();
    assert.deepEqual(restored.editorKeys, placed.editorKeys);
    inspect(restored, result, preview);
    await click('clipExit');
  }
  assert.deepEqual(errors, []);
  console.log(
    'Route reshaping, foot timing, live physics, Escape, Undo/redo, hand edits, graph and touch passed.',
  );
} finally {
  await browser.close();
}
