import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core, steps } from '../apps/studio/core.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  downloadsPath: resolve('build/downloads'),
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});
try {
  const desktop = { width: 1440, height: 900 };
  const page = await browser.newPage({
    viewport: desktop,
    hasTouch: true,
    offline: true,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const radius = el('pathFalloff');
  const seconds = async () => Number(await radius.inputValue());
  const shape = () => el('falloffShape').getAttribute('data-shape');
  const overlay = page.locator('#motionGuides .pathInfluence');
  const range = () => page.locator('#motionGuides .pathExtent').textContent();
  const ruler = () => page.locator('#pathSpan path').getAttribute('d');
  const influence = () => overlay.evaluate((node) => node.getBBox().width);
  const marker = (joint, at) =>
    page.locator('#motionGuides .pathHandle[data-joint="' + joint + '"][data-step="' + at + '"]');
  async function centre(locator) {
    const box = await locator.boundingBox();
    assert.ok(box?.width && box.height, 'Missing ' + locator);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function save() {
    const [download] = await Promise.all([page.waitForEvent('download'), click('save')]);
    const bytes = await readFile(await download.path());
    if (download.suggestedFilename().endsWith('.afvideo'))
      return (await openVideoMotion(core, new Blob([bytes]))).sequence;
    return JSON.parse(bytes);
  }
  async function enter(id, n) {
    await click(id);
    await el('frameValue').fill(String(n));
    await el('frameValue').press('Enter');
    await render();
  }
  function samples(source) {
    if (source.track) {
      const curve = compileClipKeys(source, source.editorKeys ?? []);
      return Array.from({ length: steps }, (_, i) => curve.pose(i, true).joints);
    }
    core.load(source);
    return Array.from({ length: steps }, (_, i) => core.sample(i / steps).joints);
  }
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor({ timeout: 30000 });
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  await click('poseTab');
  const draft = await save();
  const walk = samples(draft);
  const hand = walk[0].findIndex((j) => j.name === 'Right hand');
  const foot = walk[0].findIndex((j) => j.name === 'Right foot');
  await el('joint').selectOption(String(hand));
  assert.equal(await seconds(), 0.32);
  assert.equal(await shape(), 'smooth');
  await radius.press('ArrowRight');
  assert.equal(await seconds(), 0.34);
  assert.equal(await step(), 0, 'Changing falloff moved the playhead');
  await click('editPaths');
  assert.ok(await radius.isHidden());
  await click('editPaths');
  assert.equal(await seconds(), 0.34);

  // Step 90 is the middle of single support on this travelling walk.
  // Compare skeletal positions after saving, including the guards.
  async function edit(source, joint, at, span, { wheel = false, repeat = false } = {}) {
    if (source.track) await enter('step', 155);
    else await click('home');
    await el('joint').selectOption(String(joint));
    await radius.fill(String(span));
    await render();
    const { x, y } = await centre(marker(joint, at));
    await page.mouse.move(x, y);
    await render();
    const width = await influence();
    assert.ok(width > 0, 'Hover did not reveal the affected trail');
    const preview = await ruler();
    assert.match(preview, /^M[^M]*L/);
    const extent = await range();
    if (joint === hand && span === 0.28) {
      // The same edit crosses the seam of a 120-step walk but extends
      // normally into the next frame on a 241-frame sampled timeline.
      assert.deepEqual(extent.match(/\d+/g).map(Number), source.track ? [60, 122] : [59, 119, 0, 1]);
      assert.equal(preview.match(/M/g).length, source.track ? 1 : 2);
    }
    await page.mouse.down();
    await page.mouse.move(x, y - 18, { steps: 5 });
    await render();
    assert.ok((await influence()) > 0, 'Influence disappeared during drag');
    assert.ok(await ruler(), 'Timeline preview disappeared during drag');
    if (wheel) {
      await page.mouse.wheel(0, -120);
      await page.waitForFunction((n) => document.getElementById('pathFalloff').valueAsNumber > n, span);
      await render();
      assert.equal(await step(), at);
      assert.notEqual(await ruler(), preview, 'The ruler did not resize while dragging');
      if (source.track) {
        assert.ok(await el('clipFollow').isChecked());
        const ring = await centre(page.locator('#motionGuides .autoHandle[data-joint="' + joint + '"]'));
        assert.ok(Math.abs(ring.x - x) < 5, 'Resizing the brush recentered Follow during a drag');
      }
    }
    await page.mouse.up();
    await render();
    assert.equal(await ruler(), null, 'Timeline preview remained after release');
    assert.equal(await step(), at);
    if (source.track) assert.ok(await el('clipFollow').isChecked());
    const saved = await save();
    if (source.track) assert.deepEqual(saved.track.positions, source.track.positions);
    const before = samples(source),
      after = samples(saved);
    const delta = (n) => after[at + n][joint].p.y - before[at + n][joint].p.y;
    assert.ok(delta(0) > 0.02, 'No change at the picked sample');
    for (const sign of [-1, 1]) {
      assert.ok(delta(sign * 2) > 0.35 * delta(0), 'A single-frame spike replaced the edit');
      if (span < 0.2 && !wheel)
        assert.ok(Math.abs(delta(sign * 24)) < 0.001, 'A narrow edit leaked out of range');
    }
    // The sampled clip has no baked contact flags. Use the corresponding
    // walk's contacts, including touchdown and release away from the edit.
    for (const [i, frame] of walk.entries())
      for (const [j, bone] of frame.entries()) {
        if (!bone.foot || !bone.planted) continue;
        const slip = before[i][j].p.distanceTo(after[i][j].p);
        assert.ok(slip < 0.0005, bone.name + ' slid by ' + slip + ' at ' + i);
      }
    // Revisit the same point. Generated in-between keys must not block
    // the second gesture from reaching the same neighbouring samples.
    if (repeat) {
      await click('home');
      await render();
      const dot = await centre(marker(joint, at));
      await page.mouse.move(dot.x, dot.y);
      await render();
      assert.equal(await range(), extent, 'Preview was clipped by the previous gesture');
      await page.mouse.down();
      await page.mouse.move(dot.x, dot.y - 10, { steps: 4 });
      await page.mouse.up();
      await render();
      assert.equal(await step(), at);
      const twice = samples(await save());
      const moved = (n) => twice[at + n][joint].p.y - after[at + n][joint].p.y;
      assert.ok(moved(0) > 0.01);
      assert.ok(moved(-14) + moved(14) > 0.3 * moved(0), 'Repeated drag shrank the falloff');
      await click('undo');
      assert.deepEqual(await save(), saved);
    }
    await click('undo');
    const restored = await save();
    if (source.track) assert.deepEqual(restored.editorKeys ?? [], source.editorKeys ?? []);
    else assert.deepEqual(restored, source, 'A path drag must take one Undo');
    return { width, shoulder: (delta(-14) + delta(14)) / (2 * delta(0)) };
  }
  async function compare(source) {
    const narrow = await edit(source, hand, 90, 0.08);
    const smooth = await edit(source, hand, 90, 0.28, { repeat: !source.track });
    assert.ok(smooth.width > narrow.width * 1.2, 'The preview did not grow with the radius');
    assert.ok(Math.abs(narrow.shoulder) < 0.02 && smooth.shoulder > 0.18, 'The saved falloff did not widen');
    return smooth;
  }
  const smooth = await compare(draft);
  await click('falloffShape');
  assert.equal(await shape(), 'focused');
  const focused = await edit(draft, hand, 90, 0.28);
  await click('falloffShape');
  assert.equal(await shape(), 'broad');
  const broad = await edit(draft, hand, 90, 0.28);
  assert.ok(
    focused.shoulder < smooth.shoulder && smooth.shoulder < broad.shoulder,
    'Shape control did not change surrounding poses',
  );
  await click('falloffShape');
  assert.equal(await shape(), 'smooth');
  const resized = await edit(draft, hand, 90, 0.16, { wheel: true });
  assert.ok(resized.shoulder > 0.16, 'Wheel changed the control without re-solving the drag');
  // Reach past the beginning and end of the swing. Both contacts of
  // the edited foot and the stance of the other foot must stay fixed.
  await edit(draft, foot, 30, 0.48);

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await render();
    const point = await centre(el('falloffShape'));
    const prior = await shape();
    await page.touchscreen.tap(point.x, point.y);
    assert.notEqual(await shape(), prior, 'Shape is obscured at ' + viewport.width);
    const knob = await radius.boundingBox();
    const previous = await seconds();
    await page.touchscreen.tap(
      knob.x + knob.width * (previous < 0.5 ? 0.75 : 0.25),
      knob.y + knob.height / 2,
    );
    assert.notEqual(await seconds(), previous, 'Radius is obscured at ' + viewport.width);
  }
  await page.setViewportSize(desktop);
  await click('falloffShape');
  assert.equal(await shape(), 'smooth');
  assert.deepEqual(await save(), draft, 'Changing falloff wrote keys');
  // Sample 90 lives in a shifted path window after seeking to frame 155.
  await click('home');
  await enter('intervalCount', 241);
  await el('clipExit').waitFor();
  await el('camera').selectOption('side');
  if (!(await el('clipFollow').isChecked())) await el('clipFollow').locator('..').click();
  await click('poseTab');
  const clip = await save();
  await compare(clip);
  const resizedClip = await edit(clip, hand, 90, 0.16, { wheel: true });
  assert.ok(resizedClip.shoulder > 0.16, 'Follow clip did not re-solve when the radius changed');

  // Dragging a graph preview hands its last displayed solve to Studio.
  // Both the control settings and the saved curve should agree on release.
  await page.reload();
  await el('rig5').waitFor();
  await click('home');
  await click('animationLibrary');
  await click('graphWalk');
  await page.locator('#stateGraph:not([aria-busy])').waitFor();
  await el('graphScrub').fill('25');
  await render();
  const ring = await centre(page.locator('#graphMotionGuides .autoHandle[data-joint="' + hand + '"]'));
  await page.mouse.click(ring.x, ring.y);
  const graphRadius = el('graphPathFalloff');
  await graphRadius.fill('0.16');
  await click('graphFalloffShape');
  assert.equal(await el('graphFalloffShape').getAttribute('data-shape'), 'focused');
  const dot = await centre(page.locator('#graphMotionGuides .pathHandle[data-step="110"]'));
  await page.mouse.move(dot.x, dot.y);
  await page.mouse.down();
  await page.mouse.move(dot.x, dot.y - 15, { steps: 4 });
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => document.getElementById('graphPathFalloff').valueAsNumber > 0.16);
  await render();
  const span = Number(await graphRadius.inputValue());
  assert.ok(await el('clipExit').isHidden());
  await page.mouse.up();
  await el('clipExit').waitFor();
  assert.equal(await seconds(), span);
  assert.equal(await shape(), 'focused');
  assert.equal(await step(), 110);
  const motion = await save();
  const root = motion.editorKeys.filter((k) => k.joint === 0);
  assert.equal(root.find((k) => k.step === 110)?.falloff, 'focused');
  const guard = Math.min(...root.map((k) => k.step));
  assert.ok(Math.abs(motion.times[110] - motion.times[guard] - span) < 0.01, 'Graph saved a stale radius');
  await click('undo');
  assert.equal(await el('keyCount').textContent(), '0');
  assert.deepEqual(errors, []);
  console.log(
    'Path width and shape, drag wheel, touch, sampled Follow, graph preview, supports and Undo passed.',
  );
} finally {
  await browser.close();
}
