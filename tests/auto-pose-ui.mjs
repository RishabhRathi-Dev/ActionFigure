import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { chromium } from 'playwright';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, fresh, steps } from '../apps/studio/core.js';

// Check the exported file as a player would, composing its local channels
// back to world space. A missing pad or pelvis channel can pass validation.
async function checkPlayback(bytes, edited) {
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  const nodes = new Map();
  scene.traverse((node) => nodes.set(node.userData.name, node));
  const [clip] = animations;
  const times = clip.tracks[0].times;
  assert.equal(times.length, steps + 1);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  for (const [i, time] of times.entries()) {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    for (const { name, p } of edited.sample(i / steps).joints) {
      const actual = new Vector3().setFromMatrixPosition(nodes.get(name).matrixWorld);
      assert.ok(actual.distanceTo(p) < 3e-6, 'GLB missed ' + name + ' at step ' + i);
    }
  }
}

const wasm = await readFile(new URL('../build/studio.wasm', import.meta.url));
const base = new Core(wasm);
const edited = new Core(wasm);
base.load(fresh());
const masses = base.mocapMasses();
const centre = (pose) =>
  pose.joints
    .reduce((sum, { p }, i) => sum.addScaledVector(p, masses[i]), new Vector3())
    .divideScalar(masses.reduce((a, b) => a + b));
const start = base.sample(0);
const initialMass = centre(start);
const joint = (name) => start.joints.findIndex((j) => j.name === name);
const hand = joint('Right hand');
const foot = joint('Right foot');
const support = joint('Left foot');
const chest = joint('Chest');
const torso = (pose) => pose.joints[chest].p.clone().sub(pose.joints[0].p);
const toSupport = ({ x, z }) => Math.hypot(x - start.joints[support].p.x, z - start.joints[support].p.z);

// The stock walk starts in double support. A hand edit must retain both
// footfalls. A lifted right foot must still leave the left stride untouched.
function checkGait(lifted) {
  for (let i = 0; i <= steps * 2; ++i) {
    const phase = i / (steps * 2);
    const a = base.sample(phase).joints;
    const b = edited.sample(phase).joints;
    for (const pad of lifted ? [support] : [support, foot]) {
      assert.equal(b[pad].planted, a[pad].planted);
      assert.ok(b[pad].p.distanceTo(a[pad].p) < 1e-4, 'Sliding ' + a[pad].name + ' at ' + phase);
    }
    assert.ok(b[foot].p.y > -1e-8, 'Foot dipped below ground at ' + phase);
    for (const [j, { name, parent, p }] of a.entries()) {
      if (parent < 0) continue;
      const delta = b[j].p.distanceTo(b[parent].p) - p.distanceTo(a[parent].p);
      assert.ok(Math.abs(delta) < 1e-7, 'Stretched ' + name + ' at ' + phase);
    }
  }
  assert.deepEqual(edited.sample(0), edited.sample(1));
}

await mkdir('build/screens', { recursive: true });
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
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const control = (id) => page.locator('#' + id);
  const click = (id) => control(id).click();
  const render = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const download = async (id) => {
    const event = page.waitForEvent('download');
    await click(id);
    return readFile(await (await event).path());
  };
  const take = async () => JSON.parse(await download('save'));
  const ring = (i) => page.locator('#motionGuides .autoHandle[data-joint="' + i + '"]');
  const overlay = (name) => page.locator('#motionGuides .' + name).getAttribute('d');
  const drag = async (point, dx, dy, capture) => {
    const x = point.x + point.width / 2;
    const y = point.y + point.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    if (capture) {
      await render();
      for (const name of ['weightShift', 'weightSupport', 'weightCentre']) {
        const path = await overlay(name);
        assert.ok(path?.startsWith('M') && !/NaN|Infinity/.test(path), 'Invalid live ' + name);
      }
      await page.screenshot({ path: 'build/screens/auto-pose-' + capture + '.png' });
    }
    await page.mouse.up();
    await render();
    assert.equal(await overlay('weightShift'), '', 'Weight shift lingered after pointer release');
  };
  const move = async (i, dx, dy) => {
    await render();
    const before = await ring(i).boundingBox();
    assert.ok(before, 'Missing ' + start.joints[i].name + ' ring');
    const previous = await overlay('weightCentre');
    await drag(before, dx, dy, i === hand ? 'hand' : 'foot');
    const after = await ring(i).boundingBox();
    assert.ok(after);
    assert.ok(
      Math.hypot(after.x - before.x - dx, after.y - before.y - dy) < Math.hypot(dx, dy) / 2,
      'Drag missed ' + start.joints[i].name,
    );
    assert.notEqual(await overlay('weightCentre'), previous, 'Frozen weight marker');
    const data = await take();
    assert.equal(data.plantFeet, true);
    assert.ok(data.keys.some((k) => k.joint === 0 && k.step === 0 && k.offset?.some(Math.abs)));
    edited.load(data);
    const pose = edited.sample(0);
    const mass = centre(pose);
    assert.ok(pose.joints[0].p.distanceTo(start.joints[0].p) > 0.005, 'Pelvis did not move');
    assert.ok(torso(pose).distanceTo(torso(start)) > 0.001, 'Torso moved rigidly');
    await click('dataTab');
    assert.ok(await control('massHeight').isVisible());
    assert.ok(Math.abs(parseFloat(await control('massHeight').textContent()) - mass.y) < 0.00051);
    await click('dataTab');
    checkGait(i === foot);
    return { data, pose, mass };
  };

  await page.goto(pathToFileURL(resolve(process.argv[2] ?? '.', 'ActionFigure.html')).href);
  await control('rig5').waitFor({ timeout: 30000 });
  await click('home');
  assert.equal(await control('autoPose').getAttribute('aria-pressed'), 'true');
  await click('reach');
  assert.ok(await ring(hand).isHidden());
  await click('autoPose');
  assert.equal(await control('reach').getAttribute('aria-pressed'), 'false');
  await control('camera').selectOption('side');
  await click('weight');
  const reach = await move(hand, 40, -20);
  assert.ok(reach.pose.joints[hand].p.x - start.joints[hand].p.x > 0.05);
  assert.ok(reach.mass.x - initialMass.x > 0.01, 'Weight did not follow hand');
  await click('undo');
  assert.deepEqual(await take(), fresh(), 'Hand drag used multiple history slots');
  await click('redo');
  assert.deepEqual(await take(), reach.data);
  // Move in depth without leaving the side camera. The whole floor
  // gesture shares a single history item with its balance corrections.
  await control('posePad').scrollIntoViewIfNeeded();
  assert.ok(await control('placement').isVisible());
  await drag(await control('planTarget').boundingBox(), 4, 10, 'depth');
  edited.load(await take());
  assert.ok(edited.sample(0).joints[hand].p.z - reach.pose.joints[hand].p.z > 0.025);
  checkGait(false);
  await click('undo');
  assert.deepEqual(await take(), reach.data);
  // Only end controllers and the new pelvis handle have a placement grid.
  await control('joint').selectOption({ label: 'Right elbow' });
  assert.ok(await control('placement').isHidden());
  await control('joint').selectOption({ label: 'Pelvis' });
  assert.ok(await control('placement').isVisible());
  assert.ok(await ring(0).isVisible());
  // A rotation edit to an auto-keyed pelvis must retain its translation.
  await control('axis2').fill('2');
  const pelvis = (data) => data.keys.find((key) => key.joint === 0 && key.step === 0);
  const rotated = pelvis(await take());
  assert.equal(rotated.degrees[2], 2);
  assert.deepEqual(rotated.offset, pelvis(reach.data).offset);
  await click('undo');
  assert.deepEqual(await take(), reach.data);
  await click('undo');

  const lift = await move(foot, 5, -20);
  assert.ok(lift.pose.joints[foot].p.y > 0.03);
  assert.equal(lift.pose.joints[foot].planted, false);
  const gain = toSupport(initialMass) - toSupport(lift.mass);
  assert.ok(gain > 0.03, 'Weight did not shift onto the planted foot');
  const pads = lift.data.keys.filter((key) => key.joint === foot);
  assert.ok(pads.some((k) => k.step === 0 && k.offset?.some(Math.abs)));
  assert.ok(
    pads.some((k) => k.step !== 0 && k.offset?.every((v) => v === 0)),
    'Missing foot return',
  );
  assert.equal(edited.sample(0.5).joints[foot].planted, true);
  const glb = await download('export');
  await checkPlayback(glb, edited);
  await click('undo');
  assert.deepEqual(await take(), fresh(), 'Foot drag used multiple history slots');
  await control('file').setInputFiles({
    name: 'lift.af.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(lift.data)),
  });
  await page.waitForFunction(() => Number(document.querySelector('#keyCount').textContent) > 0);
  assert.deepEqual(await take(), lift.data);
  assert.ok((await download('export')).equals(glb), 'Reopened take exported a different animation');

  await click('reviewTab');
  await click('protectPose');
  await click('closeReview');
  const locked = await take();
  assert.equal(locked.review.lock.start, 0);
  await render();
  const point = await ring(foot).boundingBox();
  assert.ok(point);
  await drag(point, 8, -22);
  assert.equal(Number(await control('joint').inputValue()), foot);
  assert.deepEqual(await take(), locked, 'Protected offset changed');

  // Duplicate an artist's keyed take. Pruning a whole arm changes the other
  // side's runtime indices. Renaming must leave the driver's roles intact.
  await click('reviewTab');
  await click('unlock');
  await click('closeReview');
  await click('reset');
  await click('poseTab');
  await control('joint').selectOption({ label: 'Right wrist' });
  await control('scrub').click();
  await control('axis1').fill('8');
  await click('createRig');
  await control('rigStart').selectOption('copy');
  await control('newRigName').fill('Puppet');
  await click('buildRig');
  const bone = (name) => control('boneList').getByRole('button', { name, exact: true }).click();
  const rename = async (name) => {
    await control('boneName').fill(name);
    await control('boneName').press('Tab');
  };
  await bone('Left shoulder');
  await click('removeBone');
  await bone('Right foot');
  await rename('Back pad');
  await bone('Right hand');
  await rename('Grip tip');
  await bone('Chest');
  await click('addBone');
  await rename('Puppet string');
  await click('poseBone');
  await control('scrub').click();
  await control('axis1').fill('12');
  await click('home');
  await control('camera').selectOption('side');
  const puppet = await take();
  const index = (name) => puppet.design.bones.findIndex((b) => b.name === name);
  assert.notEqual(index('Grip tip'), hand);
  assert.deepEqual(puppet.keys, [
    { joint: index('Right wrist'), step: 60, degrees: [0, 8, 0] },
    { joint: index('Puppet string'), step: 60, degrees: [0, 12, 0] },
  ]);
  for (const name of ['Grip tip', 'Back pad']) {
    const id = index(name);
    await render();
    const before = await ring(id).boundingBox();
    assert.ok(before, name);
    await drag(before, 10, -15);
    const after = await ring(id).boundingBox();
    assert.ok(Math.hypot(after.x - before.x - 10, after.y - before.y + 15) < 2, name);
    assert.equal(Number(await control('joint').inputValue()), id);
  }
  const posed = await take();
  assert.deepEqual(posed.design, puppet.design);
  assert.deepEqual(
    posed.keys.filter((k) => k.step === 60),
    puppet.keys,
  );
  edited.load(posed);
  await checkPlayback(await download('export'), edited);
  await click('undo');
  await click('undo');
  assert.deepEqual(await take(), puppet);
  assert.deepEqual(errors, []);
  console.log(
    'Auto pose passed. Hand advanced centre of mass by ' +
      Math.round(1000 * (reach.mass.x - initialMass.x)) +
      ' mm. Foot lift moved it ' +
      Math.round(1000 * gain) +
      ' mm closer to support.',
  );
} finally {
  await browser.close();
}
