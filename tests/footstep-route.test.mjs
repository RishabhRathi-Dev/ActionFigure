import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, steps, rigs } from '../apps/studio/core.js';
import { trialMotion, newMotion } from '../apps/studio/custom-motion.js';
import { compileClipKeys, maxClipKeys } from '../apps/studio/clip-keys.js';
import { footContacts } from '../apps/studio/foot-contact-edit.js';
import { beginFootPlacement } from '../apps/studio/foot-placement-edit.js';
import { beginFootstepRoute } from '../apps/studio/footstep-route.js';
import { beginFootstep } from '../apps/studio/footstep-plan.js';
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

test('Freehand spacing depends on distance, not pointer rate, and the selected foot leads', () => {
  const source = newMotion(core, fresh(), 6);
  const plan = beginFootstepRoute({ source }, 15, 60);
  const simple = draw(plan, [[1.5, 0]]);
  const dense = draw(
    plan,
    Array.from({ length: 350 }, (_, i) => [1.5 * ((i + 1) / 350) ** 2, 0]),
  );
  const tight = draw(plan, [[1.5, 0]], { stride: 0.7 });
  const long = draw(plan, [[1.5, 0]], { stride: 1.3 });
  assert.ok(tight.landings.length > simple.landings.length && simple.landings.length > long.landings.length);
  assert.ok(simple.first >= 60 && !simple.limited);
  assert.equal(simple.landings.length, dense.landings.length);
  const curve = verify(source, simple);
  const distance = 1.5 / (simple.landings.length - 1);
  for (const [n, landing] of simple.landings.entries()) {
    const { joint, step, pivot } = landing;
    near(pivot, dense.landings[n].pivot);
    assert.equal(joint, n % 2 ? 6 : 15);
    const initial = curve.pose(0).joints[joint].p;
    const heel = curve.pose(step, true).joints[joint].p;
    assert.ok(Math.abs(heel.x - initial.x - Math.min(1.5, (n + 1) * distance)) < 1e-6);
  }
  for (let i = 0; i < source.count; i++) {
    const { joints } = curve.pose(i, true);
    assert.ok(Math.min(joints[6].p.y, joints[15].p.y) < 0.0005);
  }
});

test('Route turns through the signed yaw seam without reversing or sliding its planted foot', () => {
  const raw = newMotion(core, fresh(), 8);
  const source = retimePath(raw, pathTiming({ times: raw.times, step: 83, target: 92 }));
  const plan = beginFootstepRoute({ source }, 6, 30);
  const edit = draw(plan, [
    [-0.4, -0.15],
    [-0.8, -0.1],
    [-1.2, 0.2],
  ]);
  assert.ok(!edit.limited);
  const curve = verify(source, edit);
  let yaw = 0,
    total = 0;
  for (const l of edit.landings) {
    const turn = angle(l.yaw - yaw);
    assert.ok(Math.abs(turn) < 0.57);
    total += turn;
    yaw = l.yaw;
    const start = curve.pose(l.first, true).joints;
    for (let i = l.first; i <= l.last; i++) {
      const pose = curve.pose(i, true).joints;
      for (const j of [l.joint, l.joint + 1]) near(pose[j].p, start[j].p);
    }
  }
  assert.ok(total > Math.PI);
  near(edit.path.at(-1), plan.origin.clone().add(new Vector3(-1.2, 0, 0.2)));
});

test('An editable route can continue from its last plant without altering earlier footfalls', () => {
  const source = newMotion(core, fresh(), 10);
  const first = draw(beginFootstepRoute({ source }, 6, 0), [[0.7, 0.25]]);
  const clip = { source, keys: first.keys };
  const next = draw(beginFootstepRoute(clip, 15, first.step), [[0, 0.65]]);
  const a = compileClipKeys(source, first.keys);
  const b = compileClipKeys(source, next.keys);
  for (let i = 0; i <= first.step; i++)
    for (const j of [6, 7, 15, 16]) near(a.pose(i, true).joints[j].p, b.pose(i, true).joints[j].p);
  const target = next.landings[1];
  const moved = beginFootPlacement(
    { source, keys: next.keys },
    target,
    target.first,
  )({ dx: 0.015, dz: 0.02, yaw: 0.3 });
  const redirected = compileClipKeys(source, moved.keys);
  assert.ok(!moved.limited);
  assert.ok(
    Math.abs(redirected.heading(target.joint, target.first) - b.heading(target.joint, target.first)) < 1e-7,
  );
  const added = beginFootstep({ source, keys: moved.keys }, 6, next.step, 'add').adjust({});
  assert.ok(added.step > next.step);
  assert.ok(added.keys.filter((k) => k.step >= next.step).every((k) => Number.isFinite(k.heading)));
  compileClipKeys(source, added.keys).validate();
  assert.throws(() => beginFootstepRoute(clip, 6, first.first), /existing foot/);
});

test('Stock and custom recordings retain actual swing windows and expose only real planted rows', () => {
  for (const species of rigs.keys())
    for (const custom of [false, true]) {
      const input = { ...fresh(species), acting: true, travel: true };
      if (custom) input.design = { ...core.rigTemplate(species), size: 1.1 };
      const take = core.load(input);
      const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
      const source = trialMotion(core, { take, frames }, 0);
      const original = source.track.positions.slice();
      const edit = draw(beginFootstepRoute({ source }, 6, 0), [
        [0.32, -0.01],
        [0.63, -0.12],
        [0.82, -0.35],
      ]);
      assert.ok(edit.landings.length >= 2);
      assert.ok(edit.keys.every((k) => k.footstep && k.contact && Number.isFinite(k.heading)));
      verify(source, edit).validate();
      if (!species)
        assert.deepEqual(
          edit.landings.map((k) => [k.joint, k.first]),
          [
            [15, 60],
            [6, 119],
          ],
        );
      assert.deepEqual(source.track.positions, original);
    }
});

test('Long drawings truncate visibly within the time and key budget, pins and cuts remain protected', () => {
  const source = newMotion(core, fresh(), 30);
  const plan = beginFootstepRoute({ source }, 6, 0);
  const long = draw(plan, [[1000, 0]]);
  assert.ok(long.limited && long.reason && long.landings.length >= 10);
  assert.ok(long.keys.length <= maxClipKeys);
  assert.ok(long.path.at(-1).x < 20);
  const tiny = draw(plan, [[0.001, 0]]);
  assert.equal(tiny.landings.length, 0);
  assert.throws(() => draw(plan, [[NaN, 0]]), /Invalid/);
  assert.throws(() => beginFootstepRoute({ source: { ...source, pinSteps: [60] } }, 6, 0), /protected/);
  const keys = [{ joint: 0, step: 3, degrees: [0, 0, 10] }];
  assert.throws(() => beginFootstepRoute({ source, keys }, 6, 3), /pelvis rotation/);
  const times = source.times.slice();
  for (let i = 90; i < times.length; i++) times[i] += 0.3;
  assert.throws(() => beginFootstepRoute({ source: { ...source, times } }, 6, 0), /cut/);
});

test('Routes on a raised landing have the right clearance and stay over the platform', () => {
  const source = newMotion(core, fresh(), 5);
  source.landing = { first: 5, last: 30, height: 0.3, edge: 1, direction: 1 };
  const { positions } = source.track;
  const stride = positions.length / source.count;
  for (let i = 30 * stride; i < positions.length; i += 3) {
    positions[i] += 1.6;
    positions[i + 1] += 0.3;
  }
  const plan = beginFootstepRoute({ source }, 6, 60);
  assert.equal(plan.origin.y, 0.3);
  const forward = draw(plan, [[0.85, 0.15]]);
  const curve = verify(source, forward);
  assert.ok(forward.path.every((p) => Math.abs(p.y - 0.3) < 1e-8));
  const peak = Math.max(
    ...Array.from({ length: source.count - 60 }, (_, i) => curve.pose(60 + i, true).joints[6].p.y),
  );
  assert.ok(peak > 0.33 && peak < 0.4);
  const backward = draw(plan, [
    [-0.4, -0.15],
    [-0.8, -0.1],
    [-1.2, 0.2],
  ]);
  assert.ok(backward.limited);
  verify(source, backward);
  let previous = 0;
  for (const { yaw } of backward.landings) {
    assert.ok(yaw >= previous - 1e-7 && yaw - previous < 0.57);
    previous = yaw;
  }
});
