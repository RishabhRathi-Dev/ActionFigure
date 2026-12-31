// Offline release check. Point at two matched single-take .afvideo files
// or two directories with identical relative names. No solver selection
// is exposed to Studio and no observations are sent off this machine.
import assert from 'node:assert/strict';
import { openAsBlob, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Core } from '../apps/studio/core.js';
import { openVideoMotion } from '../apps/studio/video-file.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';

const [a, b] = process.argv.slice(2);
if (!a || !b) throw Error('Supply previous and current recordings or folders.');
const core = new Core(readFileSync('build/studio.wasm'));
const result = {
  takes: 0,
  frames: 0,
  groundEdges: 0,
  groundTravelM: [0, 0],
  worseByHalfMm: 0,
  worstAddedMm: 0,
  changedGroundFrames: 0,
  flights: 0,
  meanFlightRmsMm: [0, 0],
  worseArcs: 0,
};

function captures(path) {
  if (statSync(path).isFile()) return new Map([['', path]]);
  const files = readdirSync(path, { recursive: true, withFileTypes: true }).filter(
    (e) => e.isFile() && e.name.endsWith('.afvideo'),
  );
  return new Map(
    files.map((e) => {
      const full = join(e.parentPath, e.name);
      return [relative(path, full), full];
    }),
  );
}
async function load(path) {
  return (await openVideoMotion(core, await openAsBlob(path))).sequence;
}
function compare(before, after) {
  assert.deepEqual(before.take, after.take, 'Rig and physics settings must match');
  assert.deepEqual(before.times, after.times, 'Different sampling or timing');
  assert.equal(before.mode, after.mode);
  assert.equal(before.loop, after.loop);
  assert.ok(before.before && after.before, 'Both recordings must include their source motion');
  assert.ok(
    before.before.every((x, i) => x === after.before[i]),
    'Reconstructed inputs differ',
  );
  const { rig, count, times } = before;
  const masses = core.mocapMasses(),
    stride = masses.length * 3;
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [3 * i, 3 * i + 3] : []));
  const poses = [before.track.positions, after.track.positions];
  const down = (p, k) => p[k + 1] <= 0.0005;
  result.takes++;
  result.frames += count;
  let launch;
  for (let i = 0; i < count; i++) {
    const row = stride * i;
    const grounded = poses.map((p) => pads.some((j) => down(p, row + j)));
    if (grounded[0] !== grounded[1]) result.changedGroundFrames++;
    if (!grounded[0]) continue;
    if (launch !== undefined && i - launch >= 4) {
      const duration = times[i] - times[launch];
      if (duration >= 0.14 && duration <= 1.2) {
        const values = poses.map((positions) => {
          const com = (j) => massCenter({ positions, stride, rig, masses }, j);
          const x = com(launch),
            y = com(i);
          let squared = 0;
          for (let k = launch + 1; k < i; k++) {
            const z = com(k),
              t = times[k] - times[launch];
            for (let d = 0; d < 3; d++) {
              const target =
                x[d] + ((y[d] - x[d]) * t) / duration + (d === 1 ? 4.905 * t * (duration - t) : 0);
              squared += (z[d] - target) ** 2;
            }
          }
          return 1000 * Math.sqrt(squared / (i - launch - 1));
        });
        result.flights++;
        for (const [j, v] of values.entries()) result.meanFlightRmsMm[j] += v;
        if (values[1] > values[0] + 0.001) result.worseArcs++;
      }
    }
    launch = i;
    if (!i) continue;
    for (const j of pads) {
      const k = row + j;
      if (!down(poses[0], k) || !down(poses[0], k - stride)) continue;
      const lengths = poses.map((p) => Math.hypot(p[k] - p[k - stride], p[k + 2] - p[k + 2 - stride]));
      result.groundEdges++;
      for (const [slot, v] of lengths.entries()) result.groundTravelM[slot] += v;
      const extra = 1000 * (lengths[1] - lengths[0]);
      if (extra > 0.5) result.worseByHalfMm++;
      result.worstAddedMm = Math.max(result.worstAddedMm, extra);
    }
  }
}
const previous = captures(a),
  current = captures(b);
assert.ok(previous.size > 0, 'No prior captures found');
assert.equal(previous.size, current.size, 'Different number of recordings');
for (const [name, from] of previous) {
  const to = current.get(name);
  assert.ok(to, 'Missing matching recording for ' + from);
  compare(await load(from), await load(to));
}
if (result.flights) result.meanFlightRmsMm = result.meanFlightRmsMm.map((v) => v / result.flights);
else result.meanFlightRmsMm = null;
console.log(JSON.stringify(result, null, 2));
if (result.changedGroundFrames || result.worseByHalfMm || result.worseArcs) process.exitCode = 1;
