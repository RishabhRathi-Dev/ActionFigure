// Opt-in real footage regression. All inputs stay on this machine.
// The browser is offline and the report contains only aggregate metrics.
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

const sources = process.argv.slice(2);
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
    await page.locator('#act').click();
    await page.locator('#videoCapture').click();
    await page.locator('#captureGrip').selectOption('track');
    await page.locator('#captureFile').setInputFiles(resolve(source));
    await page.locator('#captureRate').selectOption('30');
    await page.locator('#captureTrack').click();
    await page.waitForFunction(() => document.getElementById('captureStop').hidden, null, {
      timeout: 1200000,
    });
    if (await page.locator('#captureMotion').isDisabled())
      throw Error(await page.locator('#captureStatus').textContent());
    await page.locator('#captureMotion').click();
    await page.waitForFunction(() => !!window.captureInput, null, { timeout: 90000 });
    const payload = await page.evaluate(() => window.captureInput);
    return JSON.parse(payload, (key, value) =>
      ['image', 'world', 'weapon', 'accent'].includes(key) && Array.isArray(value)
        ? new Float32Array(value)
        : value,
    );
  } finally {
    await page.close();
  }
}

function verify(sequence) {
  const { rig, count, track } = sequence;
  const data = track.positions;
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
  const { frames, options } = await scan(source);
  const first = frames.findIndex((f) => f.image && f.world);
  const last = frames.findLastIndex((f) => f.image && f.world);
  if (first < 0 || last <= first) throw Error('No usable interval');
  const shot = frames.slice(first, last + 1);
  const seconds = shot.at(-1).time - shot[0].time;
  const result = {
    index,
    samples: frames.length,
    first,
    last,
    missing: shot.filter((f) => !f.world).length,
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
          result.peakLinkError = Math.max(result.peakLinkError, verify(s));
          const file = saveVideoMotion(s, 'Control');
          const { sequence } = await openVideoMotion(core, file);
          assert.deepEqual(sequence.track.positions, s.track.positions);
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
