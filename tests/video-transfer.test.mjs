import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { transferPerformance } from '../apps/studio/video-transfer.js';

const core = new Core(readFileSync('build/studio.wasm'));
const up = new Vector3(0, 1, 0);

function turningStance(species, custom, acting) {
  core.load({ ...fresh(), acting });
  const performer = core.stance();
  const from = (performer.joints.length + Number(acting)) * 3;
  const measured = new Float32Array(61 * from);
  const frames = Array.from({ length: 61 }, (_, i) => {
    const image = [];
    const angle = 0.18 * Math.sin((2 * Math.PI * i) / 30);
    for (const [j, { p }] of performer.joints.entries()) {
      const point = p.clone();
      if ([8, 9, 10, 11, 17, 18, 19, 20].includes(j))
        point.sub(performer.joints[2].p).applyAxisAngle(up, angle).add(performer.joints[2].p);
      if (i >= 27 && i <= 33) point.y += 0.16;
      point.toArray(measured, i * from + 3 * j);
    }
    if (acting) performer.prop.axis.toArray(measured, (i + 1) * from - 3);
    for (const id of [27, 28]) image[id] = { x: id === 27 ? 0.4 : 0.6, y: 0.8, z: 0, visibility: 1 };
    return { image };
  });
  const take = custom ? newSkeleton(core, species, 'Renamed', true) : fresh(species);
  take.acting = acting;
  if (custom) {
    take.design.size = species % 2 ? 0.6 : 1.4;
    for (const [i, b] of take.design.bones.entries()) b.name = 'Bone ' + i;
  }
  core.load(take);
  return {
    performer,
    rig: core.stance(),
    take,
    template: core.rigTemplate(species),
    measured,
    frames,
    edges: [0, frames.length],
    rate: 30,
    grip: 'rig',
    forelegs: 'steps',
    aspect: 16 / 9,
  };
}

test('a turning shoulder leaves the opposite planted paw steadier without changing torso, lift, flight or prop', () => {
  for (const species of [2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const sample = turningStance(species, custom, acting);
        const raw = transferPerformance({ ...sample, frames: undefined });
        const settled = transferPerformance(sample);
        const rest = sample.rig.joints;
        const stride = (rest.length + Number(acting)) * 3;
        const pos = (data, i, j) => new Vector3().fromArray(data, i * stride + 3 * j);
        let before = 0,
          after = 0;
        for (let i = 0; i < sample.frames.length; ++i) {
          const flight = i >= 27 && i <= 33;
          for (const [j, b] of rest.entries()) {
            const point = pos(settled, i, j);
            if (flight || ![9, 10, 11, 12, 19, 20, 21, 22].includes(j))
              assert.deepEqual(point, pos(raw, i, j));
            if (j) {
              const link = point.distanceTo(pos(settled, i, b.parent));
              assert.ok(Math.abs(link - b.p.distanceTo(rest[b.parent].p)) < 1e-6);
            }
            if (j === 11 || j === 21) {
              assert.ok(Math.abs(point.y - pos(raw, i, j).y) < 1e-6);
              if (i) {
                before += pos(raw, i, j).distanceTo(pos(raw, i - 1, j));
                after += point.distanceTo(pos(settled, i - 1, j));
              }
            }
          }
          if (acting) assert.deepEqual(pos(settled, i, rest.length), pos(raw, i, rest.length));
        }
        assert.ok(after < 0.7 * before, `${species}/${custom}/${acting}: ${after} >= 70% of ${before}`);
      }
});

test('forepaw refinement never invents observations for arm motion, missing feet or a neighbouring shot', () => {
  const sample = turningStance(3, true, true);
  const arms = { ...sample, forelegs: 'arms' };
  assert.deepEqual(transferPerformance(arms), transferPerformance({ ...arms, frames: undefined }));
  const cut = 16;
  for (const frame of sample.frames.slice(cut)) delete frame.image;
  sample.edges = [0, cut, sample.frames.length];
  const stride = (sample.rig.joints.length + 1) * 3;
  const raw = transferPerformance({ ...sample, frames: undefined });
  const result = transferPerformance(sample);
  assert.notDeepEqual(result.subarray(0, cut * stride), raw.subarray(0, cut * stride));
  assert.deepEqual(result.subarray(cut * stride), raw.subarray(cut * stride));
});

test('A loaded forepaw approaches its reach limit without a one-frame release', () => {
  const sample = turningStance(5, false, true);
  const { performer, measured, rig } = sample;
  const stride = (performer.joints.length + 1) * 3;
  const roll = new Vector3(0, 0, 1);
  for (let i = 0; i < 61; i++) {
    const shift = 0.3 * Math.cos(i / 12);
    for (const [j, { p }] of performer.joints.entries()) {
      const point = p.clone();
      if ([8, 9, 10, 11, 17, 18, 19, 20].includes(j)) {
        const chest = performer.joints[2].p;
        point
          .sub(chest)
          .applyAxisAngle(up, 0.45 * Math.sin((2 * Math.PI * i) / 60))
          .add(chest);
      }
      if ((j >= 4 && j <= 7) || (j >= 13 && j <= 16)) {
        const hip = performer.joints[j < 8 ? 3 : 12].p;
        point.sub(hip).applyAxisAngle(roll, 0.6).add(hip);
      }
      point.x += shift;
      point.toArray(measured, i * stride + 3 * j);
    }
    const floor = Math.min(...[6, 7, 15, 16].map((j) => measured[i * stride + 3 * j + 1]));
    for (let j = 0; j < performer.joints.length; j++) measured[i * stride + 3 * j + 1] -= floor;
  }
  const settled = transferPerformance(sample);
  const width = 3 * (rig.joints.length + 1);
  for (const j of [11, 21])
    for (let i = 1; i < 61; i++) {
      const k = i * width + 3 * j;
      const step = Math.hypot(settled[k] - settled[k - width], settled[k + 2] - settled[k + 2 - width]);
      assert.ok(step < 0.075, 'Sudden horizontal displacement ' + step);
    }
});
