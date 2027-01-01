import assert from 'node:assert/strict';
import test from 'node:test';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstep } from '../apps/studio/footstep-plan.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { Core, fresh, steps, rigs } from '../apps/studio/core.js';
import { readFileSync } from 'node:fs';
import { trialMotion, newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
function walk(species = 0, custom = false) {
  const input = { ...fresh(species), acting: true, travel: true };
  if (custom) {
    input.design = { ...core.rigTemplate(species), size: 1.4 };
    input.design.bones.forEach((b, i) => (b.name = 'Alternate ' + i));
  }
  const take = core.load(input);
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0);
}

const spans = (source, keys, joint) =>
  footContacts(source, { pose: compileClipKeys(source, keys).pose, joint });
const ranges = (...args) => spans(...args).map((h) => [h.first, h.last]);
function sameFoot(a, b, joint) {
  for (const j of [joint, joint + 1]) assert.ok(a.joints[j].p.distanceTo(b.joints[j].p) < 1e-7);
}

test('Start-of-walk planning preserves a stable plant on every stock and custom rig', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const source = walk(species, custom);
      const before = source.track.positions.slice();
      const original = footContacts(source, { joint: 6 });
      const plan = beginFootstep({ source }, 6, 0, 'add');
      const edit = plan.adjust({ dx: 0.012, dz: 0.012, yaw: 0.12 });
      const holds = spans(source, edit.keys, 6);
      assert.equal(holds.length, original.length + 1);
      assert.equal(holds[1].first, plan.step);
      assert.equal(holds[1].last, original[0].last);
      assert.ok(edit.keys.every((k) => k.contact && !k.footstep && k.joint === 6));
      const { pose } = compileClipKeys(source, edit.keys);
      const middle = Math.round((holds[0].last + plan.first) / 2);
      assert.ok(pose(middle, true).joints[6].p.y > 0.005);
      const first = pose(plan.first, true);
      const originalPose = compileClipKeys(source, []).pose;
      // Preserve even the source's sub-millimeter lift at toe-off.
      for (let i = plan.first; i <= plan.last; i++) {
        const frame = pose(i, true);
        for (const j of [6, 7]) {
          const actual = first.joints[j].p.distanceTo(frame.joints[j].p);
          const captured = originalPose(plan.first).joints[j].p.distanceTo(originalPose(i).joints[j].p);
          assert.ok(Math.abs(actual - captured) < 1e-7);
        }
      }
      assert.deepEqual(source.track.positions, before);
    }
});

test('Insert a stable landing in either swing and remove it to restore the exact retimed walk', () => {
  const raw = walk();
  const source = retimePath(raw, pathTiming({ times: raw.times, step: 40, target: 45 }));
  for (const [joint, step] of [
    [15, 36],
    [6, 96],
  ]) {
    const plan = beginFootstep({ source }, joint, step, 'add');
    assert.equal(plan.first, step);
    const edit = plan.adjust({ dx: 0.02, dz: -0.03, yaw: 0.3 });
    const { pose } = compileClipKeys(source, edit.keys);
    const interval = spans(source, edit.keys, joint).find((h) => h.first === step);
    assert.ok(interval && interval.last > step + 1);
    assert.ok(pose(step - 1, true).joints[joint].p.y > 0.0005);
    assert.ok(pose(interval.last + 1, true).joints[joint].p.y > 0.0005);
    for (let i = step; i <= interval.last; i++) sameFoot(pose(step, true), pose(i, true), joint);
    const undo = beginFootstep({ source, keys: edit.keys }, joint, step, 'remove', interval).adjust({});
    assert.deepEqual(undo.keys, []);
  }
});

test('Long holds stay sparse, accept yaw and independent arm keys and undo to one stance', () => {
  const source = newMotion(core, fresh(), 30);
  const arm = { step: 120, joint: 10, degrees: [13, 0, 0] };
  const plan = beginFootstep({ source, keys: [arm] }, 6, 120, 'add');
  const initial = plan.adjust({});
  assert.deepEqual([plan.first, plan.last], [120, 1800]);
  assert.ok(initial.keys.length < 22);
  assert.deepEqual(ranges(source, initial.keys, 6), [
    [0, 105],
    [120, 1800],
  ]);
  assert.ok(initial.keys.every((k) => k === arm || (k.footstep && k.contact)));
  const moved = plan.adjust({ dx: 0.03, dz: -0.025, yaw: -0.3 });
  assert.ok(moved.keys.includes(arm));
  const { pose } = compileClipKeys(source, moved.keys);
  const marker = pose(120, true).joints[6].p.clone().lerp(pose(120).joints[7].p, 0.5);
  assert.ok(Math.abs(marker.x - plan.pivot.x - moved.dx) < 1e-7);
  assert.ok(Math.abs(marker.z - plan.pivot.z - moved.dz) < 1e-7);
  sameFoot(pose(120), pose(1800, true), 6);
  const restored = beginFootstep({ source, keys: moved.keys }, 6, 120, 'remove').adjust({});
  assert.deepEqual(restored.keys, [arm]);
  assert.deepEqual(ranges(source, restored.keys, 6), [[0, 1800]]);
});

test('Removal retains planted heel and toe positions from an earlier translated and rotated stance', () => {
  const source = newMotion(core, fresh(), 10);
  const [span] = footContacts(source, { joint: 6 });
  const previous = beginFootPlacement({ source }, span, 50)({ dx: 0.06, yaw: 0.46 });
  const added = beginFootstep({ source, keys: previous.keys }, 6, 120, 'add').adjust({ yaw: 0.5 });
  const removed = beginFootstep({ source, keys: added.keys }, 6, 120, 'remove').adjust({});
  const before = compileClipKeys(source, previous.keys);
  const after = compileClipKeys(source, removed.keys);
  assert.deepEqual(ranges(source, removed.keys, 6), [[0, 600]]);
  for (let i = 0; i <= 600; ++i) sameFoot(before.pose(i), after.pose(i, true), 6);
});

test('A raised foot can make a local contact in a very long clip without consuming the key budget', () => {
  const source = newMotion(core, fresh(), 30);
  const lift = [0, 1800].map((step) => ({ joint: 6, step, degrees: [0, 0, 0], offset: [0, 0.032, 0] }));
  source.track.positions = compileClipKeys(source, lift).bake().track.positions;
  const plan = beginFootstep({ source }, 6, 900, 'add');
  const edit = plan.adjust({ dx: 0.04, yaw: 0.4 });
  assert.ok(edit.keys.length < 50);
  assert.deepEqual(ranges(source, edit.keys, 6), [[900, plan.last]]);
  const before = compileClipKeys(source, []),
    after = compileClipKeys(source, edit.keys);
  for (const i of [0, 860, 940, 1800]) sameFoot(before.pose(i), after.pose(i, true), 6);
  const removed = beginFootstep({ source, keys: edit.keys }, 6, 900, 'remove').adjust({});
  assert.deepEqual(removed.keys, []);
});

test('Reject removal without other support, preserve cuts and prevent infeasible dragging', () => {
  const source = walk();
  for (const [joint, step] of [
    [6, 0],
    [15, 120],
  ])
    assert.throws(() => beginFootstep({ source }, joint, step, 'remove'), /support/);
  const first = beginFootstep({ source }, 15, 0, 'remove').adjust({});
  assert.deepEqual(ranges(source, first.keys, 15), [[60, 120]]);
  const plan = beginFootstep({ source }, 15, 36, 'add');
  const edit = plan.adjust({ dx: 2.6, dz: 0.2, yaw: 0.5 });
  assert.ok(edit.limited && edit.dx > 0 && edit.dx < 1);
  compileClipKeys(source, edit.keys).validate();
  const times = source.times.slice();
  for (let i = 23; i < times.length; i++) times[i] += 0.2;
  const cut = { ...source, times, pinSteps: [28, 120] };
  assert.throws(() => beginFootstep({ source: cut }, 15, 120, 'remove'), /protected/);
  const planned = beginFootstep({ source: cut }, 6, 45, 'add').adjust({});
  const before = compileClipKeys(cut, []),
    after = compileClipKeys(cut, planned.keys);
  for (const i of [22, 23, 28, 120]) sameFoot(before.pose(i), after.pose(i, true), 6);
});

test('Alternating steps pass the leading foot beyond two meters and removing a middle one keeps the other plants', () => {
  const source = newMotion(core, fresh(), 6);
  let keys = [],
    step = 0,
    previousX = 0;
  for (let n = 0; n < 15; n++) {
    const joint = n % 2 ? 15 : 6;
    const edit = beginFootstep({ source, keys }, joint, step, 'add').adjust({});
    assert.ok(edit.step > step && !edit.limited);
    keys = edit.keys;
    step = edit.step;
    const x = compileClipKeys(source, keys).pose(step, true).joints[joint].p.x;
    assert.ok(x > previousX + 0.1);
    previousX = x;
  }
  const before = compileClipKeys(source, keys);
  assert.ok(before.pose(step).joints[0].p.x > 2);
  const prior = spans(source, keys);
  const drop = prior.filter((h) => h.joint === 6)[3];
  const edit = beginFootstep({ source, keys }, 6, drop.first, 'remove', drop).adjust({});
  const after = compileClipKeys(source, edit.keys);
  assert.equal(spans(source, edit.keys).length, prior.length - 1);
  for (const hold of prior)
    if (hold !== drop) {
      for (let i = hold.first; i <= hold.last; i++) sameFoot(before.pose(i), after.pose(i, true), hold.joint);
    }
  for (let i = 0; i < source.count; i++) {
    const { joints } = after.pose(i, true);
    assert.ok(Math.min(joints[6].p.y, joints[15].p.y) < 0.0005);
  }
});
