import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { bakeTracked } from '../apps/studio/glb.js';

const core = new Core(await readFile('build/studio.wasm'));

// Vary the clock as well as topology. A small lateral wobble gives contact
// correction real work, while the deliberate hand key must survive unchanged.
function example(species, acting, custom) {
  const input = { ...fresh(species), acting };
  if (custom) input.design = { ...core.rigTemplate(species), name: 'Test puppet', size: 1.1 };
  const take = core.load(input);
  const rig = core.stance();
  const count = 61;
  rig.duration = 2;
  rig.travel = 0;
  const times = Float64Array.from({ length: count }, (_, i) => i / 30 + (custom && i % 2 ? 0.001 : 0));
  const stride = 3 * (rig.joints.length + Number(!!rig.prop));
  const positions = new Float32Array(stride * count);
  for (let i = 0; i < count; ++i) {
    for (const [j, { p }] of rig.joints.entries()) {
      positions.set([p.x, p.y, p.z + 0.003 * (i % 2)], i * stride + 3 * j);
    }
    if (rig.prop) rig.prop.axis.toArray(positions, i * stride + stride - 3);
  }
  return {
    rig,
    take,
    count,
    times,
    variableTime: true,
    tracked: true,
    sourceMotion: true,
    track: { positions },
  };
}
const browser = await chromium.launch({
  headless: true,
  downloadsPath: resolve('build/downloads'),
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
});
try {
  const page = await browser.newPage({
    acceptDownloads: true,
    offline: true,
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const download = async (id) => {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)]);
    return readFile(await file.path());
  };
  const input = async (buffer, id = 'file') => {
    await el(id).setInputFiles({
      name: id === 'file' ? 'Probe.afvideo' : 'Profile.af.json',
      mimeType: 'application/octet-stream',
      buffer,
    });
    if (id === 'file') await el('recordingEdit').waitFor();
  };
  const solve = async () => {
    await page.locator('#clipActions[aria-busy="false"]').waitFor();
    assert.match(await el('clipStatus').textContent(), /keys protected/);
  };
  const save = async () => (await openVideoMotion(core, new Blob([await download('save')]))).sequence;
  const switchGhost = (id) => el(id).locator('..').click();
  const screen = async (name) => {
    if (process.env.CLIP_SCREEN) await page.screenshot({ path: 'build/screens/tools-' + name + '.png' });
  };
  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await click('home');
  await click('next');
  for (const [species, [name]] of rigs.entries()) {
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const source = example(species, acting, custom);
        const fixture = saveVideoMotion(source, name);
        await input(Buffer.from(await fixture.arrayBuffer()));
        await el('recordingScrub').fill('30');
        await click('recordingEdit');
        await el('clipExit').waitFor();
        for (const id of ['motionTab', 'poseTab', 'physicsTab', 'muscleTab', 'reviewTab', 'clipCorrect'])
          assert.ok(await el(id).isVisible(), id);
        await el('joint').selectOption('2');
        await el('axis2').fill('8');
        await click('physicsTab');
        await el('clipFriction').fill('0.63');
        await solve();
        assert.match(await el('clipReport').textContent(), /Peak contact slip/);
        await click('muscleTab');
        await click('muscleNew');
        await solve();
        await el('muscleTrace').waitFor();
        assert.equal(await el('traceSeek').getAttribute('max'), '60');
        await click('tracePeak');
        await click('dataTab');
        assert.match(await el('muscleTension').innerText(), / N$/);
        await click('dataTab');
        await switchGhost('muscleCompare');
        await el('musclePeakShift').waitFor();
        await click('musclePeakShift');
        await switchGhost('clipEdited');
        assert.ok(!(await el('muscleCompare').isChecked()));
        const saved = await download('save');
        const { sequence } = await openVideoMotion(core, new Blob([saved]));
        assert.deepEqual(sequence.track.positions, source.track.positions);
        assert.deepEqual(sequence.times, source.times);
        assert.equal(sequence.take.muscles.length, 1);
        assert.equal(sequence.resolved.friction, 0.63);
        assert.deepEqual(sequence.editorKeys, [{ joint: 2, step: 30, degrees: [0, 0, 8] }]);
        const expected = solveEditedClip(core, {
          source: sequence,
          keys: sequence.editorKeys,
          settings: sequence.resolved,
        });
        assert.deepEqual(sequence.resolved.positions, expected.positions);
        const keyed = compileClipKeys(sequence, sequence.editorKeys).bake().track.positions;
        assert.notDeepEqual(expected.positions, keyed);
        const glb = await download('export');
        assert.deepEqual(
          glb,
          Buffer.from(bakeTracked({ ...sequence, track: { positions: expected.positions } })),
        );
        if (species === 0 && custom && acting) {
          await screen('muscle');
          await el('traceSeek').fill('7');
          await click('clipOnset');
          await el('traceSeek').waitFor();
          await el('traceSeek').fill('35');
          await click('clipRelease');
          await solve();
          const pulse = (await save()).take.muscles[0];
          assert.equal(pulse.onset, source.times[7] / source.rig.duration);
          assert.equal(pulse.release, source.times[35] / source.rig.duration);
          await click('undo');
          await click('undo');
          await solve();
          assert.deepEqual(await download('export'), glb);
          const profile = await download('muscleExport');
          await click('muscleRemove');
          await input(profile, 'profileFile');
          await solve();
          assert.equal((await save()).take.muscles.length, 1);
          await click('muscleDraw');
          await el('musclePickJoint').selectOption('1');
          await el('musclePickJoint').selectOption('2');
          await solve();
          assert.equal((await save()).take.muscles.length, 2);
          await click('undo');
          await solve();
          await click('physicsTab');
          await screen('physics');
          await click('clipClear');
          assert.equal((await save()).resolved, undefined);
          await click('undo');
          await solve();
          assert.deepEqual(await download('export'), glb);
          await click('redo');
          await click('clipCorrect');
          await click('clipExit');
          await click('clipResume');
          await solve();
          await click('reviewTab');
          await click('clipPeak');
          await screen('motion');
          await click('reset');
          assert.deepEqual((await save()).track.positions, source.track.positions);
          await click('undo');
          await solve();
          assert.deepEqual(await download('export'), glb);
          await save();
          await click('clipExit');
          await input(saved);
          await click('recordingCompare');
          assert.deepEqual(await download('recordingExport'), glb);
          await click('recordingEdit');
          await solve();
          await click('clipCorrect');
          await solve();
          assert.ok(await el('undo').isEnabled());
          assert.ok(await el('draft').textContent());
          await click('undo');
          assert.equal(await el('draft').textContent(), '');
          await click('poseTab');
          await el('joint').selectOption('2');
          await el('axis2').fill('11');
          await solve();
          assert.notDeepEqual(await download('export'), glb);
          await click('undo');
          assert.deepEqual(await download('export'), glb);
          // Drag a loaded foot on a reopened, already corrected performance.
          // Auto Pose adds guard keys and a pelvis offset to preserve support.
          await el('camera').selectOption('orbit');
          if ((await el('autoPose').getAttribute('aria-pressed')) !== 'true') await click('autoPose');
          const pad = sequence.rig.joints.findIndex((j) => j.name === 'Right foot');
          const ring = page.locator('#motionGuides .autoHandle[data-joint="' + pad + '"]');
          await ring.waitFor();
          await page.waitForFunction(
            () => document.querySelector('#motionGuides .autoHandle')?.getBoundingClientRect().width > 0,
          );
          const box = await ring.boundingBox();
          const x = box.x + box.width / 2,
            y = box.y + box.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 5, y - 21, { steps: 5 });
          await page.mouse.up();
          await solve();
          const moved = await save();
          assert.deepEqual(moved.track.positions, source.track.positions);
          assert.ok(moved.editorKeys.some((k) => k.joint === pad && k.offset?.some(Math.abs)));
          const stride = moved.track.positions.length / moved.count;
          const edits = compileClipKeys(moved, moved.editorKeys).bake().track.positions;
          for (const k of moved.editorKeys) {
            const pose = (p) => p.subarray(k.step * stride, (k.step + 1) * stride);
            assert.deepEqual(pose(moved.resolved.positions), pose(edits));
          }
          await click('undo');
          assert.deepEqual(await download('export'), glb);
          await save();
        }
        await click('clipExit');
        assert.equal(await el('scrub').getAttribute('aria-valuenow'), '1');
        assert.ok(!(await el('muscleTrace').isVisible()));
        assert.deepEqual(errors, []);
      }
    console.log(name + ' · recorded pose, contact solve, muscle, ghost, trace, project and GLB passed');
  }
  // A second WASM instance serves the recording. Its routes, selected
  // index, comparison worker and trace must not outlive the clip.
  await click('muscleTab');
  await click('musclePresets');
  await page.locator('#trialStatus[data-state="ready"]').waitFor();
  await el('muscleChoice').selectOption('3');
  const draft = await download('save');
  const trial = await download('export');
  const source = example(5, true, true);
  const file = saveVideoMotion(source, 'Elephant');
  await input(Buffer.from(await file.arrayBuffer()));
  await click('recordingEdit');
  await page.setViewportSize({ width: 390, height: 844 });
  await click('muscleTab');
  await click('muscleNew');
  await solve();
  await el('clipOnset').scrollIntoViewIfNeeded();
  await screen('phone');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await click('physicsTab');
  await el('clipStrength').fill('30');
  await click('clipExit');
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await el('muscleTab').getAttribute('aria-pressed'), 'true');
  assert.equal(await el('muscleChoice').inputValue(), '3');
  assert.deepEqual(await download('save'), draft);
  assert.deepEqual(await download('export'), trial);
  assert.deepEqual(errors, []);
  console.log('Mobile controls and return to an active draft muscle trial passed');
} finally {
  await browser.close();
}
