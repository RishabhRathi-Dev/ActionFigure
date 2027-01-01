import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core } from '../apps/studio/core.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  downloadsPath: resolve('build/downloads'),
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    offline: true,
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
  const card = (i) => page.locator('.poseCard[data-step="' + i + '"]');
  const current = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const cards = (suffix = '') =>
    page
      .locator('#poseCards .poseCard' + suffix)
      .evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.step)).sort((a, b) => a - b));
  const selected = () => cards('[aria-pressed="true"]');
  const core = new Core(await readFile('build/studio.wasm'));
  async function savedKeys(clip) {
    if (clip) await page.locator('#clipActions[aria-busy=false]').waitFor();
    const event = page.waitForEvent('download');
    await click('save');
    const file = await readFile(await (await event).path());
    return clip ? (await openVideoMotion(core, new Blob([file]))).sequence.editorKeys : JSON.parse(file).keys;
  }

  async function drag(locator, delta, verb, expected) {
    const box = await locator.boundingBox();
    assert.ok(box, 'Missing drag target');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const ruler = el('scrub');
    const span = Number(await ruler.getAttribute('data-clip-span')) || 120;
    const dx = (delta * (await ruler.boundingBox()).width) / span;
    if (verb === 'Copy') await page.keyboard.down('Control');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 6 });
    const drop = el('poseDrop');
    assert.ok(await drop.isVisible(), 'Missing drop preview');
    const markers = await page
      .locator('#posePins b')
      .evaluateAll(
        (nodes, span) => nodes.map((node) => Math.round((parseFloat(node.style.left) * span) / 100)),
        span,
      );
    assert.deepEqual(markers, expected, verb + ' destination markers');
    if (expected.length) assert.ok((await drop.textContent()).startsWith(verb));
    else {
      assert.match(await drop.getAttribute('class'), /invalid/);
      assert.match(await drop.textContent(), /already occupies/);
    }
    await page.mouse.up();
    if (verb === 'Copy') await page.keyboard.up('Control');
    assert.ok(await drop.isHidden());
    assert.equal(await page.locator('#posePins b').count(), 0);
  }

  async function loopRange(first, last) {
    await click('previewPoses');
    assert.ok(await pressed('previewPoses'));
    assert.ok(await pressed('play'));
    // Observe the visible playhead through two wraps. Software WebGL can
    // skip individual frames, so avoid relying on a fixed rendering rate.
    const samples = await el('scrub').evaluate(
      (scrub) =>
        new Promise((resolve, reject) => {
          const deadline = performance.now() + 10000;
          const seen = [];
          let wraps = 0;
          function read() {
            const step = Number(scrub.getAttribute('aria-valuenow'));
            if (step < seen.at(-1)) wraps++;
            seen.push(step);
            if (wraps >= 2) resolve(seen);
            else if (performance.now() > deadline) reject(new Error('Preview failed to loop'));
            else requestAnimationFrame(read);
          }
          read();
        }),
    );
    assert.ok(
      samples.every((i) => first <= i && i <= last),
      'Preview escaped selection ' + samples,
    );
    await click('previewPoses');
    assert.equal(await pressed('previewPoses'), false);
    assert.equal(await pressed('play'), false);
  }

  async function jumpPreview() {
    await click('scrub');
    const body = await page.locator('#motionGuides .bodyHandle').boundingBox();
    const x = body.x + body.width / 2,
      y = body.y + body.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 64, { steps: 6 });
    await page.mouse.up();
    const phase = async (name) =>
      Number(await el('flightSteps').getByRole('button', { name }).getAttribute('data-step'));
    const first = await phase('Crouch'),
      last = await phase('Recover');
    assert.ok(first > 0 && last < 120 && first < last);
    assert.ok((await el('previewPoses').innerText()).includes('Loop jump'));
    await loopRange(first, last);
    await el('flightSteps').getByRole('button', { name: 'Apex' }).click();
    if (!(await pressed('onions'))) await click('onions');
    const ghost = (side) => page.locator('#motionGuides .onionLabel.' + side);
    // The overlay projects the neighbours on the next animation frame.
    await ghost('previous').filter({ hasText: 'Key' }).waitFor();
    assert.equal(await ghost('previous').textContent(), '‹ Key ' + ((await phase('Takeoff')) + 1));
    assert.equal(await ghost('next').textContent(), 'Key ' + ((await phase('Landing')) + 1) + ' ›');
    await click('onions');

    // Reposition the overlay without accidentally modifying the motion.
    const grip = el('jumpArc').locator('.jumpMeasures');
    const initial = await grip.boundingBox();
    const u = initial.x + initial.width / 2,
      v = initial.y + initial.height / 2;
    await page.mouse.move(u, v);
    await page.mouse.down();
    await page.mouse.move(u - 41, v - 64, { steps: 4 });
    await page.mouse.up();
    assert.ok(Math.abs((await grip.boundingBox()).x - initial.x + 41) < 1);
    await grip.press('Home');
    assert.deepEqual(await grip.boundingBox(), initial);
    await click('undo');
    assert.deepEqual(await cards(), []);
  }

  async function exercise(clip) {
    const label = (i) => i + Number(clip);
    async function frame(i) {
      await click('step');
      await el('frameValue').fill(String(label(i)));
      await el('frameValue').press('Enter');
      assert.equal(await current(), i);
    }
    await click('poseTab');
    await el('joint').selectOption('18');
    await frame(10);
    await click('keySelection');
    for (const [i, angle] of [
      [22, 32],
      [34, -20],
      [70, 8],
    ]) {
      await frame(i);
      await el('axis1').fill(String(angle));
    }
    // Stack a different bone in the middle of the range. Both keys must
    // follow the thumbnail even though only the second bone is selected.
    await frame(22);
    await el('joint').selectOption('11');
    await click('keySelection');
    const original = [10, 22, 34, 70];
    assert.deepEqual(await cards(), original);
    assert.equal(await card(22).locator('.poseCount').textContent(), '2');
    assert.equal(await card(22).locator('.poseNumber').textContent(), String(label(22)));
    const sketch = (i) => card(i).locator('.poseSketch .limb2').getAttribute('d');
    assert.notEqual(await sketch(22), await sketch(34));
    const baseline = await savedKeys(clip);
    assert.equal(baseline.length, 5);

    await card(34).click();
    assert.equal(await current(), 34);
    assert.deepEqual(await cards('[aria-current="true"]'), [34]);
    for (const [key, to] of [
      [']', 70],
      [']', 10],
      ['[', 70],
      ['[', 34],
    ]) {
      await page.keyboard.press(key);
      assert.equal(await current(), to);
    }
    await card(10).click();
    await card(34).click({ modifiers: ['Shift'] });
    assert.deepEqual(await selected(), [10, 22, 34]);
    assert.ok(await el('poseBand').isVisible());
    await loopRange(10, 34);
    assert.deepEqual(await selected(), [10, 22, 34]);

    await drag(card(22), 6, 'Move', [16, 28, 40]);
    assert.equal(await current(), 28);
    assert.deepEqual(await cards(), [16, 28, 40, 70]);
    assert.deepEqual(await selected(), [16, 28, 40]);
    await drag(page.locator('.poseCard.end .poseGrip'), 18, 'Stretch', [16, 37, 58]);
    assert.equal(await current(), 58);
    assert.deepEqual(await cards(), [16, 37, 58, 70]);
    assert.deepEqual(await selected(), [16, 37, 58]);
    assert.equal(await card(37).locator('.poseCount').textContent(), '2');
    // The end would collide with the independent pose at 70.
    await drag(card(37), 12, 'Move', []);
    assert.deepEqual(await cards(), [16, 37, 58, 70]);
    assert.deepEqual(await selected(), [16, 37, 58]);
    await drag(card(16), 47, 'Copy', [63, 84, 105]);
    assert.deepEqual(await selected(), [63, 84, 105]);
    assert.deepEqual(await cards(), [16, 37, 58, 63, 70, 84, 105]);
    const expected = baseline.map((key) => ({
      ...key,
      step: { 10: 16, 22: 37, 34: 58 }[key.step] ?? key.step,
    }));
    const copies = expected.filter((k) => k.step !== 70).map((k) => ({ ...k, step: k.step + 47 }));
    assert.deepEqual(await savedKeys(clip), expected.concat(copies));
    // Each successful drop has exactly one history item. The rejected
    // collision must consume none.
    for (const previous of [[16, 37, 58, 70], [16, 28, 40, 70], original]) {
      await click('undo');
      assert.deepEqual(await cards(), previous);
    }
    // The button route also works in reverse and keeps the selected
    // columns while the playhead moves to an empty destination.
    await card(34).click();
    await click('selectPoses');
    assert.ok(await pressed('selectPoses'));
    await card(10).click();
    assert.deepEqual(await selected(), [10, 22, 34]);
    assert.equal(await pressed('selectPoses'), false);
    await frame(72);
    await click('stampPoses');
    assert.deepEqual(await selected(), [72, 84, 96]);
    assert.deepEqual(await cards(), original.concat(72, 84, 96));
    assert.equal(await card(84).locator('.poseCount').textContent(), '2');
    await page.keyboard.press(',');
    assert.deepEqual(await selected(), [71, 83, 95]);
    assert.deepEqual(await cards(), original.concat(71, 83, 95));
    assert.equal(await card(83).locator('.poseCount').textContent(), '2');
    await page.keyboard.press(','); // Would overwrite the column at 70.
    assert.deepEqual(await selected(), [71, 83, 95]);
    await page.keyboard.press('.');
    assert.deepEqual(await selected(), [72, 84, 96]);
    await click('undo');
    assert.deepEqual(await cards(), original.concat(71, 83, 95));
    await click('undo');
    assert.deepEqual(await cards(), original.concat(72, 84, 96));
    await click('undo');
    assert.deepEqual(await savedKeys(clip), baseline);
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor({ timeout: 30000 });
  await el('poseStrip').waitFor();
  await exercise(false);
  await el('motionDuration').selectOption('2');
  await click('newMotion');
  await el('clipExit').waitFor();
  await jumpPreview();
  await exercise(true);
  assert.deepEqual(errors, []);
  console.log('Pose thumbnail selection, preview, retiming and undo passed on draft and sampled motions.');
} finally {
  await browser.close();
}
