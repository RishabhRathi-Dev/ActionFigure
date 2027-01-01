import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh } from '../apps/studio/core.js';
import { newMotionFrames } from '../apps/studio/custom-motion.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
const settings = {
  autoPhysics: true,
  strength: 1,
  friction: 0.8,
  influence: 0,
  secondary: defaultSecondary(),
};
const row = (bank, i, stride) => bank.subarray(i * stride, (i + 1) * stride);

function performanceClip(count) {
  const step = Math.floor(count / 2);
  const raw = newMotionFrames(core, { ...fresh(), acting: true }, count);
  raw.pinSteps = [6, step - 191, step - 18, step + 29, count - 9];
  const warp = pathTiming({ times: raw.times, stops: pathAnchors(raw), step, target: step + 4 });
  const source = retimePath(raw, warp);
  // Both elbow keys are outside the middle preview. Their interpolation
  // still sets the direction of the hand carrying the prop.
  const keys = [
    { joint: 18, step: 12, degrees: [0, -24, 0] },
    { joint: 18, step: count - 15, degrees: [0, 20, 0] },
  ];
  for (const [offset, lift] of [
    [-42, 0],
    [13, 0.12],
    [57, 0],
  ])
    keys.push({ joint: 6, step: step + offset, offset: [0, lift, 0], degrees: [0, 0, 0] });
  for (const [offset, turn] of [
    [-20, 0],
    [9, 27],
    [44, 0],
  ])
    keys.push({ joint: 17, step: step + offset, degrees: [0, 0, turn] });
  return { source, keys, settings };
}

// The middle preview starts after this jump. Its entire stance is on the
// upper level even though neither end of the flight is in the window.
function addStage({ source }) {
  const { count, rig, track } = source;
  const d = track.positions.length / count;
  const first = 112,
    last = 147,
    height = 0.15;
  source.landing = { first, last, height, edge: 0.8, direction: 1 };
  for (let i = first + 1; i < count; ++i) {
    const u = Math.min(1, (i - first) / (last - first));
    for (let j = 0; j < rig.joints.length; ++j) {
      const k = i * d + 3 * j;
      track.positions[k] += 1.6 * u;
      track.positions[k + 1] += height * u + 1.6 * u * (1 - u);
    }
  }
}

function poseError({ joints, prop }, a, b) {
  const delta = (k) => a[k] - b[k];
  let peak = 0;
  for (let k = 0; k < 3 * joints.length; k += 3)
    peak = Math.max(peak, Math.hypot(delta(k), delta(k + 1), delta(k + 2)));
  const tip = (axis) => delta(3 * prop.joint + axis) + prop.length * delta(3 * joints.length + axis);
  return Math.max(peak, Math.hypot(tip(0), tip(1), tip(2)));
}

test('A long retimed preview matches the visible full solve, including raised support and a carried prop', () => {
  const clip = performanceClip(950);
  addStage(clip);
  const { source, keys } = clip;
  const snapshot = structuredClone(clip);
  const d = source.track.positions.length / source.count;
  const authored = compileClipKeys(source, keys).bake().track.positions;
  const full = solveEditedClip(core, clip);
  assert.equal(full.first, undefined);
  assert.equal(full.positions.length, authored.length);
  const center = 475;
  assert.notEqual(source.times[center], source.poseTimes[center]);
  assert.ok(full.positions[center * d + 2] > 0.005);
  const pins = [...source.pinSteps, ...keys.map((k) => k.step)];
  for (const [previewAt, start] of [
    [center, 205],
    [0, 0],
    [949, 409],
  ]) {
    const { first, positions, stats } = solveEditedClip(core, { ...clip, previewAt });
    assert.equal(first, start);
    assert.equal(positions.length, 541 * d);
    assert.ok(stats.plants > 0 && stats.balanced > 0);
    assert.ok(stats.secondaryBones > 0 && stats.secondaryPeak > 0);
    const at = (i) => row(positions, i - first, d);
    for (const i of [0, ...pins, 949])
      if (i >= first && i < first + 541) assert.deepEqual(at(i), row(authored, i, d));
    const visible = Math.max(0, Math.min(source.count - 181, previewAt - 90));
    for (let i = visible; i < visible + 181; ++i) {
      const error = poseError(source.rig, at(i), row(full.positions, i, d));
      assert.ok(error < 0.001, 'Sample ' + i + ' differs by ' + error * 1000 + ' mm');
    }
    // The right foot bears weight as the left foot rises.
    if (previewAt === center)
      for (let i = center - 25; i <= center + 25; ++i)
        assert.deepEqual(at(i).subarray(45, 51), row(authored, i, d).subarray(45, 51));
  }
  assert.deepEqual(structuredClone(clip), snapshot);
  assert.deepEqual(solveEditedClip(core, clip), full);
});

test('Only previews above 721 samples use a local pose bank', () => {
  const short = performanceClip(721);
  const preview = solveEditedClip(core, { ...short, previewAt: 360 });
  assert.equal(preview.first, undefined);
  assert.deepEqual(preview, solveEditedClip(core, short));
  const longer = performanceClip(722);
  const window = solveEditedClip(core, { ...longer, keys: [], previewAt: 361 });
  assert.equal(window.first, 91);
  assert.equal(window.positions.length, 541 * (longer.source.track.positions.length / 722));
  assert.equal(window.stats.plants, 2);
});
