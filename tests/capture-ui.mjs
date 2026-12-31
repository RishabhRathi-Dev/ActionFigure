import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { validateBytes } from 'gltf-validator';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { liveOrigin, siteBase } from '../scripts/pages-base.mjs';

await mkdir('build/screens', { recursive: true });
const browser = await chromium.launch({
  downloadsPath: resolve('build/downloads'),
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-gpu-compositing',
    '--num-raster-threads=1',
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 0.75,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('INFO: Created TensorFlow Lite XNNPACK')) {
      errors.push(m.text());
      console.error(m.text().slice(0, 300));
    }
  });
  const port = process.env.AF_TEST_PAGES_PORT;
  const live = process.argv[2] === '--jump' && process.argv[3] === '--live';
  const root = live ? '.' : (process.argv[3] ?? '.');
  const url = live
    ? liveOrigin + siteBase
    : port
      ? `http://127.0.0.1:${Number(port)}${siteBase}`
      : pathToFileURL(resolve(root, 'ActionFigure.html')).href;
  // Only the initial Pages navigation may use HTTP. In particular, no
  // tracking inputs, model weights or WASM may travel over the network.
  let initial = true;
  await page.context().route(/^https?:/i, (route) => {
    const request = route.request();
    if (initial && request.isNavigationRequest() && request.method() === 'GET' && request.url() === url) {
      initial = false;
      return route.continue();
    }
    errors.push(request.url());
    return route.abort();
  });
  const response = await page.goto(url, { timeout: 60000 });
  if (live) {
    assert.equal(response.status(), 200);
    assert.equal(page.url(), url);
  }
  if (live || port) {
    const revision = await page.locator('meta[name="actionfigure-revision"]').getAttribute('content');
    assert.equal(revision, process.env.STUDIO_REVISION ?? 'local', 'Unexpected Studio revision');
  }
  const $ = (id) => page.locator('#' + id);
  const click = (id) => $(id).click();
  const status = () => $('captureStatus').textContent();
  const extended = process.argv[2] === '--long';
  async function save(button, filename) {
    const waiter = page.waitForEvent('download');
    await click(button);
    const download = await waiter;
    await download.saveAs(filename);
    return readFile(filename);
  }
  // Record a local, moving two-marker clip. Optional image exercises the
  // automatic detector with a licensed test photo provided by the caller.
  async function record(photo) {
    const bytes = await page.evaluate(async (src) => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      const image = new Image();
      if (src) {
        image.src = src;
        await image.decode();
      }
      const stream = canvas.captureStream(30);
      const chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((resolve) => {
        recorder.onstop = resolve;
      });
      recorder.start();
      for (let i = 0; i < 28; i++) {
        ctx.fillStyle = '#131b26';
        ctx.fillRect(0, 0, 640, 360);
        const a = Math.sin((2 * Math.PI * i) / 28);
        if (src) ctx.drawImage(image, 35 + 8 * a, 0, 570, 360);
        else
          for (const [x, y, color] of [
            [215, 180, '#55fff0'],
            [415, 180 - 32 * a, '#ff9b22'],
          ]) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#111';
            ctx.fillRect(x - 2, y - 2, 4, 4);
          }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      recorder.stop();
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    }, photo);
    return { name: 'take.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) };
  }
  async function load(file) {
    await $('captureFile').setInputFiles(file);
    await page.waitForFunction(
      () =>
        document.querySelector('#captureStatus').dataset.state === 'error' ||
        (!document.querySelector('#captureScrub').disabled &&
          !document.querySelector('#captureVideo').seeking),
    );
    assert.equal(await $('captureFileName').textContent(), file.name, await status());
  }
  async function run(task) {
    await click(task);
    await page.waitForFunction(() => document.querySelector('#captureStop').hidden, null, {
      timeout: extended ? 240000 : 45000,
    });
    console.log(await status());
    assert.notEqual(await $('captureStatus').getAttribute('data-state'), 'error', await status());
  }
  async function checkGuide(title, parent) {
    await $('guide').waitFor();
    assert.equal(await $('guideStatus').textContent(), title);
    assert.ok(await $('guideGo').isHidden());
    await page.keyboard.press('Escape');
    await $('guide').waitFor({ state: 'hidden' });
    assert.ok(await $(parent).isVisible());
  }
  async function mark(x, y) {
    const box = await $('captureCanvas').boundingBox();
    return [box.x + (x / 640) * box.width, box.y + (y / 360) * box.height];
  }
  async function checkProfileWalk() {
    const camera = $('captureCamera');
    assert.equal(await camera.inputValue(), 'auto');
    assert.ok(await camera.isVisible());
    const control = page.getByRole('checkbox', { name: 'Recover side-view walk' });
    assert.ok(await control.isChecked());
    assert.equal(await control.getAttribute('aria-describedby'), 'captureProfileWalkHint');
    assert.match(await $('captureProfileWalkHint').textContent(), /alternating steps.*arm swing/);
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      const row = $('captureProfileWalkRow');
      await row.locator('label').click();
      assert.ok(!(await control.isChecked()));
      const box = await row.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 390, 'Side-view controls must fit a phone screen');
      await control.press('Space');
      assert.ok(await control.isChecked());
    } finally {
      await page.setViewportSize(viewport);
    }
    for (const method of ['upper', 'side', 'front']) {
      await $('captureMode').selectOption(method);
      assert.ok(await $('captureProfileWalkRow').isHidden());
      assert.ok(await camera.isHidden());
      if (method === 'side') assert.match(await $('captureMethodInfo').textContent(), /one bone.*Full body/);
    }
    await $('captureMode').selectOption('body');
    assert.ok(await control.isChecked());
  }
  async function checkVideoMotion(name, start, count, sample) {
    const cursor = await $('captureVideo').evaluate((v) => v.currentTime);
    await click('captureMotion');
    await $('recording').waitFor();
    assert.equal(await $('recordingTitle').textContent(), name + ' · Video motion');
    assert.ok(await $('recordingVideo').isVisible());
    assert.equal(await $('recordingSave').textContent(), 'Save video motion');
    const [videoFile] = await Promise.all([page.waitForEvent('download'), click('recordingSave')]);
    assert.equal(videoFile.suggestedFilename(), name + '.afvideo');
    await videoFile.saveAs('build/split.afvideo');
    assert.equal(await $('recordingExport').textContent(), 'Export motion GLB');
    assert.equal(await $('recordingScrub').getAttribute('max'), String(count - 1));
    assert.doesNotMatch(await $('recordingStatus').textContent(), /supported landings|mm peak error/);
    assert.match(await $('recordingStatus').textContent(), /Physics corrected/);
    assert.equal(await $('recordingCompare').textContent(), 'Show original');
    await page.waitForFunction(() => document.querySelector('#recordingScrub').valueAsNumber > 0);
    // Check the actual video decoder's playhead, including the second
    // take's offset into the source. The hidden editor cursor must stay put.
    async function aligned(i) {
      await page.waitForFunction(
        ({ i, time }) => {
          const v = document.querySelector('#recordingVideo');
          return (
            v.paused &&
            !v.seeking &&
            v.readyState >= 2 &&
            Math.abs(v.currentTime - time) < 0.002 &&
            document.querySelector('#recordingScrub').valueAsNumber === i &&
            document.querySelector('#recordingStats').textContent.includes('Sample ' + (i + 1) + ' /')
          );
        },
        { i, time: start + i / 12 },
      );
    }
    await $('recordingScrub').fill(String(sample));
    await aligned(sample);
    await click('recordingNext');
    await aligned(sample + 1);
    await click('recordingPrev');
    await aligned(sample);
    await click('recordingCompare');
    await page.waitForFunction(() => !document.querySelector('#recordingGhost').hasAttribute('hidden'));
    await aligned(sample);
    await click('recordingCompare');
    if (!start) {
      const follow = $('recordingFollow');
      assert.equal(await follow.getAttribute('aria-pressed'), 'false');
      await follow.click();
      assert.equal(await follow.getAttribute('aria-pressed'), 'true');
      await aligned(sample);
      await follow.click();
      await page.screenshot({ path: 'build/screens/jump-video-motion.png' });
      await click('recordingSource');
      assert.ok(await $('recordingVideo').isHidden());
      await click('recordingSource');
      await click('recordingFit');
      await aligned(sample);
      const [file] = await Promise.all([page.waitForEvent('download'), click('recordingExport')]);
      assert.equal(file.suggestedFilename(), name + '-Motion.glb');
      const bytes = await readFile(await file.path());
      await writeFile('build/split.glb', bytes);
      assert.equal((await validateBytes(new Uint8Array(bytes))).issues.numErrors, 0);
      const jsonEnd = 20 + bytes.readUInt32LE(12);
      const glb = JSON.parse(bytes.toString('utf8', 20, jsonEnd));
      assert.match(glb.animations[0].name, /Video motion/);
      assert.equal(glb.accessors[0].count, count);
      assert.equal(glb.accessors[0].max[0], (count - 1) / 12);
      // The fixture rises at 1.6 seconds. Verify the exported pelvis
      // follows that action independently of the in-place simulation.
      const pelvis = jsonEnd + 8 + glb.bufferViews[glb.accessors[1].bufferView].byteOffset;
      const y = (i) => bytes.readFloatLE(pelvis + 12 * i + 4);
      assert.ok(y(sample) > y(0) + 0.08, 'Missing jump in exported video motion');
    }
    // A live take should round-trip through the real editor without
    // discarding its split, retracking the film or flattening a jump.
    await click('recordingEdit');
    assert.ok(await $('recording').isHidden(), await $('recordingStatus').textContent());
    await $('clipExit').waitFor();
    assert.ok(await $('capture').isHidden());
    assert.equal(await $('scrub').getAttribute('aria-valuenow'), String(sample));
    assert.equal(await $('scrub').getAttribute('aria-valuemax'), String(count - 1));
    assert.equal(await $('clipName').textContent(), name);
    if (!start) {
      const [baked] = await Promise.all([page.waitForEvent('download'), click('export')]);
      assert.deepEqual(await readFile(await baked.path()), await readFile('build/split.glb'));
      await page.screenshot({ path: 'build/screens/jump-editor.png' });
    }
    await click('clipSource');
    await $('capture').waitFor();
    assert.equal(await $('captureName').inputValue(), name);
    assert.equal(await page.locator('#captureTake option').count(), 2);
    await page.waitForFunction(() => !document.querySelector('#recordingVideo').hasAttribute('src'));
    assert.equal(await $('captureVideo').evaluate((v) => v.currentTime), cursor);
  }
  async function checkTakes() {
    async function seek(seconds) {
      await $('captureScrub').fill(String(seconds));
      await page.waitForFunction((t) => {
        const video = document.querySelector('#captureVideo');
        return !video.seeking && Math.abs(video.currentTime - t) < 0.01;
      }, seconds);
    }
    async function rename(value) {
      await $('captureName').fill(value);
      await $('captureName').blur();
    }
    const count = () => page.locator('#captureTake option').count();
    await $('captureWorkflow').selectOption('video');
    await rename('First strike');
    await seek(2.5);
    await click('captureSplit');
    assert.equal(await count(), 2);
    assert.equal(await $('captureIn').inputValue(), '2.5');
    assert.equal(await page.locator('#captureMarks span').count(), 0);
    await rename('Recovery');
    assert.ok(await $('captureProfileWalk').isChecked());
    await $('captureCamera').selectOption('fixed');
    await $('captureProfileWalkRow').locator('label').click();
    assert.ok(!(await $('captureProfileWalk').isChecked()));
    assert.equal(await $('captureCamera').inputValue(), 'fixed');
    await checkVideoMotion('Recovery', 2.5, 13, 5);
    await page
      .locator('label')
      .filter({ has: $('captureCorrect') })
      .click();
    await click('captureMotion');
    await $('recording').waitFor();
    assert.ok(await $('recordingCompare').isHidden());
    assert.doesNotMatch(await $('recordingStatus').textContent(), /Physics corrected/);
    await click('recordingClose');
    await $('captureWorkflow').selectOption('stationary');
    await $('captureBlend').fill('50');
    assert.ok(!(await $('captureAutoTune').isChecked()));
    await run('captureTuneAll');
    assert.match(await status(), /1 ready · 0 to review · 1 manual or untracked/);
    assert.match(await page.locator('#captureTake option').first().textContent(), /Ready/);
    assert.equal(await $('captureBlend').inputValue(), '50');
    await click('capturePreviewTake');
    await $('recording').waitFor();
    assert.ok(await $('recordingReference').isHidden());
    assert.match(await $('recordingTitle').textContent(), /Recovery · Tracked poses/);
    assert.ok(await $('recordingSave').isHidden());
    assert.ok(await $('recordingCompare').isHidden());
    assert.match(await $('recordingTime').textContent(), /1\.00 s/);
    const [file] = await Promise.all([page.waitForEvent('download'), click('recordingExport')]);
    assert.equal(file.suggestedFilename(), 'Recovery-Raw.glb');
    assert.equal(
      (await validateBytes(new Uint8Array(await readFile(await file.path())))).issues.numErrors,
      0,
    );
    await click('recordingEdit');
    assert.ok(await $('recording').isHidden(), await $('recordingStatus').textContent());
    await $('clipSource').waitFor();
    assert.match(await $('clipSummary').textContent(), /1\.00 s/);
    await click('clipSource');
    await $('captureTake').selectOption('0');
    assert.ok(await $('captureProfileWalk').isChecked());
    assert.ok(await $('captureCorrect').isChecked());
    assert.equal(await $('captureCamera').inputValue(), 'auto');
    assert.ok(await $('captureAutoTune').isChecked());
    assert.match(await $('captureTuningInfo').textContent(), /Settings kept/);
    assert.equal(await $('captureName').inputValue(), 'First strike');
    assert.equal(await $('captureBlend').inputValue(), '65');
    assert.equal(await $('captureOut').inputValue(), '2.5');
    assert.equal(await page.locator('#captureMarks span').count(), 1);
    await $('captureWorkflow').selectOption('video');
    await checkVideoMotion('First strike', 0, 31, 19);
    console.log('Video motion playback, split timing, stepping, comparison and jump GLB passed.');
    // An intentional timing conflict must leave unsolved playback available.
    await $('captureWorkflow').selectOption('stationary');
    await seek(1.85);
    await click('captureMark');
    await click('captureSolve');
    await $('captureStop').waitFor({ state: 'hidden' });
    assert.equal(await $('captureStatus').getAttribute('data-state'), 'error');
    assert.ok(await $('captureApply').isDisabled());
    await click('capturePreviewTake');
    await $('recording').waitFor();
    assert.match(await $('recordingStats').textContent(), /Tracked poses/);
    await click('recordingClose');
    await click('captureClearJumps');
    await click('captureDetect');
    await run('captureSolve');
    await click('captureApply');
    await $('recording').waitFor();
    assert.ok(await $('recordingCompare').isVisible());
    const [doc] = await Promise.all([page.waitForEvent('download'), click('recordingSave')]);
    assert.equal(doc.suggestedFilename(), 'First strike.afmotion.json');
    assert.equal(JSON.parse(await readFile(await doc.path())).track.seconds, 2.5);
    await click('recordingEdit');
    assert.ok(await $('recording').isHidden(), await $('recordingStatus').textContent());
    await $('clipSource').waitFor();
    assert.equal(await $('scrub').getAttribute('aria-valuemax'), '150');
    const [converted] = await Promise.all([page.waitForEvent('download'), click('save')]);
    assert.equal(converted.suggestedFilename(), 'First strike.afvideo');
    await click('clipSource');
    await $('captureTake').selectOption('1');
    assert.ok(!(await $('captureProfileWalk').isChecked()));
    assert.equal(await $('captureCamera').inputValue(), 'fixed');
    assert.ok(!(await $('captureCorrect').isChecked()));
    assert.equal(await $('captureBlend').inputValue(), '50');
    assert.ok(!(await $('captureAutoTune').isChecked()));
    await page
      .locator('label')
      .filter({ has: $('captureAutoTune') })
      .click();
    await run('captureTuneAll');
    assert.match(await status(), /2 ready · 0 to review · 0 manual or untracked/);
    assert.ok(await $('captureApply').isEnabled());
    await click('captureAdd');
    assert.equal(await count(), 3);
    await click('captureRemove');
    assert.equal(await count(), 2);
    console.log('Split takes, independent settings, failed solve preview and named exports passed.');
  }
  async function checkDestinations() {
    const core = new Core(await readFile('build/studio.wasm'));
    const markerClip = await record(null);
    const clip = {
      name: 'Jump.webm',
      mimeType: 'video/webm',
      buffer: await readFile('fixtures/video/Jump.webm'),
    };
    for (const [species, [name, prop]] of rigs.entries()) {
      for (const custom of [false, true])
        for (const acting of [false, true]) {
          const take = custom ? newSkeleton(core, species, 'Edited ' + name, true) : fresh(species);
          take.acting = acting;
          if (custom) {
            take.design.bones.forEach((b, i) => (b.name = 'Joint ' + i));
            take.design.grip = take.design.bones.length;
            take.design.bones.push({
              name: 'Handle',
              parent: 2,
              source: -1,
              offset: [0.08, 0.04, 0.12],
              scale: 1,
              radius: 0.025,
              mass: 0.3,
            });
          }
          await $('file').setInputFiles({
            name: 'test.af.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(take)),
          });
          const target = take.design?.name ?? name;
          await page.waitForFunction(
            ([name, acting]) => {
              const title = document.getElementById('takeName').textContent;
              return title.includes(name) && title.includes('Walk cycle') !== acting;
            },
            [target, acting],
          );
          await click('videoCapture');
          assert.equal(await $('captureTarget').textContent(), target);
          assert.equal(await $('captureMode').inputValue(), 'body');
          assert.ok(await $('captureProfileWalk').isVisible());
          assert.ok(await $('captureProfileWalk').isChecked());
          assert.deepEqual(await $('captureMode').locator('option').allTextContents(), [
            'Upper body → ' + target,
            'Full body → ' + target,
            'Track bone · side view',
            'Track bone · front view',
          ]);
          assert.equal(await $('captureTurnsRow').isVisible(), species > 0);
          assert.ok(await $('captureEaseTurns').isChecked());
          assert.equal(await $('captureForelegsRow').isVisible(), species >= 2);
          assert.equal(await $('captureGripRow').isVisible(), acting);
          assert.equal(await $('captureGrip').inputValue(), 'rig');
          if (acting) await $('captureGrip').selectOption('track');
          if (custom && species >= 2) await $('captureForelegs').selectOption('arms');
          await $('captureRate').selectOption('12');
          await load(clip);
          await run('captureTrack');
          await click('captureMotion');
          await $('recording')
            .waitFor()
            .catch(async () => {
              throw new Error(await status());
            });
          const result = await $('recordingStatus').textContent();
          assert.match(result, /Physics corrected/);
          assert.equal(result.includes('Weapon tracked'), acting);
          await click('recordingCompare');
          await page.waitForFunction(() => !document.getElementById('recordingGhost').hasAttribute('hidden'));
          const bytes = await save(
            'recordingExport',
            'build/video-' + species + '-' + Number(custom) + '-' + Number(acting) + '.glb',
          );
          assert.equal((await validateBytes(new Uint8Array(bytes))).issues.numErrors, 0);
          const glb = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
          assert.equal(glb.animations[0].name, target + ' · Video motion');
          assert.equal(
            glb.nodes.length,
            (take.design ?? core.rigTemplate(species)).bones.length + Number(acting),
          );
          if (acting) assert.equal(glb.nodes.at(-1).name, 'Prop ' + prop);
          if (custom && acting)
            assert.ok(glb.nodes[take.design.grip].children.includes(glb.nodes.length - 1));
          await save('recordingSave', 'build/rig.afvideo');
          await click('recordingClose');
          for (const method of ['upper', 'side', 'front']) {
            await $('captureMode').selectOption(method);
            assert.equal(await $('captureWorkflow').inputValue(), 'video');
            assert.ok(await $('captureProfileWalkRow').isHidden());
            assert.ok(await $('captureCorrect').isChecked());
            if (method === 'side') {
              await load(markerClip);
              await $('captureBone').selectOption({ index: 1 });
              await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
              await page.mouse.click(...(await mark(215, 180)));
              await page.mouse.click(...(await mark(415, 180)));
              await run('captureTrack');
            }
            if (method === 'front' && acting) await $('captureMarkerTarget').selectOption('marker');
            assert.ok(await $('captureMotion').isEnabled());
            await click('captureMotion');
            await $('recording')
              .waitFor()
              .catch(async () => {
                throw new Error(await status());
              });
            const info = await $('recordingStatus').textContent();
            assert.match(info, /Physics corrected/);
            if (method === 'upper') assert.match(info, /Upper body/);
            if (method === 'front' && acting) assert.match(info, /Grip and tip markers/);
            const part = await save('recordingExport', 'build/method.glb');
            assert.equal((await validateBytes(new Uint8Array(part))).issues.numErrors, 0);
            assert.equal(
              JSON.parse(part.toString('utf8', 20, 20 + part.readUInt32LE(12))).animations[0].name,
              target + ' · Video motion',
            );
            await click('recordingClose');
          }
          await click('captureClose');
          await $('file').setInputFiles('build/rig.afvideo');
          await $('recording').waitFor();
          assert.deepEqual(await save('recordingExport', 'build/rig-restored.glb'), bytes);
          await click('recordingClose');
          console.log('Video target passed', target, acting ? prop : 'unloaded');
        }
    }
    assert.deepEqual(errors, []);
  }
  try {
    await $('rig5').waitFor({ timeout: 30000 });
    if (process.argv[2] === '--rigs') {
      await checkDestinations();
      await browser.close();
      process.exit(0);
    }
    if (port || live) {
      await click('help');
      await $('guideSearch').fill('video to rig');
      assert.equal(await $('guideStatus').textContent(), 'Video to rig');
      await page.keyboard.press('Escape');
    }
    // The full-video path keeps both endpoints, transports a marked
    // flight through the real physics worker and stops at the final pose.
    await click('videoCapture');
    assert.equal(await $('captureOutput').inputValue(), 'once');
    assert.equal(await $('captureMode').inputValue(), 'body');
    assert.equal(await $('captureRate').inputValue(), '30');
    assert.ok(await $('captureMotion').isDisabled());
    await checkProfileWalk();
    // Keep the original 12 Hz tracking and sampling checks reproducible.
    await $('captureRate').selectOption('12');
    // The extended fixture holds the opening pose for two minutes. Only
    // the last 3.5 seconds contain motion, beyond the old recording limit.
    const name = extended ? 'LongJump.webm' : 'Jump.webm';
    const jump = resolve(root, 'fixtures/video', name);
    await load({ name, mimeType: 'video/webm', buffer: await readFile(jump) });
    await click('captureHelp');
    await checkGuide('Video to rig', 'capture');
    assert.equal(await $('captureFileName').textContent(), name);
    await run('captureTrack');
    assert.equal(await page.locator('#captureMarks span').count(), 1);
    await page.locator('#captureMarks button').first().click();
    await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
    await page.locator('#captureMarks button').last().click();
    await click('captureMark');
    assert.equal(await page.locator('#captureMarks span').count(), 1);
    await click('captureDetect');
    assert.equal(await $('captureWorkflow').inputValue(), 'video');
    assert.ok(await $('captureSolve').isHidden());
    assert.ok(await $('captureApply').isHidden());
    await $('captureWorkflow').selectOption('stationary');
    assert.ok(await $('captureMotion').isHidden());
    assert.ok(await $('captureProfileWalkRow').isHidden());
    await run('captureSolve');
    assert.match(await status(), /1 \/ 1 supported landings/);
    await page.screenshot({ path: 'build/screens/jump-capture.png' });
    await click('captureApply');
    await $('recording').waitFor();
    assert.match(await $('recordingTitle').textContent(), /In-place simulation/);
    assert.equal(await $('recordingSave').textContent(), 'Save in-place test');
    await click('recordingCompare');
    await $('recordingJump').selectOption({ index: 1 });
    await page.waitForFunction(() =>
      document.querySelector('#recordingStats').textContent.includes('Airborne'),
    );
    const apexFrame = await $('recordingScrub').inputValue();
    await page.keyboard.press('F1');
    await checkGuide('Recording playback', 'recording');
    assert.equal(await $('recordingScrub').inputValue(), apexFrame);
    await page.screenshot({ path: 'build/screens/jump-air.png' });
    const stem = extended ? 'build/Extended' : 'build/Jump';
    const motion = JSON.parse(await save('recordingSave', stem + '.afmotion.json'));
    assert.equal(motion.track.seconds, extended ? 123.5 : 3.5);
    assert.equal(motion.track.rotations.length, (extended ? 1483 : 43) * 4 * motion.track.joints.length);
    assert.equal(motion.track.jumps.length, 1);
    assert.ok(Math.abs(motion.track.jumps[0].apex - (extended ? 121.6 : 1.6)) < 0.1);
    assert.ok(!JSON.stringify(motion).includes('webm'));
    const jumpGlb = await save('recordingExport', stem + '.glb');
    assert.equal((await validateBytes(new Uint8Array(jumpGlb))).issues.numErrors, 0);
    await click('recordingClose');
    if (!extended) await checkTakes();
    await click('captureClose');
    if (!extended) {
      await $('file').setInputFiles('build/split.afvideo');
      await $('recording').waitFor();
      assert.equal(await $('recordingTitle').textContent(), 'First strike · Video motion');
      assert.ok(await $('recordingReference').isHidden());
      assert.ok(await $('recordingCompare').isVisible());
      assert.deepEqual(
        await save('recordingExport', 'build/reopened.glb'),
        await readFile('build/split.glb'),
      );
      await click('recordingClose');
    }
    await $('file').setInputFiles(stem + '.afmotion.json');
    await $('recording').waitFor();
    if (extended) {
      await $('recordingJump').selectOption({ index: 1 });
      const apex = Number(await $('recordingScrub').inputValue());
      await click('recordingBack');
      assert.equal(Number(await $('recordingScrub').inputValue()), apex - 600);
      await page.keyboard.press('l');
      assert.equal(Number(await $('recordingScrub').inputValue()), apex);
      await click('recordingPlay');
    }
    await page.waitForFunction(
      () => document.querySelector('#recordingPlay').textContent === 'Replay',
      {},
      { timeout: 15000 },
    );
    assert.match(
      await $('recordingTime').textContent(),
      extended ? /0:02:03\.50 \/ 0:02:03\.50/ : /3\.50 \/ 3\.50/,
    );
    await click('recordingPlay');
    await page.waitForFunction(() => Number(document.querySelector('#recordingScrub').value) < 100);
    await click('recordingClose');
    assert.deepEqual(errors, []);
    console.log('Detected, solved, exported, reopened, held and replayed a full jump recording.');
    if (extended || process.argv[2] === '--jump') {
      await browser.close();
      process.exit(0);
    }
    // Use the visible wrist in the fixture to exercise aiming and undo.
    await click('act');
    await click('videoCapture');
    await load({ name, mimeType: 'video/webm', buffer: await readFile(jump) });
    await run('captureTrack');
    assert.equal(await $('captureGrip').inputValue(), 'rig');
    assert.ok(await $('captureAim').isHidden());
    await click('captureMotion');
    await $('recording').waitFor();
    assert.match(await $('recordingStatus').textContent(), /Weapon tracking off/);
    await click('recordingClose');
    await $('captureGrip').selectOption('track');
    await $('captureWeapon').selectOption('short');
    assert.ok(await $('captureAim').isVisible());
    // Capture retains the last take's switches when reopening the panel.
    if (!(await $('captureCorrect').isChecked()))
      await page
        .locator('label')
        .filter({ has: $('captureCorrect') })
        .click();
    await $('captureCanvas').click({ modifiers: ['Shift'], position: { x: 95, y: 60 } });
    assert.ok(await $('captureUndoAim').isVisible(), await status());
    const [savedAim] = await Promise.all([page.waitForEvent('download'), click('captureSaveAim')]);
    assert.equal(savedAim.suggestedFilename(), 'Weapon.afaim.json');
    const aim = await savedAim.path();
    await click('captureMotion');
    await $('recording').waitFor();
    assert.match(await $('recordingStatus').textContent(), /Physics corrected.*Weapon tracked/);
    await click('recordingClose');
    await click('captureUndoAim');
    assert.ok(await $('captureUndoAim').isHidden());
    await $('captureAimFile').setInputFiles(aim);
    await $('captureUndoAim').waitFor();
    await click('captureNextAim');
    await click('captureUndoAim');
    assert.ok(await $('captureUndoAim').isHidden());
    await $('captureGrip').selectOption('track-reverse');
    assert.ok(await $('captureAim').isVisible());
    await $('captureWeapon').selectOption('long');
    await click('captureMotion');
    await $('recording').waitFor();
    assert.match(await $('recordingStatus').textContent(), /Weapon tracked/);
    await click('recordingClose');
    await $('captureGrip').selectOption('hand');
    assert.ok(await $('captureAim').isHidden());
    await click('captureClose');
    await click('walk');
    console.log('Tracked weapon playback, direction edit, undo and grip controls passed.');
    const clip = await record(null);
    await writeFile('build/video-markers.webm', clip.buffer);
    await click('videoCapture');
    await $('captureOutput').selectOption('loop');
    await $('captureMode').selectOption('upper');
    await $('captureFile').setInputFiles({
      name: 'bad.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from('bad'),
    });
    await page.waitForSelector('#captureStatus[data-state=error]');
    assert.ok(await $('captureApply').isDisabled());
    await load(clip);
    await $('captureMode').selectOption('side');
    await $('captureBone').selectOption({ label: 'Head' });
    await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
    await page.mouse.click(...(await mark(215, 180)));
    await page.mouse.click(...(await mark(415, 180)));
    await run('captureTrack');
    assert.equal(await $('captureWorkflow').inputValue(), 'video');
    await click('captureMotion');
    await $('recording').waitFor();
    assert.equal(await $('recordingRepeat').textContent(), 'Loop');
    assert.match(await $('recordingStatus').textContent(), /One marked bone.*Physics corrected/);
    await click('recordingClose');
    await $('captureWorkflow').selectOption('stationary');
    assert.equal(await page.locator('#captureSamples button').count(), 16);
    await page.locator('#captureSamples button').first().click();
    await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
    await page.mouse.move(...(await mark(415, 180)));
    await page.mouse.down();
    await page.mouse.move(...(await mark(415, 178)));
    await page.mouse.up();
    await run('captureSolve');
    await page.locator('#captureSamples button').nth(4).click();
    await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
    await page.screenshot({ path: 'build/screens/markers.png' });
    await click('captureApply');
    assert.equal(await $('physicsTab').getAttribute('aria-pressed'), 'true');
    assert.equal(await $('play').getAttribute('aria-pressed'), 'true');
    const data = JSON.parse(await save('save', 'build/captured.af.json'));
    assert.equal(data.keys.length, 16);
    assert.equal(data.preview, 'physics');
    assert.ok(data.keys.some((k) => Math.hypot(...k.degrees) > 2));
    assert.ok(!JSON.stringify(data).includes('webm'));
    const glb = await save('export', 'build/captured.glb');
    assert.equal((await validateBytes(new Uint8Array(glb))).issues.numErrors, 0);
    await click('undo');
    await click('motionTab');
    assert.equal(await $('keyCount').textContent(), '0');
    console.log('Video marker tracking, physics playback, GLB, project and undo passed.');
    await click('videoCapture');
    await $('captureWorkflow').selectOption('stationary');
    const photo =
      process.argv[2] && process.argv[2] !== '--markers'
        ? 'data:image/jpeg;base64,' + (await readFile(process.argv[2])).toString('base64')
        : null;
    await load(photo ? await record(photo) : clip);
    await $('captureCount').selectOption({ label: '8' });
    await runDetection();
    async function runDetection() {
      await click('captureTrack');
      await page.waitForFunction(() => document.querySelector('#captureStop').hidden, null, {
        timeout: 45000,
      });
      console.log('Detector', await status());
      if (!photo) {
        assert.match(await status(), /shoulders/);
        assert.ok(await $('captureApply').isDisabled());
        return;
      }
      assert.equal(await page.locator('#captureSamples button').count(), 8);
      assert.ok(await $('captureApply').isEnabled(), await status());
      await run('captureSolve');
      await page.screenshot({ path: 'build/screens/person.png' });
      await click('captureApply');
      const human = JSON.parse(await save('save', 'build/person.af.json'));
      assert.ok(human.keys.length >= 32);
      await click('videoCapture');
    }
    // An original animated figure raises both arms and lowers them again.
    // Exercise the real detector without a network dependency or personal footage.
    const demo = resolve(root, 'fixtures/video/ArmRaise.webm');
    await $('captureWorkflow').selectOption('stationary');
    await load({ name: 'ArmRaise.webm', mimeType: 'video/webm', buffer: await readFile(demo) });
    await $('captureCount').selectOption({ label: '16' });
    await $('captureBlend').evaluate((el) => {
      el.value = '100';
      el.dispatchEvent(new Event('input'));
    });
    await run('captureTrack');
    await run('captureSolve');
    await page.locator('#captureSamples button').nth(8).click();
    await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
    await page.screenshot({ path: 'build/screens/arms.png' });
    await click('captureApply');
    const demoTake = JSON.parse(await save('save', 'build/ArmRaise.af.json'));
    const demoGlb = await save('export', 'build/ArmRaise.glb');
    assert.equal((await validateBytes(new Uint8Array(demoGlb))).issues.numErrors, 0);
    assert.equal(demoTake.preview, 'physics');
    assert.equal(demoTake.keys.length, 96);
    const core = new Core(await readFile('build/studio.wasm'));
    const trial = core.simulate(demoTake);
    const height = (step, wrist) =>
      trial.frames[step].joints[wrist].p.y - trial.frames[step].joints[wrist - 2].p.y;
    for (const wrist of [10, 19]) {
      assert.ok(
        height(0, wrist) < -0.2 &&
          height(60, wrist) > 0.05 &&
          height(113, wrist) < -0.2 &&
          height(120, wrist) < -0.2,
        'Wrist ' + wrist + ' did not rise above the shoulder and return',
      );
    }
    console.log('Automatic arm raise passed for both wrists after physics.');
    await click('videoCapture');
    await load(clip);
    await click('captureTrack');
    await click('captureStop');
    assert.ok(await $('captureApply').isDisabled());
    await page.keyboard.press('Escape');
    await $('capture').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('Offline pose detection and cancellation passed.');
    await mkdir('build/video-projects', { recursive: true });
    await writeFile('build/video-projects/ArmRaise.af.json', JSON.stringify(demoTake));
    for (let id = 0; id < 12; id++) {
      const species = Math.floor(id / 2),
        acting = Boolean(id % 2);
      await click('rig' + species);
      await click('motionTab');
      await click('reset');
      await click(acting ? 'act' : 'walk');
      await click('videoCapture');
      await load(clip);
      await $('captureMode').selectOption('side');
      await $('captureWorkflow').selectOption('stationary');
      await $('captureCount').selectOption({ label: '12' });
      await $('captureBone').selectOption({ label: 'Head' });
      await $('captureBlend').evaluate((el) => {
        el.value = '35';
        el.dispatchEvent(new Event('input'));
      });
      await page.waitForFunction(() => !document.querySelector('#captureVideo').seeking);
      await page.mouse.click(...(await mark(215, 180)));
      await page.mouse.click(...(await mark(415, 180)));
      await run('captureTrack');
      await run('captureSolve');
      assert.equal(await $('captureStatus').getAttribute('data-state'), 'ok', await status());
      await click('captureApply');
      await click('play');
      const result = JSON.parse(await save('save', 'build/video-projects/' + id + '.af.json'));
      assert.equal(result.preview, 'physics');
      assert.equal(result.species, species);
      assert.equal(result.acting, acting);
      assert.equal(result.keys.length, 12);
      assert.ok(result.keys.some((k) => Math.hypot(...k.degrees) > 1));
    }
    assert.deepEqual(errors, []);
    console.log('Video to physics passed for six rigs, empty and loaded.');
  } catch (error) {
    console.error(await status());
    await page.screenshot({ path: 'build/screens/video-error.png' });
    throw error;
  }
} finally {
  await browser.close();
}
