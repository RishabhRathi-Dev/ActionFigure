import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { frameCamera } from '../apps/studio/framing.js';
import { beginDrag } from '../apps/studio/drag.js';
import { advancePhase, startPhase, stepAt } from '../apps/studio/timeline.js';

test('Preview speed scales the clock after capping a stalled render frame', () => {
  assert.equal(advancePhase(0, 0.08, 1, false, 2).phase, 0.16);
  assert.equal(advancePhase(0, 2, 1, false, 0.25).phase, 0.025);
});

test('One-shot playback restarts from the end and loop playback carries overshoot', () => {
  const last = advancePhase(0.98, 0.05, 1, false);
  assert.ok(last.ended && !last.wrapped);
  assert.equal(stepAt(last.phase), 119);
  assert.equal(startPhase(last.phase, false), 0);
  assert.equal(startPhase(0.64, false), 0.64);
  assert.equal(startPhase(last.phase, true), last.phase);
  const next = advancePhase(0.98, 0.05, 1, true);
  assert.ok(next.wrapped && !next.ended);
  assert.ok(Math.abs(next.phase - 0.03) < 1e-10);
  for (let i = 0; i < steps; ++i) assert.equal(stepAt(i / steps), i);
});

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
function makeCamera(box, aspect, mode) {
  const camera = new PerspectiveCamera(32, aspect, 0.01, 200);
  const center = box.getCenter(new Vector3());
  const { dir, distance } = frameCamera(box.getSize(new Vector3()), aspect, mode, 32);
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  return camera;
}

test('Every camera keeps each rig and prop visible throughout the loop', () => {
  const core = new Core(bytes);
  for (const [species, [name]] of rigs.entries()) {
    for (const travel of [false, true]) {
      for (const acting of [false, true]) {
        core.load({ ...fresh(species), travel, acting, stride: 1.2, lift: 1.5 });
        const box = new Box3(),
          points = [];
        for (let i = 0; i <= steps; ++i) {
          const phase = i / steps;
          const { joints, travel: distance, prop } = core.sample(phase);
          for (const j of joints) {
            if (travel) j.p.x += distance * phase;
            points.push(j.p);
            box.expandByPoint(j.p.clone().addScalar(j.radius));
            box.expandByPoint(j.p.clone().addScalar(-j.radius));
          }
          if (prop) {
            const tip = joints[prop.joint].p.clone().addScaledVector(prop.axis, prop.length);
            points.push(tip);
            box.expandByPoint(tip);
          }
        }
        for (const aspect of [0.68, 1.25, 2]) {
          for (const mode of ['front', 'top', 'side', 'orbit']) {
            const camera = makeCamera(box, aspect, mode);
            const v = new Vector3();
            for (const p of points) {
              v.copy(p).project(camera);
              if (!(Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) < 1)) {
                assert.fail([name, mode, aspect, acting, travel, v.toArray()].join(' '));
              }
            }
          }
        }
      }
    }
  }
});

test('A short elbow drag preserves the authored Euler branch across a large pitch', () => {
  const core = new Core(bytes);
  const take = core.load(fresh());
  const joint = core.sample(0).joints.findIndex((j) => j.name === 'Right elbow');
  take.keys = [0, 60].map((step) => ({ joint, step, degrees: [0, 140, 0] }));
  core.load(take);
  const base = core.sample(0);
  const camera = makeCamera(new Box3(new Vector3(-1, 0, -1), new Vector3(1, 2, 1)), 1.25, 'side');
  const move = beginDrag(
    camera,
    { left: 0, top: 0, width: 1000, height: 800 },
    base,
    0,
    joint,
    { x: 500, y: 400 },
    (i) => core.angles(i, 0),
  );
  assert.ok(move(505, 400)[1] > 130);
  const old = core.sample(0.25);
  take.keys[0].degrees = move(505, 400);
  core.load(take);
  const edited = core.sample(0.25);
  const hand = base.joints.findIndex((j) => j.name === 'Right hand');
  const shift = old.joints[hand].p.distanceTo(edited.joints[hand].p);
  assert.ok(shift > 0.001 && shift < 0.04, 'A short drag caused a discontinuous change');
});
