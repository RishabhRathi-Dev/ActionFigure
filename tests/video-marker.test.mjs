import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { markerMotion } from '../apps/studio/video-marker.js';
import { videoMotion } from '../apps/studio/video-motion.js';

const core = new Core(readFileSync('build/studio.wasm'));
const options = {
  mode: 'side',
  joint: 2,
  aspect: 16 / 9,
  markerHeight: 360,
  seconds: 1,
  relative: false,
  partialTravel: true,
  smoothing: 0,
};
function pair(theta, x = 200, y = 190) {
  return [
    { x, y },
    { x: x + 80 * Math.cos(theta), y: y - 80 * Math.sin(theta) },
  ];
}
function clip() {
  return Array.from({ length: 31 }, (_, i) => ({
    time: 5 + i / 30,
    pair: pair(0.2 + i / 30, 200 + 2 * i, 190 - Math.max(0, 45 - (i - 15) ** 2)),
  }));
}
function pt(data, rig, i, j) {
  return new Vector3().fromArray(data, 3 * ((rig.joints.length + Number(!!rig.prop)) * i + j));
}
function close(a, b, tolerance = 2e-5) {
  assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);
}
function checkRig({ track, rig, count }) {
  for (let i = 0; i < count; ++i) {
    for (const [j, bone] of rig.joints.entries()) {
      const p = pt(track.positions, rig, i, j);
      assert.ok(p.y >= -1e-6);
      if (j)
        close(
          p.distanceTo(pt(track.positions, rig, i, bone.parent)),
          bone.p.distanceTo(rig.joints[bone.parent].p),
        );
    }
    if (rig.prop) {
      const axis = pt(track.positions, rig, i, rig.joints.length);
      close(axis.length(), 1);
      assert.ok(pt(track.positions, rig, i, rig.prop.joint).y + rig.prop.length * axis.y >= -1e-6);
    }
  }
}
function design(species, name) {
  const take = newSkeleton(core, species, 'Custom ' + name, true);
  const rig = take.design;
  rig.size = 1.25;
  rig.grip = rig.bones.length;
  rig.bones.push({
    name: 'Socket',
    source: -1,
    parent: 2,
    offset: [0.14, 0.05, 0.09],
    scale: 1,
    mass: 0.25,
    radius: 0.03,
  });
  return take;
}

for (const [species, [name]] of rigs.entries()) {
  for (const custom of [false, true]) {
    test((custom ? 'Custom ' : '') + name + ' follows a planar marker with and without a prop', () => {
      const source = custom ? design(species, name) : fresh(species);
      for (const acting of [false, true])
        for (const mode of ['side', 'front']) {
          const take = { ...source, acting };
          core.load(take);
          const stance = core.stance();
          const joint = custom ? (stance.prop?.joint ?? source.design.grip) : 2;
          const motion = videoMotion(core, take, clip(), { ...options, joint, mode, jumps: [{ apex: 0.5 }] });
          const { rig, before, times, correction } = motion;
          assert.equal(!!rig.prop, acting);
          assert.equal(motion.weaponFrames, 0);
          assert.ok(correction.ticks >= 120);
          assert.equal(times[30], 1);
          checkRig(motion);
          const parent = rig.joints[joint].parent;
          const length = rig.joints[joint].p.distanceTo(rig.joints[parent].p);
          for (const i of [0, 15, 30]) {
            const delta = pt(before, rig, i, joint).sub(pt(before, rig, i, parent));
            close(Math.atan2(delta.y, mode === 'side' ? delta.x : -delta.z), 0.2 + i / 30);
            close(mode === 'side' ? delta.z : delta.x, 0);
            const travel = pt(before, rig, i, 0).sub(pt(before, rig, 0, 0));
            close(mode === 'side' ? travel.x : -travel.z, (length * 2 * i) / 80);
          }
          assert.ok(pt(before, rig, 15, 0).y > pt(before, rig, 0, 0).y + 0.03);
          if (acting) {
            const marked = videoMotion(core, take, clip(), {
              ...options,
              mode,
              grip: 'marker',
              joint: undefined,
            });
            assert.equal(marked.weaponFrames, 31);
            checkRig(marked);
            const axis = pt(marked.track.positions, marked.rig, 30, marked.rig.joints.length);
            close(Math.atan2(axis.y, mode === 'side' ? axis.x : -axis.z), 1.2, 0.005);
          }
        }
    });
  }
}

test('Relative angle rotates a whole branch and socket, leaving siblings and the stance alone', () => {
  core.load({ ...design(0, 'Person'), acting: true });
  const rig = core.stance();
  const saved = rig.joints.map((b) => b.p.clone());
  const { positions } = markerMotion(rig, clip(), { ...options, relative: true });
  const rotation = new Vector3(0, 0, 1);
  const d = (i, j, p) => pt(positions, rig, i, j).sub(pt(positions, rig, i, p));
  for (const j of [2, rig.prop.joint])
    close(d(30, j, 1).distanceTo(d(0, j, 1).applyAxisAngle(rotation, 1)), 0);
  close(d(30, 6, 0).distanceTo(d(0, 6, 0)), 0);
  close(
    pt(positions, rig, 30, rig.joints.length).distanceTo(rig.prop.axis.clone().applyAxisAngle(rotation, 1)),
    0,
  );
  assert.deepEqual(
    rig.joints.map((b) => b.p),
    saved,
  );
});

test('Moving a wrist or grip has no horizontal effect on the root unless requested', () => {
  core.load({ ...fresh(), acting: true });
  const rig = core.stance();
  const { partialTravel, ...defaults } = options;
  for (const grip of ['rig', 'marker']) {
    for (const mode of ['side', 'front']) {
      const settings = { ...defaults, mode, grip, joint: 19 };
      const fixed = markerMotion(rig, clip(), settings);
      const moving = markerMotion(rig, clip(), { ...settings, partialTravel });
      const delta = (result) => pt(result.positions, rig, 30, 0).sub(pt(result.positions, rig, 0, 0));
      close(Math.hypot(delta(fixed).x, delta(fixed).z), 0);
      assert.ok(Math.hypot(delta(moving).x, delta(moving).z) > 0.05);
      assert.match(fixed.quality.message, /no root travel/);
      assert.match(moving.quality.message, /travel estimated/);
    }
  }
});

test('A missing pair crosses the angle seam and cuts reset travel without blending', () => {
  core.load({ ...fresh(), acting: true });
  const rig = core.stance();
  const frames = [
    { pair: pair(3) },
    {},
    { pair: pair(-3, 250) },
    { pair: pair(0, 500) },
    { pair: pair(0.3, 501) },
  ];
  const result = markerMotion(rig, frames, { ...options, grip: 'marker', edges: [0, 3, 5], smoothing: 1 });
  assert.equal(result.weaponFrames, 4);
  assert.ok(result.quality.warning);
  close(pt(result.positions, rig, 1, rig.joints.length).x, -1);
  close(pt(result.positions, rig, 3, 0).x, pt(result.positions, rig, 0, 0).x);
});

test('A vertical prop through the floor retains its observed before pose for comparison', () => {
  const take = { ...design(5, 'Low grip'), acting: true };
  const socket = take.design.bones[take.design.grip];
  socket.parent = 0;
  socket.offset = [0.1, 0, -1];
  const motion = videoMotion(
    core,
    take,
    clip().map((f) => ({ ...f, pair: pair(-Math.PI / 2) })),
    { ...options, grip: 'marker' },
  );
  const { before, rig } = motion;
  close(pt(before, rig, 0, rig.joints.length).y, -1);
  assert.ok(pt(before, rig, 0, rig.prop.joint).y < rig.prop.length);
  checkRig(motion);
});

test('A low jaw turning through vertical keeps its screen angle without lifting the feet', () => {
  const angles = [-0.4, -2.75, -Math.PI / 2, -1.1, -0.25, -2.83, -1.92];
  const frames = angles.map((angle, i) => ({ time: i / 30, pair: pair(angle) }));
  for (const acting of [false, true])
    for (const mode of ['side', 'front']) {
      const take = { ...fresh(2), acting };
      core.load(take);
      const joint = core.stance().joints.findIndex((b) => b.name === 'Jaw');
      const motion = videoMotion(core, take, frames, {
        ...options,
        mode,
        joint,
        seconds: 0.2,
        partialTravel: false,
      });
      const { rig, before } = motion;
      checkRig(motion);
      assert.match(motion.quality.message, /estimated depth/);
      for (const [i, angle] of angles.entries()) {
        const v = pt(before, rig, i, joint).sub(pt(before, rig, i, rig.joints[joint].parent));
        close(Math.atan2(v.y, mode === 'side' ? v.x : -v.z), angle);
        for (const [j, bone] of rig.joints.entries()) {
          if (bone.foot) close(pt(motion.track.positions, rig, i, j).distanceTo(bone.p), 0);
        }
      }
    }
});

test('Invalid settings and unobserved shots fail before emitting a motion', () => {
  core.load(fresh());
  const rig = core.stance();
  for (const invalid of [
    { joint: 0 },
    { joint: 99 },
    { markerHeight: 0 },
    { partialTravel: 'false' },
    { mode: 'upper' },
    { grip: 'marker' },
    { edges: [0, 1, 31] },
  ])
    assert.throws(() => markerMotion(rig, clip(), { ...options, ...invalid }), /marker settings/);
  for (const missing of [
    {},
    {
      pair: [
        { x: 1, y: 2 },
        { x: 1, y: 2 },
      ],
    },
    {
      pair: [
        { x: Infinity, y: 0 },
        { x: 2, y: 3 },
      ],
    },
  ])
    assert.throws(() => markerMotion(rig, [missing, missing], options), /distinct marker/);
});

test('a heavy marked branch in flight cannot drag a stationary root sideways', () => {
  const frames = clip();
  frames.forEach((f, i) => {
    f.pair = pair(
      0.2 + i / 30 + 1.5 * Math.sin((2 * Math.PI * i) / 30),
      200 + 2 * i,
      190 - Math.max(0, 45 - (i - 15) ** 2),
    );
  });
  for (const mode of ['side', 'front']) {
    const motion = videoMotion(core, { ...fresh(5), acting: true }, frames, {
      ...options,
      mode,
      partialTravel: false,
      grip: 'rig',
      jumps: [{ apex: 0.5 }],
    });
    const { track, rig, count } = motion;
    const root = pt(track.positions, rig, 0, 0);
    let height = 0;
    for (let i = 1; i < count; i++) {
      const delta = pt(track.positions, rig, i, 0).sub(root);
      close(Math.hypot(delta.x, delta.z), 0);
      height = Math.max(height, delta.y);
    }
    assert.ok(height > 0.03);
    checkRig(motion);
  }
});
