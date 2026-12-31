import assert from 'node:assert/strict';
import test from 'node:test';
import { fitAimDepth } from '../apps/studio/video-aim.js';
import { readAim, saveAim } from '../apps/studio/video-aim-file.js';
import { Vector3 } from 'three';

function conflict(directions, reverse = false, cut = -1) {
  const stride = 75;
  const frames = directions.map((weaponAngle, i) => ({ weaponAngle, cut: i === cut }));
  const p = new Float32Array(stride * frames.length);
  const vector = (i) => new Vector3().fromArray(p, i * 75 + 72);
  for (const [i, heading] of directions.entries()) {
    const a = (heading * Math.PI) / 180;
    const z = 0.12 * Math.sin(0.12 * i);
    const d = Math.sqrt(1 - z * z);
    new Vector3(d * Math.cos(a), d * Math.sin(a), z).multiplyScalar(reverse ? -1 : 1).toArray(p, i * 75 + 72);
  }
  const before = p.slice();
  const changed = fitAimDepth({
    positions: p,
    frames,
    start: 0,
    end: frames.length,
    stride,
    rate: 30,
    reverse,
  });
  for (const [i] of directions.entries()) {
    const v = vector(i);
    const old = new Vector3().fromArray(before, i * 75 + 72);
    assert.ok(Math.abs(v.length() - 1) < 1e-6);
    assert.ok(v.clone().setZ(0).angleTo(old.setZ(0)) < 1e-6);
    if (i && i !== cut) assert.ok(v.angleTo(vector(i - 1)) <= 16 / 30 + 1e-6);
  }
  return { p, vector, changed };
}

test('a foreshortened reversal preserves the marked projection and opening grip', () => {
  const a = conflict([0, -164]),
    b = conflict([0, -164], true);
  assert.equal(a.changed, 2);
  for (const i of [0, 1]) assert.ok(a.vector(i).add(b.vector(i)).length() < 1e-6);
  assert.equal(conflict([0, -164], false, 1).changed, 0);
  assert.equal(conflict([172, 178, -179, -171]).changed, 0);
});

test('one conflicting mark does not flatten the depth of a dense run', () => {
  const directions = Array.from({ length: 100 }, (_, i) => (i * 0.2 * 180) / Math.PI + (i === 50 ? 180 : 0));
  const { changed } = conflict(directions);
  assert.ok(changed > 0 && changed <= 10, changed);
});

const video = { videoWidth: 640, videoHeight: 360, duration: 8 };
const marks = [
  { time: 1, weaponAngle: 32 },
  { time: 2, weaponAngle: 0 },
  { time: 3, weaponAngle: -179 },
];

test('reusable aim travels by media time, skips other takes and respects existing edits', async () => {
  const file = saveAim(marks, video, 274);
  const frames = [{ time: 2 }, { time: 3, weaponAngle: 83 }];
  assert.deepEqual(await readAim(file, frames, video, 274), [[0, 0]]);
  assert.deepEqual(frames, [{ time: 2 }, { time: 3, weaponAngle: 83 }]);
  await assert.rejects(readAim(file, frames, video, 333), /different video/);
  await assert.rejects(readAim(file, [{ time: 1.1 }, { time: 2.1 }], video, 274), /sample times/);
  assert.throws(() => saveAim([], video, 1), /Shift-click/);
});

test('invalid mark files are rejected before applying any edits', async () => {
  const raw = JSON.parse(await saveAim(marks, video, 274).text());
  const frames = marks.map(({ time }) => ({ time }));
  for (const row of [
    [-1, 0],
    [2, 0],
    [7, 400],
    [null, 0],
    [2.1, {}],
    ['3', 32],
    [4, 5, 6],
  ]) {
    const file = new Blob([JSON.stringify({ ...raw, marks: [[1, 2], [2, 3], row] })]);
    await assert.rejects(readAim(file, frames, video, 274), /Invalid/);
  }
  await assert.rejects(readAim(new Blob(['bad']), frames, video, 274), /Invalid/);
  await assert.rejects(readAim({ size: 3e6 }, frames, video, 274), /2 MB/);
  assert.ok(frames.every((f) => !('weaponAngle' in f)));
});

test('the maximum mark file round-trips and never rounds into a neighbouring sample', async () => {
  const keys = Array.from({ length: 20000 }, (_, i) => ({ time: i / 30, weaponAngle: 180 }));
  const clip = { ...video, duration: 700 };
  const file = saveAim(keys, clip, 274);
  const clean = keys.map(({ time }) => ({ time: time + 0.0004 }));
  assert.equal((await readAim(file, clean, clip, 274)).length, 20000);
  clean[1000].time += 0.0002;
  await assert.rejects(readAim(file, clean, clip, 274), /sample times/);
  assert.throws(() => saveAim([...keys, { time: 690, weaponAngle: 0 }], clip, 274), /Split/);
});
