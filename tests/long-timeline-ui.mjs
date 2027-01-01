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
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  offline: true,
  acceptDownloads: true,
});
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (dialog) => dialog.accept());
const el = (id) => page.locator('#' + id);
const click = (id) => el(id).click();
const scrub = el('scrub');
const point = page.locator('#tracks .clipPoint');
const ready = () => page.locator('#clipActions[aria-busy=false]').waitFor();
const number = async (id) => Number((await el(id).textContent()).replaceAll(',', ''));
async function enter(id, value) {
  await click(id);
  await el('frameValue').fill(String(value));
  await el('frameValue').press('Enter');
  await el('frameValue').waitFor({ state: 'hidden' });
}

async function size(count) {
  await ready();
  assert.equal(await number('intervalCount'), count);
  assert.equal(await scrub.getAttribute('aria-valuemax'), String(count - 1));
  assert.ok((await el('ticks').locator('span').count()) <= 9, 'Tick count must stay bounded');
}

// Frame labels start at 1. The timeline slider, key data and exported
// samples stay zero-based, regardless of zoom or recording duration.
async function view(first, span, playhead) {
  assert.equal(await scrub.getAttribute('data-clip-start'), String(first));
  assert.equal(await scrub.getAttribute('data-clip-span'), String(span));
  assert.equal(await scrub.getAttribute('aria-valuenow'), String(playhead));
  assert.equal(await number('step'), playhead + 1);
  const labels = await el('ticks').locator('span').allTextContents();
  assert.equal(Number(labels[0]), first + 1);
  assert.equal(Number(labels.at(-1)), first + span + 1);
  const cursor = await el('cursor').evaluate((e) => parseFloat(e.style.left));
  assert.ok(Math.abs(cursor - (100 * (playhead - first)) / span) < 0.001);
  assert.equal(await el('massCurve').getAttribute('viewBox'), '0 0 ' + Math.min(240, span) + ' 16');
}

try {
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor();
  await click('home');
  assert.ok(await el('timelineZoom').isHidden());
  await enter('intervalCount', 4321);
  await size(4321);
  await enter('step', 4321);
  await view(0, 4320, 4320);
  await click('clipExit');
  assert.ok(await el('timelineZoom').isHidden());
  assert.equal(await number('intervalCount'), 120);

  await click('newMotion');
  await size(601);
  await enter('step', 301);
  await scrub.hover();
  await page.mouse.wheel(0, -100);
  await page.locator('#scrub[data-clip-span="300"]').waitFor();
  await view(150, 300, 300);
  await click('timelineZoomOut');
  await view(0, 600, 300);
  await click('extendFrames');
  await size(1201);
  await click('undo');
  await size(601);
  await click('redo');
  await size(1201);
  await enter('intervalCount', 2109);
  await size(2109);
  await click('undo');
  await size(1201);
  await click('clipExit');

  await el('motionDuration').selectOption('1800');
  await click('newMotion');
  await size(108001);
  await enter('step', 100001);
  await view(0, 108000, 100000);
  await click('addKey');
  assert.equal(await point.getAttribute('data-step'), '100000');
  const thumbnail = page.locator('#poseCards .poseCard');
  assert.equal(await thumbnail.locator('.poseNumber').textContent(), '100001');
  await thumbnail.click();
  await page.keyboard.press('.');
  assert.equal(await point.getAttribute('data-step'), '100001');
  await click('undo');
  await thumbnail.click();
  await view(0, 108000, 100000);
  for (let i = 0; i < 16 && (await el('timelineZoomIn').isEnabled()); i++) await click('timelineZoomIn');
  await view(99994, 12, 100000);
  assert.equal(await page.locator('#tracks .strip').count(), 2);
  for (const bar of await page.locator('#tracks .strip').all())
    assert.equal(await bar.getAttribute('data-start'), '99994');
  const rect = await scrub.boundingBox();
  await scrub.click({ position: { x: rect.width * 0.75, y: rect.height / 2 } });
  await view(99994, 12, 100003);
  // A one-frame drag in the zoomed view must not scale to the full 30 minutes.
  const key = await point.boundingBox();
  const x = key.x + key.width / 2,
    y = key.y + key.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + rect.width / 12, y, { steps: 4 });
  await page.mouse.up();
  assert.equal(await point.getAttribute('data-step'), '100001');
  await click('undo');
  assert.equal(await point.getAttribute('data-step'), '100000');
  await click('redo');
  assert.equal(await point.getAttribute('data-step'), '100001');
  await scrub.press('End');
  await view(107988, 12, 108000);
  assert.equal(await point.count(), 0);
  await click('home');
  await view(0, 12, 0);
  await scrub.press('PageDown');
  await view(0, 12, 12);
  await scrub.press('ArrowRight');
  await view(7, 12, 13);
  await click('timelineFit');
  await view(0, 108000, 13);

  const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
  assert.match(file.suggestedFilename(), /\.afvideo$/);
  const buffer = await readFile(await file.path());
  await click('clipExit');
  assert.equal(await scrub.getAttribute('data-clip-span'), null);
  await el('file').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer,
  });
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('100001');
  await click('recordingEdit');
  await size(108001);
  await view(0, 108000, 100001);
  assert.equal(await point.getAttribute('data-step'), '100001');
  await page.setViewportSize({ width: 390, height: 844 });
  await click('timelineZoomIn');
  await view(54000, 54000, 100001);
  const labels = await page.locator('#ticks span:visible').evaluateAll((items) =>
    items.map((item) => {
      const { left, right } = item.getBoundingClientRect();
      return [left, right];
    }),
  );
  assert.ok(labels.length >= 3);
  for (let i = 1; i < labels.length; i++)
    assert.ok(labels[i - 1][1] < labels[i][0], 'Overlapping frame numbers on mobile');
  await click('timelineFit');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(
    'Long clip resizing, absolute frame entry, zoom, key retiming, navigation and reopening passed.',
  );
} finally {
  await browser.close();
}
