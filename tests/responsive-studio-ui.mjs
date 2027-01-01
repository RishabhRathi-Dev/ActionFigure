import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  downloadsPath: resolve('build/downloads'),
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-gpu-compositing',
    '--num-raster-threads=1',
  ],
});

async function studio(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true, hasTouch: true });
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(error.message));
  const el = (id) => page.locator('#' + id);
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const size = width + '×' + height;

  // Playwright scrolls before tapping. Check hit targets first to catch
  // controls stranded below the fold or underneath the sticky timeline.
  async function reachable(selector) {
    const targets = await page.locator(selector).evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height, right, bottom } = node.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        const inside = x >= -1 && y >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1;
        return {
          name: node.id || node.title || node.textContent,
          usable: inside && width > 0 && height > 0 && node.contains(hit),
          coveredBy: hit?.id || hit?.nodeName,
          box: [x, y, width, height].map(Math.round),
        };
      }),
    );
    assert.ok(targets.length, size + ': missing ' + selector);
    for (const target of targets) assert.ok(target.usable, size + ': ' + JSON.stringify(target));
  }
  async function tap(id) {
    await reachable('#' + id);
    await el(id).tap();
    await render();
  }
  async function controls() {
    await reachable('#expand, #play, #scrub, #save, #poseStripToggle, #step, #intervalCount');
    await reachable('#motionTools button:enabled:visible');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, size);
    const view = await el('view').boundingBox();
    const footer = await page.locator('footer').boundingBox();
    const scrub = await el('scrub').boundingBox();
    assert.ok(scrub.width >= width * 0.4, size + ': transport squeezed out the timeline');
    assert.ok(view.y + view.height <= footer.y + 1, size + ': timeline obscures viewport');
    assert.ok(Math.abs(footer.y + footer.height - height) <= 1, size + ': space below timeline');
    return view;
  }
  async function focus() {
    await tap('expand');
    assert.equal(await el('expand').getAttribute('aria-pressed'), 'true');
    const view = await controls();
    const footer = await page.locator('footer').boundingBox();
    assert.equal(view.width, width, size + ': Focus left a sidebar open');
    assert.ok(Math.abs(view.y + view.height - footer.y) <= 1, size + ': Focus wasted stage height');
  }

  async function saveFeedback() {
    const download = page.waitForEvent('download', { timeout: 30000 });
    await tap('save');
    assert.match(await el('notice').innerText(), /Downloads/);
    const visible = await el('notice').evaluate((notice) => {
      const toast = notice.getBoundingClientRect();
      const stage = document.getElementById('view').getBoundingClientRect();
      return (
        toast.width > 0 &&
        toast.left >= stage.left &&
        toast.top >= stage.top &&
        toast.right <= stage.right &&
        toast.bottom <= stage.bottom &&
        [
          ...document.querySelectorAll(
            '#motionGuides .autoHandle, #motionTools button, #flightSteps button, #jumpArc [data-handle]',
          ),
        ].every((ring) => {
          const b = ring.getBoundingClientRect();
          const x = b.x + b.width / 2;
          const y = b.y + b.height / 2;
          return x < toast.left || x > toast.right || y < toast.top || y > toast.bottom;
        })
      );
    });
    await download;
    assert.ok(visible, size + ': save status clipped or hiding a pose handle');
  }
  async function feetClear() {
    const phases = await el('flightSteps').boundingBox();
    for (const joint of [6, 15]) {
      const pad = await page.locator('#motionGuides .autoHandle[data-joint="' + joint + '"]').boundingBox();
      assert.ok(
        pad.x + pad.width < phases.x ||
          pad.x > phases.x + phases.width ||
          pad.y + pad.height < phases.y ||
          pad.y > phases.y + phases.height,
        size + ': jump controls hiding foot ' + joint,
      );
    }
  }

  try {
    await page.goto(pathToFileURL(resolve('ActionFigure.html')).href);
    await el('rig5').waitFor();
    await render();
    const initial = await controls();
    const shortLandscape = height < width && width <= 680;
    if (!shortLandscape) await reachable('#newMotion, #motionDuration');
    if (height >= 550) assert.ok(initial.height > 245, size + ': viewport too short to pose');
    if (width < height) await saveFeedback();
    await focus();
    await tap('play');
    assert.equal(await el('play').getAttribute('aria-pressed'), 'true');
    await tap('play');
    await tap('poseStripToggle');
    await controls();
    await tap('poseStripToggle');
    await tap('expand');
    if (shortLandscape) await el('newMotion').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await tap('newMotion');
    await page.locator('#clipActions[aria-busy=false]').waitFor();
    await controls();
    if (!shortLandscape) await reachable('#clipExit');
    await focus();
    await tap('expand');
    if (shortLandscape) await el('clipExit').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await tap('clipExit');
    await page.evaluate(() => window.scrollTo(0, 0));
    await render();

    // Keying a jump adds both a phase strip and an interactive profile.
    // Neither should resize the stage or hide the selection toolbar.
    // At step 16 a small hop lands on a higher part of the walk cycle,
    // bringing the rise and landing targets close together.
    await tap('step');
    await el('frameValue').fill('16');
    await page.keyboard.press('Enter');
    await render();
    const root = await page.locator('#motionGuides .autoHandle[data-joint="0"]').boundingBox();
    const x = root.x + root.width / 2;
    const y = root.y + root.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 22, { steps: 6 });
    await page.mouse.up();
    await el('jumpArc').waitFor();
    await render();
    assert.deepEqual(await controls(), initial, size + ': stage jumped after keying');
    await reachable('#boneToggle, #boneChain, #flightSteps button:visible');
    await reachable('#jumpArc [data-handle]');
    if (width > height) {
      await saveFeedback();
      await el('camera').selectOption('side');
      await el('flightSteps').getByRole('button', { name: 'Absorb' }).tap();
      await render();
      await feetClear();
    }
    await focus();
    await reachable('#boneToggle, #boneChain, #flightSteps button:visible');
    if (width > height) await feetClear();
    await tap('undo');
    await el('jumpArc').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('Responsive studio passed at ' + size);
  } finally {
    await page.close();
  }
}

try {
  await studio(320, 568);
  await studio(320, 540);
  await studio(390, 844);
  await studio(844, 390);
  await studio(568, 320);
} finally {
  await browser.close();
}
