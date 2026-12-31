import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { settleTurnSupports } from '../apps/studio/video-pivot.js';
import { correctVideoShot } from '../apps/studio/video-correction.js';
import { Core, fresh, MocapCorrectionError } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { planTargetContacts } from '../apps/studio/video-contacts.js';
import { refinePawSupports } from '../apps/studio/video-paw-support.js';
import { recoverTurnSteps, transferPerformance } from '../apps/studio/video-transfer.js';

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

test('a tight turn can release one inferred front paw while hinds, prop and airborne motion stay intact', () => {
  for (const species of [2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const sample = turningStance(species, custom, acting);
        const { rig, frames, rate, aspect } = sample;
        const stride = 3 * (rig.joints.length + Number(acting));
        const start = 3,
          end = frames.length - 3;
        const positions = new Float32Array(stride * frames.length);
        const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
        const pivot = rig.joints[pads[0] - 3].p.clone().lerp(rig.joints[pads[2] - 3].p, 0.5);
        for (let i = 0; i < frames.length; i++) {
          const angle = 0.14 * i;
          for (const [j, bone] of rig.joints.entries()) {
            const p = bone.p.clone().sub(pivot).applyAxisAngle(up, angle).add(pivot);
            if (i >= 27 && i <= 33) p.y += 0.16;
            p.toArray(positions, i * stride + 3 * j);
          }
          if (acting) rig.prop.axis.toArray(positions, (i + 1) * stride - 3);
        }
        const original = positions.slice();
        const input = { positions, rig, frames, aspect, rate, stride, start, end };
        const plantEdges = new Uint8Array(4 * (end - start));
        const contacts = planTargetContacts({ ...input, plantEdges, landmarks: [27, 28, 28, 27] });
        const stepping = recoverTurnSteps(input, contacts);
        const at = (a, i, j) => new Vector3().fromArray(a, i * stride + 3 * j);
        let raised = 0;
        for (let i = 0; i < frames.length; i++) {
          const airborne = i >= 27 && i <= 33;
          let lifted = 0;
          for (const slot of [1, 3]) {
            const j = pads[slot];
            const lift = at(positions, i, j).y - at(original, i, j).y;
            if (lift > 1e-6) {
              lifted++;
              assert.equal(contacts[((i - start) * 4 + slot) * 5 + 4], 0);
            }
          }
          assert.ok(lifted <= 1);
          raised += lifted;
          for (const [j, bone] of rig.joints.entries()) {
            const p = at(positions, i, j);
            if (
              i < start ||
              i >= end ||
              airborne ||
              [1, 3].every((slot) => j < pads[slot] - 2 || j > pads[slot] + 1)
            )
              assert.deepEqual(p, at(original, i, j));
            assert.ok(p.y >= -1e-6);
            if (j)
              assert.ok(
                Math.abs(
                  p.distanceTo(at(positions, i, bone.parent)) - bone.p.distanceTo(rig.joints[bone.parent].p),
                ) < 2e-6,
              );
          }
          if (acting)
            assert.deepEqual(at(positions, i, rig.joints.length), at(original, i, rig.joints.length));
        }
        assert.ok(raised >= 3, 'missing turn step for ' + species);
        const shot = positions.subarray(start * stride, end * stride);
        const guide = core.guideMocap(shot, contacts);
        refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping);
        const fitted = core.guideMocap(shot, contacts);
        const drift = [0, 0];
        const link = (a, i, j) => at(a, i, j).sub(at(a, i, j - 1));
        for (let i = 0; i < end - start; i++) {
          const airborne = i + start >= 27 && i + start <= 33;
          for (let j = 0; j < stride / 3; j++) {
            if (airborne || pads.every((pad) => j < pad - 2 || j > pad + 1))
              assert.deepEqual(at(fitted, i, j), at(guide, i, j));
          }
          for (const [slot, pad] of pads.entries()) {
            for (const j of [pad - 2, pad - 1]) {
              assert.ok(link(fitted, i, j).angleTo(link(guide, i, j)) < 0.24001);
              if (i) {
                const turn = (pose) => link(pose, i, j).angleTo(link(pose, i - 1, j));
                assert.ok(turn(fitted) <= Math.max(0.6, turn(guide)) + 2e-5);
              }
            }
            assert.ok(Math.abs(at(fitted, i, pad).y - at(guide, i, pad).y) < 2e-6);
            if (
              slot % 2 === 0 ||
              !i ||
              !plantEdges[i * 4 + slot] ||
              stepping[i] === slot ||
              stepping[i - 1] === slot
            )
              continue;
            for (const [which, path] of [guide, fitted].entries())
              drift[which] += at(path, i, pad)
                .sub(at(path, i - 1, pad))
                .setY(0)
                .length();
          }
        }
        assert.ok(drift[1] < drift[0], 'expected less grounded drift for ' + species + ' ' + drift);
        const stats = core.correctMocap(shot, contacts, 1 / rate);
        assert.ok(stats.ticks > 0 && stats.normalImpulse > 0);

        for (const j of [0, 1]) {
          const untouched = original.slice();
          const still = { ...input, positions: untouched };
          if (j === 1) for (let i = 1; i < frames.length; i++) untouched.copyWithin(i * stride, 0, stride);
          const prev = untouched.slice();
          recoverTurnSteps(
            still,
            j === 0
              ? new Float64Array(contacts.length)
              : planTargetContacts({ ...still, landmarks: [27, 28, 28, 27] }),
          );
          assert.deepEqual(untouched, prev);
        }
      }
});

test('a nearly released front contact cannot amplify a neighbouring correction', () => {
  const { rig } = turningStance(2, false, false);
  const stride = 3 * rig.joints.length,
    end = 10;
  const positions = new Float32Array(end * stride);
  const contacts = new Float64Array(end * 20);
  const pad = rig.joints[11].p;
  for (let i = 0; i < end; ++i) {
    for (const [j, bone] of rig.joints.entries()) bone.p.toArray(positions, i * stride + 3 * j);
    const weight = i < 5 ? 1 : i === 5 ? 1e-8 : 0;
    contacts.set([pad.x + (i < 5 ? 0.2 : 0), pad.z, 1, 0, weight], i * 20 + 5);
  }
  recoverTurnSteps({ rig, positions, stride, start: 0, end, rate: 30 }, contacts);
  assert.ok(Math.abs(contacts[105] - pad.x) < 0.2);
  assert.equal(contacts[109], 1e-8);
  // Compare with a complete release, including residual contact friction.
  const released = positions.slice();
  const reference = contacts.slice();
  reference[109] = 0;
  core.correctMocap(released, reference, 1 / 30);
  core.correctMocap(positions, contacts, 1 / 30);
  const row = 5 * stride + 3 * 11;
  assert.ok(Math.hypot(positions[row] - released[row], positions[row + 2] - released[row + 2]) < 1e-6);
});

test('short turns retain the step between two observed holds, including at a low sample rate', () => {
  for (const rate of [6, 12, 30]) {
    const { frames, rig, aspect } = turningStance(2, true, false);
    const stride = 3 * rig.joints.length;
    const start = 2,
      end = 8,
      n = end - start;
    const positions = new Float32Array(stride * frames.length);
    const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
    for (let i = 0; i < frames.length; i++) {
      const step = i >= 5 ? 0.12 : 0;
      for (const [j, b] of rig.joints.entries()) {
        const p = b.p.clone().applyAxisAngle(up, 0.09 * i);
        p.x += step;
        p.toArray(positions, i * stride + 3 * j);
      }
      frames[i].image[28].x += step;
    }
    const plantEdges = new Uint8Array(4 * n);
    const input = {
      positions,
      frames,
      rig,
      stride,
      aspect,
      rate,
      start,
      end,
      plantEdges,
      landmarks: [27, 28, 28, 27],
    };
    assert.throws(() => planTargetContacts({ ...input, plantEdges: new Uint8Array(n) }), /edge buffer/);
    const contacts = planTargetContacts(input);
    assert.deepEqual(
      Array.from({ length: n }, (_, j) => plantEdges[4 * j + 1]),
      [0, 1, 1, 0, 1, 1],
    );
    const stepping = recoverTurnSteps(input, contacts);
    assert.ok(!stepping.some(Boolean));
    const shot = positions.subarray(start * stride, end * stride);
    const original = core.guideMocap(shot, contacts);
    refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping);
    const fitted = core.guideMocap(shot, contacts);
    const move = (p, j) => {
      const a = j * stride + 3 * pads[1];
      return new Vector3()
        .fromArray(p, a)
        .sub(new Vector3().fromArray(p, a - stride))
        .setY(0);
    };
    const step = move(original, 3);
    assert.ok(move(fitted, 3).dot(step) > 0.8 * step.lengthSq());
    const hold = (p) => [1, 2, 4, 5].reduce((sum, j) => sum + move(p, j).length(), 0);
    assert.ok(hold(fitted) < hold(original));
  }
});

test('measured feet share reach during pivots without moving unobserved legs, swings or arm-driven paws', () => {
  for (const species of [0, 1, 2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const { rig, rate } = turningStance(species, custom, acting);
        const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
        const stride = 3 * (rig.joints.length + Number(acting));
        const count = 35;
        const poses = new Float32Array(count * stride);
        const edges = new Uint8Array(count * pads.length);
        const contacts = new Float64Array(edges.length * 5);
        const at = (data, i, j) => new Vector3().fromArray(data, i * stride + 3 * j);
        const grounded = (i) => i < 12 || i > 19;
        for (let i = 0; i < count; i++) {
          const angle = 0.55 * Math.sin(i * 0.3);
          for (const [j, b] of rig.joints.entries()) {
            const p = b.p.clone().applyAxisAngle(up, angle);
            p.x += 0.02 * Math.cos(i * 1.4);
            if (!grounded(i)) p.y += 0.15;
            p.toArray(poses, i * stride + 3 * j);
          }
          if (acting) rig.prop.axis.toArray(poses, (i + 1) * stride - 3);
          for (const [slot, pad] of pads.entries()) {
            const index = i * pads.length + slot;
            if (!grounded(i) || i === 7) continue;
            const p = at(poses, i, pad);
            const d = at(poses, i, pad + 1)
              .sub(p)
              .setY(0)
              .normalize();
            contacts.set([p.x, p.z, d.x, d.z, 1], 5 * index);
            edges[index] = Number(i !== 0 && grounded(i - 1) && i !== 8);
          }
        }
        const old = core.guideMocap(poses, contacts);
        const original = poses.slice();
        // No inferred steps. The arm-driven front paws have their own path.
        refinePawSupports(core, rig, rate, poses, contacts, edges, undefined);
        const fitted = core.guideMocap(poses, contacts);
        const measured = [pads[0], pads[pads.length / 2]];
        const total = [0, 0];
        for (let i = 0; i < count; i++) {
          for (let j = 0; j < stride / 3; j++)
            if (!grounded(i) || i === 7 || !measured.some((pad) => j >= pad - 2 && j <= pad + 1))
              assert.deepEqual(at(poses, i, j), at(original, i, j));
          for (const pad of measured) {
            assert.ok(Math.abs(at(fitted, i, pad).y - at(old, i, pad).y) < 2e-6);
            for (const j of [pad - 2, pad - 1]) {
              const link = (data, t) => at(data, t, j).sub(at(data, t, j - 1));
              assert.ok(link(old, i).angleTo(link(fitted, i)) < 0.12001);
              if (i) {
                const turn = (data) => link(data, i).angleTo(link(data, i - 1));
                assert.ok(turn(fitted) <= Math.max(0.6, turn(old)) + 2e-5);
              }
            }
            if (edges[i * pads.length + pads.indexOf(pad)])
              for (const [index, data] of [old, fitted].entries())
                total[index] += at(data, i, pad)
                  .sub(at(data, i - 1, pad))
                  .setY(0)
                  .length();
          }
        }
        assert.ok(total[1] < total[0], 'measured turn ' + species + ' ' + total);
      }
});

test('a planted front paw gives up some grip before crowding the opposite elbow', () => {
  const { rig, rate } = turningStance(5, false, false);
  const [, left, , right] = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const stride = 3 * rig.joints.length;
  const poses = new Float32Array(3 * stride);
  const contacts = new Float64Array(3 * 20);
  const edges = new Uint8Array(3 * 4);
  const at = (data, i, j) => new Vector3().fromArray(data, i * stride + 3 * j);
  for (let i = 0; i < 3; i++) {
    const yaw = 0.6 * i;
    for (const [j, bone] of rig.joints.entries()) {
      const p = bone.p.clone();
      // Each wrist sits below its shoulder. Swivel both elbows inward
      // around that axis without changing either segment length.
      if (j === left - 2 || j === right - 2) {
        const shoulder = rig.joints[j - 1].p;
        p.sub(shoulder)
          .applyAxisAngle(up, j === left - 2 ? 0.8 : -0.8)
          .add(shoulder);
      }
      p.applyAxisAngle(up, yaw).toArray(poses, i * stride + 3 * j);
    }
    const paw = at(poses, i, right);
    contacts.set([paw.x, paw.z, Math.cos(yaw), -Math.sin(yaw), 1], 20 * i + 15);
    edges[4 * i + 3] = Number(i > 0);
  }
  const before = core.guideMocap(poses, contacts);
  refinePawSupports(core, rig, rate, poses, contacts, edges, new Uint8Array(3));
  const after = core.guideMocap(poses, contacts);
  const gap = (p) => at(p, 0, left - 2).distanceTo(at(p, 0, right - 2));
  const travel = (p) => at(p, 0, right).distanceTo(at(p, 1, right));
  assert.ok(gap(after) > 0.65 * gap(before));
  assert.ok(travel(after) < travel(before));
});

test('a planted pad uses distal flexion during a turn without changing toe heading', () => {
  for (const species of [2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const { rig, rate } = turningStance(species, custom, acting);
        const stride = (rig.joints.length + Number(acting)) * 3;
        const n = 15;
        const poses = new Float32Array(n * stride);
        const contacts = new Float64Array(n * 20);
        const edges = new Uint8Array(n * 4);
        const at = (data, i, j) => new Vector3().fromArray(data, i * stride + 3 * j);
        const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
        const pad = pads[1];
        const span = rig.joints[pad - 1].p.distanceTo(rig.joints[pad].p);
        for (let i = 0; i < n; ++i) {
          const yaw = 0.3 * Math.sin(i * 0.5);
          for (const [j, b] of rig.joints.entries())
            b.p
              .clone()
              .applyAxisAngle(up, yaw)
              .toArray(poses, i * stride + 3 * j);
          if (acting) rig.prop.axis.toArray(poses, (i + 1) * stride - 3);
          const p = at(poses, i, pad);
          const toe = at(poses, i, pad + 1)
            .sub(p)
            .setY(0)
            .normalize();
          contacts.set([p.x, p.z, toe.x, toe.z, 1], 20 * i + 5);
          edges[4 * i + 1] = Number(i > 0);
        }
        const guide = core.guideMocap(poses, contacts);
        refinePawSupports(core, rig, rate, poses, contacts, edges, new Uint8Array(n));
        const result = core.guideMocap(poses, contacts);
        const link = (q, i, k) => at(q, i, k).sub(at(q, i, k - 1));
        let maxTilt = 0;
        const travel = [0, 0];
        const toeTravel = [0, 0];
        for (let i = 0; i < n; ++i) {
          const tilt = link(guide, i, pad).angleTo(link(result, i, pad));
          maxTilt = Math.max(maxTilt, tilt);
          assert.ok(tilt <= 0.24001);
          const shin = link(result, i, pad - 1);
          assert.ok(shin.angleTo(link(guide, i, pad - 1)) <= 0.24001);
          assert.ok(Math.abs(shin.length() - link(guide, i, pad - 1).length()) < 2e-6);
          if (i) {
            assert.ok(shin.angleTo(link(result, i - 1, pad - 1)) <= 0.60001);
            assert.ok(link(result, i, pad).angleTo(link(result, i - 1, pad)) <= 0.24001);
          }
          assert.ok(Math.abs(link(result, i, pad).length() - span) < 2e-6);
          assert.ok(link(result, i, pad + 1).distanceTo(link(guide, i, pad + 1)) < 2e-6);
          assert.ok(Math.abs(at(result, i, pad).y - at(guide, i, pad).y) < 2e-6);
          if (i)
            for (const [k, q] of [guide, result].entries()) {
              travel[k] += at(q, i, pad).distanceTo(at(q, i - 1, pad));
              toeTravel[k] += at(q, i, pad + 1).distanceTo(at(q, i - 1, pad + 1));
            }
        }
        assert.ok(maxTilt > 0.01, 'the distal link should contribute to the hold');
        // Retain the turn even with short splayed forelegs. A fit using
        // ankle flexion alone still travels over 61% on the crocodile.
        const fraction = species === 2 ? 0.605 : 0.1;
        assert.ok(travel[1] < fraction * travel[0], 'residual paw slide ' + travel);
        // A yaw that helps the pad can sweep the grounded toe farther.
        assert.ok(toeTravel[1] < (species === 2 ? 0.66 : 0.227) * toeTravel[0], 'toe slide ' + toeTravel);
      }
});

function pivotShot(species, custom, acting, turn) {
  const { rig, frames, rate, aspect } = turningStance(species, custom, acting);
  const stride = 3 * (rig.joints.length + Number(acting));
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
  const pivot = rig.joints[pads[0] - 3].p.clone().lerp(rig.joints[pads[2] - 3].p, 0.5);
  const positions = new Float32Array(stride * frames.length);
  for (let i = 0; i < frames.length; ++i) {
    for (const [j, b] of rig.joints.entries()) {
      const p = b.p
        .clone()
        .sub(pivot)
        .applyAxisAngle(up, turn * i)
        .add(pivot);
      if (i >= 27 && i <= 33) p.y += 0.16;
      p.toArray(positions, i * stride + 3 * j);
    }
    if (acting) rig.prop.axis.toArray(positions, (i + 1) * stride - 3);
  }
  return {
    rig,
    frames,
    positions,
    rate,
    stride,
    aspect,
    start: 3,
    end: frames.length - 3,
    mode: 'body',
    grip: 'rig',
    landmarks: [27, 28, 28, 27],
  };
}

test('an infeasible paw fit retries from the clean shot and keeps the native baseline result', () => {
  for (const [species, custom, acting, turn] of [
    [2, false, true, 0.1],
    [2, true, false, 0.1],
    [2, true, true, 0.1],
    [5, false, false, 0.15],
  ]) {
    const input = pivotShot(species, custom, acting, turn);
    const { positions, start, end, stride, rate, rig } = input;
    const before = positions.slice();
    const expected = positions.slice();
    const plantEdges = new Uint8Array(4 * (end - start));
    const reference = { ...input, positions: expected, plantEdges };
    const contacts = planTargetContacts(reference);
    const stepping = recoverTurnSteps(reference, contacts);
    const shot = expected.subarray(start * stride, end * stride);
    refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping, false);
    const stats = core.correctMocap(shot, contacts, 1 / rate);
    const solved = correctVideoShot(core, input, before, 1 / rate);
    assert.ok(solved.result.ticks > 0);
    assert.deepEqual(positions.slice(0, start * stride), before.slice(0, start * stride));
    assert.deepEqual(positions.slice(end * stride), before.slice(end * stride));
    if (solved.fallback) {
      assert.deepEqual(positions, expected);
      assert.deepEqual(solved.result, stats);
    }
  }
});

test('shot retry requires an applied refinement and a native sample rejection', () => {
  const input = pivotShot(2, false, true, 0.1);
  const before = input.positions.slice();
  const sampleError = new MocapCorrectionError('test native rejection');
  const otherError = new Error('unexpected');
  let calls;
  function run(errors, shot = input) {
    calls = 0;
    const mock = {
      guideMocap: core.guideMocap.bind(core),
      correctMocap(poses, contacts, dt) {
        const error = errors[calls++];
        if (error) throw error;
        return core.correctMocap(poses, contacts, dt);
      },
    };
    return correctVideoShot(mock, { ...shot, positions: before.slice() }, before, 1 / input.rate);
  }
  // This stress case rejects the original distal fit as well. A pivot
  // rejection must still allow that intermediate attempt, then restore
  // every pose before trying the standard paw fit.
  const retry = run([sampleError]);
  assert.ok(retry.fallback && retry.pivotFallback);
  assert.equal(calls, 3);
  assert.throws(
    () => run([otherError]),
    (e) => e === otherError,
  );
  assert.equal(calls, 1);
  const original = new MocapCorrectionError('original solve failed');
  assert.throws(
    () => run([sampleError, sampleError, original]),
    (e) => e === original,
  );
  assert.equal(calls, 3);
  const missing = { ...input, frames: input.frames.map(() => ({})) };
  assert.throws(
    () => run([sampleError], missing),
    (e) => e === sampleError,
  );
  assert.equal(calls, 1);
});

test('turn support preserves the guide outside inferred forelegs and bounds their acceleration', () => {
  let improvements = 0;
  for (const species of [2, 3, 4, 5])
    for (const custom of [false, true])
      for (const acting of [false, true]) {
        const input = pivotShot(species, custom, acting, 0.13);
        const { positions, rig, rate, start, end, stride } = input;
        const n = end - start,
          plantEdges = new Uint8Array(4 * n);
        const pads = rig.joints.flatMap((b, j) => (b.foot ? [j] : []));
        const contacts = planTargetContacts({ ...input, plantEdges });
        const stepping = recoverTurnSteps(input, contacts);
        const weights = contacts.slice(),
          shot = positions.subarray(start * stride, end * stride);
        refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping, true);
        const before = shot.slice(),
          guide = core.guideMocap(shot, contacts);
        assert.equal(
          settleTurnSupports(core, rig, rate, shot, contacts, weights, undefined, plantEdges),
          false,
        );
        assert.deepEqual(shot, before);
        if (!settleTurnSupports(core, rig, rate, shot, contacts, weights, stepping, plantEdges)) continue;
        const read = (p, i, j) => new Vector3().fromArray(p, i * stride + 3 * j);
        for (let i = 0; i < n; i++) {
          const flight = pads.every((p) => Math.min(read(guide, i, p).y, read(guide, i, p + 1).y) > 0.0005);
          for (let j = 0; j < stride / 3; j++) {
            if (!flight && [pads[1], pads[3]].some((p) => j >= p - 2 && j <= p + 1)) continue;
            assert.deepEqual(read(shot, i, j), read(before, i, j));
          }
        }
        let old = 0,
          now = 0;
        for (const slot of [1, 3]) {
          const pad = pads[slot],
            len = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
          const span = len(pad - 1) + len(pad - 2);
          let prev, velocity;
          for (let i = 0; i < n; i++) {
            const moved = read(shot, i, pad).distanceTo(read(before, i, pad)) > 0;
            const source = moved ? shot : guide;
            if (moved) {
              assert.equal(contacts[20 * i + 5 * slot + 4], 0);
              for (let j = pad - 2; j <= pad + 1; j++)
                assert.ok(Math.abs(read(source, i, j).distanceTo(read(source, i, j - 1)) - len(j)) < 1e-5);
              for (const j of [pad, pad + 1])
                assert.ok(Math.abs(read(source, i, j).y - read(guide, i, j).y) < 1e-6);
              const shin = (p) => read(p, i, pad - 1).sub(read(p, i, pad - 2));
              const heel = (p) => read(p, i, pad).sub(read(p, i, pad - 1));
              const bend = (p) => shin(p).cross(heel(p));
              if (shin(guide).angleTo(heel(guide)) > 0.06)
                assert.ok(bend(guide).angleTo(bend(source)) <= Math.PI / 2 + 1e-5);
              const toe = (p) => read(p, i, pad + 1).sub(read(p, i, pad));
              assert.ok(toe(guide).distanceTo(toe(source)) < 1e-5);
            }
            const delta = read(source, i, pad).sub(read(guide, i, pad));
            if (prev) {
              const v = delta.clone().sub(prev);
              if (velocity) assert.ok(v.distanceTo(velocity) < 0.1001 * span);
              velocity = v;
              const a = read(guide, i, pad + 1),
                b = read(guide, i - 1, pad + 1);
              if (Math.max(a.y, b.y) <= 0.0005) {
                old += a.distanceTo(b);
                now += a.add(delta).distanceTo(b.add(prev));
              }
            }
            prev = delta;
          }
        }
        if (old - now > 0.001) improvements++;
      }
  assert.ok(improvements >= 8, 'reduced toe travel in ' + improvements + ' pivot fixtures');
});

test('a rejected second guide restores a clean shot and propagates unexpected errors', () => {
  const input = pivotShot(2, false, true, 0.1);
  const before = input.positions.slice();
  function run(error) {
    let calls = 0;
    const mock = {
      guideMocap(shot, contacts) {
        if (++calls === 2) {
          shot.fill(NaN);
          contacts.fill(NaN);
          throw error;
        }
        return core.guideMocap(shot, contacts);
      },
      correctMocap: core.correctMocap.bind(core),
    };
    const positions = before.slice();
    const result = correctVideoShot(mock, { ...input, positions }, before, 1 / input.rate);
    assert.ok(result.pivotFallback && calls >= 3);
    assert.ok(positions.every(Number.isFinite));
  }
  run(new MocapCorrectionError('rejected guide'));
  const other = new Error('unrelated');
  assert.throws(
    () => run(other),
    (e) => e === other,
  );
});
