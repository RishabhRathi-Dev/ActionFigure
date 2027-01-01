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
    offline: true,
    acceptDownloads: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const core = new Core(await readFile('build/studio.wasm'));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const label = (id) => el(id).textContent();
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const angle = async () => Number(await el('axis1').inputValue());
  const slider = el('blendAmount');
  const panel = el('breakdown');
  const left = 9,
    right = 18;

  async function save(clip) {
    if (clip) await page.locator('#clipActions[aria-busy=false]').waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), click('save')]);
    const file = await readFile(await download.path());
    return clip ? (await openVideoMotion(core, new Blob([file]))).sequence.editorKeys : JSON.parse(file).keys;
  }

  // The projected hand ring follows the real elbow rotation even when
  // the inspector is displaying the other arm's channels.
  async function hand(joint) {
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const box = await page.locator('#motionGuides .autoHandle[data-joint="' + joint + '"]').boundingBox();
    assert.ok(box, 'Missing hand ' + joint);
    return [box.x + box.width / 2, box.y + box.height / 2];
  }
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  async function exercise(clip) {
    const number = (i) => i + Number(clip);
    async function frame(i) {
      await click('step');
      await el('frameValue').fill(String(number(i)));
      await el('frameValue').press('Enter');
      assert.equal(await step(), i);
    }
    await click('poseTab');
    for (const [i, sign] of [
      [12, -1],
      [52, 1],
    ]) {
      await frame(i);
      for (const [joint, value] of [
        [left, -20],
        [right, 40],
      ]) {
        await el('joint').selectOption(String(joint));
        await el('axis1').fill(String(value * sign));
      }
    }
    const original = await save(clip);
    assert.equal(original.length, 4);
    assert.equal(await el('joint').inputValue(), String(right));
    assert.equal(await page.locator('#poseCards .poseCard').count(), 2);
    await frame(32);
    const neutral = await hand(11);
    await frame(52);

    // From the final key, Blend should offer the preceding open gap.
    // Preview both endpoints, then limit the effect to the right elbow.
    await click('blendPoses');
    await panel.waitFor();
    assert.equal(await step(), 32);
    assert.equal(await label('blendFrame'), 'Frame ' + number(32));
    assert.equal(await label('blendCount'), '2 rotations');
    assert.equal(await slider.inputValue(), '50');
    assert.equal(await label('blendFrom'), String(number(12)));
    assert.equal(await label('blendTo'), String(number(52)));
    await click('blendFrom');
    assert.equal(await angle(), -40);
    const from = await hand(20);
    const ghosts = page.locator('#motionGuides .onionLabel');
    assert.deepEqual(await ghosts.allTextContents(), ['‹ Key ' + number(12), 'Key ' + number(52) + ' ›']);
    assert.equal(await el('onions').getAttribute('aria-pressed'), 'false');
    await click('blendTo');
    assert.equal(await angle(), 40);
    assert.ok(distance(from, await hand(20)) > 5, 'The preview did not move the right arm');
    assert.ok(distance(neutral, await hand(11)) > 1, 'The preview did not move the left arm');
    await click('blendScope');
    assert.equal(await label('blendCount'), '1 rotation');
    assert.ok(
      distance(neutral, await hand(11)) < 0.5,
      'The unselected arm failed to return to its original pose',
    );
    await slider.fill('75');
    assert.equal(await angle(), 20);
    await slider.press('Escape');
    assert.ok(await panel.isHidden());
    await hand(20);
    assert.deepEqual(await ghosts.allTextContents(), ['', '']);
    assert.equal(await step(), 52);
    assert.equal(await angle(), 40);
    assert.deepEqual(await save(clip), original);

    async function verify(i, turns) {
      assert.ok(await panel.isHidden());
      assert.equal(await step(), i);
      const keys = await save(clip);
      assert.deepEqual(
        keys.filter((k) => k.step !== i),
        original,
      );
      assert.equal(keys.length, original.length + turns.length);
      for (const [joint, pitch] of turns) {
        const key = keys.find((k) => k.step === i && k.joint === joint);
        assert.ok(key);
        const [x, y, z] = key.degrees;
        assert.ok(Math.hypot(x, y - pitch, z) < 1e-6, JSON.stringify(key));
      }
      await click('undo');
      assert.deepEqual(await save(clip), original, 'A breakdown should take exactly one Undo');
    }

    // B honours the playhead when it already sits between keys. Keyboard
    // edits belong to the slider and must not seek or trigger transport.
    await frame(22);
    await page.keyboard.press('b');
    await panel.waitFor();
    assert.equal(await slider.inputValue(), '25');
    await slider.press('ArrowRight');
    assert.equal(await slider.inputValue(), '26');
    assert.equal(await step(), 22);
    await click('blendScope');
    await slider.fill('75');
    await slider.press('Enter');
    await verify(22, [[right, 20]]);

    // Each new session starts with both shared rotations. Committing by
    // button must persist both in the draft or the sampled motion file.
    await frame(32);
    await click('blendPoses');
    assert.equal(await label('blendCount'), '2 rotations');
    await slider.fill('25');
    await click('blendApply');
    await verify(32, [
      [left, 10],
      [right, -20],
    ]);
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor({ timeout: 30000 });
  await exercise(false);
  await el('motionDuration').selectOption('2');
  await click('newMotion');
  await el('clipExit').waitFor();
  await exercise(true);
  assert.deepEqual(errors, []);
  console.log(
    'Blend preview, cancellation, bone scope, saved rotations and Undo passed on drafts and clips.',
  );
} finally {
  await browser.close();
}
