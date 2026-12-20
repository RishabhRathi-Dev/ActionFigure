import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateBytes } from 'gltf-validator';

export async function checkRigUI(page, studioURL) {
  await page.goto(studioURL);
  const control = (id) => page.locator('#' + id);
  const click = (id) => control(id).click();
  const set = async (id, value) => {
    await control(id).fill(value);
    await control(id).press('Tab');
  };
  const text = (id) => control(id).textContent();
  const ready = () => page.locator('#trialStatus[data-state="ready"]').waitFor();
  const download = async (id) => {
    const event = page.waitForEvent('download');
    await click(id);
    return readFile(await (await event).path());
  };
  const snap = async (name) => page.screenshot({ path: 'build/screens/' + name + '.png' });
  await click('createRig');
  await control('newRigName').fill('Aurora');
  await control('rigStart').selectOption('frame');
  await snap('create-rig');
  await click('buildRig');
  await control('designer').waitFor();
  assert.equal(await control('boneList').locator('button').count(), 13);
  await click('addBone');
  await set('boneName', 'Left fin');
  await set('boneY', '0.24');
  await click('mirrorBone');
  await set('boneName', 'Right fin');
  await control('designGrip').selectOption({ label: 'Right fin' });
  await set('boneMass', '0.30');
  await snap('designer');
  assert.equal(await control('boneList').locator('button').count(), 15);
  await click('removeBone');
  assert.equal(await control('boneList').locator('button').count(), 14);
  await click('undo');
  assert.equal(await control('boneList').locator('button').count(), 15);
  await click('finishRig');
  await click('act');
  await click('poseTab');
  await control('joint').selectOption({ label: 'Right fin' });
  await click('addKey');
  await click('editRig');
  await page.locator('#boneList button').filter({ hasText: 'Right fin' }).click();
  await click('removeBone');
  assert.match(await text('designError'), /keys/);
  await click('finishRig');
  await click('muscleTab');
  await ready();
  await click('muscleDraw');
  await control('musclePickJoint').selectOption({ label: 'Spine' });
  await control('musclePickJoint').selectOption({ label: 'Right fin' });
  await ready();
  await set('excitation', '45');
  await ready();
  await click('tracePeak');
  await page.locator('label:has(#muscleCompare)').click();
  await control('musclePeakShift').waitFor();
  await click('musclePeakShift');
  await snap('muscle-compare');
  await page.locator('label:has(#muscleCompare)').click();
  await click('physicsTab');
  await click('reviewTab');
  const before = await text('step');
  await click('captureSim');
  await control('simResults').waitFor();
  assert.equal(await text('step'), before);
  assert.match(await text('simShift'), /^0\.0+ mm$/);
  await control('kick').fill('0.1');
  assert.equal(await control('simResults').isVisible(), false);
  await click('runTrial');
  await ready();
  await control('simResults').waitFor();
  await click('simPeak');
  assert.ok(parseFloat(await text('simShift')) > 0);
  await snap('sim-compare');
  await control('syncMode').selectOption('time');
  const saved = await download('save');
  const data = JSON.parse(saved);
  assert.equal(data.design.name, 'Aurora');
  assert.equal(data.design.bones[14].name, 'Right fin');
  assert.equal(data.design.grip, 14);
  assert.equal(data.muscles[0].insertion.joint, 14);
  assert.equal(data.keys[0].joint, 14);
  assert.equal(data.physics.kick, 0.1);
  assert.equal(data.review.reference.physics?.kick ?? 0, 0);
  const glb = await download('export');
  assert.equal((await validateBytes(new Uint8Array(glb))).issues.numErrors, 0);
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  assert.equal(doc.nodes[14].name, 'Right fin');
  assert.equal(doc.asset.extras.actionFigureRig.grip, 14);
  await click('closeReview');
  await click('rig0');
  assert.match(await text('takeName'), /^Human/);
  await control('myRig').selectOption({ label: 'Aurora' });
  await control('file').setInputFiles({
    name: 'Aurora.af.json',
    mimeType: 'application/json',
    buffer: saved,
  });
  await page.waitForFunction(() => document.querySelectorAll('#myRig option').length === 3);
  await ready();
  await click('reviewTab');
  await control('simResults').waitFor();
  assert.deepEqual(JSON.parse(await download('save')), data);
  await click('simRestore');
  await ready();
  await control('simResults').waitFor();
  assert.match(await text('simShift'), /^0\.0+ mm$/);
  await click('save');
  await click('closeReview');
  await click('createRig');
  await control('rigStart').selectOption('copy');
  await control('newRigName').fill('Aurora II');
  await click('buildRig');
  await control('designer').waitFor();
  const clone = JSON.parse(await download('save'));
  assert.equal(clone.design.name, 'Aurora II');
  assert.equal(clone.review, undefined);
  assert.deepEqual(clone.keys, data.keys);
  assert.deepEqual(clone.muscles, data.muscles);
  // Loading a different sized project while editing must not render it into the old hierarchy.
  await control('file').setInputFiles({
    name: 'more.af.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        ...data,
        review: undefined,
        design: {
          ...data.design,
          name: 'Extra',
          bones: [
            ...data.design.bones,
            { name: 'Face', source: -1, parent: 2, radius: 0.02, mass: 0.05, scale: 1, offset: [0, 0, 0.3] },
          ],
        },
      }),
    ),
  });
  await page.waitForFunction(() => document.querySelector('#takeName').textContent.startsWith('Extra'));
  await ready();
  assert.equal(await control('designer').isVisible(), false);
  console.log(
    'Custom rig, mirrored branches, keys, muscle, prop, simulation A/B, restore, save, reopen and GLB passed',
  );
}
