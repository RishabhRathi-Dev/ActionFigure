import { Core, fresh, rigs } from '../apps/studio/core.js';
import { fitInvertedFlight } from '../apps/studio/video-inverted-flight.js';
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { massCenter } from '../apps/studio/video-flight-fit.js';
const core = new Core(fs.readFileSync('build/studio.wasm'));
function pose(species, custom = false, armed = false, facing = 1) {
  const actor = fresh(species);
  if (custom) {
    const d = core.rigTemplate(species);
    actor.design = {
      ...d,
      name: 'Adjusted',
      size: 1.08,
      bones: d.bones.map((b, j) => ({
        ...b,
        name: 'Edited ' + j,
        scale: /head|snout/i.test(b.name) ? 1.08 : 1,
      })),
    };
  }
  core.load({ ...actor, acting: armed });
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const frames = Array.from({ length: 66 }, () => ({ image: [] }));
  const positions = new Float32Array(frames.length * stride);
  for (let i = 0; i < frames.length; i++) {
    let k = i * stride;
    const store = (j, p, axis = false) =>
      positions.set([facing * p.x + (axis ? 0 : 0.002 * i), p.y, facing * p.z], k + 3 * j);
    for (const [j, b] of rig.joints.entries()) store(j, b.p);
    if (rig.prop) store(rig.joints.length, rig.prop.axis, true);
  }
  const first = 23,
    last = first + 18;
  const turn = {
    first,
    last,
    angle: Array.from({ length: last - first + 1 }, (_, k) => (facing * 2 * Math.PI * k) / (last - first)),
  };
  return {
    input: { rig, masses, stride, positions, frames, start: 2, end: 64, rate: 30, friction: 0.8 },
    turn,
  };
}

for (const [species, [name]] of rigs.entries())
  test(name + ' clears a full inversion at Earth gravity with both rotation directions', () => {
    for (const custom of [false, true])
      for (const armed of [false, true]) {
        const { input, turn } = pose(species, custom, armed, custom ? -1 : 1);
        const { positions: p, rig, stride: s, rate } = input;
        const original = p.slice();
        const arc = fitInvertedFlight(input, turn);
        assert.ok(arc);
        const { first, last } = arc;
        assert.ok(first <= turn.first && last >= turn.last);
        if (species === 0) assert.deepEqual(arc, { first: turn.first, last: turn.last });
        if (species === 5) assert.ok(last - first > turn.last - turn.first);
        assert.deepEqual(p.subarray(0, (first + 1) * s), original.subarray(0, (first + 1) * s));
        assert.deepEqual(p.subarray(last * s), original.subarray(last * s));
        let inverted = false;
        const g = 9.81 / rate ** 2;
        for (let i = first; i <= last; i++) {
          const row = i * s;
          const previous = massCenter(input, i - 1),
            centre = massCenter(input, i),
            next = massCenter(input, i + 1);
          const acceleration = Array.from(
            centre,
            (v, j) => previous[j] + next[j] - 2 * v + (j === 1 ? g : 0),
          );
          if (i === first || i === last) {
            const [x, y, z] = acceleration;
            assert.ok(y > 0 && y * rate <= 8);
            assert.ok(Math.hypot(x, z) <= input.friction * y + 1e-6);
            continue;
          }
          assert.ok(Math.hypot(...acceleration) < 1e-6);
          if (p[row + 1] > p[row + 7]) inverted = true;
          for (const [j, b] of rig.joints.entries()) {
            const k = row + j * 3,
              parent = row + b.parent * 3;
            assert.ok(p[k + 1] > 0.005);
            if (b.parent >= 0) {
              const length = (v) =>
                Math.hypot(v[k] - v[parent], v[k + 1] - v[parent + 1], v[k + 2] - v[parent + 2]);
              assert.ok(Math.abs(length(p) - length(original)) < 1e-6);
            }
          }
          if (rig.prop) {
            const axis = row + s - 3;
            assert.ok(p[row + 3 * rig.prop.joint + 1] + rig.prop.length * p[axis + 1] > 0.005);
            assert.ok(Math.abs(Math.hypot(p[axis], p[axis + 1], p[axis + 2]) - 1) < 1e-6);
            assert.equal(p[axis + 2], original[axis + 2]);
          }
        }
        assert.ok(inverted);
      }
  });
test('an inversion cannot borrow protected keys or overwrite unsupported motion', () => {
  for (const why of [
    'short shot',
    'cut',
    'weapon edit',
    'manual pose',
    'hidden',
    'other turn',
    'existing flight',
    'friction',
    'too fast',
    'overflow',
    'incomplete turn',
    'oversized load',
  ]) {
    const { input, turn } = pose(5, false, true);
    const { positions: p, frames, stride: s } = input;
    const mid = 32;
    if (why === 'short shot') {
      input.start = turn.first - 1;
      input.end = turn.last + 2;
    }
    if (why === 'cut') frames[turn.last + 3].cut = true;
    if (why === 'weapon edit') frames[turn.first - 2].weaponAngle = 0;
    if (why === 'manual pose') frames[mid].poseEdited = true;
    if (why === 'hidden') frames[mid].image = undefined;
    if (why === 'other turn') input.turns = [turn, { first: turn.last + 3, last: turn.last + 10 }];
    if (why === 'existing flight') for (let k = mid * s + 1; k < mid * s + s - 3; k += 3) p[k] += 0.01;
    if (why === 'friction') {
      input.friction = 0;
      for (let i = 0; i < frames.length; i++)
        for (let j = 0; j < s - 3; j += 3) p[i * s + j] += 0.001 * i * i;
    }
    if (why === 'too fast') input.rate = 100;
    if (why === 'overflow') p[mid * s + 2] = 1100;
    if (why === 'incomplete turn') turn.angle[turn.angle.length - 1] = 0;
    if (why === 'oversized load') input.rig.prop.length = 40;
    const original = p.slice();
    assert.equal(fitInvertedFlight(input, turn), undefined, why);
    assert.deepEqual(p, original, why);
  }
});
