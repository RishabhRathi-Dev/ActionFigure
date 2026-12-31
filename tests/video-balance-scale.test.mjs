import assert from 'node:assert/strict';
import test from 'node:test';
import { fixedStanceScale } from '../apps/studio/video-balance-scale.js';

function balance(side = 0) {
  return Array.from({ length: 60 }, (_, i) => {
    const image = [];
    for (const k of [0, 1]) {
      const x = k ? 0.41 : 0.59;
      const lift = k === side && i >= 10 && i < 28 ? 0.26 : 0;
      for (const [j, y] of [
        [11, 0.23],
        [23, 0.48],
        [27, 0.85 - lift],
        [31, 0.91 - lift],
      ])
        image[j + k] = { x, y, visibility: 0.92 };
    }
    return { image };
  });
}
const check = (frames) => fixedStanceScale(frames, 1, 0, frames.length, 30);
test('an anchored balance can exchange supporting feet after a full leg lift', () => {
  for (let k = 0; k < 2; k++) {
    const frames = balance(k);
    const copy = structuredClone(frames);
    assert.equal(check(frames), true);
    assert.deepEqual(frames, copy);
  }
});
test('never override the range estimate on a pan, walking step, dropout, short twitch or edit', () => {
  for (const change of [
    (fs) =>
      fs.forEach((f) => {
        f.pan = 0.002;
      }),
    (fs) => (fs[43].image[27].y = fs[43].image[28].y = 0.5),
    (fs) => delete fs[20].image[28],
    (fs) => (fs[14].image[32].visibility = 0),
    (fs) => (fs[30].poseEdited = true),
    (fs) => (fs[30].cut = true),
    (fs) => (fs[9].weaponAngle = 0),
    (fs) => (fs[9].image[11].x = 0.42),
    (fs) => fs.splice(10, 14),
  ]) {
    const frames = balance();
    change(frames);
    assert.equal(check(frames), false);
  }
});

test('a pivoting toe needs independent heel support when the other foot is raised', () => {
  const frames = balance();
  for (const f of frames) f.image[30] = { x: 0.41, y: 0.87, visibility: 1 };
  frames[17].image[32].y -= 0.08;
  assert.equal(check(frames), true);
  frames[17].image[30].visibility = 0.1;
  assert.equal(check(frames), false);
  frames[17].image[30] = { x: 0.41, y: 0.77, visibility: 1 };
  assert.equal(check(frames), false);
});

test('only a verified return to two-foot support tolerates foreshortened shoulders', () => {
  function closing() {
    const fs = balance();
    fs[44].image[11].x = 0.45;
    return fs;
  }
  assert.equal(check(closing()), true);
  for (const change of [
    (fs) => (fs[44].image[23].x = 0.42),
    (fs) => (fs[44].image[31].x = 0.43),
    (fs) => (fs[44].image[27].x = 0.43),
    (fs) => delete fs[44].image[32],
    (fs) => (fs[23].image[11].x = 0.45),
  ]) {
    const fs = closing();
    change(fs);
    assert.equal(check(fs), false);
  }
});
