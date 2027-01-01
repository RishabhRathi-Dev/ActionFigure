import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { beginDrag } from '../apps/studio/drag.js';
import {
  massPath,
  jointPaths,
  flightSteps,
  onionNeighbors,
  editPathHit,
  pathHandles,
  pathHit,
  pathTicks,
} from '../apps/studio/motion-path.js';
import { poseSteps } from '../apps/studio/pose-timing.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));

test('The sword example changes the upper body while both feet follow reference A', () => {
  const example = JSON.parse(
    readFileSync(new URL('../fixtures/studio/PlantedSlash.af.json', import.meta.url)),
  );
  const active = new Core(bytes);
  const baseline = new Core(bytes);
  active.load(example);
  baseline.load(example.review.reference);
  let peak = 0;
  const anchors = new Map();
  for (let i = 0; i <= 360; i++) {
    const t = i / 360;
    const a = baseline.sample(t);
    const b = active.sample(t);
    for (const [j, joint] of b.joints.entries()) {
      if (!joint.foot) continue;
      assert.equal(joint.planted, a.joints[j].planted);
      assert.ok(joint.p.distanceTo(a.joints[j].p) < 1e-10);
      if (joint.planted) {
        const p = joint.p.clone();
        p.x += t * b.travel;
        if (!anchors.has(j)) anchors.set(j, p);
        assert.ok(p.distanceTo(anchors.get(j)) < 1e-10);
      } else anchors.delete(j);
    }
    peak = Math.max(peak, b.joints[2].p.distanceTo(a.joints[2].p));
  }
  assert.ok(peak > 0.08);
  assert.deepEqual(active.sample(0), active.sample(1));
});

test('Weight uses the loaded midpoint, and trial centres account for the treadmill exactly once', () => {
  const core = new Core(bytes);
  for (const species of rigs.keys()) {
    core.load({ ...fresh(species), acting: true });
    const frames = [core.sample(0), core.sample(0.5), core.sample(1)];
    const masses = core.mocapMasses();
    const f = frames[1];
    const expected = new Vector3();
    f.joints.forEach(({ p }, i) => expected.addScaledVector(p, masses[i]));
    expected.addScaledVector(f.joints[f.prop.joint].p, masses.at(-1));
    expected.addScaledVector(f.prop.axis, (masses.at(-1) * f.prop.length) / 2);
    expected.divideScalar(masses.reduce((a, b) => a + b));
    const fixed = massPath(core, frames, false);
    const moving = massPath(core, frames, true);
    assert.ok(fixed.points[1].distanceTo(expected) < 1e-10);
    expected.x += f.travel / 2;
    assert.ok(moving.points[1].distanceTo(expected) < 1e-10);

    const trial = core.simulate({ ...fresh(species), acting: true }, { movement: 2 });
    const { takeoff, apex, landing } = flightSteps(trial.frames);
    assert.ok(takeoff > 0 && takeoff < apex && apex < landing);
    assert.ok(trial.frames[takeoff].stats.force > 0 && trial.frames[landing].stats.force > 0);
    const peak = trial.frames[apex].stats.z;
    for (let i = takeoff + 1; i < landing; ++i) {
      assert.equal(trial.frames[i].stats.force, 0);
      assert.ok(trial.frames[i].stats.z <= peak);
    }
    const physical = massPath(core, trial.frames, true);
    const treadmill = massPath(core, trial.frames, false);
    const [route] = jointPaths(trial.frames, true, 0);
    for (const [i, frame] of trial.frames.entries()) {
      const dx = (frame.travel * i) / (trial.frames.length - 1);
      const { x, y, z } = frame.stats;
      assert.ok(physical.points[i].distanceTo(new Vector3(x, z, -y)) < 1e-10);
      assert.ok(Math.abs(treadmill.points[i].x - (x - dx)) < 1e-10);
      assert.ok(Math.abs(route.points[i].x - frame.joints[0].p.x - dx) < 1e-10);
    }
  }
});

test('No invented mass for unsupported rigs, no false flight on initialization, dropouts or unbounded falls', () => {
  assert.equal(massPath({ mocapMasses: () => new Float64Array(0) }, [{ joints: [{}] }], false), null);
  const samples = (force) => force.map((f, i) => ({ stats: { force: f, z: 10 - (i - 3) ** 2 } }));
  for (const loads of [
    [0, 0, 0, 0, 0, 1],
    [0, 1, 0, 0, 1, 1],
    [0, 1, 0, 0, 0, 0],
    [0, 1, 1, 1, 0, 0, 0, 1],
  ])
    assert.equal(flightSteps(samples(loads)), null);
  assert.deepEqual(flightSteps(samples([0, 1, 0, 0, 0, 1])), { takeoff: 1, apex: 3, landing: 5 });
});

test('Picking a stationary foot favours the nearest time and ignores points behind the lens', () => {
  const p = { x: 12, y: 14 };
  const path = { screen: [null, p, p, p, null] };
  assert.equal(pathHit([path], 12, 13, 2).step, 2);
  assert.equal(pathHit([path], 12, 13, 4).step, 3);
  assert.equal(pathHit([path], 50, 50, 2), null);
});

const point = (x, y = 0) => ({ x, y });
const trace = (screen, keys = []) => ({
  screen,
  steps: new Set(keys),
  handles: new Set(screen.keys()),
  editable: true,
});

test('Editing grabs only visible handles, leaving hidden samples and weight traces available for scrubbing', () => {
  const path = trace([point(0), point(30), null, point(60), point(NaN)]);
  path.handles.delete(1);
  const weight = { ...trace([point(30)]), editable: false };
  const paths = [weight, path];
  assert.equal(editPathHit(paths, 30, 0, 1), null);
  assert.equal(pathHit([weight], 30, 0, 1).path, weight);
  assert.deepEqual(editPathHit(paths, 60, 9, 1), { path, step: 3 });
  assert.equal(editPathHit(paths, 60, 9.01, 1), null);
  assert.equal(editPathHit([weight], 30, 0, 0, 9, true), null);
  assert.equal(editPathHit([{ editable: true, screen: [] }], 0, 0, 0), null);
});

test('A nearby key wins a close pick independent of draw order, without extending the hit radius', () => {
  const tick = trace([point(3)]);
  const key = trace([null, point(3.9)], [1]);
  for (const paths of [
    [tick, key],
    [key, tick],
  ]) {
    assert.deepEqual(editPathHit(paths, 0, 0, 0), { path: key, step: 1 });
    assert.deepEqual(editPathHit(paths, 0, 0, 0, 3.5), { path: tick, step: 0 });
  }
  key.screen[1] = point(4.5);
  assert.deepEqual(editPathHit([tick, key], 0, 0, 1), { path: tick, step: 0 });
});

test('Stationary keys prefer the nearest time, including zero-length segments and duplicate cycle endpoints', () => {
  const path = trace(
    Array.from({ length: 121 }, () => point(80, 20)),
    [0, 20, 41, 120],
  );
  for (const anywhere of [false, true]) {
    assert.equal(editPathHit([path], 80, 20, 35, 9, anywhere).step, 41);
    assert.equal(editPathHit([path], 80, 20, 118, 9, anywhere).step, 120);
    assert.equal(editPathHit([path], 80, 20, 1, 9, anywhere).step, 0);
  }
});

test('Whole-trajectory picking projects onto sparse sloping segments and snaps to a real endpoint', () => {
  const path = trace([point(10, 10), point(130, 100), null, point(330, 100)]);
  path.handles.clear();
  const hit = (x, y, step = 2) => editPathHit([path], x, y, step, 9, true);
  assert.equal(editPathHit([path], 40, 32.5, 1), null);
  assert.deepEqual(hit(40, 32.5), { path, step: 0 });
  assert.deepEqual(hit(100, 77.5), { path, step: 1 });
  assert.equal(hit(70, 55, 0).step, 0);
  assert.equal(hit(70, 55, 1).step, 1);
  assert.equal(hit(70 - 4.8, 55 + 6.4).step, 1);
  assert.equal(hit(70 - 6, 55 + 8), null);
  assert.equal(hit(230, 100), null, 'A clipped point must break the segment');
  assert.equal(hit(-2, 1), null, 'Do not extend a line past its endpoint');
  assert.equal(hit(330, 100).step, 3);
});

test('Crossing trajectories favour the closer time over a key far along a segment', () => {
  const across = trace([point(-60), point(40)], [1]);
  const down = trace([null, null, point(0, -40), point(0, 60)]);
  const hit = (step) => editPathHit([across, down], 0, 0, step, 9, true);
  assert.deepEqual(hit(1), { path: across, step: 1 });
  assert.deepEqual(hit(2), { path: down, step: 2 });
});

test('Path handles reserve keys, thin crowded ticks and keep the nearest time when a live playhead is supplied', () => {
  const screen = [point(0), point(0), point(0.2), point(8), point(15), point(30), null, point(30)];
  const ticks = new Set(screen.keys()),
    steps = new Set([0, 1, 2, 6, -12, 200]);
  assert.deepEqual(pathHandles(screen, ticks, steps), new Set([0, 1, 2, 4, 5]));
  assert.deepEqual(pathHandles(screen, ticks, steps, 14, 7), new Set([2, 4, 7]));
  assert.deepEqual(pathHandles(screen, ticks, steps, 14, 0), new Set([0, 4, 5]));
  assert.deepEqual(pathHandles(screen, ticks, steps, 6, 0), new Set([0, 3, 4, 5]));
  assert.deepEqual(steps, new Set([0, 1, 2, 6, -12, 200]));
});

test('Onion skins follow neighboring pose columns beyond the local trace, including keys on other joints', () => {
  const steps = poseSteps([
    { step: 550, joint: 0 },
    { step: 108000, joint: 2 },
    { step: 3, joint: 5 },
    { step: 550, joint: 8 },
  ]);
  const clip = { count: 108001, duration: 1800 };
  assert.deepEqual(onionNeighbors(clip, 550, steps), [
    { index: 3, unwrapped: 3, keyed: true },
    { index: 108000, unwrapped: 108000, keyed: true },
  ]);
  assert.deepEqual(onionNeighbors(clip, 0, steps), [null, { index: 3, unwrapped: 3, keyed: true }]);
  assert.equal(onionNeighbors(clip, 108000, steps)[1], null);
});

test('Time fallback respects irregular recording clocks and never wraps a trial', () => {
  const times = Float64Array.of(0, 0.03, 0.2, 0.24, 0.275, 0.41, 0.52, 0.9);
  const clip = { count: times.length, times };
  assert.deepEqual(onionNeighbors(clip, 3, []), [
    { index: 1, unwrapped: 1, keyed: false },
    { index: 5, unwrapped: 5, keyed: false },
  ]);
  assert.equal(onionNeighbors(clip, 6, [4])[1].index, 7);
  assert.deepEqual(onionNeighbors({ count: 241, duration: 2 }, 12, []), [
    { index: 0, unwrapped: 0, keyed: false },
    { index: 36, unwrapped: 36, keyed: false },
  ]);
});

test('Onion neighbors retain the direction of travel across an authored cycle seam', () => {
  const cycle = { count: 121, duration: 2, cyclic: true };
  assert.deepEqual(onionNeighbors(cycle, 3, [8, 119]), [
    { index: 119, unwrapped: -1, keyed: true },
    { index: 8, unwrapped: 8, keyed: true },
  ]);
  assert.deepEqual(onionNeighbors(cycle, 119, [8, 119])[1], { index: 8, unwrapped: 128, keyed: true });
  assert.deepEqual(onionNeighbors(cycle, 0, []), [
    { index: 108, unwrapped: -12, keyed: false },
    { index: 12, unwrapped: 12, keyed: false },
  ]);
});

test('Path marks land on integer samples across arbitrary spans and nonuniform time windows', () => {
  for (const count of [121, 143, 181]) {
    const ticks = pathTicks(count);
    assert.equal(ticks.size, 13);
    for (let i = 0; i <= 12; i++) assert.ok(ticks.has(Math.round((i * (count - 1)) / 12)));
  }
  const times = Float64Array.from({ length: 80 }, (_, i) => (i * i) / 1000);
  const ticks = pathTicks(21, times, 10);
  assert.deepEqual(ticks, new Set([0, 12, 20])); // midpoint 0.5 s, nearest frame 22
});

test('Selected tips keep independent paths, shared world travel and active ring styling', () => {
  const frames = [0, 1, 2].map((i) => ({
    travel: 6,
    joints: ['Root', 'Left hand', 'Right hand', 'Elbow'].map((name, j) => ({
      name,
      p: new Vector3(i, j, 0),
    })),
  }));
  const [left, right] = jointPaths(frames, true, 2, null, [1, 2]);
  assert.equal(left.joint, 1);
  assert.equal(left.peer, true);
  assert.equal(right.joint, 2);
  assert.equal(right.peer, false);
  assert.equal(jointPaths(frames, false, 2).length, 1);
  assert.deepEqual(
    left.points.map((p) => p.x),
    [0, 4, 8],
  );
  assert.deepEqual(
    right.points.map((p) => p.x),
    [0, 4, 8],
  );
  assert.deepEqual(
    frames.map((f) => f.joints[1].p.x),
    [0, 1, 2],
  );
});

test('Reach fits an edited arm in the camera plane, preserves lengths and clamps an unreachable target', () => {
  const core = new Core(bytes);
  const key = (joint, degrees) => ({ joint, degrees, step: 30 });
  const take = core.load({
    ...fresh(),
    acting: true,
    travel: true,
    keys: [key(2, [12, 7, -6]), key(17, [-5, 6, 9])],
  });
  const camera = new PerspectiveCamera(36, 1.5, 0.01, 100);
  camera.position.set(0.5, 1, 4);
  camera.lookAt(0.5, 1, 0);
  camera.updateMatrixWorld();
  const phase = 0.25;
  const base = core.sample(phase);
  const dx = base.travel * phase;
  const offset = new Vector3(dx, 0, 0);
  const pixel = (point) => {
    const p = point.clone().add(offset).project(camera);
    return { x: (1 + p.x) * 600, y: (1 - p.y) * 400 };
  };
  const [root, bend, tip] = base.joints.slice(17, 20).map((j) => j.p);
  const drag = beginDrag(
    camera,
    { left: 0, top: 0, width: 1200, height: 800 },
    base,
    dx,
    19,
    pixel(tip),
    (i) => core.angles(i, phase),
    true,
  );
  const target = tip.clone().lerp(root, 0.2);
  target.z = tip.z;
  const to = pixel(target);
  const close = drag(to.x, to.y);
  const far = drag(3200, 1200);
  assert.deepEqual(drag(to.x, to.y), close);
  for (const solution of [close, far]) {
    core.load({ ...take, keys: [...take.keys, key(18, solution.bend), key(19, solution.degrees)] });
    const frame = core.sample(phase);
    const arm = frame.joints[18].p,
      end = frame.joints[19].p;
    assert.ok(Math.abs(root.distanceTo(arm) - root.distanceTo(bend)) < 1e-9);
    assert.ok(Math.abs(arm.distanceTo(end) - bend.distanceTo(tip)) < 1e-9);
    if (solution === close) assert.ok(end.distanceTo(target) < 0.0002);
    else assert.ok(Math.abs(root.distanceTo(end) - root.distanceTo(bend) - bend.distanceTo(tip)) < 1e-7);
  }
});
