import assert from 'node:assert/strict';
import { rigs } from '../apps/studio/core.js';

// Called by the offline Studio test against both the checkout and extracted ZIP.
export async function checkMuscleUI(page, studioURL) {
  const control = (id) => page.locator('#' + id);
  const click = (id) => control(id).click();
  const value = (id) => control(id).inputValue();
  const text = (id) => control(id).textContent();
  const ready = () => page.locator('#trialStatus[data-state="ready"]').waitFor();
  const compare = () => page.locator('label:has(#muscleCompare)').click();
  await page.goto(studioURL);
  await click('muscleTab');
  await ready();
  await click('muscleNew');
  await ready();
  await click('tracePeak');
  assert.equal(await text('step'), '060');
  assert.equal(await text('traceMuscleForce'), await text('muscleTension'));
  assert.ok(parseFloat(await text('muscleActivation')) > 34);
  assert.equal(await control('musclePath').getAttribute('data-pulling'), '');
  const torque = (parseFloat(await text('muscleTension')) * parseFloat(await text('muscleLever'))) / 1000;
  assert.ok(Math.abs(parseFloat(await text('muscleTorque')) - torque) < 0.01);
  await compare();
  await control('musclePeakShift').waitFor();
  assert.ok(await control('ghost').isVisible());
  assert.match(await text('muscleDelta'), /mm/);
  await click('musclePeakShift');
  assert.ok(await control('muscleShiftCurve').isVisible());
  assert.ok(Number(await text('step')) > 0);
  await control('muscleShiftCurve').click();
  assert.equal(Number(await text('step')), 60);
  await control('traceSeek').fill('12');
  assert.equal(await text('step'), '012');
  assert.equal(await text('muscleTension'), '0.00 N');
  assert.equal(await control('musclePath').getAttribute('data-pulling'), null);
  await compare();
  assert.equal(await control('ghost').isVisible(), false);
  await click('tracePeak');

  // Pick real bones by their projected attachment sites. The first click
  // must be cancellable without an edit or a switch to the Pose panel.
  // Projection updates on the animation frame after a seek.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const sites = await page.locator('#musclePath circle:not([hidden])').evaluateAll((markers) =>
    markers.map((marker) => {
      const box = marker.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    }),
  );
  assert.equal(sites.length, 2);
  await click('muscleDraw');
  await page.mouse.click(...sites[0]);
  assert.match(await text('musclePrompt'), /2 \/ 2/);
  await page.keyboard.press('Escape');
  assert.equal(await control('musclePicker').isVisible(), false);
  assert.equal(await control('muscleChoice option').count(), 1);
  await click('muscleDraw');
  await page.mouse.click(...sites[0]);
  await page.mouse.click(...sites[0]);
  assert.match(await text('notice'), /distinct attachment/);
  assert.equal(await control('muscleChoice option').count(), 1);
  await page.mouse.click(...sites[1]);
  await ready();
  assert.equal(await control('muscleChoice option').count(), 2);
  assert.equal(await control('muscleTab').getAttribute('aria-pressed'), 'true');
  assert.equal(await value('excitation'), '0');
  await click('guidePick');
  await control('musclePickJoint').selectOption({ label: 'Chest' });
  await ready();
  assert.equal(await value('guideJoint'), '2');
  await click('undo');
  await ready();
  assert.equal(await value('guideJoint'), '-1');
  await click('undo');
  await ready();
  assert.equal(await control('muscleChoice option').count(), 1);

  for (const [i, [name]] of rigs.entries()) {
    if (i) {
      await click('rig' + i);
      await ready();
      await click('muscleNew');
      await ready();
    }
    for (const mode of ['walk', 'act']) {
      await click(mode);
      await ready();
      await click('tracePeak');
      assert.ok(parseFloat(await text('muscleTension')) > 0, name + ' ' + mode);
      assert.equal(await value('traceSeek'), String(Number(await text('step'))));
      assert.match(await control('traceCommand').getAttribute('d'), /^M48 /);
      assert.doesNotMatch(await control('traceForce').getAttribute('d'), /NaN|Infinity/);
      assert.doesNotMatch(await control('traceResponse').getAttribute('d'), /NaN|Infinity/);
    }
  }
  await click('motionTab');
  assert.equal(await control('muscleTrace').isVisible(), false);
  console.log('Muscle picking, command, activation, tension, torque, comparison and 12 pulse trials passed');
}
