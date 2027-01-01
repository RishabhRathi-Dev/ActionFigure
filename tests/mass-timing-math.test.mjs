import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { Core, fresh, steps } from '../apps/studio/core.js';
import { trialMotion } from '../apps/studio/custom-motion.js';
import { editPathHit, massPath } from '../apps/studio/motion-path.js';
import { timingClock } from '../apps/studio/path-spacing.js';
import { retimePath } from '../apps/studio/path-retime.js';
import { massTimeScrub, pathTiming, projectPathTime } from '../apps/studio/path-timing.js';

const p = (x, y = 0) => ({ x, y });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, actual + ' vs ' + expected);

test('A cut in a moving weight window cannot be picked as a continuous trail', () => {
  const times = Float64Array.of(0, 0.02, 0.04, 0.06, 0.18, 0.2, 0.22);
  const timing = timingClock({ times, count: times.length });
  const path = {
    mass: true,
    editable: true,
    first: 2,
    timing,
    screen: [p(0), p(20), p(80), p(100)],
  };
  const hit = (x) => editPathHit([path], x, 0, 0, 4, true);
  assert.equal(hit(50), null);
  assert.equal(hit(8).step, 0);
  assert.equal(hit(92).step, 3);
  assert.ok(timing.stops.has(3) && timing.stops.has(4));
});

function walk() {
  const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
  const take = core.load({ ...fresh(), acting: true, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  const { points } = massPath(core, frames, true);
  const source = trialMotion(core, { take, frames }, 0, () => false);
  // Match the viewport's tenth-of-a-pixel quantization.
  function project(distance) {
    const camera = new PerspectiveCamera(50, 1.6, 0.01, 1500);
    const aim = points[60];
    camera.position.copy(aim).add(new Vector3(0, 0, distance));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    return points.map((point) => {
      const v = point.clone().project(camera);
      return p(Math.round((1 + v.x) * 7200) / 10, Math.round((1 - v.y) * 4500) / 10);
    });
  }
  return { source, project };
}

test('Dragging along the loaded body trace retimes the whole pose at an absolute fractional sample', () => {
  const { source, project } = walk();
  const { times } = source;
  const step = 90,
    first = 36;
  const screen = project(4).slice(first);
  const { before, after } = pathTiming({ times, step });
  const options = { step, times, first, before, after, mass: true };
  assert.equal(massTimeScrub(screen, options), false);
  const a = screen[94 - first],
    b = screen[95 - first];
  const hit = projectPathTime(screen, a.x + (b.x - a.x) / 4, a.y + (b.y - a.y) / 4, options);
  near(hit.frame, 94.25);
  const timing = pathTiming({ times, step, target: hit.frame });
  const edited = retimePath(source, timing);
  near(timing.source(step), hit.frame);
  near(0.75 * edited.times[94] + 0.25 * edited.times[95], times[step]);
  assert.equal(edited.track, source.track);
  assert.equal(edited.poseTimes, times);
  assert.equal(edited.times[0], times[0]);
  assert.equal(edited.times.at(-1), times.at(-1));
});

test('A zoomed-out walk and a stationary balance pose allow gentle left and right time drags', () => {
  const { source, project } = walk();
  const { times } = source;
  const step = 60;
  const { before, after } = pathTiming({ times, step });
  const options = { step, times, before, after, mass: true };
  for (const screen of [project(300), Array(times.length).fill(p(150, 250))]) {
    assert.ok(massTimeScrub(screen, options));
    for (const dx of [-16, 0, 16]) {
      const hit = projectPathTime(screen, screen[step].x + dx, screen[step].y + 20, options);
      assert.ok(hit.scrub);
      const timing = pathTiming({ times, step, target: hit.frame });
      near(hit.frame, step + dx / 320 / times[1]);
      near(timing.time(hit.frame), times[step]);
    }
  }
});

test('Dense quantized motion advances through repeated pixels while an exact hold preserves its sample', () => {
  const screen = Array.from({ length: 181 }, (_, i) => p(Math.floor(i / 3) * 0.3));
  const first = 730,
    step = first + 60;
  const options = { first, step, mass: true };
  const hit = projectPathTime(screen, 7.65, 0, options);
  near(hit.frame, first + 77.5);
  near(hit.distance, 0);
  const hold = [p(-20), p(0), p(0), p(0), p(20)];
  near(projectPathTime(hold, 0, 0, { mass: true, step: 2, previous: 2.4 }).frame, 2.4);
});

test('At a crossing, retimed motion chooses the branch nearest in playback time', () => {
  const screen = [p(0, 0), p(20, 20), p(20, 0), p(0, 20)];
  const times = Float64Array.of(0, 0.09, 0.093, 0.096);
  const options = { step: 1, previous: 1.2, mass: true };
  near(projectPathTime(screen, 10, 10, options).frame, 0.5);
  near(projectPathTime(screen, 10, 10, { ...options, times }).frame, 2.5);
});

test('A long hold retimes gradually even when the far ends of the trace move', () => {
  const times = Float64Array.from({ length: 41 }, (_, i) => i / 60);
  const screen = Array.from(times, (_, i) => p(i < 8 ? i - 8 : i > 32 ? i - 32 : 0));
  const options = { mass: true, step: 20, times };
  assert.ok(massTimeScrub(screen, options));
  const hit = projectPathTime(screen, 4, 0, options);
  near(hit.frame, 20.75);
  near(pathTiming({ ...options, target: hit.frame }).target, hit.frame);
});

test('Weight projection cannot skip a camera gap or playback cut and short spans respect their guards', () => {
  const options = { mass: true, step: 1 };
  const screen = [p(-12), p(0), p(6), null, p(80), p(160)];
  near(projectPathTime(screen, 80, 0, options).frame, 2);
  assert.equal(projectPathTime(screen, 80, 0, { ...options, radius: 5 }), null);
  assert.equal(projectPathTime(screen, 80, 0, { ...options, step: 3 }), null);
  const times = Float64Array.of(0, 0.01, 0.03, 0.21, 0.23, 0.25);
  screen[3] = p(50);
  near(projectPathTime(screen, 80, 0, { ...options, times }).frame, 2);
  const short = { ...options, before: 0, after: 1, times };
  assert.ok(massTimeScrub(screen, short));
  near(projectPathTime(screen, 12, 0, short).frame, 1.125);
  near(projectPathTime(screen, -40, 0, short).frame, 1);
  near(projectPathTime(screen, 120, 0, short).frame, 2);
});
