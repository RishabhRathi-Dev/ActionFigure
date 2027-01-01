import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, steps } from '../apps/studio/core.js';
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
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const render = () => page.clock.runFor(48);
  async function download(id) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    return readFile(await file.path());
  }
  async function save() {
    return (await openVideoMotion(core, new Blob([await download('save')]))).sequence;
  }
  async function centre(locator) {
    const box = await locator.boundingBox();
    assert.ok(box?.width && box.height, 'Missing ' + locator);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  // Pause wall time so the transport can be checked against the saved
  // nonuniform sample clock even when WebGL is software rendered.
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:05:00Z'));
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href);
  await el('rig5').waitFor({ timeout: 30000 });
  await render();
  await click('home');
  await el('camera').selectOption('side');
  await el('travel').locator('..').click();
  await click('poseTab');
  const draft = JSON.parse(await download('save'));
  core.load(draft);
  const poses = Array.from({ length: steps + 1 }, (_, i) => {
    const pose = core.sample(i / steps);
    for (const joint of pose.joints) joint.p.x += (pose.travel * i) / steps;
    return pose;
  });
  const hand = poses[0].joints.findIndex((j) => j.name === 'Right hand');
  const foot = poses[0].joints.findIndex((j) => j.name === 'Right foot');
  const guides = el('motionGuides');
  const marker = (i, layer = guides, joint = hand) =>
    layer.locator('.pathHandle[data-joint="' + joint + '"][data-step="' + i + '"]');
  const duration = poses[0].duration / draft.speed;
  const dt = duration / steps;
  const dots = guides.locator('.spacingDots');
  async function preview(fromStep, toStep, layer = guides) {
    await render();
    const from = await centre(marker(fromStep, layer)),
      to = await centre(marker(toStep, layer));
    assert.ok(Math.hypot(from.x - to.x, from.y - to.y) > 12);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await render();
    const badge = layer.locator('.pathFrame');
    assert.ok(await badge.isVisible());
    assert.match(await badge.textContent(), toStep > fromStep ? /earlier/ : /later/);
    assert.ok(await layer.locator('.pathExtent').isVisible());
    assert.match(
      await layer.locator('.spacingDots').getAttribute('d'),
      /M.*M/,
      'No spacing preview while dragging',
    );
    return from;
  }
  async function cancel() {
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await render();
    assert.equal(await dots.getAttribute('d'), null);
  }
  async function release() {
    await page.mouse.up();
    await render();
    assert.equal(await dots.getAttribute('d'), null, 'Spacing preview persisted after release');
    await el('clipExit').waitFor();
    return save();
  }
  await el('joint').selectOption(String(hand));
  await render();
  assert.ok(!(await pressed('timePaths')));
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await render();
    for (const expected of [true, false]) {
      const p = await centre(el('timePaths'));
      await page.touchscreen.tap(p.x, p.y);
      await render();
      assert.equal(await pressed('timePaths'), expected, 'Clock inaccessible at ' + viewport.width);
    }
  }
  await page.setViewportSize(desktop);
  await click('timePaths');
  await render();
  assert.ok(!(await pressed('editPaths')));
  assert.ok(await el('falloffShape').isHidden());
  assert.ok(await el('pathFalloff').isVisible());
  const start = 90,
    end = 100;
  const point = await centre(marker(start));
  await page.mouse.click(point.x, point.y);
  await render();
  assert.equal(await step(), start);
  assert.ok(await el('clipExit').isHidden());
  assert.deepEqual(JSON.parse(await download('save')), draft, 'A timing click authored a change');
  await click('home');
  await preview(start, end);
  await cancel();
  assert.ok(await el('clipExit').isHidden(), 'Cancelling a gesture converted the draft');
  assert.deepEqual(JSON.parse(await download('save')), draft, 'Cancel changed the draft');
  // The later pose now arrives earlier, but every whole-body sample
  // and the overall duration should survive the draft-to-clip handoff.
  await click('home');
  await preview(start, end);
  assert.ok(await el('clipExit').isHidden(), 'A draft was converted before release');
  const timed = await release();
  const { times, count } = timed;
  assert.equal(count, poses.length);
  assert.ok(timed.variableTime);
  assert.equal(times[0], 0);
  assert.ok(Math.abs(times.at(-1) - duration) < 1e-7);
  assert.ok(times[end] < end * dt - 0.025, 'Timing did not pull the later pose forward');
  assert.ok(Math.abs(times[10] - 10 * dt) < 1e-7, 'A remote sample was retimed');
  const stride = timed.track.positions.length / count;
  const point3 = new Vector3();
  for (const [i, pose] of poses.entries()) {
    if (i) assert.ok(times[i] > times[i - 1], 'Non-increasing time at ' + i);
    for (const [j, joint] of pose.joints.entries()) {
      point3.fromArray(timed.track.positions, i * stride + 3 * j);
      assert.ok(point3.distanceTo(joint.p) < 1e-5, joint.name + ' changed at ' + i);
    }
  }
  assert.deepEqual(timed.editorKeys ?? [], []);
  for (const name of ['spacingFast', 'spacingSlow'])
    assert.match(
      await guides.locator('.' + name).getAttribute('d'),
      /^M.*L/,
      'Speed colours missing after release',
    );
  await click('undo');
  const buffer = await download('save');
  const uniform = (await openVideoMotion(core, new Blob([buffer]))).sequence;
  assert.ok(
    uniform.times.every((t, i) => Math.abs(t - i * dt) < 1e-7),
    'One Undo did not restore the source clock',
  );
  assert.deepEqual(timed.poseTimes, uniform.times, 'Loss of the original interpolation clock');
  assert.deepEqual(uniform.track.positions, timed.track.positions);
  assert.ok(await el('undo').isDisabled());
  await click('redo');
  assert.deepEqual((await save()).times, times);

  // Visit the edited time in Studio, then play the actual GLB with
  // Three.js. The motion should advance while the support foot stays put.
  await click('home');
  await render();
  await click('play');
  await page.clock.runFor(Math.round(start * dt * 1000));
  const displayed = await step();
  assert.ok(displayed > start, 'Playback ignored the retimed interval');
  assert.ok(Math.abs(times[displayed] - start * dt) < 0.03, 'Playback used a linear clock');
  await click('play');
  const bytes = await download('export');
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  const [animation] = animations;
  assert.deepEqual(animation.tracks[0].times, Float32Array.from(times));
  const nodes = new Map();
  scene.traverse((node) => nodes.set(node.userData.name, node));
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(animation).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const sample = (t, joint) => {
    mixer.setTime(t);
    scene.updateMatrixWorld(true);
    return nodes.get(poses[0].joints[joint].name).getWorldPosition(point3);
  };
  const fixed = poses[start].joints[foot].p;
  for (let i = start - 4; i <= end + 4; i++) {
    assert.ok(poses[i].joints[foot].planted);
    const time = animation.tracks[0].times[i];
    assert.ok(sample(time, hand).distanceTo(poses[i].joints[hand].p) < 1e-5, 'GLB changed the hand path');
    assert.ok(
      sample((time + times[i + 1]) / 2, foot).distanceTo(fixed) < 0.0005,
      'GLB lost the planted foot',
    );
  }
  // The opposite gesture in an existing clip should delay the pose.
  await click('undo');
  await click('poseTab');
  await el('joint').selectOption(String(hand));
  if (!(await pressed('timePaths'))) await click('timePaths');
  await click('home');
  await preview(end, start);
  const delayed = await release();
  assert.ok(delayed.times[start] > start * dt + 0.025, 'Reverse drag did not delay the pose');
  assert.deepEqual(delayed.track.positions, uniform.track.positions);
  await click('undo');
  assert.deepEqual((await save()).times, uniform.times);

  // Force the 181-frame guide window away from frame zero. In Follow,
  // seeking to the mouse must not move the trail out from under it.
  async function enter(id, value) {
    await click(id);
    await el('frameValue').fill(String(value));
    await el('frameValue').press('Enter');
    await render();
  }
  await enter('intervalCount', 241);
  if (!(await el('clipFollow').isChecked())) await el('clipFollow').locator('..').click();
  await enter('step', 200);
  const extended = await save();
  assert.equal(extended.count, 241);
  const from = await preview(start, 105);
  await page.mouse.wheel(0, -120);
  await render();
  assert.ok(Number(await el('pathFalloff').inputValue()) > 0.32);
  assert.equal(await step(), 105);
  const stable = await centre(marker(start));
  assert.ok(Math.hypot(stable.x - from.x, stable.y - from.y) < 1, 'Follow shifted during timing drag');
  await cancel();
  assert.ok(await el('clipFollow').isChecked());
  assert.deepEqual(await save(), extended, 'Cancelling changed the long clip');
  await click('undo');
  assert.deepEqual((await save()).times, uniform.times, 'Cancel left an extra undo step');
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download('save')), draft, 'Timing changed the original draft');

  // Ordinary pose keys travel with the body. Only an explicit review
  // lock should pin their playback time when making the sampled copy.
  await click('home');
  await click('poseTab');
  await el('joint').selectOption(String(hand));
  await enter('step', start);
  await click('addKey');
  await click('home');
  const keyed = JSON.parse(await download('save'));
  assert.ok(keyed.keys.some((k) => k.step === start));
  if (!(await pressed('timePaths'))) await click('timePaths');
  await preview(start, end);
  const copy = await release();
  assert.ok(copy.times[start] < copy.poseTimes[start]);
  await enter('intervalCount', 241);
  const extendedCopy = await save();
  assert.deepEqual(extendedCopy.times.slice(0, copy.count), copy.times);
  assert.deepEqual(extendedCopy.poseTimes.slice(0, copy.count), copy.poseTimes);
  await click('undo');
  assert.deepEqual((await save()).times, copy.times);
  await click('clipExit');
  assert.deepEqual(JSON.parse(await download('save')), keyed);

  // Timing only needs a projected trajectory, even on a bone without
  // a dedicated auto-pose handle.
  await click('home');
  if (await pressed('autoPose')) await click('autoPose');
  const elbow = poses[0].joints.findIndex((j) => j.name === 'Right elbow');
  await el('joint').selectOption(String(elbow));
  if (!(await pressed('timePaths'))) await click('timePaths');
  await render();
  assert.ok(await el('editPaths').isHidden());
  const a = await centre(marker(start, guides, elbow));
  const b = await centre(marker(end, guides, elbow));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await render();
  const jointEdit = await release();
  assert.ok(jointEdit.times[end] < jointEdit.poseTimes[end] - 0.02);
  await click('clipExit');

  // Start the same gesture in each preview. The copy and its Undo
  // should reach Studio together only when the pointer is released.
  for (const prefix of ['recording', 'graph']) {
    await page.reload();
    await el('rig5').waitFor();
    await click('home');
    if (prefix === 'recording') {
      await el('file').setInputFiles({ name: 'Walk.afvideo', mimeType: 'application/octet-stream', buffer });
      await el('recordingEdit').waitFor();
    } else {
      await click('animationLibrary');
      await click('graphWalk');
      await render();
      await page.locator('#stateGraph:not([aria-busy])').waitFor();
    }
    await el(prefix + 'Scrub').fill('25');
    await render();
    const layer = el(prefix + 'MotionGuides');
    const ring = await centre(layer.locator('.autoHandle[data-joint="' + hand + '"]'));
    await page.mouse.click(ring.x, ring.y);
    await render();
    await click(prefix + 'TimePaths');
    await preview(start, end, layer);
    assert.ok(await el('clipExit').isHidden());
    const copy = await release();
    assert.ok(await pressed('timePaths'));
    assert.ok(copy.times[end] < copy.poseTimes[end] - 0.025);
    await click('undo');
    const original = await save();
    assert.deepEqual(original.times, copy.poseTimes);
    assert.deepEqual(original.track.positions, copy.track.positions);
    assert.ok(await el('undo').isDisabled());
    await click('clipExit');
  }
  assert.deepEqual(errors, []);
  console.log(
    'Path timing, touch, Follow, recording and graph previews, Undo, playback and GLB contacts passed.',
  );
} finally {
  await browser.close();
}
