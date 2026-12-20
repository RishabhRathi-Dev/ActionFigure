// Build af_motion_file_tests and the Studio core before running this check.
// With --landmarks, use one local sequence of MediaPipe world/image frames
// ({time,image,world} in seconds) to retarget all 12 variations.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { recordMotion } from '../apps/studio/retarget.js';
import { detectJumps, assess } from '../apps/studio/recording.js';

const { values: options } = parseArgs({
  options: {
    native: { type: 'string', default: 'build/native/Release/af_motion_file_tests.exe' },
    wasm: { type: 'string', default: 'build/studio.wasm' },
    landmarks: { type: 'string' },
  },
});
const core = new Core(readFileSync(options.wasm));
const folder = mkdtempSync(resolve('build', 'recording-parity-'));
const path = join(folder, 'input.afmotion.json');
const totals = { cases: 0, frames: 0, points: 0, landings: 0, position_m: 0, force_N: 0 };
function compare(document) {
  const { take, track } = document;
  const { rig, count, samples, width, ...rest } = core.solveRecording(take, track);
  const report = assess({ rig, count, samples, width, ...rest }, track.jumps);
  assert.equal(report.landed, track.jumps.length);
  totals.landings += report.landed;
  writeFileSync(path, JSON.stringify(document));
  const data = execFileSync(resolve(options.native), [path], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .trim()
    .split(/\r?\n/);
  assert.equal(data.length, count);
  const points = rig.joints.length + Number(!!rig.prop);
  for (let i = 0; i < count; i++) {
    const row = data[i].split(' ').map(Number);
    assert.equal(row.length, 2 + 3 * points);
    const start = i * width;
    const label = rigs[take.species][0] + ' frame ' + i;
    assert.equal(row[1], samples[start + 4], label + ' loaded pads');
    const force = Math.abs(row[0] - samples[start + 3]);
    assert.ok(force < 1e-4, label + ' floor force difference ' + force);
    totals.force_N = Math.max(totals.force_N, force);
    for (let j = 0; j < points; j++) {
      const v = start + 8 + 7 * j;
      const delta = Math.hypot(
        row[2 + 3 * j] - samples[v],
        row[3 + 3 * j] + samples[v + 2],
        row[4 + 3 * j] - samples[v + 1],
      );
      assert.ok(delta < 1e-7, label + ' point ' + j + ' position difference ' + delta);
      totals.position_m = Math.max(totals.position_m, delta);
    }
  }
  totals.points += points * count;
  totals.frames += count;
  totals.cases++;
}
try {
  compare(JSON.parse(readFileSync('fixtures/video/Jump.afmotion.json')));
  const frames = options.landmarks ? JSON.parse(readFileSync(options.landmarks)) : null;
  for (const species of rigs.keys())
    for (const acting of [false, true]) {
      const source = { ...fresh(species), acting };
      core.load(source);
      const seconds = frames ? frames.at(-1).time - frames[0].time : 8.375;
      const jumps = frames
        ? detectJumps(frames, seconds, core.stance().duration)
        : [
            { apex: 1.4, lift: 1 },
            { apex: 6, lift: 0.85 },
          ];
      assert.ok(jumps.length);
      const markers =
        frames ??
        Array.from({ length: 102 }, (_, i) => ({
          pair: [
            { x: 0, y: 0 },
            { x: 1, y: Math.sin(i / 9) * 0.2 },
          ],
        }));
      const { take, track } = recordMotion(core, source, markers, {
        mode: frames ? 'body' : 'side',
        joint: core.rigTemplate(species).bones.findIndex((b) => b.name === 'Head'),
        seconds,
        jumps,
        relative: true,
        blend: species === 0 ? 0.65 : 0.4,
      });
      compare({ format: 'ActionFigure motion', version: 1, take, track });
    }
  console.log('AF_RECORDING_PARITY_OK', JSON.stringify(totals));
} finally {
  try {
    unlinkSync(path);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  rmdirSync(folder);
}
