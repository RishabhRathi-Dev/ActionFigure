import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core, fresh, steps } from '../apps/studio/core.js';
import { trialMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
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
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const marker = (joint, at) =>
    page.locator('#motionGuides .pathHandle[data-joint="' + joint + '"][data-step="' + at + '"]');
  const ring = (joint) => page.locator('#motionGuides .autoHandle[data-joint="' + joint + '"]');
  const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
  async function save() {
    const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
    const bytes = await readFile(await file.path());
    if (file.suggestedFilename().endsWith('.afvideo'))
      return (await openVideoMotion(core, new Blob([bytes]))).sequence;
    return JSON.parse(bytes);
  }
  async function enter(id, number) {
    await click(id);
    await el('frameValue').fill(String(number));
    await el('frameValue').press('Enter');
    await render();
  }
  async function center(locator) {
    await render();
    const box = await locator.boundingBox();
    assert.ok(box && box.width > 0, 'Missing ' + locator);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function drag(from, dx, dy, check) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    if (check) {
      await render();
      await check();
    }
    await page.mouse.up();
    await render();
  }
  async function select(joint) {
    await el('joint').selectOption(String(joint));
    await render();
    assert.ok(await pressed('editPaths'));
  }
  function pose(take, at) {
    core.load(take);
    return core.sample(at / steps).joints;
  }
  function verify(before, after, joint, dy) {
    const delta = after[joint].p.y - before[joint].p.y;
    assert.ok(-Math.sign(dy) * delta > 0.02, before[joint].name + ' height changed by ' + delta);
    const supports = before.filter((j, i) => i !== joint && j.foot && j.planted);
    assert.ok(supports.length, 'The test pose needs an active ground contact');
    for (const foot of supports) {
      const slip = foot.p.distanceTo(after[before.indexOf(foot)].p);
      assert.ok(slip < 0.0005, foot.name + ' drifted by ' + slip);
    }
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor({ timeout: 30000 });
  await click('home');
  // A travelling walk separates the projected samples even for the pelvis.
  await el('camera').selectOption('side');
  await click('poseTab');
  await select(0);
  const still = await save();
  await drag(await center(page.locator('#motionGuides .hipGrip')), 4, 12);
  const planted = await save();
  verify(pose(still, 0), pose(planted, 0), 0, 12);
  assert.ok(await el('flightSteps').isHidden(), 'The path grip launched a jump');
  await click('undo');
  await click('motionTab');
  await el('travel').locator('..').click();
  await click('poseTab');
  const baseline = await save();
  const first = pose(baseline, 0);
  const hand = first.findIndex((j) => j.name === 'Right hand');
  const foot = first.findIndex((j) => j.name === 'Right foot');
  await select(hand);
  const point = await center(marker(hand, 90));
  await page.mouse.click(point.x, point.y);
  assert.equal(await step(), 90);
  assert.deepEqual(await save(), baseline, 'Clicking a path marker authored keys');

  // Verify the target height and stance feet on the saved skeleton. This
  // also detects edits accidentally applied to the previous playhead.
  for (const [joint, at, dy] of [
    [hand, 90, -28],
    [foot, 30, -21],
    [0, 60, 23],
  ]) {
    await click('home');
    await select(joint);
    await drag(await center(marker(joint, at)), 0, dy);
    assert.equal(await step(), at, 'Wrong pose for ' + first[joint].name);
    const edited = await save();
    assert.ok(edited.keys.some((k) => k.step === at && k.joint === 0 && k.offset));
    verify(pose(baseline, at), pose(edited, at), joint, dy);
    await click('home');
    await render();
    assert.ok(await marker(joint, at).evaluate((node) => node.classList.contains('keyed')));
    await click('undo');
    assert.deepEqual(await save(), baseline, first[joint].name + ' drag took more than one Undo');
  }

  // The dashed peer is independently pickable and keeps the two hands
  // together. The active hand is the one picked second, on the left.
  const left = first.findIndex((j) => j.name === 'Left hand');
  await select(hand);
  const other = await center(ring(left));
  await page.keyboard.down('Shift');
  await page.mouse.click(other.x, other.y);
  await page.keyboard.up('Shift');
  assert.equal(await el('view').getAttribute('data-selected'), hand + ' ' + left);
  await drag(await center(marker(hand, 90)), 0, -19);
  const group = pose(await save(), 90);
  const start = pose(baseline, 90);
  const shift = (i) => group[i].p.clone().sub(start[i].p);
  assert.ok(shift(hand).y > 0.02);
  assert.ok(shift(hand).distanceTo(shift(left)) < 0.001, 'Peer path drag changed hand spacing');
  await click('undo');
  assert.deepEqual(await save(), baseline);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height });
    await render();
    for (const expected of [false, true]) {
      const pencil = await center(el('editPaths'));
      await page.touchscreen.tap(pencil.x, pencil.y);
      assert.equal(await pressed('editPaths'), expected, 'Pencil covered at ' + width + '×' + height);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await render();

  // A protected sample may be inspected without moving it.
  await select(hand);
  await enter('step', 90);
  await click('reviewTab');
  await click('protectPose');
  await click('home');
  const locked = await save();
  await drag(point, 0, -22);
  assert.deepEqual(await save(), locked);
  await click('unlock');
  await click('closeReview');
  await click('home');

  // The projected line between dots scrubs when editing is disabled.
  await select(hand);
  const line = page.locator('#motionGuides .arcLine');
  const along = (fraction) =>
    line.evaluate((path, t) => {
      const point = path.getPointAtLength(t * path.getTotalLength()).matrixTransform(path.getScreenCTM());
      return { x: point.x, y: point.y };
    }, fraction);
  const a = await along(0.65),
    b = await along(0.84);
  await click('editPaths');
  await drag(a, b.x - a.x, b.y - a.y);
  assert.ok((await step()) > 90, 'Dragging a path did not scrub');
  assert.deepEqual(await save(), baseline);
  await click('home');
  await click('editPaths');
  await drag(a, 0, -22);
  const target = await step();
  assert.ok(target > 0 && target < steps);
  assert.notEqual(target % 10, 0, 'The line test landed on a time dot');
  verify(pose(baseline, target), pose(await save(), target), hand, -22);
  await click('undo');
  assert.deepEqual(await save(), baseline);

  // Lifting the live pelvis creates a jump. Dragging its apex on the path
  // should reshape the existing flight without retiming either contact.
  const phases = () =>
    el('flightSteps')
      .locator('button')
      .evaluateAll((buttons) => buttons.map((node) => [node.textContent, Number(node.dataset.step)]));
  await select(0);
  await enter('step', 60);
  await drag(await center(ring(0)), 0, -55);
  const jump = await save();
  const timing = await phases();
  assert.equal(Object.fromEntries(timing).Apex, 60);
  await click('home');
  await drag(await center(marker(0, 60)), 0, -18);
  assert.equal(await step(), 60);
  assert.deepEqual(await phases(), timing);
  const raised = await save();
  const initial = pose(jump, 60);
  const peak = pose(raised, 60);
  const lift = peak[0].p.y - initial[0].p.y;
  assert.ok(lift > 0.02, 'The apex did not rise');
  for (const [i, joint] of peak.entries())
    if (joint.foot) assert.ok(Math.abs(joint.p.y - initial[i].p.y - lift) < 0.0005, 'Apex lost tuck');
  await click('undo');
  assert.deepEqual(await save(), jump);
  await click('undo');
  assert.deepEqual(await save(), baseline);

  // A renamed hand on a sampled walk exercises driver roles, the Follow
  // camera and absolute sample numbers in a shifted 181-frame guide window.
  await click('motionTab');
  await click('createRig');
  await el('rigStart').selectOption('copy');
  await el('newRigName').fill('Path puppet');
  await click('buildRig');
  await el('boneList').getByRole('button', { name: 'Right hand', exact: true }).click();
  await el('boneName').fill('Glove');
  await el('boneName').press('Tab');
  await click('finishRig');
  await click('home');
  await enter('intervalCount', 241);
  await el('clipExit').waitFor();
  await enter('step', 155);
  await el('camera').selectOption('side');
  if (!(await el('clipFollow').isChecked())) await el('clipFollow').locator('..').click();
  await click('poseTab');
  await select(hand);
  const clip = await save();
  assert.equal(clip.rig.joints[hand].name, 'Glove');
  assert.equal(await step(), 154);
  const at = 90;
  const label = page.locator('#motionGuides .pathFrame');
  const glove = await center(marker(hand, at));
  await page.mouse.move(glove.x, glove.y);
  await render();
  assert.match(await label.textContent(), /Glove.*\b91\b/);
  await drag(glove, 0, -23, async () => {
    assert.match(await label.textContent(), /Glove.*\b91\b.*cm/);
    const active = await center(ring(hand));
    assert.ok(Math.abs(active.x - glove.x) < 5, 'Follow recentered before release');
  });
  assert.equal(await step(), at);
  assert.ok(await el('clipFollow').isChecked());
  const edited = await save();
  assert.deepEqual(edited.track.positions, clip.track.positions);
  assert.ok(edited.editorKeys.some((k) => k.step === at && k.joint === 0));
  const sample = (source) => compileClipKeys(source, source.editorKeys ?? []).pose(at, true).joints;
  const before = sample(clip),
    after = sample(edited);
  assert.ok(after[hand].p.y - before[hand].p.y > 0.02);
  assert.ok(after[foot].p.distanceTo(before[foot].p) < 0.0005, 'A planted sole moved on the sampled walk');
  const moved = await center(ring(hand));
  await click('undo');
  assert.deepEqual((await save()).editorKeys ?? [], clip.editorKeys ?? []);
  const restored = await center(ring(hand));
  assert.ok(restored.y - moved.y > 5, 'Undo did not restore the displayed hand');

  // A preview drag must hand off the exact selected sample, without
  // replacing the source or consuming history on a click.
  const restart = async () => {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
  };
  async function previewEdit(prefix) {
    const guides = el(prefix + 'MotionGuides');
    const handRing = await center(guides.locator('.autoHandle[data-joint="' + hand + '"]'));
    await page.mouse.click(handRing.x, handRing.y);
    const at = 110;
    const dot = await center(guides.locator('.pathHandle[data-step="' + at + '"]'));
    await drag(dot, 1, -13, async () => {
      assert.equal(Number(await el(prefix + 'Scrub').inputValue()), at);
      assert.ok(await el('clipExit').isHidden());
    });
    await el('clipExit').waitFor();
    assert.equal(await step(), at);
    assert.equal(Number(await el('joint').inputValue()), hand);
    assert.ok((await save()).editorKeys.some((k) => k.step === at));
    await click('undo');
    assert.equal(await el('keyCount').textContent(), '0');
    assert.ok(await el('undo').isDisabled());
  }
  await restart();
  await click('animationLibrary');
  await click('graphWalk');
  await page.locator('#stateGraph:not([aria-busy])').waitFor();
  await el('graphScrub').fill('25');
  await previewEdit('graph');

  await restart();
  const take = core.load({ ...fresh(0), travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const file = saveVideoMotion(trialMotion(core, { take, frames }, 0), 'Walk');
  await el('file').setInputFiles({
    name: 'Walk.afvideo',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await file.arrayBuffer()),
  });
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('25');
  await previewEdit('recording');

  await restart();
  await el('camera').selectOption('side');
  const ready = () => page.locator('#trialStatus[data-state=ready]').waitFor();
  await click('physicsTab');
  await ready();
  await click('trialJump');
  await ready();
  await el('flightSteps').getByRole('button', { name: 'Takeoff' }).click();
  const apex = Object.fromEntries(await phases()).Apex;
  const hips = await center(ring(0));
  await page.mouse.click(hips.x, hips.y);
  await drag(await center(marker(0, apex)), 0, -14);
  await el('clipExit').waitFor();
  assert.equal(await step(), apex);
  const leap = await save();
  assert.ok(leap.editorKeys.some((k) => k.step === apex && k.joint === 0 && k.flight && k.offset[1] > 0));
  await click('undo');
  assert.equal(await el('keyCount').textContent(), '0');
  assert.deepEqual(errors, []);
  console.log(
    'Editable hand, foot and pelvis paths, scrubbing, renamed rig, Follow, contacts, preview copies and Undo passed.',
  );
} finally {
  await browser.close();
}
