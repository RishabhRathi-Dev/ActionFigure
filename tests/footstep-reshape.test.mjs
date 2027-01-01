import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, steps, rigs } from '../apps/studio/core.js';
import { trialMotion, newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstepRoute } from '../apps/studio/footstep-route.js';
import { beginFootstepReshape, listFootstepRoutes } from '../apps/studio/footstep-reshape.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { retimePath } from '../apps/studio/path-retime.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
function draw(plan, points, options) {
  return plan.adjust(
    points.map(([x, z]) => plan.origin.clone().add(new Vector3(x, 0, z))),
    options,
  );
}
const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const near = (a, b, eps = 1e-6) => assert.ok(a.distanceTo(b) < eps, a.toArray() + ' vs ' + b.toArray());
function verify(source, edit) {
  const curve = compileClipKeys(source, edit.keys);
  const intervals = footContacts(source, { pose: curve.pose });
  for (const { joint, first, last, pivot } of edit.landings) {
    assert.ok(intervals.some((h) => h.joint === joint && h.first === first && h.last === last));
    const pose = curve.pose(first, true).joints;
    near(pivot, pose[joint].p.clone().lerp(pose[joint + 1].p, 0.5));
  }
  return curve;
}

function session(source, keys, index = 0) {
  const clip = { source, keys };
  const r = listFootstepRoutes(clip)[index];
  return beginFootstepReshape(clip, r.joint, r.step);
}
const times = (edit) => edit.landings.map(({ joint, step, last }) => [joint, step, last]);

test('Dragging a handle keeps its support schedule, localizes the correction and never accumulates smoothing', () => {
  const raw = newMotion(core, fresh(), 8);
  const source = retimePath(raw, pathTiming({ times: raw.times, step: 126, target: 130 }));
  const original = draw(beginFootstepRoute({ source }, 15, 45), [
    [1.6, 0],
    [2.8, 0.45],
  ]);
  const before = structuredClone(original.keys);
  const edit = session(source, original.keys);
  const h = edit.handles[Math.floor(edit.handles.length / 2)];
  const move = { dz: 0.06, dx: -0.02, radius: 0.75 };
  const first = edit.adjust(h.index, move);
  assert.equal(first.step, h.step);
  assert.ok(!first.limited);
  near(first.handles[h.index].point, h.point.clone().add(new Vector3(move.dx, 0, move.dz)));
  near(first.path[0], edit.path[0]);
  near(first.path.at(-1), edit.path.at(-1));
  assert.deepEqual(times(first), times(original));
  assert.deepEqual(
    first.keys.filter((k) => k.step < 45),
    original.keys.filter((k) => k.step < 45),
  );
  assert.deepEqual(
    first.keys.map((k) => k.offset[1]),
    original.keys.map((k) => k.offset[1]),
  );
  verify(source, first).validate();
  edit.adjust(h.index, { dx: 0.2, dz: -0.04 });
  assert.deepEqual(edit.adjust(h.index, move), first);
  assert.equal(edit.adjust(h.index, {}).keys, original.keys);
  assert.deepEqual(original.keys, before);
  const moved = first.landings.filter((l, i) => l.pivot.distanceTo(original.landings[i].pivot) > 0.0001);
  assert.ok(moved.length > 1 && moved.length < first.landings.length);
});

test('Radius changes the support of short brushes without changing the grabbed point', () => {
  const source = newMotion(core, fresh(), 4);
  const original = draw(beginFootstepRoute({ source }, 6, 0), [[0.86, 0]]);
  const edit = session(source, original.keys);
  const h = edit.handles[0];
  const travel = [0.5, 1, 1.1, 2].map((radius) => {
    const moved = edit.adjust(0, { dz: 0.055, radius });
    near(moved.handles[0].point, h.point.clone().add(new Vector3(0, 0, 0.055)));
    return moved.path.reduce((s, p, i) => s + p.distanceTo(original.path[i]), 0);
  });
  assert.ok(travel.every((d, i) => !i || d > travel[i - 1]));
  const limit = edit.adjust(0, { dx: -15, dz: 1 });
  assert.ok(limit.limited && limit.reason && limit.dx < 0);
  verify(source, limit).validate();
  assert.throws(() => edit.adjust(0, { dz: NaN }), /Invalid/);
  assert.throws(() => edit.adjust(999, { dz: 0.1 }), /Invalid/);
});

test('Connected routes pin their shared join and the final endpoint carries both planted soles', () => {
  const source = newMotion(core, fresh(), 12);
  const a = draw(beginFootstepRoute({ source }, 6, 0), [[1.35, 0.15]]);
  const b = draw(beginFootstepRoute({ source, keys: a.keys }, 15, a.step), [[1.35, -0.16]]);
  const left = session(source, b.keys, 0),
    right = session(source, b.keys, 1);
  assert.ok(!left.handles.some((h) => h.endpoint));
  const early = left.adjust(0, { dz: 0.08 });
  assert.deepEqual(
    early.keys.filter((k) => k.step >= a.step),
    b.keys.filter((k) => k.step >= a.step),
  );
  const tail = right.handles.at(-1);
  assert.ok(tail.endpoint);
  const moved = right.adjust(tail.index, { dx: 0.035, dz: 0.055 });
  assert.deepEqual(
    moved.keys.filter((k) => k.step < a.step),
    b.keys.filter((k) => k.step < a.step),
  );
  near(moved.path.at(-1), tail.point.clone().add(new Vector3(0.035, 0, 0.055)));
  const curve = verify(source, moved);
  const { joints } = curve.pose(source.count - 1, true);
  near(joints[6].p.clone().lerp(joints[15].p, 0.5), moved.path.at(-1));
  assert.deepEqual(times(moved), times(b));
  assert.throws(() => session({ ...source, pinSteps: [a.step + 12] }, b.keys, 1), /protected/);
  const mixed = b.keys.map(({ route, ...key }) => (key.step && route ? { ...key, route } : key));
  const reconstructed = listFootstepRoutes({ source, keys: mixed });
  assert.deepEqual(
    reconstructed.map((r) => [r.step, r.end]),
    [
      [0, a.step],
      [a.step, b.step],
    ],
  );
  assert.ok(!reconstructed[0].handles.some((h) => h.endpoint));
});

test('Manual footprint yaw and unrelated arm edits remain independent of route heading', () => {
  const source = newMotion(core, fresh(), 7);
  const arm = { joint: 10, step: 80, degrees: [15, 0, 0] };
  const a = draw(beginFootstepRoute({ source, keys: [arm] }, 6, 0), [[1.5, 0.15]]);
  const picked = a.landings[2];
  const turned = beginFootPlacement({ source, keys: a.keys }, picked, picked.step)({ yaw: 0.46, dx: 0.015 });
  const b = session(source, turned.keys).adjust(0, { dz: 0.07 });
  const curve = verify(source, b);
  const yaw = curve.yaw(picked.joint, picked.step);
  assert.ok(Math.abs(angle(yaw - curve.heading(picked.joint, picked.step)) - 0.46) < 1e-6);
  assert.ok(b.keys.includes(arm));
  assert.deepEqual(times(b), times(a));
});

test('Stored geometry reopens exactly, while v10 routes reconstruct editable handles from touch targets', async () => {
  const source = newMotion(core, fresh(), 5);
  const a = draw(
    beginFootstepRoute({ source }, 6, 0),
    [
      [0.55, 0.18],
      [1.1, 0.25],
    ],
    { stride: 0.8 },
  );
  for (const legacy of [false, true]) {
    const keys = legacy ? a.keys.map(({ route, ...k }) => k) : a.keys;
    const before = session(source, keys);
    const file = saveVideoMotion({ ...source, editorKeys: keys }, 'Reshape');
    const reopened = (await openVideoMotion(core, file)).sequence;
    const after = session(reopened, reopened.editorKeys);
    assert.deepEqual(before.path, after.path);
    const drag = { dx: 0.01, dz: 0.065, radius: 0.7 };
    const changed = after.adjust(0, drag);
    assert.deepEqual(changed.keys, before.adjust(0, drag).keys);
    assert.equal(changed.keys.filter((k) => k.route).length, 1);
    assert.ok(changed.keys.find((k) => k.route).route.points.length <= 129);
    verify(reopened, changed);
  }
});

test('Recorded curves on customized rigs keep the original airborne heights and contact boundaries', () => {
  for (const species of rigs.keys()) {
    const design = { ...core.rigTemplate(species), size: 1.1 };
    const take = core.load({ ...fresh(species), acting: true, travel: true, design });
    const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const source = trialMotion(core, { take, frames }, 0);
    const a = draw(beginFootstepRoute({ source }, 6, 0), [
      [0.6, 0],
      [0.85, 0.22],
    ]);
    const edit = session(source, a.keys);
    const b = edit.adjust(0, { dx: 0.01, dz: 0.015 });
    assert.ok(b.dz > 0);
    assert.deepEqual(times(b), times(a));
    assert.deepEqual(
      a.keys.map((k) => k.offset[1]),
      b.keys.map((k) => k.offset[1]),
    );
    verify(source, b).validate();
    const center = (keys) => {
      const feet = compileClipKeys(source, keys)
        .pose(source.count - 1, true)
        .joints.filter((j) => j.foot);
      return feet.reduce((p, j) => p.add(j.p), new Vector3()).divideScalar(feet.length);
    };
    const endpoint = edit.adjust(edit.handles.at(-1).index, { dx: 0.01, dz: 0.015 });
    for (const result of [b, endpoint]) {
      near(center(result.keys).sub(center(a.keys)), result.path.at(-1).clone().sub(edit.path.at(-1)));
    }
  }
});
