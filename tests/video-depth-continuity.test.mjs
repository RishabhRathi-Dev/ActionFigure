import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { packLandmarks, landmark, setLandmark } from '../apps/studio/retarget.js';
import { fitDepth } from '../apps/studio/video-depth-fit.js';
import { massCenter } from '../apps/studio/video-flight-fit.js';
import { movePaw } from '../apps/studio/video-transfer.js';

const core = new Core(readFileSync('build/studio.wasm'));

// A smooth depth excursion of the torso with one isolated ankle-depth
// switch. Keep pad and toe in place in the image and preserve bone lengths.
function scene({ species = 0, acting = false, custom = false, direction = 1, rate = 30 } = {}) {
  const take = custom ? newSkeleton(core, species, 'Edited ' + species, true) : fresh(species);
  core.load({ ...take, acting });
  const rig = core.stance(),
    masses = core.mocapMasses(),
    stride = 3 * masses.length;
  const pads = rig.joints.flatMap((bone, j) => (bone.foot ? [j] : []));
  const lead = pads[0],
    link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const upper = link(lead - 2),
    lower = link(lead - 1),
    span = upper + lower;
  const start = 3,
    end = 2 * rate + start,
    centre = start + Math.round(rate * 0.55);
  const positions = new Float32Array((end + 3) * stride);
  const plantEdges = new Uint8Array((end - start) * pads.length);
  const ramp = (t) => Math.max(0, Math.min(1, t));
  const frames = Array.from({ length: end + 3 }, (_, i) => {
    const t = (i - centre) / rate,
      release = ramp((t - 0.35) / 0.5);
    const shift = direction * span;
    const torso = shift * (0.25 * ramp((t + 0.15) / 0.3) + 0.06 * (t >= 0) - 0.31 * release);
    const target = 0.36 * shift * ((t >= 0) - release);
    const row = i * stride;
    for (const [j, bone] of rig.joints.entries()) {
      bone.p.toArray(positions, row + 3 * j);
      positions[row + 3 * j + 2] += torso;
    }
    if (acting) rig.prop.axis.toArray(positions, row + stride - 3);
    if (Math.abs(i - centre) === 1) plantEdges[(i - start) * pads.length] = 1;
    const dz = target - torso;
    if (Math.abs(dz) > 1e-8)
      assert.ok(movePaw(positions, row + lead * 3, upper, lower, new Vector3(0, 0, dz), 1.2));
    const image = [];
    for (const id of [27, 28, 31, 32]) image[id] = { x: 0.45, y: 0.75, z: 0, visibility: 1 };
    return { image: packLandmarks(image) };
  });
  return {
    fit: {
      rig,
      depth: true,
      mode: 'body',
      stride,
      masses,
      start,
      end,
      positions,
      rate,
      friction: 0.8,
      frames,
      aspect: 16 / 9,
    },
    support: { pads, plantEdges },
    centre,
    span,
  };
}

function costs(fit, pads, positions) {
  const { stride, start, end } = fit;
  const input = { ...fit, positions };
  const point = (i, j) => new Vector3().fromArray(positions, i * stride + 3 * j);
  const centre = (i) => new Vector3().fromArray(massCenter(input, i));
  const root = (i) => point(i, 0);
  const acceleration = (f, i) =>
    f(i - 1)
      .add(f(i + 1))
      .addScaledVector(f(i), -2)
      .lengthSq();
  let angle = 0,
    peak = 0,
    torso = 0,
    body = 0;
  for (let i = start + 1; i < end; i++) {
    if (i + 1 < end) {
      torso += acceleration(root, i);
      body += acceleration(centre, i);
    }
    for (const pad of pads)
      for (const j of [pad - 2, pad - 1]) {
        const link = (k) => point(k, j).sub(point(k, j - 1));
        const delta = link(i).angleTo(link(i - 1));
        angle += delta * delta;
        peak = Math.max(peak, delta);
      }
  }
  return { angle, peak, torso, body };
}

for (const [species, [name]] of rigs.entries())
  test(name + ' resolves an isolated planted ankle jump in both directions', () => {
    for (const custom of [false, true])
      for (const acting of [false, true])
        for (const direction of [-1, 1]) {
          const { fit, support, centre, span } = scene({
            species,
            acting,
            custom,
            direction,
            rate: custom ? 24 : 30,
          });
          const { positions: p, stride: s, rig, start, end } = fit,
            q = p.slice();
          assert.equal(fitDepth(fit, support), 1);
          const at = centre * s + 3 * support.pads[0] + 2;
          assert.ok(Math.abs(q[at] - q[at - s]) > 0.3 * span);
          assert.ok(Math.abs(p[at] - p[at - s]) < 0.12 * span);
          const old = costs(fit, support.pads, q),
            next = costs(fit, support.pads, p);
          assert.ok(next.angle < old.angle && next.peak <= old.peak + 1e-5);
          assert.ok(next.torso < old.torso && next.body < old.body);
          for (let i = 0; i < p.length / s; i++) {
            const row = i * s;
            if (i <= start + 1 || i >= end - 2)
              assert.deepEqual(p.slice(row, row + s), q.slice(row, row + s));
            if (acting) assert.deepEqual(p.slice(row + s - 3, row + s), q.slice(row + s - 3, row + s));
            for (const [j, bone] of rig.joints.entries()) {
              const k = row + 3 * j;
              if (!support.pads.some((pad) => pad - 2 === j)) {
                assert.equal(p[k], q[k]);
                assert.equal(p[k + 1], q[k + 1]);
              } else {
                const leg = bone.p.distanceTo(rig.joints[j - 1].p) + bone.p.distanceTo(rig.joints[j + 1].p);
                const xy = Math.hypot(p[k] - q[k], p[k + 1] - q[k + 1]);
                assert.ok(xy <= Math.min(0.08 * leg, 0.15));
              }
              assert.ok(p[k + 1] >= 0);
              if (!j) continue;
              const length = (z) =>
                new Vector3().fromArray(z, k).distanceTo(new Vector3().fromArray(z, row + 3 * bone.parent));
              assert.ok(Math.abs(length(p) - length(q)) < 2e-6);
            }
            if (!i) continue;
            for (const j of [0, ...support.pads.flatMap((pad) => [pad, pad + 1])]) {
              const k = row + 3 * j + 2;
              const a = p[k] - p[k - s],
                b = q[k] - q[k - s];
              assert.ok(a <= Math.max(0, b) + 1e-6 && a >= Math.min(0, b) - 1e-6);
            }
          }
        }
  });

test('a hold needs a visible supported return in the same unedited shot', () => {
  for (const reason of [
    'cut',
    'edit',
    'camera',
    'exit',
    'ankle',
    'hidden',
    'drift',
    'lift',
    'missing',
    'unpaired',
    'branch',
    'ankle prop',
  ]) {
    const { fit, support, centre } = scene({ acting: true });
    const { frames, rig, stride, positions: p } = fit;
    const pad = support.pads[0],
      i = centre + 5;
    if (reason === 'cut') frames[i].cut = true;
    if (reason === 'edit') frames[i].poseEdited = true;
    if (reason === 'camera') {
      fit.travel = { speed: new Float32Array(fit.end - fit.start) };
      fit.travel.speed[i - fit.start] = 1;
    }
    if (reason === 'exit') fit.end = i + 1;
    if (reason === 'ankle')
      p[centre * stride + 3 * (pad - 1) + 2] = p[(centre - 1) * stride + 3 * (pad - 1) + 2];
    if (reason === 'hidden' || reason === 'drift') {
      const image = frames[i].image;
      setLandmark(image, 31, {
        ...landmark(image, 31),
        ...(reason === 'hidden' ? { visibility: 0.4 } : { x: 0.54 }),
      });
    }
    if (reason === 'lift') {
      p[i * stride + pad * 3 + 1] = 0.01;
      p[i * stride + pad * 3 + 4] = 0.01;
    }
    if (reason === 'missing') frames[i].image = undefined;
    if (reason === 'unpaired')
      for (let j = i + 1; j < fit.end; j++) p.set(p.subarray(i * stride, (i + 1) * stride), j * stride);
    if (reason === 'branch') rig.joints.at(-1).parent = pad;
    if (reason === 'ankle prop') rig.prop.joint = pad - 1;
    const q = p.slice(),
      warnings = [];
    fit.onDepthSlip = (index) => warnings.push(index);
    assert.equal(fitDepth(fit, support), 0, reason);
    assert.deepEqual(p, q, reason);
    assert.deepEqual(warnings, [centre], reason);
  }
});
