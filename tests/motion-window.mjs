import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { Core } from '../apps/studio/core.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const screens = 'build/screens';
await mkdir(screens, { recursive: true });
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
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const control = (id) => page.locator('#' + id);
  const click = (id) => control(id).click();
  const value = (id) => control(id).inputValue();
  const step = async () => Number(await control('step').textContent());
  const pressed = async (id) => (await control(id).getAttribute('aria-pressed')) === 'true';
  const ready = () => page.locator('#trialStatus[data-state=ready]').waitFor();
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const snap = async (name) => {
    await render();
    await page.screenshot({ path: screens + '/motion-window-' + name + '.png' });
  };
  const drag = async (locator, dx, dy = 0) => {
    const box = await locator.boundingBox();
    assert.ok(box, 'Missing drag target');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  const save = async () => {
    const event = page.waitForEvent('download');
    await click('save');
    return readFile(await (await event).path());
  };
  const take = async () => JSON.parse(await save());
  // A solved trial is the immutable source of an editable copy. A click
  // should trace the selected bone without opening a clip or changing time.
  const editTrial = async (tab) => {
    const index = await step();
    const status = await control('trialStatus').textContent();
    const draft = await take();
    const core = new Core(await readFile('build/studio.wasm'));
    const trial = core.simulate(draft);
    const hand = trial.frames[index].joints.findIndex((j) => j.name === 'Right hand');
    const load = page.locator('#loadCurve path');
    const profile = await load.getAttribute('d');
    assert.equal(profile.split('L').length, trial.frames.length);
    assert.ok(!/NaN|Infinity/.test(profile));
    if (!(await pressed('autoPose'))) await click('autoPose');
    if (trial.cycles > 1) {
      // Orbit from an empty patch so an unintended camera refit is visible.
      const canvas = await control('view').boundingBox();
      await page.mouse.move(canvas.x + canvas.width * 0.81, canvas.y + canvas.height * 0.32);
      await page.mouse.down();
      await page.mouse.move(canvas.x + canvas.width * 0.93, canvas.y + canvas.height * 0.31, { steps: 4 });
      await page.mouse.up();
    }
    await render();
    const ring = page.locator('#motionGuides .autoHandle[data-joint="' + hand + '"]');
    const point = await ring.boundingBox();
    assert.ok(point, 'Solved trial lost its hand controller');
    const checkCamera = async () => {
      await render();
      const now = await ring.boundingBox();
      assert.ok(Math.hypot(now.x - point.x, now.y - point.y) < 1, 'Copy reset the trial camera');
    };
    const x = point.x + point.width / 2;
    const y = point.y + point.height / 2;
    const curves = page.locator('#motionGuides .arcLine');
    const count = await curves.count();
    await page.mouse.click(x, y);
    await render();
    assert.equal(await curves.count(), count - 1, 'Click did not trace the selected hand');
    assert.ok(await control('clipExit').isHidden());
    assert.ok(await pressed(tab));
    assert.equal(await step(), index);
    await page.mouse.click(x, y);
    await render();
    assert.equal(await curves.count(), count);

    await drag(ring, 14, -16);
    await control('clipExit').waitFor();
    assert.equal(await load.count(), 0, 'Unsolved copy displayed the trial force curve');
    assert.equal(Number(await control('scrub').getAttribute('aria-valuenow')), index);
    assert.equal(Number(await value('joint')), hand);
    const keys = Number(await control('keyCount').textContent());
    assert.ok(keys > 1);
    await click('undo');
    assert.equal(await control('keyCount').textContent(), '0');
    assert.ok(await control('undo').isDisabled(), 'Trial drag took multiple history slots');
    await checkCamera();
    await click('redo');
    assert.equal(Number(await control('keyCount').textContent()), keys);
    const { sequence } = await openVideoMotion(core, new Blob([await save()]));
    assert.equal(sequence.count, trial.frames.length);
    assert.equal(sequence.editorKeys.length, keys);
    // At the selected in-place sample, even a later walk cycle must line
    // up with an independent solve, with the edit stored separately.
    const original = compileClipKeys(sequence, []).pose(index);
    for (const [i, joint] of trial.frames[index].joints.entries())
      assert.ok(original.joints[i].p.distanceTo(joint.p) < 1e-5, 'Changed trial joint ' + joint.name);
    const correction = compileClipKeys(sequence, sequence.editorKeys).pose(index, true);
    assert.ok(correction.joints[hand].p.distanceTo(original.joints[hand].p) > 0.02);
    await click('clipExit');
    assert.ok(await pressed(tab));
    assert.equal(await control('trialStatus').getAttribute('data-state'), 'ready');
    assert.equal(await control('trialStatus').textContent(), status);
    assert.equal(await load.getAttribute('d'), profile);
    assert.equal(await step(), index);
    assert.equal(Number(await value('trialSeek')), index);
    await checkCamera();
    assert.deepEqual(await take(), draft, 'Clip edits leaked into the solved trial');
  };
  const studio = pathToFileURL(resolve(process.argv[2] ?? '.', 'ActionFigure.html')).href;
  await page.goto(studio);
  await control('rig5').waitFor({ timeout: 30000 });
  await snap('walk');
  assert.ok(await control('dataPanel').isHidden());
  assert.ok(await pressed('paths'));
  assert.equal(await page.locator('#motionGuides .arcLine').count(), 2);
  await click('weight');
  await click('onions');
  await snap('guides');
  for (const id of [
    '.weightCentre',
    '.weightLine',
    '.weightVelocity',
    '.pressurePoint',
    '.previousPose',
    '.nextPose',
  ]) {
    const d = await page.locator('#motionGuides ' + id).getAttribute('d');
    assert.ok(d?.startsWith('M') && !/NaN|Infinity/.test(d), id);
  }
  assert.ok(parseFloat(await control('massSpeed').textContent()) > 0);
  assert.match(await control('pressureDistance').textContent(), /Inside|cm/);
  await click('onions');
  await click('weight');
  await render();
  for (const id of ['.weightVelocity', '.pressurePoint', '.pressureGap']) {
    assert.equal(await page.locator('#motionGuides ' + id).getAttribute('d'), '');
  }

  // Find an exposed part of a trace in the actual projection, so this
  // exercises the same path-vs-bone picking as a pointer on the canvas.
  await render();
  const samples = await page.locator('#motionGuides .arcLine').evaluateAll((paths) =>
    paths.flatMap((path) =>
      Array.from({ length: 12 }, (_, i) => {
        const p = path.getPointAtLength(((i + 0.5) * path.getTotalLength()) / 12);
        const { x, y } = p.matrixTransform(path.getScreenCTM());
        return { x, y };
      }),
    ),
  );
  const start = await step();
  for (const { x, y } of samples) {
    await page.mouse.move(x, y);
    if (await control('hover').isHidden()) continue;
    if (!(await control('hover').textContent()).includes('scrub')) continue;
    await page.mouse.click(x, y);
    if ((await step()) !== start) break;
  }
  assert.notEqual(await step(), start);
  assert.ok(await pressed('motionTab'));
  assert.ok(await control('undo').isDisabled(), 'Scrubbing or guides changed the take');
  await click('home');
  const right = page.locator('#tracks .contactLabel', { hasText: 'Right foot' });
  await right.click();
  assert.equal(await step(), 60);
  await right.click();
  assert.equal(await step(), 0);
  await drag(control('gaitHeight'), 20, -10);
  assert.ok(Number(await value('lift')) > 1);
  assert.equal(Number(await value('stride')), 1);
  await click('undo');
  assert.equal(Number(await value('lift')), 1);
  assert.ok(await control('undo').isDisabled(), 'Continuous gesture took multiple history slots');
  await drag(control('gaitLength'), -24, -10);
  assert.ok(Number(await value('stride')) < 1);
  assert.equal(Number(await value('lift')), 1);
  await click('undo');

  // Returning from a help topic should reveal the editor even if Data
  // was covering the active mode when the guide opened.
  await click('dataTab');
  await click('help');
  await click('guideGo');
  assert.ok(await control('gaitPad').isVisible());

  // Reach should use both joints to hit a reachable point, then undo as
  // a single gesture. Start at the same unmodified pose for every run.
  await click('home');
  await click('poseTab');
  await click('reach');
  await render();
  const wrist = page.locator('#motionGuides .reachHandle[data-joint="19"]');
  const before = await wrist.boundingBox();
  assert.ok(before);
  await drag(wrist, -12, -28);
  await snap('reach');
  const after = await wrist.boundingBox();
  assert.ok(after);
  assert.ok(Math.hypot(after.x - before.x + 12, after.y - before.y + 28) < 2, 'Missed wrist target');
  const paired = await take();
  assert.deepEqual(paired.keys.map((k) => k.joint).sort(), [18, 19]);
  assert.ok(paired.keys.every((key) => key.step === 0 && key.degrees.some(Math.abs)));
  const delta = (await control('scrub').boundingBox()).width / 6;
  await page.keyboard.down('Shift');
  await drag(page.locator('#tracks .diamond.selected'), delta);
  await page.keyboard.up('Shift');
  const shifted = await take();
  assert.deepEqual(
    shifted.keys,
    paired.keys.map((key) => ({ ...key, step: 20 })),
  );
  await click('undo');
  assert.deepEqual(await take(), paired);
  await click('undo');
  assert.equal(await control('keyCount').textContent(), '0');
  assert.ok(await control('undo').isDisabled());
  await click('reach');

  // Pitch the pelvis in free mode, then recover both authored footfalls.
  await click('poseTab');
  await control('joint').selectOption({ label: 'Pelvis' });
  await control('scrub').click();
  assert.equal(await step(), 60);
  await control('axis1').fill('20');
  const contacts = page.locator('#tracks .strip');
  assert.equal(await contacts.count(), 0);
  await click('plantControl');
  assert.ok((await contacts.count()) >= 2);
  await click('undo');
  assert.equal(await contacts.count(), 0);
  await click('redo');
  await control('joint').selectOption({ label: 'Left knee' });
  assert.ok(await control('axis1').isDisabled());
  assert.ok(await control('addKey').isDisabled());
  await control('joint').selectOption({ label: 'Pelvis' });
  assert.ok(await control('axis1').isEnabled());
  const planted = await take();
  assert.equal(planted.plantFeet, true);
  await snap('pose');
  const diamond = page.locator('#tracks .diamond').first();
  await drag(diamond, delta);
  const moved = await take();
  assert.deepEqual(moved.keys, [{ ...planted.keys[0], step: 80 }]);
  await click('undo');
  assert.deepEqual(await take(), planted);
  await page.keyboard.down('Control');
  await drag(diamond, -delta);
  await page.keyboard.up('Control');
  const copy = await take();
  assert.deepEqual(copy.keys.map((k) => k.step).sort(), [40, 60]);
  await drag(page.locator('#tracks .diamond[data-step="40"]'), delta);
  assert.deepEqual(await take(), copy, 'Dropping onto an occupied key overwrote a pose');
  await click('undo');
  await click('reviewTab');
  await control('scrub').click();
  await click('protectPose');
  const locked = await take();
  assert.ok(await control('plantFeet').isDisabled());
  await drag(diamond, delta);
  assert.deepEqual(await take(), locked);
  await click('unlock');
  await click('closeReview');
  await click('reset');

  await click('physicsTab');
  await ready();
  await click('trialJump');
  await ready();
  assert.ok(await pressed('trialJump'));
  const events = [];
  for (const name of ['Takeoff', 'Apex', 'Landing']) {
    await control('flightSteps').getByRole('button', { name }).click();
    events.push(await step());
    assert.equal(Number(await value('trialSeek')), events.at(-1));
    assert.equal((await control('trialStatus').textContent()).includes('Airborne'), name === 'Apex');
  }
  assert.ok(events[0] < events[1] && events[1] < events[2]);
  await click('weight');
  await snap('landing');
  const view = await control('view').boundingBox();
  // The landing is stationary. Find the head along the view centreline,
  // then inspect its trace without returning to the editable walk.
  const x = view.x + view.width / 2;
  let head;
  for (let i = 0; i < 10; i++) {
    const y = view.y + view.height * (0.15 + i * 0.02);
    await page.mouse.move(x, y);
    if ((await control('hover').isVisible()) && /Head/.test(await control('hover').textContent())) {
      head = y;
      break;
    }
  }
  assert.ok(head, 'Could not pick the head during landing');
  const arcs = page.locator('#motionGuides .arcLine');
  assert.equal(await arcs.count(), 3);
  await page.mouse.click(x, head);
  await render();
  assert.ok(await pressed('physicsTab'));
  assert.equal(await step(), events[2]);
  assert.equal(await arcs.count(), 2, 'Expected a head path and the weight path');
  await page.mouse.click(x, head);
  await render();
  assert.equal(await arcs.count(), 3);
  const landingHeight = parseFloat(await control('massHeight').textContent());
  await control('trialSeek').fill(String(events[1]));
  assert.equal(await step(), events[1]);
  await render();
  assert.equal(await page.locator('#motionGuides .pressurePoint').getAttribute('d'), '');
  assert.equal(await control('pressureDistance').textContent(), '—');
  await click('dataTab');
  assert.equal(parseFloat(await control('reaction').textContent()), 0);
  assert.ok(parseFloat(await control('massHeight').textContent()) > landingHeight);
  assert.ok(await control('measures').isVisible());
  await snap('data');
  await click('physicsTab');
  assert.ok(await control('dataPanel').isHidden());
  assert.equal(await step(), events[1]);
  await editTrial('physicsTab');
  // Editing a solved jump's profile should open one separate clip, with
  // each nudge undoable independently and the original trial untouched.
  const peak = page.locator('#jumpArc [data-handle="apex"]');
  const end = page.locator('#jumpArc [data-handle="landing"]');
  const metres = async (handle) => Number(await handle.getAttribute('aria-valuenow'));
  const height = await metres(peak);
  const range = await metres(end);
  await end.press('Shift+ArrowRight');
  await control('clipExit').waitFor();
  assert.ok(Math.abs((await metres(end)) - range - 0.05) < 0.002);
  await peak.press('Shift+ArrowUp');
  assert.ok(Math.abs((await metres(peak)) - height - 0.05) < 0.002);
  const core = new Core(await readFile('build/studio.wasm'));
  const { sequence } = await openVideoMotion(core, new Blob([await save()]));
  assert.ok(sequence.editorKeys.some((k) => k.step === events[1] && k.flight === true));
  const jump = compileClipKeys(sequence, sequence.editorKeys);
  const [launch, top, touchdown] = events.map((i) => jump.pose(i, true).joints[0].p);
  assert.ok(Math.abs(touchdown.x - launch.x - range - 0.05) < 0.002);
  assert.ok(Math.abs(top.y - (launch.y + touchdown.y) / 2 - height - 0.05) < 0.002);
  await click('undo');
  assert.equal(await metres(peak), height);
  assert.ok(Math.abs((await metres(end)) - range - 0.05) < 0.002);
  await click('undo');
  assert.equal(await control('keyCount').textContent(), '0');
  assert.ok(await control('undo').isDisabled());
  // Return to the saved revision before opening another trial copy.
  await click('redo');
  await click('redo');
  assert.ok(Math.abs((await metres(peak)) - height - 0.05) < 0.002);
  // The original clip bounds would crop this high jump. Reframe from
  // the current keys without changing the active sample or undo stack.
  await peak.press('End');
  assert.ok((await metres(peak)) > 1.9);
  await page.keyboard.press('f');
  await render();
  const stage = await control('view').boundingBox();
  const pelvis = await page.locator('#motionGuides .bodyHandle').boundingBox();
  assert.ok(pelvis.y > stage.y + stage.height * 0.12, 'Fit cropped the raised pose');
  await click('undo');
  assert.ok(Math.abs((await metres(peak)) - height - 0.05) < 0.002);
  await click('clipExit');
  await ready();
  assert.ok(await pressed('physicsTab'));
  assert.equal(await step(), events[1]);
  assert.equal(await metres(end), range);
  assert.equal(await metres(peak), height);
  await click('trialPeak');
  await click('dataTab');
  assert.ok(parseFloat(await control('reaction').textContent()) > 0);
  await click('play');
  await click('dataTab');
  assert.ok(await pressed('play'));
  await click('play');
  await click('trialWalk');
  await ready();
  await control('driveMode').selectOption('muscles');
  await ready();
  await control('walkCycles').selectOption('2');
  await ready();
  await control('trialSeek').fill('147');
  await click('muscleTab');
  assert.equal(await step(), 147);
  await editTrial('muscleTab');
  await click('motionTab');
  assert.ok(await control('flightSteps').isHidden());
  for (const width of [820, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await snap(String(width));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click('paths');
    await click('dataTab');
    assert.ok(await control('duration').isVisible());
    await click('dataTab');
  }
  assert.deepEqual(errors, []);
  console.log(
    'Motion guides, step editor, Reach, planted feet, key gestures, jump moments, trial copies, Data and responsive controls passed',
  );
} finally {
  await browser.close();
}
