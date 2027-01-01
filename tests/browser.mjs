import assert from 'node:assert/strict';
import { checkRigUI } from './designer-ui.mjs';
import { checkMuscleUI } from './muscle-ui.mjs';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { validateBytes } from 'gltf-validator';
import { rigs } from '../apps/studio/core.js';

await mkdir('build/screens', { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
  downloadsPath: resolve('build/downloads'),
  // Keep software WebGL, but avoid a second GPU allocation for the browser compositor.
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-gpu-compositing',
    '--num-raster-threads=1',
  ],
});
const errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: process.env.AF_LOW_MEMORY ? 0.75 : 1,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(7500);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
      console.error(msg.text());
    }
  });
  page.on('request', (req) => {
    assert.ok(!req.url().startsWith('http'), 'Studio made a network request');
  });
  const directory = process.argv[2] ?? '.';
  const studioURL = pathToFileURL(resolve(directory, 'ActionFigure.html')).href;
  for (const entry of ['index.html', 'apps/studio/index.html']) {
    await page.goto(pathToFileURL(resolve(directory, entry)).href, { waitUntil: 'commit' });
    await page.waitForURL(studioURL);
    // Cold WebGL initialization can take longer on a loaded software renderer.
    await page.locator('#rig5').waitFor({ timeout: 30000 });
    assert.equal(await page.locator('#rigs button').count(), 6);
    assert.equal(await page.locator('#fatal').isVisible(), false);
    assert.equal(await page.locator('main').evaluate((main) => getComputedStyle(main).display), 'grid');
    await page.locator('#play').click();
    assert.equal(await page.locator('#play').getAttribute('aria-pressed'), 'true');
  }
  await page.goto(studioURL);
  const click = (id) => page.locator('#' + id).click();
  const value = (id) => page.locator('#' + id).inputValue();
  const text = (id) => page.locator('#' + id).textContent();
  const capture = async (name) => {
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    await page.screenshot({ path: 'build/screens/' + name + '.png' });
  };
  const download = async (id) => {
    const file = page.waitForEvent('download');
    await click(id);
    return readFile(await (await file).path());
  };
  await capture('start');
  assert.equal(await page.locator('#fatal').isVisible(), false, await text('fatal'));
  assert.equal(await text('takeName'), 'Human / Walk cycle');
  assert.equal(await page.locator('#muscleTab').isVisible(), true);
  // The offline guide can be opened mid-playback, including over another dialog.
  await click('help');
  assert.equal(await page.locator('#offlineDownload').count(), 0);
  const index = page.locator('#guideTopics button');
  const search = page.locator('#guideSearch');
  assert.equal(await index.count(), 15);
  assert.equal(await text('guideStatus'), 'Get started');
  assert.equal(await page.locator('#guideRigs svg').count(), rigs.length);
  await capture('help');
  for (const button of await index.all()) {
    await button.click();
    const article = page.locator('#guide article:visible');
    assert.equal(await article.count(), 1);
    assert.equal(await article.getAttribute('data-title'), await button.textContent());
    assert.equal(await page.locator('#guideGo').isVisible(), !!(await article.getAttribute('data-panel')));
  }
  await search.fill('kick');
  assert.equal(await text('guideStatus'), 'Kick recovery');
  await search.fill('no-such-help-page');
  assert.equal(await page.locator('#guideEmpty').isVisible(), true);
  await click('guideClear');
  assert.equal(await page.locator('#guideTopics button:visible').count(), 15);
  await search.fill('recording playback');
  assert.equal(await text('guideStatus'), 'Recording playback');
  assert.match(await page.locator('#guide article:visible').textContent(), /\.afmotion\.json/);
  await search.fill('pose keys');
  await click('guideGo');
  assert.equal(await page.locator('#poseTab').getAttribute('aria-pressed'), 'true');
  const poseStep = await text('step');
  await page.keyboard.press('?');
  assert.equal(await text('guideStatus'), 'Pose & keys');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('k');
  assert.equal(await text('step'), poseStep);
  assert.equal(await page.locator('#undo').isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#poseTab').getAttribute('aria-pressed'), 'true');
  await click('motionTab');
  await click('play');
  await page.keyboard.press('F1');
  const frozen = await text('step');
  await capture('help-playing');
  assert.equal(await text('step'), frozen);
  await page.keyboard.press('Escape');
  await page.waitForFunction((before) => document.querySelector('#step').textContent !== before, frozen);
  await click('play');
  await page.setViewportSize({ width: 390, height: 670 });
  await click('help');
  await page.locator('#guidePicker').selectOption({ label: 'Custom muscles' });
  await capture('help-phone');
  assert.equal(await text('guideStatus'), 'Custom muscles');
  for (const id of ['guide', 'guideBody']) {
    assert.ok(await page.locator('#' + id).evaluate((node) => node.scrollWidth <= node.clientWidth));
  }
  await click('guideGo');
  assert.equal(await page.locator('#muscleTab').getAttribute('aria-pressed'), 'true');
  await page.setViewportSize({ width: 1440, height: 900 });
  await checkMuscleUI(page, studioURL);
  await checkRigUI(page, studioURL);
  await page.goto(studioURL);
  await click('muscleTab');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  assert.equal(await text('musclePresets'), 'Load 9 presets');
  await click('loadAnatomy');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  assert.equal(await page.locator('#muscleChoice option').count(), 13);
  assert.match(await text('estimateSource'), /Left knee/);
  assert.equal(await value('estimatePennation'), '15');
  await page.locator('#estimateMass').fill('0.106');
  await page.keyboard.press('F1');
  assert.equal(await text('guideStatus'), 'Custom muscles');
  await click('guideGo');
  assert.equal(await value('estimateMass'), '0.106');
  assert.equal(await page.locator('#muscleTab').getAttribute('aria-pressed'), 'true');
  await page.locator('#estimateFibre').fill('100');
  await page.locator('#estimateStress').fill('300');
  await page.locator('#estimatePennation').fill('90');
  assert.equal(await page.locator('#estimateApply').isDisabled(), true);
  assert.equal(await text('estimateForce'), '—');
  await page.locator('#estimatePennation').fill('60');
  assert.equal(await text('estimateForce'), '150.00 N');
  assert.equal(await text('estimateArea'), '10.00 cm²');
  await click('estimateApply');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  assert.equal(await text('estimateCurrent'), '150.00 N');
  const anatomical = JSON.parse(await download('muscleExport'));
  assert.ok(Math.abs(anatomical.muscles[0].capacity - 150) < 1e-10);
  assert.equal(anatomical.muscles[0].massKg, undefined);
  assert.equal(anatomical.inputs, undefined);
  await capture('anatomy');
  await click('estimateReset');
  assert.equal(await value('estimatePennation'), '15');
  assert.equal(await text('estimateCurrent'), '150.00 N');
  await click('undo');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  assert.equal(await text('estimateCurrent'), await text('estimateForce'));
  await click('undo');
  await page.locator('#muscleEmpty').waitFor();
  await click('driveShortcut');
  await click('dataTab');
  await page.locator('#driveMonitor').waitFor();
  assert.equal(await value('driveMode'), 'muscles');
  await click('undo');
  await click('motionTab');
  // Restore the authored walk's initial frame and camera before the
  // coordinate-based drag. An asynchronous physical preview can refit both.
  await page.goto(studioURL);
  await page.locator('#rig5').waitFor();
  await capture('pose-start');
  // Measure from the fitted camera centre. The pose strip can change
  // the available height, which also changes the projected bone length.
  const stage = await page.locator('#viewport').boundingBox();
  const armX = stage.x + stage.width / 2 - stage.height * 0.063;
  const armY = stage.y + stage.height * 0.376;
  await page.mouse.move(armX, armY);
  assert.equal(await text('hover'), 'Right elbow');
  await page.mouse.down();
  await page.mouse.move(armX - 52, armY - 34, { steps: 5 });
  await page.mouse.up();
  assert.equal(await text('keyCount'), '1');
  const dragged = JSON.parse((await download('save')).toString());
  assert.ok(dragged.keys[0].degrees.some(Math.abs));
  await click('undo');
  assert.equal(await text('keyCount'), '0');
  await click('motionTab');
  await click('play');
  await page.waitForFunction(() => document.querySelector('#step').textContent !== '006');
  await click('play');
  await click('home');
  assert.equal(await text('step'), '000');
  for (const [i, [name, , action]] of rigs.entries()) {
    await click('rig' + i);
    await click('walk');
    assert.equal(await text('takeName'), name + ' / Walk cycle');
    for (const acting of [false, true]) {
      if (acting) await click('act');
      assert.equal(await text('takeName'), name + ' / ' + (acting ? action : 'Walk cycle'));
      const bytes = await download('export');
      const { issues } = await validateBytes(bytes, { format: 'glb' });
      assert.equal(issues.numErrors + issues.numWarnings, 0);
    }
    await click('home');
    await page.locator('#scrub').click();
    assert.equal(await text('step'), '060');
    await capture(name);
    console.log(name, 'walk and acting exported');
  }
  await click('rig0');
  const ready = async () => {
    await page.locator('#trialStatus[data-state="ready"]').waitFor();
    assert.equal(await page.locator('#export').isEnabled(), true);
  };
  await click('experiments');
  assert.match(await text('parameterName'), /palm gap/);
  await capture('mechanics');
  for (const name of ['Door', 'Reach', 'Strap', 'Cape', 'Catch']) {
    await page.locator('#cases').getByRole('button', { name, exact: true }).click();
    assert.equal(await page.locator('#graphs .trace').count(), 3);
  }
  await page.locator('#parameter').fill('0');
  await page.locator('#moment').fill('0');
  assert.match(await page.locator('.trace strong').first().textContent(), /3.600/);
  await click('benchHelp');
  assert.equal(await text('guideStatus'), 'Mechanics lab');
  assert.equal(await page.locator('#guideGo').isVisible(), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#bench').isVisible(), true);
  assert.equal(await value('moment'), '0');
  console.log('Studio help passed 15 topics, search, shortcuts, phone, playback, muscles and mechanics');
  const trace = await download('traceExport');
  assert.equal(trace.toString().trim().split('\n').length, 122);
  await click('dismissBench');
  await click('physicsTab');
  await ready();
  assert.match(await text('takeName'), /Walk · Physics/);
  const gravity = page.locator('#gravity');
  assert.equal(await value('gravity'), '9.81');
  await gravity.fill('9.5');
  await click('runTrial');
  await ready();
  assert.equal(JSON.parse(await download('save')).physics.gravity, 9.5);
  await click('trialJump');
  await ready();
  assert.equal(await value('gravity'), '9.81');
  assert.equal(await gravity.isDisabled(), true);
  await click('trialWalk');
  await ready();
  assert.equal(await gravity.isEnabled(), true);
  const drive = page.locator('#driveMode');
  assert.equal(await value('driveMode'), 'guided');
  const cycles = page.locator('#walkCycles');
  assert.equal(await cycles.isVisible(), false);
  assert.equal(await page.locator('#capacity').isVisible(), false);
  await drive.selectOption('muscles');
  await ready();
  assert.equal(await text('guideForce'), '0 N');
  assert.equal(await text('motorWork'), '0.000 J');
  assert.ok(parseFloat(await text('peakTension')) > 0);
  assert.ok(parseFloat(await text('peakActivation')) > 0);
  assert.equal(await text('saturation'), '0 / 144');
  assert.equal(await value('walkCycles'), '1');
  await cycles.selectOption('5');
  await ready();
  const scrub = page.locator('#scrub');
  assert.equal(await scrub.getAttribute('aria-valuemax'), '600');
  assert.equal(await text('intervalCount'), '600');
  assert.equal(await text('step'), '006');
  assert.equal(await page.locator('#ticks .boundary').count(), 6);
  assert.ok((await page.locator('#tracks .strip').count()) >= 10);
  await click('home');
  await click('prev');
  assert.equal(await text('step'), '600');
  assert.match(await text('trialStatus'), /Walk 5\/5/);
  await click('dataTab');
  assert.equal((await download('driveCSV')).toString().trim().split('\n').length, 601);
  await click('dataTab');
  const longWalk = await download('save');
  assert.equal(JSON.parse(longWalk).physics.cycles, 5);
  const longBake = await download('export');
  assert.match(await text('notice'), /601 simulated samples/);
  await scrub.click();
  assert.equal(await text('step'), '300');
  await capture('continuous-walk');
  await click('poseTab');
  assert.equal(await text('step'), '060');
  assert.equal(await text('intervalCount'), '120');
  await click('addKey');
  const keyed = JSON.parse(await download('save'));
  assert.equal(keyed.keys[0].step, 60);
  await click('physicsTab');
  await click('trialJump');
  await click('save');
  assert.match(await text('notice'), /Save from Pose/);
  await click('poseTab');
  const draft = JSON.parse(await download('save'));
  assert.equal(draft.preview, undefined);
  await page.locator('#file').setInputFiles({
    name: 'invalid.af.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...draft, preview: 'physics' })),
  });
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('Jumps need'));
  assert.deepEqual(JSON.parse(await download('save')), draft);
  await click('undo');
  await click('undo');
  await click('physicsTab');
  await ready();
  await click('trialJump');
  await ready();
  assert.equal(await cycles.isVisible(), false);
  assert.equal(JSON.parse(await download('save')).physics.cycles, undefined);
  await page
    .locator('#file')
    .setInputFiles({ name: 'cycles.af.json', mimeType: 'application/json', buffer: longWalk });
  await page.waitForFunction(() => document.querySelector('#intervalCount').textContent === '600');
  await ready();
  assert.equal(await value('walkCycles'), '5');
  assert.deepEqual(await download('export'), longBake);
  await drive.selectOption('motors');
  await ready();
  assert.equal(await cycles.isVisible(), false);
  assert.equal(JSON.parse(await download('save')).physics.cycles, undefined);
  await drive.selectOption('muscles');
  await ready();
  assert.equal(await value('walkCycles'), '1');
  await page.locator('#capacity').fill('0.2');
  assert.equal(await page.locator('#export').isDisabled(), true);
  await click('runTrial');
  await ready();
  const limitedFile = await download('save');
  const settings = JSON.parse(limitedFile).physics;
  assert.equal(settings.muscleOnly, true);
  assert.equal(settings.assisted, false);
  assert.equal(settings.capacity, 0.2);
  const limitedClip = await download('export');
  await drive.selectOption('motors');
  await ready();
  assert.equal(await page.locator('#capacity').isVisible(), false);
  await click('dataTab');
  assert.equal(await page.locator('#driveReadout').isVisible(), false);
  await click('dataTab');
  await page.locator('#file').setInputFiles({
    name: 'drive.af.json',
    mimeType: 'application/json',
    buffer: limitedFile,
  });
  await page.waitForFunction(() => !document.querySelector('#driveReadout').hidden);
  await click('dataTab');
  await page.locator('#driveReadout').waitFor();
  await ready();
  assert.equal(await value('driveMode'), 'muscles');
  assert.equal(await value('capacity'), '0.2');
  assert.deepEqual(await download('export'), limitedClip);
  await capture('drive');
  assert.match(await text('driveLimit'), /Capacity/);
  await click('seekLimit');
  assert.equal(await text('step'), '001');
  assert.equal(await value('drivePoint'), '16');
  assert.equal(await page.locator('#driveRows tr').count(), 6);
  const driveTrace = (await download('driveCSV')).toString().trim().split('\n');
  assert.equal(driveTrace.length, 121);
  assert.equal(driveTrace[1].split(',')[3], '16');
  await page.locator('#drivePoint').selectOption({ label: 'Sword grip' });
  await page.locator('#driveChannel').selectOption('3');
  await page.locator('#localCapacity').fill('0.3');
  await page.locator('#globalResponse').fill('4');
  await click('applyDrive');
  await ready();
  const conditioned = await download('save');
  assert.deepEqual(JSON.parse(conditioned).physics.condition, {
    point: 24,
    channel: 3,
    scale: 0.3,
    responseMs: 4,
  });
  await page.locator('#drivePoint').scrollIntoViewIfNeeded();
  await capture('condition');
  await click('walk');
  await ready();
  assert.equal(JSON.parse(await download('save')).physics.condition.point, 0);
  assert.equal(await value('globalResponse'), '4');
  await page
    .locator('#file')
    .setInputFiles({ name: 'drive.af.json', mimeType: 'application/json', buffer: conditioned });
  await page.waitForFunction(() => document.querySelector('#drivePoint')?.value === '24');
  await ready();
  await click('dataTab');
  assert.equal(await value('driveChannel'), '3');
  assert.equal(await value('localCapacity'), '0.3');
  await click('resetDrive');
  await ready();
  assert.equal(await value('globalResponse'), '2');
  await click('dataTab');
  await click('clearTrial');
  await ready();
  assert.equal(await value('driveMode'), 'guided');
  await click('trialTurn');
  await ready();
  assert.match(await text('trialStatus'), /Turning leap · Airborne/);
  assert.equal(await text('guideForce'), '0 N');
  await capture('physics');
  await click('home');
  await click('prev');
  assert.equal(await text('step'), '120');
  assert.match(await text('trialStatus'), /loaded/);
  await click('next');
  assert.equal(await text('step'), '000');
  const trialFile = await download('save');
  assert.equal(JSON.parse(trialFile.toString()).physics.movement, 2);
  const physical = await download('export');
  const { issues } = await validateBytes(physical, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0);
  await page.locator('#friction').fill('0.65');
  assert.equal(await page.locator('#export').isDisabled(), true);
  await click('clearTrial');
  await ready();
  await page
    .locator('#file')
    .setInputFiles({ name: 'trial.af.json', mimeType: 'application/json', buffer: trialFile });
  await page.locator('#trialStatus[data-state="ready"]').filter({ hasText: 'Turning leap' }).waitFor();
  assert.deepEqual(await download('export'), physical);
  await click('clearTrial');
  await ready();
  await click('walk');
  await ready();
  assert.equal(await text('bodyMass'), '75.0 kg');
  await click('act');
  await ready();
  assert.equal(await text('bodyMass'), '76.2 kg');
  await page.locator('label:has(#trialTravel)').click();
  await ready();
  assert.equal(await page.locator('#trialTravel').isChecked(), true);
  await click('rig5');
  await ready();
  await page
    .locator('#file')
    .setInputFiles({ name: 'trial.af.json', mimeType: 'application/json', buffer: trialFile });
  await page.locator('#trialStatus[data-state="ready"]').filter({ hasText: 'Turning leap' }).waitFor();
  assert.equal(await page.locator('#trialTravel').isChecked(), false);
  await click('rig5');
  await click('rig0');
  await ready();
  assert.match(await text('takeName'), /Human/);
  await click('muscleTab');
  await click('muscleNew');
  await ready();
  assert.equal(await page.locator('#muscleChoice option').count(), 1);
  assert.match(await text('estimateSource'), /Generic/);
  assert.equal(await text('estimateForce'), '300.00 N');
  assert.equal(await page.locator('#guidePosition').isDisabled(), true);
  await click('muscleRemove');
  await ready();
  await click('musclePresets');
  await ready();
  assert.equal(await page.locator('#muscleChoice option').count(), 9);
  assert.equal(await text('muscleTension'), '0.00 N');
  const route = page.locator('#musclePath');
  await route.waitFor();
  const firstOrigin = await value('originJoint');
  await page.locator('#originJoint').selectOption(await value('insertionJoint'));
  assert.equal(await value('originJoint'), firstOrigin);
  assert.match(await text('notice'), /distinct attachment/);
  await page.locator('#excitation').fill('45');
  await ready();
  assert.ok(parseFloat(await text('muscleTension')) > 0);
  assert.ok(parseFloat(await text('muscleActivation')) > 0);
  assert.ok(parseFloat(await text('muscleLength')) > 0);
  assert.equal(await route.locator('circle:visible').count(), 2);
  const setField = async (id, input) => {
    await page.locator('#' + id).fill(input);
    await page.locator('#' + id).press('Enter');
    await ready();
  };
  await setField('originPosition', '42');
  await page.locator('#guideJoint').selectOption({ label: 'Chest' });
  await ready();
  await page.waitForFunction(
    () => document.querySelectorAll('#musclePath circle:not([hidden])').length === 3,
  );
  await capture('muscles');
  await page.locator('#muscleProperties summary').click();
  await setField('muscleName', 'Front flexor');
  await setField('muscleCapacity', '10');
  await setField('muscleOnset', '20');
  await setField('muscleRelease', '68');
  await setField('muscleRelease', '12');
  assert.equal(await value('muscleRelease'), '68');
  await click('muscleFit');
  await ready();
  const edited = await download('save');
  const muscles = JSON.parse(edited).muscles;
  const profile = JSON.parse(await download('muscleExport'));
  assert.deepEqual(profile.muscles, muscles);
  assert.deepEqual(profile.keys, []);
  assert.equal(profile.physics, undefined);
  await click('muscleClear');
  await ready();
  const importProfile = (take) =>
    page.locator('#profileFile').setInputFiles({
      name: 'muscles.af.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(take)),
    });
  await importProfile({ ...profile, species: 1 });
  await page.waitForFunction(() =>
    document.querySelector('#notice').textContent.includes('profile for this rig'),
  );
  assert.equal(await page.locator('#muscleEmpty').isVisible(), true);
  await importProfile({ take: { ...profile, speed: 2, acting: false } });
  await page.locator('#muscleChoice').waitFor();
  await ready();
  assert.deepEqual(JSON.parse(await download('save')), JSON.parse(edited));
  assert.equal(muscles[0].name, 'Front flexor');
  assert.equal(muscles[0].capacity, 10);
  assert.equal(muscles[0].onset, 0.2);
  assert.equal(muscles[0].release, 0.68);
  assert.equal(muscles[0].origin.fraction, 0.42);
  assert.equal(muscles[0].excitation, 0.45);
  assert.equal(muscles[0].guide.joint, 2);
  await click('muscleAdd');
  await ready();
  assert.equal(await page.locator('#muscleChoice option').count(), 10);
  await click('muscleRemove');
  await ready();
  assert.equal(await page.locator('#muscleChoice option').count(), 9);
  await click('muscleReset');
  await ready();
  assert.equal(await value('excitation'), '0');
  await click('undo');
  await ready();
  assert.equal(await value('excitation'), '45');
  await click('redo');
  await ready();
  assert.equal(await value('excitation'), '0');
  await page
    .locator('#file')
    .setInputFiles({ name: 'muscles.af.json', mimeType: 'application/json', buffer: edited });
  await page.waitForFunction(() => document.querySelector('#muscleName').value === 'Front flexor');
  await ready();
  assert.deepEqual(JSON.parse(await download('save')).muscles, muscles);
  await click('muscleClear');
  await ready();
  assert.equal(await route.isVisible(), false);
  await click('rig5');
  await ready();
  await click('musclePresets');
  await ready();
  assert.equal(await page.locator('#muscleChoice option').count(), 11);
  await page.locator('#muscleChoice').selectOption('10');
  await page.locator('#excitation').fill('30');
  await ready();
  assert.ok(parseFloat(await text('muscleTension')) > 0);
  await click('muscleTab');
  assert.equal(await route.isVisible(), false);
  await click('rig0');
  await ready();
  await click('trialJump');
  await click('poseTab');
  assert.equal(await page.locator('#physics').isVisible(), false);
  assert.ok(!(await text('takeName')).includes('Physics'));
  await page.locator('#joint').selectOption({ label: 'Right elbow' });
  await click('home');
  await click('addKey');
  await page.locator('#scrub').click();
  await page.locator('#axis1').fill('40');
  assert.equal(await text('keyCount'), '2');
  await click('undo');
  assert.equal(await text('keyCount'), '1');
  await click('redo');
  assert.equal(await value('axis1'), '40');
  const saved = await download('save');
  const data = JSON.parse(saved.toString());
  assert.equal(data.keys.length, 2);
  assert.deepEqual(data.keys[1].degrees, [0, 40, 0]);
  await click('removeKey');
  await click('reset');
  assert.equal(await text('keyCount'), '0');
  const open = (buffer) =>
    page.locator('#file').setInputFiles({ name: 'take.af.json', mimeType: 'application/json', buffer });
  await open(saved);
  await page.waitForFunction(() => document.querySelector('#keyCount').textContent === '2');
  await open(Buffer.from('{"version":1,"keys":[null]}'));
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('Invalid take'));
  assert.deepEqual(JSON.parse((await download('save')).toString()), data);
  await click('bones');
  await click('grid');
  await page.locator('#camera').selectOption('side');
  await click('poseTab');
  await page.locator('#joint').selectOption({ label: 'Right elbow' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await capture('pose');
  // Compare two authored revisions at the same cycle step. Only the active
  // take is baked, including while its reference is visible in the viewport.
  const originalClip = await download('export');
  await click('reviewTab');
  await click('snapshot');
  const ghost = page.locator('#ghost');
  await ghost.waitFor();
  assert.equal(await text('peakDelta'), '0.0 mm');
  assert.equal(await text('changedCount'), '0 / 120 poses differ');
  await page.locator('#scrub').click();
  assert.equal(await value('axis1'), '40');
  await page.locator('#axis1').fill('-35');
  assert.ok(parseFloat(await text('jointDelta')) > 1);
  assert.equal(await text('changedCount'), '119 / 120 poses differ');
  assert.ok(parseFloat(await text('peakDelta')) >= parseFloat(await text('jointDelta')));
  assert.notDeepEqual(await download('export'), originalClip);
  await click('acceptTake');
  assert.equal(await ghost.isVisible(), false);
  const accepted = await download('save');
  const project = JSON.parse(accepted);
  assert.equal(project.review.accepted, true);
  assert.deepEqual(project.review.reference, data);
  assert.equal(project.keys[1].degrees[1], -35);
  await click('revertTake');
  assert.equal(await value('axis1'), '40');
  assert.deepEqual(await download('export'), originalClip);
  await click('undo');
  assert.equal(await value('axis1'), '-35');
  await page.locator('label:has(#compare)').click();
  await ghost.waitFor();
  await page.waitForFunction(() => document.querySelector('#ghost path').getAttribute('d')?.length > 20);

  await click('protectPose');
  assert.equal(await page.locator('#axis1').isDisabled(), true);
  assert.equal(await page.locator('#removeKey').isDisabled(), true);
  await click('revertTake');
  assert.match(await text('notice'), /protected/);
  assert.equal(await value('axis1'), '-35');
  await click('unlock');
  await page.locator('#lockStart').fill('20');
  await page.locator('#lockEnd').fill('70');
  await click('protectRange');
  assert.equal(await page.locator('#lockedSteps').isVisible(), true);
  assert.equal(await page.locator('#stride').isDisabled(), true);
  await click('home');
  // This neighboring edit would alter the existing cubic through the lock.
  await page.locator('#axis1').fill('30');
  assert.match(await text('notice'), /would move protected/);
  assert.equal(await value('axis1'), '0');
  // A new channel can instead be guarded by two unchanged boundary keys.
  await page.locator('#joint').selectOption({ label: 'Left elbow' });
  await page.locator('#axis1').fill('40');
  assert.equal(await text('keyCount'), '5');
  const protectedFile = await download('save');
  const protectedTake = JSON.parse(protectedFile);
  assert.deepEqual(protectedTake.review.lock, { start: 20, end: 70 });
  assert.deepEqual(
    protectedTake.keys.slice(-2).map((k) => [k.step, k.degrees]),
    [
      [20, [0, 0, 0]],
      [70, [0, 0, 0]],
    ],
  );
  assert.equal(protectedTake.review.accepted, undefined);
  await page.locator('#scrub').click();
  assert.equal(await value('axis1'), '0');
  await page.locator('#joint').selectOption({ label: 'Right elbow' });
  await click('fit');
  await page.locator('#notice').waitFor({ state: 'hidden' });
  await capture('review');
  await click('physicsTab');
  assert.equal(await page.locator('#reviewTrial').isVisible(), true);
  assert.equal(await ghost.isVisible(), false);
  await click('reviewMotion');
  await ghost.waitFor();
  await click('closeReview');
  await click('rig5');
  await click('reviewTab');
  assert.equal(await page.locator('#comparison').isVisible(), false);
  assert.equal(await page.locator('#lockNotice').isVisible(), false);
  await click('closeReview');
  await click('rig0');
  await click('reviewTab');
  assert.equal(await page.locator('#unlock').isVisible(), true);
  await click('unlock');
  await click('clearReference');
  await open(protectedFile);
  await page.locator('#unlock').waitFor();
  assert.deepEqual(JSON.parse(await download('save')), protectedTake);
  for (const invalid of [
    { reference: { ...data, species: 1 } },
    { reference: project },
    { lock: { start: -1, end: 10 } },
    { lock: { start: 40, end: 10 } },
    { lock: { start: 35, end: 120 } },
  ]) {
    await open(Buffer.from(JSON.stringify({ ...data, review: invalid })));
    await page.waitForFunction(() =>
      document.querySelector('#notice').textContent.includes('Invalid take review'),
    );
    assert.deepEqual(JSON.parse(await download('save')), protectedTake);
  }
  await click('unlock');
  await click('clearReference');
  await click('closeReview');
  await open(saved);
  await page.waitForFunction(() => document.querySelector('#keyCount').textContent === '2');
  await click('expand');
  assert.equal(await page.locator('#library').isVisible(), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#library').isVisible(), true);
  await click('motionTab');
  await click('bones');
  await click('grid');
  await click('walk');
  await page.setViewportSize({ width: 390, height: 844 });
  await capture('mobile');
  assert.deepEqual(errors, []);
  console.log(
    'Playback, exports, key editing, physics, muscle editing, history, round-trip and invalid input passed',
  );
} finally {
  await browser.close();
}
