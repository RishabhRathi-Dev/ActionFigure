import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { openGraph } from '../apps/studio/graph-file.js';

const core = new Core(await readFile('build/studio.wasm'));
await mkdir('build/screens', { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  downloadsPath: resolve('build/downloads'),
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-gpu-compositing',
    '--num-raster-threads=1',
  ],
});
const page = await browser.newPage({
  acceptDownloads: true,
  offline: true,
  viewport: { width: 1440, height: 900 },
});
const el = (id) => page.locator('#' + id);
const click = (id) => el(id).click();
const pressed = async (id) => (await el(id).getAttribute('aria-pressed')) === 'true';
const snap = (name) => page.screenshot({ path: 'build/screens/secondary-' + name + '.png' });
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.on('dialog', (d) => d.accept());
const ready = () => page.locator('#clipActions[aria-busy=false]').waitFor();
async function graphReady() {
  await page.locator('#stateGraph:not([aria-busy])').waitFor();
  assert.equal(
    await el('graphStatus').getAttribute('data-warning'),
    null,
    await el('graphStatus').textContent(),
  );
}
async function download(button) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(button)]);
  return {
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: await readFile(await file.path()),
  };
}
try {
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await click('rig5');
  await click('home');
  await click('secondary');
  await ready();
  await snap('studio');
  await page.setViewportSize({ width: 390, height: 844 });
  await snap('phone');
  await click('secondaryNext');
  await click('secondaryPrev');
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await pressed('secondary'), true);
  assert.equal(await pressed('autoPhysics'), false);
  const trunk = el('motionGuides').locator('.secondaryBones circle').filter({ hasText: 'Trunk 2' });
  await trunk.click();
  assert.equal(await el('secondaryName').textContent(), 'Trunk 2');
  await click('secondaryChain');
  await click('secondaryHard');
  await ready();
  assert.equal(await pressed('secondaryHard'), true);
  await click('undo');
  await ready();
  assert.equal(await pressed('secondarySoft'), true);
  await click('redo');
  await ready();
  await click('secondaryChain');
  await click('secondarySoft');
  await ready();
  await el('secondaryDamping').fill('71');
  await ready();
  const file = await download('save');
  const { sequence } = await openVideoMotion(core, new Blob([file.buffer]));
  const { secondary, secondaryOnly, positions } = sequence.resolved;
  assert.equal(secondaryOnly, true);
  assert.equal(secondary.damping, 0.71);
  assert.equal(secondary.bones.filter((b) => b.softness > 0).length, 1);
  assert.ok(secondary.bones.some((b) => b.softness === 0));
  assert.notDeepEqual(positions, sequence.track.positions);
  await click('secondaryClose');
  assert.equal(await pressed('secondary'), true);
  await click('clipExit');
  await el('file').setInputFiles(file);
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('45');
  assert.equal(await pressed('recordingSecondary'), true);
  assert.match(await el('recordingTitle').textContent(), /Saved motion/);
  assert.doesNotMatch(await el('recordingStatus').textContent(), /Editor physics applied/);
  await click('recordingSecondary');
  await el('recordingSecondaryPanel').waitFor();
  await snap('recording');
  await el('recordingSecondaryStrength').fill('53');
  await ready();
  assert.equal(await el('secondaryStrength').inputValue(), '53');
  await click('autoPhysics');
  await ready();
  assert.equal(await pressed('secondary'), true);
  assert.equal(await pressed('autoPhysics'), true);
  await click('secondary');
  await ready();
  assert.equal(await pressed('secondary'), false);
  assert.equal(await pressed('autoPhysics'), true);
  await click('clipExit');
  await click('animationLibrary');
  await click('graphMixed');
  await graphReady();
  await el('graphScrub').fill('120');
  await click('graphSecondary');
  await graphReady();
  await el('graphSecondaryPanel').waitFor();
  await click('graphSecondaryHard');
  await graphReady();
  await snap('graph');
  const saved = await download('graphSave');
  const data = await openGraph(core, new Blob([saved.buffer]));
  assert.equal(data.secondary.bones[0].softness, 0);
  await page.locator('#graphRigs [data-rig="stock-3"]').click();
  await graphReady();
  assert.equal(await pressed('graphSecondary'), true);
  await el('graphFile').setInputFiles(saved);
  await graphReady();
  await click('graphBuild');
  await ready();
  const built = await openVideoMotion(core, new Blob([(await download('save')).buffer]));
  assert.deepEqual(built.sequence.resolved.secondary, data.secondary);
  assert.equal(built.sequence.resolved.autoPhysics, true);
  await click('clipExit');
  const base = newMotion(core, fresh(), 2);
  const arm = (step, inside) => ({ step, joint: 10, degrees: inside ? [-120, -16, 0] : [-120, 0, 20] });
  const sweep = compileClipKeys(base, [arm(0, false), arm(42, true), arm(78, true), arm(120, false)]).bake();
  sweep.pinSteps = [60];
  const buffer = Buffer.from(await saveVideoMotion(sweep, 'Arm').arrayBuffer());
  await el('file').setInputFiles({ name: 'Arm.afvideo', mimeType: 'application/octet-stream', buffer });
  await el('recordingEdit').waitFor();
  await el('recordingScrub').fill('60');
  await click('recordingAutoPhysics');
  await ready();
  await click('weight');
  await el('motionGuides').locator('.selfOverlap[d^=M]').waitFor();
  await click('dataTab');
  await click('clipSelfContact');
  await snap('contacts');
  assert.equal(await pressed('weight'), true);
  assert.match(await el('clipReport').textContent(), /Self contacts/);
  assert.deepEqual(errors, []);
  console.log(
    'Secondary controls, chain edits, history, recording, retargeted graph and composed motion passed.',
  );
} catch (e) {
  await snap('failure');
  throw e;
} finally {
  await browser.close();
}
