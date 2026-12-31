import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { chromium } from 'playwright';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core } from '../apps/studio/core.js';
import { openGraph } from '../apps/studio/graph-file.js';
import { openVideoMotion } from '../apps/studio/video-file.js';

const core = new Core(await readFile('build/studio.wasm'));
const readGraph = (bytes) => openGraph(core, new Blob([bytes]));
const readClip = async (bytes) => (await openVideoMotion(core, new Blob([bytes]))).sequence;

// Independently accumulate the selected route in seconds. Reusing an asset
// must still play each instance, with no extra hold at a shared endpoint.
function pathLength(graph, route) {
  let seconds = 0;
  for (const [i, id] of route.entries()) {
    const { clip, first, last } = graph.nodes.find((n) => n.id === id);
    const { source } = graph.clips.find((c) => c.id === clip);
    seconds += source.times[last] - source.times[first];
    if (i + 1 < route.length) {
      const next = graph.edges.find((e) => e.from === id);
      assert.equal(next?.to, route[i + 1], 'Wrong primary branch');
      seconds += next.seconds;
    }
  }
  return seconds;
}

// Decode actual playback independently of the graph and editor. In
// particular, the export must include the composed transition poses.
async function checkExport(bytes, clip) {
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  const nodes = new Map();
  scene.traverse((node) => nodes.set(node.userData.name, node));
  const [motion] = animations;
  const times = motion.tracks[0].times;
  assert.deepEqual(times, Float32Array.from(clip.times));
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(motion).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const { positions } = clip.resolved;
  const stride = positions.length / clip.count;
  const actual = new Vector3(),
    expected = new Vector3();
  for (const [i, t] of times.entries()) {
    mixer.setTime(t);
    scene.updateMatrixWorld(true);
    for (const [j, { name }] of clip.rig.joints.entries()) {
      nodes.get(name).getWorldPosition(actual);
      expected.fromArray(positions, i * stride + j * 3);
      assert.ok(actual.distanceTo(expected) < 1e-5, 'GLB mismatch for ' + name + ' at sample ' + i);
    }
  }
}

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
try {
  const desktop = { width: 1440, height: 900 };
  const page = await browser.newPage({ acceptDownloads: true, offline: true, viewport: desktop });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const step = async () => Number(await el('scrub').getAttribute('aria-valuenow'));
  const modal = el('stateGraph');
  const cards = page.locator('#graphCards button[data-clip-id]');
  const states = page.locator('#graphCanvas button[data-state]');
  const edges = page.locator('#graphCanvas button[data-edge]');
  const node = (id) => page.locator('#graphCanvas button[data-state="' + id + '"]');
  const edge = (id) => page.locator('#graphCanvas button[data-edge="' + id + '"]');
  const snap = (label) => page.screenshot({ path: 'build/screens/state-graph-' + label + '.png' });
  const ids = () => states.evaluateAll((nodes) => nodes.map((n) => n.dataset.state));
  async function open() {
    await click('animationLibrary');
    await modal.waitFor();
  }
  async function download(button, suffix) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(button)]);
    assert.ok(file.suggestedFilename().endsWith(suffix));
    return readFile(await file.path());
  }
  const saveGraph = () => download('graphSave', '.afgraph');
  const saveDraft = async () => JSON.parse(await download('save', '.af.json'));
  async function add(button) {
    const before = await ids();
    await button.click();
    await states.nth(before.length).waitFor();
    const fresh = (await ids()).filter((id) => !before.includes(id));
    assert.equal(fresh.length, 1, 'Expected one new state');
    return fresh[0];
  }
  async function counts(n, s, e) {
    assert.deepEqual(
      [await cards.count(), await states.count(), await edges.count()],
      [n, s, e],
      await el('graphStatus').textContent(),
    );
  }
  async function clear() {
    const confirm = (dialog) => dialog.accept();
    page.once('dialog', confirm);
    try {
      await click('graphNew');
      await states.first().waitFor({ state: 'detached' });
    } finally {
      page.off('dialog', confirm);
    }
    await counts(0, 0, 0);
  }
  async function load(buffer) {
    await el('graphFile').setInputFiles({
      name: 'Library.afgraph',
      mimeType: 'application/octet-stream',
      buffer,
    });
  }
  async function drag(id, dx, dy) {
    const target = node(id);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    const end = await target.boundingBox();
    assert.ok(Math.hypot(end.x - box.x, end.y - box.y) > 25, 'Dragging the state did not move it');
  }
  async function mobile() {
    await page.setViewportSize({ width: 390, height: 844 });
    await modal.evaluate((dialog) => dialog.scrollTo(0, 0));
    const box = await modal.boundingBox();
    assert.ok(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= 391 && box.y + box.height <= 845,
      'Dialog exceeds phone viewport',
    );
    await snap('mobile');
    // A grid with an auto-sized shelf can collapse to its padding. A
    // nested button still has a bounding box, but cannot receive taps.
    for (const id of ['graphAdd', 'graphIdle', 'graphWalk', 'graphJump', 'graphImport']) {
      const accessible = await el(id).evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      assert.ok(accessible, 'Phone shelf obscures ' + id);
    }
    for (const id of ['graphPreview', 'graphSave', 'graphBuild', 'graphClose'])
      await el(id).click({ trial: true });
    await page.setViewportSize(desktop);
  }

  await page.goto(pathToFileURL(resolve(process.env.STUDIO_HTML || 'ActionFigure.html')).href, {
    timeout: 60000,
  });
  await el('rig5').waitFor({ timeout: 30000 });
  await click('poseTab');
  await el('joint').selectOption({ label: 'Chest' });
  await click('home');
  await el('scrub').click();
  await el('axis1').fill('14');
  assert.equal(await step(), 60);
  const draft = await saveDraft();

  // Modal shortcuts must leave the parked editor at its original sample.
  await open();
  await counts(0, 0, 0);
  await el('graphAdd').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await step(), 60);
  await open();
  await click('graphExample');
  await counts(3, 3, 4);
  await page.waitForFunction(
    () => document.querySelector('#graphPreview').getAttribute('aria-pressed') === 'true',
  );
  await click('graphPreview');
  await snap('example');
  await click('graphUndo');
  await counts(0, 0, 0);
  await click('graphMixed');
  await counts(3, 3, 4);
  await ready('Human');
  await el('graphScrub').fill('118');
  await snap('mixed');
  const mixed = await readGraph(await saveGraph());
  assert.deepEqual(
    mixed.clips.map((c) => c.source.take.species),
    [0, 3, 1],
  );
  assert.equal(mixed.target, undefined);
  await click('graphUndo');
  await counts(0, 0, 0);
  await el('graphName').fill('Leap study');
  await el('graphName').press('Tab');
  const current = await add(el('graphAdd'));
  const idle = await add(el('graphIdle'));
  const firstEdge = await edges.first().getAttribute('data-edge');
  const jump = await add(el('graphJump'));
  const repeat = await add(cards.filter({ hasText: /idle/i }));
  await counts(3, 4, 3);
  await node(repeat).click();
  await el('graphClipName').fill('Rest');
  await el('graphClipName').press('Tab');
  await el('graphFirst').fill('4');
  const last = Number(await el('graphLast').getAttribute('max')) - 5;
  await el('graphLast').fill(String(last));
  await drag(jump, 120, 0);

  // Keep the long route and add a shortcut. Selecting an edge must not
  // silently delete another outgoing transition.
  const oldEdges = await edges.evaluateAll((items) => items.map((item) => item.dataset.edge));
  await page.locator('#graphCanvas [data-link="' + current + '"]').click();
  await node(jump).click();
  await counts(3, 4, 4);
  await click('graphUndo');
  await counts(3, 4, 3);
  await click('graphRedo');
  await counts(3, 4, 4);
  const shortcut = (await edges.evaluateAll((items) => items.map((item) => item.dataset.edge))).find(
    (id) => !oldEdges.includes(id),
  );
  assert.ok(shortcut);
  await edge(firstEdge).click();
  if ((await el('graphPrimary').isVisible()) && (await el('graphPrimary').isEnabled()))
    await click('graphPrimary');
  const auto = el('graphAuto').locator('..');
  await auto.click();
  const longRoute = await readGraph(await saveGraph());
  assert.equal(longRoute.auto, false);
  const longDuration = pathLength(longRoute, [current, idle, jump, repeat]);
  await click('graphAutoPhysics');
  assert.ok(await el('graphAuto').isChecked());
  await edge(shortcut).click();
  await el('graphSeconds').fill('0.6');
  await click('graphPrimary');
  const bytes = await saveGraph();
  const graph = await readGraph(bytes);
  assert.equal(graph.name, 'Leap study');
  assert.equal(graph.auto, true);
  assert.equal(graph.start, current);
  assert.equal(graph.clips.length, 3);
  const hold = graph.nodes.find((n) => n.id === idle);
  const trimmed = graph.nodes.find((n) => n.id === repeat);
  assert.equal(hold.clip, trimmed.clip, 'Duplicated the idle asset');
  assert.equal(graph.clips.find((c) => c.id === hold.clip).name, 'Rest');
  assert.deepEqual(
    [hold.first, hold.last, trimmed.first, trimmed.last],
    [0, last + 5, 4, last],
    'Trim affected the other instance',
  );
  assert.equal(graph.edges.find((e) => e.id === shortcut).seconds, 0.6);
  const expected = pathLength(graph, [current, jump, repeat]);
  assert.ok(expected < longDuration, 'Selecting the shortcut did not skip the idle');

  // Reopen a real download after clearing all prior editor state.
  await clear();
  await load(bytes);
  await states.nth(3).waitFor();
  // A truncated graph must leave the valid project open.
  await load(bytes.subarray(0, 8));
  await page.waitForFunction(() =>
    /invalid|incomplete/i.test(document.querySelector('#graphStatus').textContent),
  );
  await counts(3, 4, 4);
  const restored = await readGraph(await saveGraph());
  assert.deepEqual(restored.nodes, graph.nodes, 'Lost layout or trims');
  assert.deepEqual(restored.edges, graph.edges, 'Lost durations or primary route');
  assert.equal(restored.start, graph.start);
  for (const { id, source } of graph.clips) {
    const reopened = restored.clips.find((c) => c.id === id).source;
    assert.deepEqual(reopened.track.positions, source.track.positions);
    assert.deepEqual(reopened.times, source.times);
  }
  await edge(shortcut).click();
  assert.equal(Number(await el('graphSeconds').inputValue()), 0.6);
  await click('graphPreview');
  await page.waitForFunction(() => {
    const slider = document.querySelector('#graphScrub');
    return (
      slider.max > 10 &&
      !slider.disabled &&
      document.querySelector('#graphPreview').getAttribute('aria-pressed') === 'true'
    );
  });
  const start = await el('graphScrub').inputValue();
  await page.waitForFunction((value) => document.querySelector('#graphScrub').value !== value, start);
  await click('graphPreview');
  assert.equal(await el('graphPreview').getAttribute('aria-pressed'), 'false');
  const end = Number(await el('graphScrub').getAttribute('max'));
  await el('graphScrub').fill('20');
  const branch = async (name) => {
    const choice = el('graphBranches').getByRole('button', { name });
    await choice.click();
    await page.waitForFunction(() => !document.querySelector('#stateGraph').hasAttribute('aria-busy'));
    assert.equal(await choice.getAttribute('aria-pressed'), 'true');
    assert.equal(await el('graphScrub').inputValue(), '20', 'Branch switch lost the current pose');
    return Number(await el('graphScrub').getAttribute('max'));
  };
  assert.ok((await branch(/Rest/)) > end);
  assert.equal(await branch(/Jump/), end);
  await snap('branches');
  await saveGraph();
  if ((await el('graphWeight').getAttribute('aria-pressed')) !== 'true') await click('graphWeight');
  // The centre is a round-capped zero-length stroke, so it has no area.
  await page.waitForFunction(() =>
    document.querySelector('#graphMotionGuides .weightCentre').getAttribute('d').startsWith('M'),
  );
  await page.locator('#graphMotionGuides .weightBefore').waitFor();
  const middle = Math.floor(end / 2);
  await el('graphScrub').fill(String(middle));
  assert.equal(Number(await el('graphScrub').inputValue()), middle);
  assert.equal(await step(), 60);
  await snap('preview');
  await mobile();
  await click('graphBuild');
  await modal.waitFor({ state: 'hidden' });
  await el('clipExit').waitFor();
  const solved = () =>
    page.waitForFunction(
      () =>
        document.querySelector('#clipActions').getAttribute('aria-busy') === 'false' &&
        !document.querySelector('#save').disabled,
    );
  await solved();
  assert.equal(await el('autoPhysics').getAttribute('aria-pressed'), 'true');
  const transition = await step();

  // A generated clip is an unsaved edit. Cancelling a replacement from
  // the main Open button must leave both the path and that clip intact.
  await el('file').setInputFiles({
    name: 'Leap.afgraph',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await modal.waitFor();
  await states.nth(3).waitFor();
  const cancel = page.waitForEvent('dialog').then(async (d) => {
    assert.equal(d.type(), 'confirm');
    await d.dismiss();
  });
  await Promise.all([cancel, click('graphBuild')]);
  await counts(3, 4, 4);
  await click('graphClose');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await step(), transition);
  const joined = await readClip(await download('save', '.afvideo'));
  assert.equal(joined.resolved?.autoPhysics, true);
  assert.equal(joined.count, end + 1, 'Studio omitted preview samples');
  assert.ok(
    Math.abs(joined.rig.duration - expected) < 1e-5,
    'Built path length differs from selected branch',
  );
  const first = graph.nodes.find((n) => n.id === current);
  const lead = graph.clips.find((c) => c.id === first.clip).source;
  const entry = first.last - first.first;
  assert.equal(transition, entry + 18, 'Build missed the middle of the 0.6 s transition');
  assert.deepEqual(joined.track.positions.subarray(0, lead.track.positions.length), lead.track.positions);
  for (const sample of [60, entry, entry + 36]) {
    assert.ok(joined.pinSteps.includes(sample), 'Missing source or transition pin ' + sample);
    const stride = joined.track.positions.length / joined.count;
    const row = (bank) => bank.subarray(sample * stride, (sample + 1) * stride);
    assert.deepEqual(
      row(joined.resolved.positions),
      row(joined.track.positions),
      'Solve moved a protected pose',
    );
  }
  assert.equal(Number(await el('scrub').getAttribute('aria-valuemax')), joined.count - 1);
  await checkExport(await download('export', '.glb'), joined);

  // Make a real edit on the built motion. The library snapshot should
  // preserve the currently displayed correction exactly, including the key.
  await click('poseTab');
  await el('joint').selectOption({ label: 'Chest' });
  await el('axis1').fill('-9');
  await solved();
  const motion = await download('save', '.afvideo');
  const edited = await readClip(motion);
  assert.ok(edited.editorKeys.some((k) => k.step === transition && k.degrees[1] === -9));
  await open();
  await clear();
  await add(el('graphAdd'));
  await add(el('graphWalk'));
  await counts(2, 2, 1);
  const clipped = await readGraph(await saveGraph());
  const snapshot = clipped.clips.find(
    (c) => c.id === clipped.nodes.find((n) => n.id === clipped.start).clip,
  ).source;
  assert.deepEqual(snapshot.times, edited.times);
  assert.deepEqual(
    snapshot.resolved?.positions ?? snapshot.track.positions,
    edited.resolved.positions,
    'Added a stale or double-applied edit',
  );
  await clear();
  await el('graphMotions').setInputFiles({
    name: 'Leap.afvideo',
    mimeType: 'application/octet-stream',
    buffer: motion,
  });
  await cards.first().waitFor();
  const imported = (await readGraph(await saveGraph())).clips[0].source;
  assert.deepEqual(imported.editorKeys, edited.editorKeys);
  assert.deepEqual(imported.resolved, edited.resolved);
  await click('graphClose');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await step(), transition);
  // Two states share one library entry. Update the underlying animation
  // after editing in Studio, then restore its original in one graph undo.
  await open();
  await add(cards.first());
  await add(cards.first());
  await click('graphEdit');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await step(), 0);
  await click('poseTab');
  await el('joint').selectOption({ label: 'Chest' });
  await el('axis1').fill('6');
  await solved();
  const revision = await readClip(await download('save', '.afvideo'));
  assert.ok(revision.editorKeys.some((k) => k.step === 0 && k.degrees[1] === 6));
  await open();
  await click('graphUpdate');
  await counts(1, 2, 1);
  const updated = await readGraph(await saveGraph());
  assert.deepEqual(updated.clips[0].source.editorKeys, revision.editorKeys);
  assert.deepEqual(updated.clips[0].source.resolved, revision.resolved);
  await click('graphUndo');
  assert.deepEqual((await readGraph(await saveGraph())).clips[0].source.resolved, imported.resolved);
  await click('graphClose');
  await click('clipExit');
  assert.equal(await step(), 60);
  assert.deepEqual(await saveDraft(), draft, 'Graph changed the parked draft');

  // Starters follow the loaded design even after a graph on a stock rig.
  await click('createRig');
  await el('rigStart').selectOption('copy');
  await el('newRigName').fill('Graph puppet');
  await click('buildRig');
  await el('boneList').getByRole('button', { name: 'Right hand', exact: true }).click();
  await el('boneName').fill('Glove');
  await el('boneName').press('Tab');
  await click('finishRig');
  await open();
  if (await cards.count()) await clear();
  await add(el('graphWalk'));
  await add(el('graphJump'));
  await add(el('graphIdle'));
  const custom = await readGraph(await saveGraph());
  for (const { source } of custom.clips) {
    assert.equal(source.take.design.name, 'Graph puppet');
    assert.ok(source.rig.joints.some((j) => j.name === 'Glove'));
  }
  // Drag the renamed hand on the phone preview. The entire pose transfers
  // to Studio at the current sample and reverts with a single undo.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const hand = custom.clips.at(-1).source.rig.joints.findIndex((j) => j.name === 'Glove');
  const sample = Number(await el('graphScrub').inputValue());
  const ring = page.locator('#graphMotionGuides .autoHandle[data-joint="' + hand + '"]');
  const { x, y, width, height } = await ring.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 14, y + height / 2 - 11, { steps: 5 });
  await snap('drag-phone');
  await page.mouse.up();
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await step(), sample);
  assert.equal(Number(await el('joint').inputValue()), hand);
  const posed = await readClip(await download('save', '.afvideo'));
  assert.ok(posed.editorKeys.some((k) => k.step === sample && k.joint === 0 && k.offset?.some(Math.abs)));
  await click('undo');
  const prior = await readClip(await download('save', '.afvideo'));
  assert.equal(prior.editorKeys?.length ?? 0, 0);
  assert.deepEqual(prior.track.positions, custom.clips.at(-1).source.track.positions);

  // Switch the entire custom path in place, including a rapid switch
  // while a previous fit is in flight. Then bake one trim to the shelf.
  await page.setViewportSize(desktop);
  await open();
  const target = (id) => modal.locator('#graphRigs button[data-rig="' + id + '"]');
  async function ready(name) {
    await page.waitForFunction(() => !document.querySelector('#stateGraph').hasAttribute('aria-busy'));
    assert.equal(await el('graphTargetName').textContent(), name);
    assert.equal(
      await el('graphStatus').getAttribute('data-warning'),
      null,
      await el('graphStatus').textContent(),
    );
  }
  await click('graphPreview');
  await ready('Graph puppet');
  await el('graphScrub').fill('64');
  await page.evaluate(() => {
    for (const id of ['stock-4', 'stock-3'])
      document.querySelector('#graphRigs [data-rig="' + id + '"]').click();
  });
  await ready('Cheetah');
  assert.equal(await el('graphScrub').inputValue(), '64');
  assert.equal(await el('graphPreview').getAttribute('aria-pressed'), 'false');
  await click('graphProp');
  await ready('Cheetah');
  assert.equal(await el('graphScrub').inputValue(), '64');
  await snap('retarget');
  await states.first().click();
  await ready('Cheetah');
  await el('graphFirst').fill('6');
  await ready('Cheetah');
  await click('graphKeep');
  await cards.nth(3).waitFor();
  await counts(4, 3, 2);
  const converted = await readGraph(await saveGraph());
  const copy = converted.clips.at(-1).source;
  assert.equal(copy.count, custom.clips[0].source.count - 6);
  assert.equal(copy.take.species, 3);
  assert.ok(copy.rig.prop);
  assert.equal(copy.resolved.autoPhysics, true);
  for (const [i, clip] of custom.clips.entries())
    assert.deepEqual(converted.clips[i].source.track.positions, clip.source.track.positions);
  await target('start').click();
  await ready('Graph puppet');
  await add(cards.nth(3));
  await counts(4, 4, 3);
  await ready('Graph puppet');
  await click('graphStart');
  await ready('Cheetah');
  await el('graphScrub').fill('27');
  await target('studio').click();
  await ready('Graph puppet');
  assert.equal(await el('graphScrub').inputValue(), '27');
  await click('graphUndo');
  await ready('Cheetah');
  await click('graphRedo');
  await ready('Graph puppet');
  const saved = await saveGraph();
  await clear();
  await load(saved);
  await states.nth(3).waitFor();
  await ready('Graph puppet');
  await page.setViewportSize({ width: 390, height: 844 });
  await target('stock-5').click();
  await ready('Elephant');
  await snap('retarget-phone');
  await target('studio').click();
  await ready('Graph puppet');
  await page.setViewportSize(desktop);
  await click('graphClose');
  await click('clipExit');
  await open();
  await click('graphBuild');
  await modal.waitFor({ state: 'hidden' });
  await solved();
  const returned = await readClip(await download('save', '.afvideo'));
  assert.equal(returned.take.design.name, 'Graph puppet');
  assert.equal(returned.rig.joints[hand].name, 'Glove');
  assert.equal(returned.rig.prop, null);
  assert.deepEqual(returned.times, copy.times);
  await checkExport(await download('export', '.glb'), returned);
  assert.deepEqual(errors, []);
  console.log(
    'State graph passed',
    graph.nodes.length,
    'states,',
    graph.edges.length,
    'edges,',
    joined.count,
    'exported samples.',
  );
} finally {
  await browser.close();
}
