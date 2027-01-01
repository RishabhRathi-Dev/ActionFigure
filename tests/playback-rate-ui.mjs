import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  downloadsPath: resolve('build/downloads'),
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    hasTouch: true,
    offline: true,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const preset = (rate) => page.locator('#playbackRate [data-rate="' + rate + '"]');
  const click = (id) => el(id).click();
  const time = async () => parseFloat(await el('time').textContent());
  const pressed = async (node) => (await node.getAttribute('aria-pressed')) === 'true';
  async function download(id) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    return readFile(await file.path());
  }
  async function advance(rate) {
    assert.ok(await pressed(el('play')));
    const before = await time();
    await page.clock.runFor(400);
    const delta = (await time()) - before;
    assert.ok(Math.abs(delta - 0.4 * rate) < 0.025, rate + '× moved ' + delta + ' s in 400 ms');
  }

  // Control the browser clock so software-rendered frames cannot bias the rate.
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:05:00Z'));
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await page.clock.runFor(64);
  await click('home');
  assert.ok(await pressed(preset(1)));
  const draft = await download('save');
  await preset(0.25).click();
  await click('play');
  await advance(0.25);
  await click('play');
  assert.ok(await el('undo').isDisabled());
  assert.ok(draft.equals(await download('save')), 'Preview speed affected authored motion');

  await click('physicsTab');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  await click('home');
  await click('play');
  await advance(0.25);
  await click('play');
  await click('motionTab');

  // Switching between draft and clip should retain the same session rate.
  await click('newMotion');
  await click('motionTab');
  const fine = el('clipSpeed');
  assert.equal(await fine.inputValue(), '0.25');
  const original = await download('export');
  await click('play');
  await advance(0.25);
  await preset(2).click();
  assert.equal(await fine.inputValue(), '2');
  await advance(2);
  await fine.fill('0.35');
  assert.equal(await el('playbackRate').locator('span').innerText(), '0.35×');
  await advance(0.35);
  await click('play');
  assert.ok(await el('undo').isDisabled());
  assert.ok(original.equals(await download('export')), 'Preview speed changed the GLB');

  // A selected loop has its own clock and must scale by exactly the same rate.
  await click('poseTab');
  for (const i of [101, 201, 401]) {
    await click('step');
    await el('frameValue').fill(String(i));
    await el('frameValue').press('Enter');
    await click('keySelection');
  }
  await page.locator('.poseCard[data-step="100"]').click();
  await page.locator('.poseCard[data-step="200"]').click({ modifiers: ['Shift'] });
  await preset(0.5).click();
  await click('previewPoses');
  await advance(0.5);
  await preset(2).click();
  await advance(2);
  assert.ok(await pressed(el('previewPoses')));
  await click('previewPoses');
  await click('clipExit');
  assert.ok(await pressed(preset(2)));

  // Wide and narrow transports keep all visible controls tappable.
  for (const [width, height] of [
    [844, 390],
    [568, 320],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.clock.runFor(50);
    const obscured = await el('transport').evaluate((bar) =>
      [...bar.querySelectorAll('button')]
        .filter((node) => {
          const box = node.getBoundingClientRect();
          if (!box.width) return false;
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return box.left < 0 || box.right > innerWidth || !node.contains(hit);
        })
        .map((node) => node.id || node.textContent),
    );
    assert.deepEqual(obscured, [], width + '×' + height + ' playback controls');
    if (width < height) {
      await el('cycleRate').tap();
      assert.equal(await el('cycleRate').textContent(), '1×');
      await el('cycleRate').tap();
      assert.equal(await el('cycleRate').textContent(), '½×');
      await el('cycleRate').tap();
      await el('cycleRate').tap();
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    'Preview speed, live changes, range playback, project and GLB timing, and touch controls passed.',
  );
} finally {
  await browser.close();
}
