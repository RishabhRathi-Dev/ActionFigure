import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core, steps } from '../apps/studio/core.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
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
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  offline: true,
  acceptDownloads: true,
});
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('dialog', (dialog) => dialog.accept());
const el = (id) => page.locator('#' + id);
const click = (id) => el(id).click();
const key = (shortcut) => page.keyboard.press(shortcut);
const render = (surface = page) =>
  surface.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const ready = () => page.locator('#clipActions[aria-busy=false]').waitFor();
const sorted = (ids) => [...ids].sort((a, b) => a - b);
async function wheel(target, deltaY, ctrlKey = true) {
  await target.hover();
  if (ctrlKey) await page.keyboard.down('Control');
  await page.mouse.wheel(0, deltaY);
  if (ctrlKey) await page.keyboard.up('Control');
  await render();
}
const arms = [11, 10, 9, 8, 2, 17, 18, 19, 20];
const legs = [15, 14, 13, 12, 0, 3, 4, 5, 6];

async function save() {
  const [file] = await Promise.all([page.waitForEvent('download'), click('save')]);
  return {
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: await readFile(await file.path()),
  };
}
async function readClip(file) {
  const { sequence } = await openVideoMotion(core, new Blob([file.buffer]));
  return sequence;
}

// Click the canvas below the projected ring at the current camera pose.
// A modifier must reach the real pointer handler before the orbit controls.
function viewport(canvasId, prefix = '', surface = page) {
  const get = (id) => surface.locator('#' + id);
  const canvas = get(canvasId);
  const status = get(prefix ? prefix + 'BoneSelection' : 'boneSelection').getByRole('status', {
    includeHidden: true,
  });
  const guides = get(prefix ? prefix + 'MotionGuides' : 'motionGuides');
  const auto = get(prefix ? prefix + 'AutoPose' : 'autoPose');
  async function center(joint) {
    if ((await auto.getAttribute('aria-pressed')) !== 'true') await auto.click();
    await render(surface);
    const ring = guides.locator('.autoHandle[data-joint="' + joint + '"]');
    await ring.waitFor();
    const [box, stage] = await Promise.all([ring.boundingBox(), canvas.boundingBox()]);
    assert.ok(box && stage, canvasId + ' lost the handle for ' + joint);
    return { x: box.x + box.width / 2 - stage.x, y: box.y + box.height / 2 - stage.y };
  }
  async function pick(joint, modifiers = []) {
    await canvas.click({ position: await center(joint), modifiers });
  }
  async function selected(expected) {
    await render(surface);
    const raw = await canvas.getAttribute('data-selected');
    const actual = raw?.trim() ? raw.trim().split(/\s+/).map(Number) : [];
    assert.deepEqual(
      sorted(actual),
      sorted(expected),
      canvasId + ' selected ' + actual + ' instead of ' + expected,
    );
    assert.equal(actual.at(-1), expected.at(-1), canvasId + ' active bone');
    if (expected.length > 1) {
      assert.ok(await status.isVisible(), canvasId + ' selection feedback');
      assert.ok((await status.textContent()).startsWith(expected.length + ' selected'));
    } else assert.ok(await status.isHidden());
  }
  async function exercise() {
    await pick(20);
    await selected([20]);
    const chain = get(prefix ? prefix + 'BoneChain' : 'boneChain');
    const before = await center(20);
    await wheel(canvas, -100);
    await selected([20, 19]);
    await wheel(canvas, 100);
    await selected([20]);
    await chain.click();
    await wheel(canvas, -100, false);
    await selected([20, 19]);
    await wheel(canvas, -100, false);
    await selected([20, 19, 18]);
    await wheel(canvas, 100, false);
    await selected([20, 19]);
    await wheel(canvas, 100, false);
    await selected([20]);
    assert.deepEqual(await center(20), before, 'Changing chain length must not move the camera');
    await chain.click();
    if (canvasId === 'view') {
      await wheel(canvas, -100, false);
      await selected([20]);
      assert.notDeepEqual(await center(20), before, 'The wheel should zoom when chain mode is off');
      await wheel(canvas, 100, false);
    }
    await pick(11, ['Shift']);
    await selected([20, 11]);
    await pick(11, ['Shift']);
    await selected([20]);
    await pick(15, ['Shift']);
    await selected([20, 15]);
    // Cross from the right foot to the left. Control replaces the unrelated
    // hand and follows the hierarchy through the pelvis.
    await pick(6, ['Control']);
    await selected(legs);
    await pick(11, ['Control', 'Shift']);
    await selected([...legs, 1, 2, 8, 9, 10, 11]);
    await pick(20, ['Meta']);
    await selected(arms);
    await pick(6);
    await selected([6]);
  }
  return { center, pick, selected, exercise };
}

const studio = viewport('view');
const recording = viewport('recordingCanvas', 'recording');
const graph = viewport('graphView', 'graph');

async function touchSelection() {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    offline: true,
  });
  phone.on('pageerror', (error) => errors.push(error.message));
  const get = (id) => phone.locator('#' + id);
  const touch = viewport('view', '', phone);
  const tap = async (joint) => get('view').tap({ position: await touch.center(joint) });
  const latch = async (id, on) => assert.equal(await get(id).getAttribute('aria-pressed'), String(on));
  try {
    await phone.goto(page.url(), { timeout: 60000 });
    await get('rig5').waitFor();
    await get('home').tap();
    await tap(11);
    await touch.selected([11]);
    await get('boneToggle').tap();
    await latch('boneToggle', true);
    await tap(20);
    await touch.selected([11, 20]);
    await tap(20);
    await touch.selected([11]);
    await get('boneToggle').tap();
    await latch('boneToggle', false);
    await get('boneChain').tap();
    await latch('boneChain', true);
    await tap(20);
    await touch.selected(arms);
    await get('boneToggle').tap();
    await latch('boneToggle', true);
    await latch('boneChain', true);
    await tap(15);
    await touch.selected([...arms, 1, 0, 12, 13, 14, 15]);
    await get('boneSolo').tap();
    await latch('boneChain', false);
    await latch('boneToggle', false);
    await touch.selected([15]);
    await tap(6);
    await touch.selected([6]);
    assert.equal(await get('keyCount').textContent(), '0');
  } finally {
    await phone.close();
  }
}

async function pickMeshes() {
  await el('camera').selectOption('front');
  const left = await studio.center(11);
  const right = await studio.center(20);
  await click('autoPose');
  // The same gestures must work directly on the meshes, with no rings.
  await el('view').click({ position: left });
  await studio.selected([11]);
  await el('view').click({ position: right, modifiers: ['Control'] });
  await studio.selected(arms);
  await el('view').click({ position: left, modifiers: ['Shift'] });
  await studio.selected(arms.slice(1));
  await click('autoPose');
  await el('camera').selectOption('orbit');
  await studio.pick(11);
  await studio.pick(11, ['Shift']);
  await studio.selected([]);
  assert.ok(await el('addKey').isDisabled());
  assert.ok(await el('axis1').isDisabled());
}

async function keyGroup(clip) {
  await studio.pick(11);
  await studio.pick(20, ['Control']);
  await studio.selected(arms);
  const verify = async (joints) => {
    const file = await save();
    const keys = clip ? ((await readClip(file)).editorKeys ?? []) : JSON.parse(file.buffer).keys;
    assert.deepEqual(sorted(keys.map((k) => k.joint)), sorted(joints), 'wrong keyed group in ' + file.name);
    assert.ok(keys.every((k) => k.step === 0));
    return keys;
  };
  await key('k');
  await studio.selected(arms);
  await verify(arms);
  await studio.pick(11);
  await studio.pick(20, ['Shift']);
  await studio.selected([11, 20]);
  async function frame(i) {
    await click('step');
    await el('frameValue').fill(String(clip ? i + 1 : i));
    await el('frameValue').press('Enter');
    assert.equal(await el('scrub').getAttribute('aria-valuenow'), String(i));
  }
  async function at(i) {
    const file = await save();
    const keys = clip ? (await readClip(file)).editorKeys : JSON.parse(file.buffer).keys;
    return sorted(keys.filter((k) => k.step === i).map((k) => k.joint));
  }
  await key('Control+c');
  assert.ok(await el('pasteKeys').isEnabled());
  await frame(30);
  await key('Control+v');
  assert.deepEqual(await at(30), [11, 20]);
  await frame(0);
  await click('copyPose');
  await frame(30);
  await click('pasteKeys');
  assert.deepEqual(await at(30), sorted(arms));
  await key('Control+z');
  assert.deepEqual(await at(30), [11, 20]);
  await key('Control+z');
  await frame(0);
  await verify(arms);
  // Retime just the two selected keys from a stack of nine.
  const marks = el('tracks').locator(
    clip ? '.clipPoint[aria-pressed=true]' : '.diamond.selected,.diamond.member',
  );
  assert.equal(await marks.count(), 2);
  const box = await marks.last().boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 110, y, { steps: 5 });
  await page.mouse.up();
  const file = await save();
  const moved = clip ? (await readClip(file)).editorKeys : JSON.parse(file.buffer).keys;
  assert.equal(moved.length, arms.length);
  const shifted = moved.filter((k) => k.step > 0);
  assert.deepEqual(sorted(shifted.map((k) => k.joint)), [11, 20]);
  assert.equal(shifted[0].step, shifted[1].step);
  await key('Control+z');
  await click('home');
  await studio.selected([11, 20]);
  await key('Delete');
  await studio.selected([11, 20]);
  await verify(arms.slice(1, -1));
  await key('Control+z');
  await studio.selected([11, 20]);
  await verify(arms);
  await key('Control+z');
  await verify([]);

  // Give the first bone a head start, then rotate both via the active one.
  await studio.pick(11);
  await el('axis1').fill('13');
  await studio.pick(20, ['Shift']);
  await el('axis1').fill('5');
  await studio.selected([11, 20]);
  const keys = await verify([11, 20]);
  assert.equal(keys.find((k) => k.joint === 11).degrees[1], 18);
  assert.equal(keys.find((k) => k.joint === 20).degrees[1], 5);
  await click('copyKeys');
  await click('mirrorPose');
  const mirrored = await verify([11, 20]);
  assert.equal(mirrored.find((k) => k.joint === 11).degrees[1], 5);
  assert.equal(mirrored.find((k) => k.joint === 20).degrees[1], 18);
  await key('Control+z');
  assert.deepEqual(await verify([11, 20]), keys);
  await frame(50);
  await key('Control+Shift+v');
  const pasted = await save();
  const result = clip ? (await readClip(pasted)).editorKeys : JSON.parse(pasted.buffer).keys;
  assert.deepEqual(
    result.filter((k) => k.step === 50),
    mirrored.map((k) => ({ ...k, step: 50 })),
  );
  await key('Control+z');
  await frame(0);
  assert.deepEqual(await verify([11, 20]), keys);
  await key('Control+z');
  await verify([11]);
  await key('Control+Shift+z');
  await studio.selected([11, 20]);
  await verify([11, 20]);
  await key('Control+z');
  await key('Control+z');
  await verify([]);
}

async function dragGroup(clip) {
  const camera = await el('camera').inputValue();
  await el('camera').selectOption('front');
  const left = await studio.center(11);
  const right = await studio.center(20);
  await click('autoPose');
  for (const tool of ['autoPose', 'reach'])
    assert.equal(await el(tool).getAttribute('aria-pressed'), 'false');
  const canvas = el('view');
  await canvas.click({ position: left });
  await canvas.click({ position: right, modifiers: ['Shift'] });
  await studio.selected([11, 20]);

  // Drag the inactive hand through several pointer events. A click at the
  // same spot has to wait for release before collapsing the selection.
  const box = await canvas.boundingBox();
  const x = box.x + left.x,
    y = box.y + left.y;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y - 5, { steps: 6 });
  await page.mouse.up();
  await studio.selected([20, 11]);
  assert.equal(await el('joint').inputValue(), '11');
  const file = await save();
  const keys = clip ? (await readClip(file)).editorKeys : JSON.parse(file.buffer).keys;
  assert.deepEqual(sorted(keys.map((k) => k.joint)), [11, 20]);
  assert.ok(
    keys.every((k) => k.step === 0 && k.degrees.some((a) => Math.abs(a) > 0.01)),
    'Both hands must rotate',
  );
  await key('Control+z');
  await studio.selected([20, 11]);
  assert.equal(await el('keyCount').textContent(), '0', 'One undo should remove the entire drag');
  await canvas.click({ position: right });
  await studio.selected([20]);
  assert.equal(await el('keyCount').textContent(), '0');
  await click('autoPose');
  await el('camera').selectOption(camera);
}

async function openFrontRecording(file) {
  // Reuse the saved, unkeyed bank as a front-facing recording. Self-authored
  // files otherwise open in the orbit camera regardless of their view tag.
  const source = await readClip(file);
  const front = saveVideoMotion({ ...source, selfAnimated: false, mode: 'front' }, 'Both hands');
  await el('file').setInputFiles({
    name: 'Both hands.afvideo',
    mimeType: file.mimeType,
    buffer: Buffer.from(await front.arrayBuffer()),
  });
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('45');
  return source;
}

async function dragRecordingGroup(file) {
  const source = await openFrontRecording(file);
  const left = await recording.center(11);
  const right = await recording.center(20);
  await click('recordingAutoPose');
  for (const tool of ['recordingAutoPose', 'recordingReach'])
    assert.equal(await el(tool).getAttribute('aria-pressed'), 'false');
  const canvas = el('recordingCanvas');
  await canvas.click({ position: left });
  await canvas.click({ position: right, modifiers: ['Shift'] });
  await recording.selected([11, 20]);
  const box = await canvas.boundingBox();
  const x = box.x + left.x,
    y = box.y + left.y;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y - 5, { steps: 6 });
  assert.ok(await el('recording').isVisible(), 'Recording closed before release');
  await page.mouse.up();
  await el('recording').waitFor({ state: 'hidden' });
  await ready();
  await studio.selected([20, 11]);
  assert.equal(await el('joint').inputValue(), '11');
  assert.equal(await el('scrub').getAttribute('aria-valuenow'), '45');
  const edited = await readClip(await save());
  assert.deepEqual(sorted(edited.editorKeys.map((k) => k.joint)), [11, 20]);
  assert.ok(edited.editorKeys.every((k) => k.step === 45 && k.degrees.some((a) => Math.abs(a) > 0.01)));
  await key('Control+z');
  const restored = await readClip(await save());
  assert.equal(restored.editorKeys?.length ?? 0, 0);
  assert.deepEqual(restored.track.positions, source.track.positions);
  assert.ok(await el('undo').isDisabled(), 'Preview drag created multiple undo entries');
  if ((await el('autoPose').getAttribute('aria-pressed')) !== 'true') await click('autoPose');
  await click('clipExit');
}

async function dragAutoGroup({ connected = false, file } = {}) {
  const source = file && (await openFrontRecording(file));
  const tools = source ? recording : studio;
  const canvas = el(source ? 'recordingCanvas' : 'view');
  const camera = await el('camera').inputValue();
  if (!source) await el('camera').selectOption('front');
  const group = connected ? arms : [11, 20];
  const selectBoth = async () => {
    await tools.pick(20, [connected ? 'Control' : 'Shift']);
    await tools.selected(group);
  };
  await tools.pick(11);
  await selectBoth();
  // A click on an existing member only collapses the selection.
  await tools.pick(11);
  await tools.selected([11]);
  if (source) assert.ok(await el('recording').isVisible());
  else assert.equal(await el('keyCount').textContent(), '0');
  await selectBoth();

  // Even on the entire hand-to-hand path, only the two rings should
  // behave as IK targets. Measure the actual projected motion of each.
  const hands = () => Promise.all([tools.center(11), tools.center(20)]);
  const before = await hands();
  const box = await canvas.boundingBox();
  const x = box.x + before[0].x,
    y = box.y + before[0].y;
  const dx = 5,
    dy = -21;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  if (source) assert.ok(await el('recording').isVisible(), 'Preview closed before release');
  const live = await hands();
  await page.mouse.up();
  if (source) {
    await el('recording').waitFor({ state: 'hidden' });
    await ready();
    assert.equal(await el('scrub').getAttribute('aria-valuenow'), '45');
  }
  await studio.selected([...group.slice(1), 11]);
  assert.equal(await el('joint').inputValue(), '11');
  const after = source ? live : await hands();
  const moves = after.map((p, i) => ({ x: p.x - before[i].x, y: p.y - before[i].y }));
  for (const [index, move] of moves.entries())
    assert.ok(
      Math.hypot(move.x - dx, move.y - dy) < 9,
      'Missed hand ' + [11, 20][index] + ' ' + JSON.stringify(move),
    );
  assert.ok(Math.hypot(moves[0].x - moves[1].x, moves[0].y - moves[1].y) < 7, 'Hands did not move together');
  assert.ok(Number(await el('keyCount').textContent()) > 1);
  const draft = (await el('clipExit').isHidden()) ? JSON.parse((await save()).buffer) : null;
  await key('Control+z');
  assert.equal(await el('keyCount').textContent(), '0', 'The group drag should undo in one step');
  if (source) {
    const restored = await readClip(await save());
    assert.deepEqual(restored.track.positions, source.track.positions);
    assert.equal(restored.editorKeys?.length ?? 0, 0);
    await click('clipExit');
  } else {
    for (const [i, p] of (await hands()).entries())
      assert.ok(Math.hypot(p.x - before[i].x, p.y - before[i].y) < 1, 'Undo left a hand displaced');
    await el('camera').selectOption(camera);
  }
  return draft && sorted(new Set(draft.keys.map((k) => k.joint)));
}

// Compare to the original at the same step. Ordinary walking already bends
// the knees, lifts the feet and moves the pelvis up and down.
function jumpPhases(original, edited, apex, label) {
  const delta = (i, joint) => edited[i][joint].p.y - original[i][joint].p.y;
  const leg = (row, pad) => row[pad - 3].p.distanceTo(row[pad - 1].p);
  const bend = (i, pad) => leg(original[i], pad) - leg(edited[i], pad);
  const floor = (i) => Math.min(...[6, 7, 15, 16].map((j) => edited[i][j].p.y));
  const height = edited.map((_, i) => delta(i, 0));
  for (const joint of [0, 6, 7, 15, 16, 11, 20]) {
    const dy = delta(apex, joint);
    assert.ok(dy > 0.02, label + ' moved ' + original[apex][joint].name + ' by ' + dy + ' m');
  }
  for (const pad of [6, 15]) {
    assert.ok(delta(apex, pad) > height[apex] + 0.008, label + ' did not tuck foot ' + pad);
    assert.ok(bend(apex, pad) > 0.005, label + ' kept a straight leg at foot ' + pad);
  }
  for (const i of edited.keys()) assert.ok(floor(i) > -0.0005, label + ' below ground at ' + i);
  function crouch(start, end, phase) {
    const lowest = Math.min(...height.slice(start, end));
    const i = height.indexOf(lowest, start);
    assert.ok(lowest < -0.008, label + ' missing ' + phase + ' crouch');
    assert.ok(floor(i) < 0.0005, label + ' lost contact during ' + phase);
    assert.ok(Math.max(bend(i, 6), bend(i, 15)) > 0.005, label + ' missing knee bend during ' + phase);
    return i;
  }
  const load = crouch(0, apex, 'anticipation');
  const land = crouch(apex + 1, steps, 'landing');
  const recovery = steps - 1;
  for (const i of [0, recovery])
    for (const j of [0, 6, 15, 11, 20])
      assert.ok(edited[i][j].p.distanceTo(original[i][j].p) < 0.003, label + ' did not settle at ' + i);
  return [load, apex, land];
}

async function scrubHeight(i) {
  const scrub = el('scrub');
  const box = await scrub.boundingBox();
  await scrub.click({ position: { x: (i * box.width) / steps, y: box.height / 2 } });
  assert.equal(await scrub.getAttribute('aria-valuenow'), String(i));
  return (await studio.center(0)).y;
}

async function jumpButtons(original, edited, phases) {
  const shortcuts = el('flightSteps').locator('button');
  const names = ['Crouch', 'Takeoff', 'Apex', 'Landing', 'Absorb', 'Recover'];
  assert.deepEqual(await shortcuts.allTextContents(), names);
  const samples = [];
  const heights = [];
  for (const [i, name] of names.entries()) {
    const button = shortcuts.nth(i);
    await button.click();
    const sample = Number(await el('scrub').getAttribute('aria-valuenow'));
    assert.equal(await button.getAttribute('aria-current'), 'true', name);
    assert.equal(Number(await button.getAttribute('data-step')), sample);
    assert.ok(!i || samples.at(-1) < sample, 'Jump phases out of order at ' + name);
    samples.push(sample);
    heights.push((await studio.center(0)).y);
  }
  const [load, takeoff, apex, landing, absorb, recover] = samples;
  assert.deepEqual([load, apex, absorb], phases);
  for (const i of [takeoff, landing, recover])
    assert.ok(edited[i][0].p.distanceTo(original[i][0].p) < 0.003, 'Jump shortcut missed contact at ' + i);
  return { samples, heights };
}

async function adjustJump(track, samples, direction, label) {
  const [, takeoff, apex, landing] = samples;
  const panel = el('jumpArc');
  const peak = panel.locator('[data-handle="apex"]');
  const end = panel.locator('[data-handle="landing"]');
  const curve = panel.locator('.jumpCurve');
  const value = async (handle) => Number(await handle.getAttribute('aria-valuenow'));
  const goToApex = () => el('flightSteps').getByRole('button', { name: 'Apex' }).click();
  await goToApex();
  assert.ok(await panel.isVisible(), label + ' jump profile');
  const oldHeight = await value(peak);
  const oldRange = await value(end);
  const original = await curve.getAttribute('d');
  assert.match(original, /Q/);

  // A motion in the front camera must still be editable along the hidden
  // forward axis. The landing handle owns the entire pointer drag.
  const box = await end.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + direction * 24, y, { steps: 6 });
  await render();
  const range = await value(end);
  assert.ok((range - oldRange) * direction > 0.05, label + ' landing missed its drag');
  assert.notEqual(await curve.getAttribute('d'), original);
  await page.mouse.up();
  await peak.press('Shift+ArrowUp');
  await render();
  const raised = await value(peak);
  assert.ok(Math.abs(raised - oldHeight - 0.05) < 0.002, label + ' peak missed its keyboard edit');
  assert.equal(await value(end), range);
  await goToApex();
  const saved = await track();
  const root = (i) => saved[i][0].p;
  const start = root(takeoff),
    finish = root(landing);
  assert.ok(Math.abs(finish.x - start.x - range) < 0.001, label + ' saved range');
  assert.ok(Math.abs(root(apex).y - (start.y + finish.y) / 2 - raised) < 0.001, label + ' saved height');
  for (let i = takeoff; i <= landing; i++) {
    const t = (i - takeoff) / (landing - takeoff);
    const expected = start.x + (finish.x - start.x) * t;
    assert.ok(Math.abs(root(i).x - expected) < 0.0001, label + ' horizontal velocity changed at ' + i);
  }
  await key('Control+z');
  assert.equal(await value(peak), oldHeight);
  assert.equal(await value(end), range);
  await key('Control+z');
  assert.equal(await value(end), oldRange, label + ' range drag took multiple undos');
  assert.equal(await curve.getAttribute('d'), original);
}

async function jumpGestures(clip) {
  const camera = await el('camera').inputValue();
  await el('camera').selectOption('front');
  await click('scrub');
  const step = Number(await el('scrub').getAttribute('aria-valuenow'));
  assert.ok(step > 0 && step < steps);
  // Check the saved pose in world space so a camera change can't pass for a jump.
  async function track() {
    assert.equal(Number(await el('scrub').getAttribute('aria-valuenow')), step);
    const file = await save();
    if (clip) {
      const source = await readClip(file);
      const evaluator = compileClipKeys(source, source.editorKeys ?? []);
      return Array.from({ length: steps }, (_, i) => evaluator.pose(i, true).joints);
    }
    const take = core.load(JSON.parse(file.buffer));
    return Array.from({ length: steps }, (_, i) => {
      const pose = core.sample(i / steps);
      if (take.travel) for (const joint of pose.joints) joint.p.x += (pose.travel * i) / steps;
      return pose.joints;
    });
  }
  const start = await track();
  const handles = [0, 6, 15, 11, 20];
  const rings = () => Promise.all(handles.map(studio.center));
  for (const group of [[0], [15, 6]]) {
    await studio.pick(group[0]);
    if (group.length > 1) await studio.pick(group[1], ['Shift']);
    await studio.selected(group);
    const before = await rings();
    const target = before[handles.indexOf(group.at(-1))];
    const box = await el('view').boundingBox();
    const x = box.x + target.x,
      y = box.y + target.y;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 34, { steps: 5 });
    await page.mouse.up();
    await studio.selected(group);
    const label = (clip ? 'New motion' : 'Walk') + ' jump via ' + (group.length === 1 ? 'pelvis' : 'feet');
    const edited = await track();
    const phases = jumpPhases(start, edited, step, label);
    // Visit each phase in the live editor too. Compare the pelvis ring
    // before and after Undo at identical playhead positions.
    const { samples, heights } = await jumpButtons(start, edited, phases);
    await adjustJump(track, samples, group.length === 1 ? 1 : -1, label);
    await key('Control+z');
    assert.equal(await el('keyCount').textContent(), '0', 'One undo must remove the entire jump');
    assert.ok(await el('flightSteps').isHidden(), 'Undo left stale jump shortcuts');
    assert.ok(await el('jumpArc').isHidden(), 'Undo left a stale jump profile');
    const rise = [];
    for (const [n, i] of samples.entries()) rise.push((await scrubHeight(i)) - heights[n]);
    assert.ok(
      rise[0] < -1 && rise[2] > 5 && rise[4] < -1 && [1, 3, 5].every((i) => Math.abs(rise[i]) < 1),
      label + ' ring heights: ' + rise,
    );
    await scrubHeight(step);
    for (const [i, p] of (await rings()).entries())
      assert.ok(Math.hypot(p.x - before[i].x, p.y - before[i].y) < 1, 'Undo left a jump handle displaced');
  }

  // The From Above pad moves both hands in depth in the front camera.
  await studio.pick(11);
  await studio.pick(20, ['Shift']);
  await studio.selected([11, 20]);
  await el('posePad').scrollIntoViewIfNeeded();
  assert.ok(await el('planPeers').getAttribute('d'));
  const dx = clip ? -0.01 : 0.01;
  await el('posePad').press(clip ? 'ArrowLeft' : 'ArrowRight');
  await studio.selected([11, 20]);
  const shifted = (await track())[step];
  for (const joint of [11, 20]) {
    const move = shifted[joint].p.x - start[step][joint].p.x;
    assert.ok(
      Math.abs(move - dx) < 0.004,
      'From Above moved ' + start[step][joint].name + ' by ' + move + ' m',
    );
  }
  await key('Control+z');
  assert.equal(await el('keyCount').textContent(), '0');
  await click('home');
  await el('camera').selectOption(camera);
}

async function trial() {
  await click('physicsTab');
  await page.locator('#trialStatus[data-state=ready]').waitFor();
  await click('home');
  await studio.pick(11);
  await wheel(el('view'), -100);
  await studio.selected([11, 10]);
  await wheel(el('view'), 100);
  await studio.selected([11]);
  await studio.pick(20, ['Control']);
  await studio.selected(arms);
  await key('Escape');
  await studio.selected([20]);
  assert.equal(await el('physicsTab').getAttribute('aria-pressed'), 'true');
  assert.ok(await el('clipExit').isHidden());
  await click('motionTab');
}

async function designer() {
  await click('createRig');
  await el('rigStart').selectOption('copy');
  await el('newRigName').fill('Selection test');
  await click('buildRig');
  await el('designer').waitFor();
  const buttons = el('boneList').locator('button');
  const pick = (i, modifiers = []) => buttons.nth(i).click({ modifiers });
  async function selected(expected) {
    const indices = await buttons.evaluateAll((list) =>
      list.flatMap((b, i) => (b.getAttribute('aria-pressed') === 'true' ? [i] : [])),
    );
    assert.deepEqual(indices, sorted(expected));
    assert.equal(await el('boneName').inputValue(), await buttons.nth(expected.at(-1)).textContent());
  }
  await pick(11);
  await wheel(buttons.nth(11), -100);
  await selected([11, 10]);
  await wheel(buttons.nth(11), 100);
  await selected([11]);
  await pick(20, ['Control']);
  await selected(arms);
  assert.ok(await el('boneName').isDisabled());
  assert.ok(await el('removeBone').isDisabled());
  assert.equal(await el('boneMass').getAttribute('placeholder'), 'Mixed');
  const before = JSON.parse((await save()).buffer).design.bones;
  await el('boneMass').fill('0.45');
  await el('boneMass').press('Tab');
  await selected(arms);
  const after = JSON.parse((await save()).buffer).design.bones;
  for (const [i, b] of after.entries()) assert.equal(b.mass, arms.includes(i) ? 0.45 : before[i].mass);
  await click('undo');
  await selected(arms);
  assert.deepEqual(JSON.parse((await save()).buffer).design.bones, before);
  await pick(22, ['Shift']);
  await selected([...arms, 22]);
  await pick(10, ['Shift']);
  await selected([...arms.filter((i) => i !== 10), 22]);
  await pick(1);
  await selected([1]);
  await pick(1, ['Shift']);
  assert.ok(await el('poseBone').isDisabled());
  await pick(11);
  await pick(20, ['Control']);
  await click('poseBone');
  await studio.selected(arms);
}

async function secondary() {
  await click('rig5');
  await click('home');
  await click('secondary');
  await ready();
  const bones = el('motionGuides').locator('.secondaryBones');
  const pick = (joint, modifiers = []) =>
    bones.locator('circle[data-joint="' + joint + '"]').click({ modifiers });
  async function selected(ids) {
    const list = await bones
      .locator('.selected circle')
      .evaluateAll((dots) => dots.map((dot) => Number(dot.dataset.joint)));
    assert.deepEqual(sorted(list), sorted(ids), 'highlighted follow-through joints');
  }
  await pick(32);
  await selected([32]);
  await pick(33);
  await wheel(bones.locator('circle[data-joint="33"]'), -100);
  await selected([33, 32]);
  await pick(32);
  await pick(35, ['Control']);
  await selected([32, 33, 34, 35]);
  await pick(37, ['Shift']);
  const ids = [32, 33, 34, 35, 37];
  await selected(ids);
  await click('secondaryHard');
  await ready();
  const { resolved } = await readClip(await save());
  assert.deepEqual(sorted(resolved.secondary.bones.filter((b) => b.softness === 0).map((b) => b.joint)), ids);
  await key('Control+z');
  await ready();
  assert.equal((await readClip(await save())).resolved.secondary.bones.length, 0);
}

try {
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await el('rig5').waitFor({ timeout: 30000 });
  await click('home');
  await studio.exercise();
  await pickMeshes();
  assert.ok(await el('clipExit').isHidden());
  assert.equal((await el('keyCount').textContent()).trim(), '0');
  await keyGroup(false);
  await dragGroup(false);
  const hands = await dragAutoGroup();
  const connected = await dragAutoGroup({ connected: true });
  assert.deepEqual(connected, hands, 'Selecting the path added extra Auto Pose targets');
  await jumpGestures(false);
  await trial();

  await el('motionDuration').selectOption('2');
  await click('newMotion');
  await ready();
  await click('home');
  await studio.exercise();
  assert.ok(await el('undo').isDisabled(), 'Selecting bones created undo history');
  await keyGroup(true);
  await dragGroup(true);
  await dragAutoGroup();
  await jumpGestures(true);
  const file = await save();
  await click('clipExit');

  await el('file').setInputFiles(file);
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('45');
  await recording.exercise();
  assert.ok(await el('recording').isVisible());
  assert.equal(await el('recordingScrub').inputValue(), '45');
  await recording.pick(11);
  await recording.pick(20, ['Control']);
  await recording.selected(arms);
  await click('recordingEdit');
  await ready();
  await studio.selected(arms);
  assert.equal(await el('joint').inputValue(), '20');
  assert.equal(await el('scrub').getAttribute('aria-valuenow'), '45');
  await click('secondary');
  await ready();
  const eligible = await el('motionGuides')
    .locator('.secondaryBones .selected circle')
    .evaluateAll((dots) => dots.map((dot) => Number(dot.dataset.joint)));
  assert.deepEqual(sorted(eligible), [10, 11, 19, 20]);
  await click('clipExit');
  await dragRecordingGroup(file);
  await dragAutoGroup({ file });

  await click('animationLibrary');
  await click('graphIdle');
  await page.locator('#stateGraph:not([aria-busy])').waitFor();
  await el('graphScrub').fill('25');
  await graph.exercise();
  assert.ok(await el('stateGraph').isVisible());
  assert.equal(await el('graphScrub').inputValue(), '25');
  await graph.pick(11);
  await graph.pick(20, ['Control']);
  await graph.selected(arms);
  await click('graphEdit');
  await ready();
  await studio.selected(arms);
  await click('clipExit');

  await designer();
  await secondary();
  await touchSelection();
  assert.deepEqual(errors, []);
  console.log(
    'Draft, clip, recording, graph, rig designer, key history and follow-through selection passed.',
  );
} finally {
  await browser.close();
}
