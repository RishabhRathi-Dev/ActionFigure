// Opt-in real footage regression. All inputs stay on this machine.
// The browser is offline and the report contains only aggregate metrics.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { validateBytes } from 'gltf-validator';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { videoMotion } from '../apps/studio/video-motion.js';
import { saveVideoMotion, openVideoMotion } from '../apps/studio/video-file.js';
import { bakeTracked } from '../apps/studio/glb.js';
import { recordingSampling } from '../apps/studio/video-track.js';
import { referenceFor, scoreBearings } from './video-bearings.mjs';

const examples = process.argv[2] === '--examples';
const movements = ['dance', 'flip', 'transfer'];
const sources = examples ? movements.map((name) => 'build/demo-' + name + '.mp4') : process.argv.slice(2);
if (!sources.length) throw Error('Supply at least one local video after npm run test:video:corpus --');
const core = new Core(await readFile('build/studio.wasm'));
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
try {
  for (const [index, source] of sources.entries()) {
    try {
      await run(index + 1, source);
    } catch (error) {
      console.error('Source', index + 1, error.message);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}

async function scan(source) {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
  try {
    // Observe the same packed landmarks, cues and settings that Studio
    // submits to its worker. Convert typed views only for browser transport.
    await page.addInitScript(() => {
      const Worker = window.Worker;
      window.Worker = class extends Worker {
        postMessage(data, ...args) {
          if (data?.frames && data.options)
            window.captureInput = JSON.stringify({ frames: data.frames, options: data.options }, (_, v) =>
              ArrayBuffer.isView(v) ? Array.from(v) : v,
            );
          return super.postMessage(data, ...args);
        }
      };
    });
    await page.goto(pathToFileURL(resolve('ActionFigure.html')).href);
    if (!examples) await page.locator('#act').click();
    await page.locator('#videoCapture').click();
    if (!examples) await page.locator('#captureGrip').selectOption('track');
    await page.locator('#captureFile').setInputFiles(resolve(source));
    await page.locator('#captureRate').selectOption('30');
    await page.locator('#captureTrack').click();
    await page.waitForFunction(() => document.getElementById('captureStop').hidden, null, {
      timeout: 1200000,
    });
    if (await page.locator('#captureMotion').isDisabled())
      throw Error(await page.locator('#captureStatus').textContent());
    const duration = await page.locator('#captureVideo').evaluate((v) => v.duration);
    const samples = recordingSampling(duration, 30).count;
    await page.locator('#captureMotion').click();
    await page.waitForFunction(
      () =>
        document.querySelector('#recording').open ||
        document.querySelector('#captureStatus').dataset.state === 'error',
      null,
      { timeout: 250000 },
    );
    if (!(await page.locator('#recording').isVisible()))
      throw Error(await page.locator('#captureStatus').textContent());
    assert.match(await page.locator('#recordingStatus').textContent(), /Physics corrected/);
    const payload = await page.evaluate(() => window.captureInput);
    const { frames, options } = JSON.parse(payload, (key, value) =>
      ['image', 'world', 'weapon', 'otherPalm', 'accent'].includes(key) && Array.isArray(value)
        ? new Float32Array(value)
        : value,
    );
    assert.equal(options.physics, true);
    assert.equal(options.grip, examples ? 'rig' : 'track');
    assert.equal(options.mode, 'body');
    const first = Math.round((frames[0].time * (samples - 1)) / duration);
    for (const [i, f] of frames.entries())
      assert.ok(Math.abs(f.time - ((i + first) * duration) / (samples - 1)) < 1e-6, 'Lost source timing');
    assert.equal(await page.locator('#recordingScrub').getAttribute('max'), String(frames.length - 1));
    for (const i of [frames.length - 1, 0]) {
      await page.locator('#recordingScrub').fill(String(i));
      await page.waitForFunction((t) => {
        const v = document.querySelector('#recordingVideo');
        return v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.002;
      }, frames[i].time);
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#recordingSave').click(),
    ]);
    const { sequence: browserMotion } = await openVideoMotion(
      core,
      new Blob([await readFile(await download.path())]),
    );
    return { frames, options, duration, samples, first, browserMotion };
  } finally {
    await page.close();
  }
}

function verify(sequence, length, seconds, acting) {
  const { rig, count, track, times, before, correction } = sequence;
  const data = track.positions;
  assert.equal(count, length);
  assert.equal(times.length, count);
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), seconds);
  assert.equal(!!rig.prop, acting);
  assert.ok(correction?.ticks > 0 && Object.values(correction).every((x) => Number.isFinite(x) && x >= 0));
  assert.ok(before?.length === data.length && before.buffer !== data.buffer && before.every(Number.isFinite));
  assert.ok(data.every(Number.isFinite), 'Nonfinite coordinate');
  const stride = data.length / count;
  assert.equal(stride, 3 * (rig.joints.length + Number(!!rig.prop)));
  let linkError = 0,
    low = Infinity;
  for (let i = 0; i < data.length; i += stride) {
    for (const [j, bone] of rig.joints.entries()) {
      const k = i + 3 * j,
        p = i + 3 * bone.parent;
      low = Math.min(low, data[k + 1]);
      if (j === 0) continue;
      const length = Math.hypot(data[k] - data[p], data[k + 1] - data[p + 1], data[k + 2] - data[p + 2]);
      linkError = Math.max(linkError, Math.abs(length - bone.p.distanceTo(rig.joints[bone.parent].p)));
    }
    if (rig.prop) {
      const k = i + stride - 3;
      assert.ok(Math.abs(Math.hypot(data[k], data[k + 1], data[k + 2]) - 1) < 1e-5, 'Invalid prop direction');
      const tip = data[i + 3 * rig.prop.joint + 1] + data[k + 1] * rig.prop.length;
      low = Math.min(low, tip);
    }
  }
  assert.ok(linkError < 1e-4, 'Link length error ' + linkError);
  assert.ok(low >= -1e-5, 'Floor penetration ' + low);
  return linkError;
}

async function run(index, source) {
  if (examples) {
    const hashes = JSON.parse(await readFile('build/demo-hashes.json', 'utf8'));
    const expected = hashes[movements[index - 1]];
    assert.equal(
      createHash('sha256')
        .update(await readFile(source))
        .digest('hex'),
      expected,
      'Changed demonstration crop. Run scripts/prepare-cascadeur.py again.',
    );
  }
  const reference = await referenceFor(source);
  const { frames: shot, options, first, duration, samples, browserMotion } = await scan(source);
  const last = first + shot.length - 1;
  const seconds = Math.max(0.2, shot.at(-1).time - shot[0].time);
  assert.ok(first >= 0 && last < samples && last > first);
  assert.equal(seconds, options.seconds);
  assert.equal(browserMotion.count, shot.length);
  if (examples) {
    const tag = movements[index - 1];
    assert.equal(first, 0);
    assert.equal(shot.length, { dance: 67, flip: 59, transfer: 44 }[tag]);
    assert(
      shot.every((f) => f.image && f.world),
      'Missing a public example exposure',
    );
    if (tag === 'transfer') {
      const { scoreTransfer } = await import('./score-transfer.mjs');
      const metrics = scoreTransfer(browserMotion);
      console.log(JSON.stringify({ tag, ...metrics }));
      const { source, studio, cascadeur } = metrics;
      assert.equal(studio.air.length, 1, 'Expected one continuous transfer');
      for (const side of [0, 1])
        assert.ok(Math.abs(studio.air[0][side] - source.air[0][side]) <= 1, 'Missed transfer contact');
      const closer = (metric) =>
        assert.ok(
          Math.abs(metric(studio) - metric(source)) <= Math.abs(metric(cascadeur) - metric(source)),
          'Transfer regression in ' + metric,
        );
      closer((m) => m.clearance);
      closer((m) => m.torso.atExchange);
      for (const leg of ['right', 'left']) {
        closer((m) => m[leg].apex);
        closer((m) => m[leg].height);
      }
    } else {
      const { scoreDemonstration } = await import('./score-demonstration.mjs');
      const metrics = scoreDemonstration(tag, browserMotion);
      console.log(JSON.stringify({ tag, ...metrics }));
      for (const m of [
        'pose',
        'angle',
        'global',
        'travel',
        'change',
        ...(tag === 'dance' ? ['plant'] : ['air', 'tuck', 'flexion']),
      ])
        assert.ok(metrics.studio[m] <= metrics.cascadeur[m], tag + ' regression in ' + m);
    }
  }
  if (reference) {
    assert.equal(samples, reference.samples);
    assert.ok(Math.abs(duration - reference.seconds) < 1e-6, 'Reference clock changed');
  }
  let missing = 0,
    longestGap = 0,
    gap = 0;
  for (const frame of shot) {
    if (frame.image && frame.world) gap = 0;
    else {
      missing++;
      longestGap = Math.max(longestGap, ++gap);
    }
  }
  const result = {
    index,
    samples,
    first,
    last,
    missing,
    longestGap,
    reference: reference?.name,
    bearings: reference && scoreBearings(reference, browserMotion, first),
    runs: 0,
    failures: 0,
    peakLinkError: 0,
  };
  for (const [species, [name]] of rigs.entries())
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const take = { ...fresh(species), acting };
        if (custom) {
          const design = core.rigTemplate(species);
          take.design = {
            ...design,
            name: 'Custom ' + name,
            size: 1.13,
            bones: design.bones.map((b, i) => ({
              ...b,
              name: 'Custom ' + i,
              scale: /head|snout/i.test(b.name) ? 1.08 : 1,
            })),
          };
        }
        try {
          const s = videoMotion(core, take, shot, {
            ...options,
            seconds,
            physics: true,
            grip: acting ? 'track' : 'rig',
          });
          result.peakLinkError = Math.max(result.peakLinkError, verify(s, shot.length, seconds, acting));
          if (examples && index === 3) {
            const pads = s.rig.joints.flatMap((j, k) => (j.foot ? [3 * k + 1, 3 * k + 4] : []));
            const p = s.track.positions,
              stride = p.length / s.count;
            const air = Array.from(s.times, (_, i) => i).filter((i) =>
              pads.every((j) => p[i * stride + j] > 0.0005),
            );
            assert.ok(
              air.length >= 6 && air.length <= 8 && air.at(-1) - air[0] + 1 === air.length,
              'Broken transfer',
            );
            assert.ok(Math.abs(air[0] - 24) <= 1 && Math.abs(air.at(-1) - 30) <= 1, 'Transfer timing');
          }
          if (examples && index === 2) {
            assert.equal(s.correction.inversions, 1, 'Expected one airborne turn');
            if (!species) {
              assert.equal(s.correction.extended, 0);
              assert(
                s.landing &&
                  s.landing.first === 17 &&
                  s.landing.last === 34 &&
                  s.landing.height > 0.1 &&
                  s.landing.height < 0.25,
              );
            }
          }
          if (!species && !custom && acting !== examples)
            result.browserPeak = compareBrowser(browserMotion, s);
          const file = saveVideoMotion(s, 'Control');
          const { sequence } = await openVideoMotion(core, file);
          sameMotion(sequence, s);
          const glb = new Uint8Array(bakeTracked(s));
          assert.deepEqual(new Uint8Array(bakeTracked(sequence)), glb);
          assert.equal((await validateBytes(glb)).issues.numErrors, 0);
          result.runs++;
        } catch (error) {
          console.error(index, name, { custom, acting }, error.message);
          result.failures++;
          process.exitCode = 1;
        }
      }
  console.log(JSON.stringify(result));
}

function sameMotion(actual, expected) {
  assert.deepEqual(actual.times, expected.times);
  assert.deepEqual(actual.before, expected.before);
  assert.deepEqual(actual.track.positions, expected.track.positions);
}

// Chrome and Node may round elementary functions differently. Bound
// cross-engine error separately from byte-exact file round trips.
function compareBrowser(browser, local) {
  assert.deepEqual(browser.times, local.times);
  let peak = 0;
  for (const [a, b] of [
    [browser.before, local.before],
    [browser.track.positions, local.track.positions],
  ]) {
    assert.equal(a.length, b.length);
    for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i] - b[i]));
  }
  assert.ok(peak < 2e-6, 'Browser/Node pose difference ' + peak);
  return peak;
}
