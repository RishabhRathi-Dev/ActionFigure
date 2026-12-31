import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';
import { createReview } from '../apps/studio/review.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const subjects = [
  ['Human', 'Sword', 'Right hand'],
  ['Dinosaur', 'Stone', 'Right hand'],
  ['Crocodile', 'Fish', 'Jaw'],
  ['Cheetah', 'Fish', 'Jaw'],
  ['Giraffe', 'Grass', 'Jaw'],
  ['Elephant', 'Tree', 'Trunk tip'],
];

function near(actual, expected, label, tolerance = 3e-6) {
  const error = actual.distanceTo(expected);
  assert.ok(error < tolerance, `${label} error ${error} exceeds ${tolerance}`);
}

test('invalid takes and out-of-range phases leave the previous WASM revision intact', () => {
  const core = new Core(wasm);
  const key = { joint: 1, step: 13, degrees: [0, 10, 0] };
  const request = { ...fresh(5), keys: [key], acting: true, extra: 'untrusted field' };
  const committed = core.load(request);
  assert.ok(!('extra' in committed));
  const previous = core.sample(0.3);
  request.keys[0].degrees[1] = -20;
  assert.equal(committed.keys[0].degrees[1], 10);
  committed.keys[0].degrees[1] = 35;
  assert.deepEqual(core.angles(1, 0.3), [0, 10, 0]);
  const invalid = [
    { version: 2 },
    { species: -1 },
    { species: rigs.length },
    { species: 0.5 },
    { stride: 2 },
    { lift: 0 },
    { action: NaN },
    { speed: Infinity },
    { speed: 0 },
    { acting: 1 },
    { travel: 'false' },
    { keys: null },
    { keys: [null] },
    { keys: [key, key] },
    { keys: Array(257).fill(key) },
    ...[
      { joint: 79 },
      { joint: -1 },
      { step: steps },
      { step: 0.25 },
      { degrees: [0, 1] },
      { degrees: [0, 181, 0] },
      { degrees: [0, 1, null] },
    ].map((patch) => ({ keys: [key, { ...key, step: 2, ...patch }] })),
  ];
  for (const bad of invalid) {
    assert.throws(() => core.load({ ...fresh(), ...bad }));
    assert.deepEqual(core.sample(0.3), previous);
  }
  for (const phase of [-1e-9, 1.0001, Infinity, NaN]) assert.throws(() => core.sample(phase));
  core.load(fresh());
  assert.deepEqual(core.angles(1, 0.3), [0, 0, 0]);
  assert.equal(core.sample(0).prop, null);
});

// Read the exported binary with an independent glTF consumer. Play the
// local channels through its hierarchy, including the final unwrapped key.
async function verifyBake(core, take) {
  const bytes = bake(core, take);
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const start = core.sample(0);
  const [, propName, grip] = subjects[take.species];
  const nodes = new Map();
  scene.traverse((node) => {
    if (node !== scene) {
      assert.ok(!nodes.has(node.userData.name), 'Repeated node');
      nodes.set(node.userData.name, node);
    }
  });
  assert.equal(nodes.size, start.joints.length + Number(take.acting));
  for (const joint of start.joints) {
    const expected = joint.parent < 0 ? scene : nodes.get(start.joints[joint.parent].name);
    assert.equal(nodes.get(joint.name).parent, expected);
  }
  const prop = nodes.get('Prop ' + propName);
  if (take.acting) {
    assert.equal(prop.parent, nodes.get(grip));
    assert.equal(prop.userData.length, start.prop.length);
  } else {
    assert.equal(start.prop, null);
  }

  assert.equal(animations.length, 1);
  const [clip] = animations;
  assert.equal(clip.duration, Math.fround(start.duration / take.speed));
  assert.equal(clip.tracks.length, nodes.size * 2);
  const times = clip.tracks[0].times;
  assert.equal(times.length, steps + 1);
  for (const track of clip.tracks) assert.deepEqual(track.times, times);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  // Check the interpolated trajectory too. Float32 keys should reproduce
  // their source to micrometres. Linear playback between keys has a separate
  // 4 mm regression budget for these authored motions.
  for (let i = 0; i <= steps; i += 0.5) {
    const phase = i / steps;
    const tolerance = Number.isInteger(i) ? 3e-6 : 0.004;
    const time = (times[Math.floor(i)] + times[Math.ceil(i)]) / 2;
    assert.ok(Math.abs(time - (start.duration * phase) / take.speed) < 1e-6);
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    const pose = core.sample(phase);
    const origin = new Vector3(take.travel ? phase * start.travel : 0, 0, 0);
    for (const joint of pose.joints) {
      const actual = new Vector3().setFromMatrixPosition(nodes.get(joint.name).matrixWorld);
      near(actual, joint.p.clone().add(origin), `${joint.name} at ${i}`, tolerance);
    }
    if (prop) {
      const point = pose.joints[pose.prop.joint].p.clone().add(origin);
      near(new Vector3().setFromMatrixPosition(prop.matrixWorld), point, `grip at ${i}`, tolerance);
      // The export uses the prop node's local Y axis as its long axis.
      const tip = new Vector3(0, prop.userData.length, 0).applyMatrix4(prop.matrixWorld);
      near(tip, point.addScaledVector(pose.prop.axis, pose.prop.length), `prop tip at ${i}`, tolerance);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
}

for (const [species, [name, prop]] of subjects.entries()) {
  for (const acting of [false, true]) {
    test(`${name} ${acting ? prop : 'walk'} GLB reproduces all ${steps + 1} poses`, async () => {
      const take = {
        ...fresh(species),
        acting,
        travel: acting,
        speed: acting ? 0.75 : 1.5,
        stride: acting ? 1.2 : 0.5,
        lift: acting ? 0.5 : 1.5,
      };
      await verifyBake(new Core(wasm), take);
    });
  }
}

test('cyclic keys blend across the seam, move the prop and survive export', async () => {
  const core = new Core(wasm);
  const take = { ...fresh(), acting: true };
  core.load(take);
  const base = core.sample(0.25);
  const hand = base.prop.joint;
  const wrist = base.joints[hand].parent;
  take.keys = [
    { joint: wrist, step: 90, degrees: [0, 0, 0] },
    { joint: wrist, step: 30, degrees: [0, 90, 0] },
  ];
  core.load(take);
  assert.deepEqual(core.angles(wrist, 0), [0, 45, 0]);
  assert.deepEqual(core.angles(wrist, 0.25), [0, 90, 0]);
  assert.deepEqual(core.angles(wrist, 0.75), [0, 0, 0]);
  assert.deepEqual(core.sample(0), core.sample(1));
  const edited = core.sample(0.25);
  assert.ok(edited.joints[hand].p.distanceTo(base.joints[hand].p) > 0.1);
  assert.ok(edited.prop.axis.distanceTo(base.prop.axis) > 1);
  assert.deepEqual(edited.joints[0], base.joints[0]);
  await verifyBake(core, take);
});

test('a wrist passes through a loop key at speed and carries the prop into the GLB', async () => {
  const core = new Core(wasm);
  const take = { ...fresh(), acting: true };
  core.load(take);
  const base = core.sample(0);
  const joint = base.joints[base.prop.joint].parent;
  take.keys = [
    { joint, step: 90, degrees: [0, -7, 0] },
    { joint, step: 30, degrees: [0, 23, 0] },
    { joint, step: 0, degrees: [0, 8, 0] },
    { joint, step: 60, degrees: [0, 0, 0] },
  ];
  assert.deepEqual(core.load(take), take);
  for (const { step, degrees } of take.keys) assert.deepEqual(core.angles(joint, step / steps), degrees);
  assert.deepEqual(core.sample(0), core.sample(1));
  const h = 1e-4;
  const incoming = (8 - core.angles(joint, 1 - h / steps)[1]) / h;
  const outgoing = (core.angles(joint, h / steps)[1] - 8) / h;
  assert.ok(Math.abs(incoming - 0.5) < 1e-5 && Math.abs(outgoing - 0.5) < 1e-5);
  await verifyBake(core, take);
});

test('planted gait GLB keeps the authored contact targets', async () => {
  const core = new Core(wasm);
  const take = {
    ...fresh(),
    travel: true,
    plantFeet: true,
    keys: [{ joint: 0, step: 20, degrees: [0, 12, 0] }],
  };
  assert.equal(core.load(take).plantFeet, true);
  await verifyBake(core, take);
});

test('pelvis and pad translations in viewport metres survive save and GLB playback', async () => {
  const core = new Core(wasm);
  const take = core.load({ ...fresh(), acting: true, travel: true, plantFeet: true });
  const base = core.sample(0);
  const pad = base.joints.findIndex((j) => j.foot);
  for (const joint of [0, pad]) {
    const shift = joint === 0 ? [0.01, -0.03, 0.01] : [0.03, 0.08, 0.02];
    for (const step of [100, 0, 20])
      take.keys.push({ joint, step, degrees: [0, 0, 0], offset: step ? [0, 0, 0] : shift });
  }
  assert.deepEqual(core.load(JSON.parse(JSON.stringify(take))), take);
  const pose = core.sample(0);
  assert.equal(pose.joints[pad].planted, false);
  for (const key of take.keys) {
    assert.deepEqual(core.offset(key.joint, key.step / steps), key.offset);
    if (key.step) continue;
    const moved = pose.joints[key.joint].p.clone().sub(base.joints[key.joint].p);
    near(moved, new Vector3(...key.offset), 'translation', 1e-12);
  }
  await verifyBake(core, take);
});

test('a single-pose probe leaves full reach validation to the publishing instance', () => {
  const core = new Core(wasm);
  const scratch = new Core(wasm);
  const take = core.load(fresh());
  const original = core.sample(0.25);
  const joint = original.joints.findIndex((j) => j.foot);
  const key = (step, offset) => ({ joint, step, degrees: [0, 0, 0], offset });
  // An explicit pad trajectory must be reachable even with Plant feet off.
  for (const offset of [
    [2, 0, 0],
    [0, -0.1, 0],
  ]) {
    const draft = { ...take, keys: [key(0, [0, 0, 0]), key(30, offset)] };
    assert.deepEqual(scratch.probe(draft, 0), core.sample(0));
    assert.throws(() => scratch.probe(draft, 0.25), /foot cannot reach/);
    assert.throws(() => core.load(draft), /foot cannot reach/);
    assert.deepEqual(core.sample(0.25), original);
  }
});

test('a protected interval rejects a changed tangent even when both end keys stay put', () => {
  const core = new Core(wasm);
  const review = createReview({ el: () => ({}), core, bytes: wasm });
  const take = review.read({
    ...fresh(),
    keys: [15, 30, 31, 50].map((step) => ({ joint: 1, step, degrees: [0, step, 0] })),
    review: { lock: { start: 30, end: 31 } },
  });
  const edit = structuredClone(take);
  edit.keys[0].degrees[1] = 40;
  assert.throws(() => review.load(edit, take), /would move protected/);
  assert.deepEqual(core.angles(1, 30.5 / steps), [0, 30.5, 0]);
});

const executable = process.platform === 'win32' ? 'actionfigure.exe' : 'actionfigure';
const cli = ['Release/', '']
  .map((dir) => fileURLToPath(new URL(`../build/native/${dir}${executable}`, import.meta.url)))
  .find(existsSync);

test(
  'native CSV agrees with WASM after coordinate conversion',
  {
    skip: !cli && 'Build the native CLI to compare both targets',
  },
  () => {
    const core = new Core(wasm);
    const convert = (x, y, z) => new Vector3(+x, +z, -y);
    for (const [species, [name, prop]] of subjects.entries()) {
      for (const acting of [false, true]) {
        const args = [
          name.toLowerCase(),
          acting ? 'act' : 'walk',
          '--frames',
          '12',
          '--travel',
          '--action',
          '0.7',
          '--lift',
          '1.1',
          '--stride',
          '0.9',
        ];
        const csv = execFileSync(cli, args, { encoding: 'utf8' });
        core.load({ ...fresh(species), acting, action: 0.7, lift: 1.1, stride: 0.9 });
        const frames = Array.from({ length: 13 }, (_, i) => core.sample(i / 12));
        const rows = csv.trimEnd().split(/\r?\n/).slice(1);
        assert.equal(rows.length, frames.length * frames[0].joints.length);
        for (const row of rows) {
          const [
            i,
            seconds,
            phase,
            id,
            parent,
            label,
            x,
            y,
            z,
            radius,
            foot,
            planted,
            item,
            dx,
            dy,
            dz,
            length,
          ] = row.split(',');
          const frame = frames[i];
          const joint = frame.joints[id];
          assert.equal(label, joint.name);
          assert.equal(+parent, joint.parent);
          assert.equal(+phase, +i / 12);
          assert.ok(Math.abs(+seconds - frame.duration * phase) < 1e-12);
          assert.equal(+radius, joint.radius);
          assert.equal(+foot, Number(joint.foot));
          assert.equal(+planted, Number(joint.planted));
          const world = joint.p.clone();
          world.x += frame.travel * phase;
          near(convert(x, y, z), world, label, 1e-10);
          if (frame.prop?.joint === +id) {
            assert.equal(item, prop.toLowerCase());
            assert.equal(+length, frame.prop.length);
            near(convert(dx, dy, dz), frame.prop.axis, prop, 1e-10);
          } else {
            assert.equal(item, 'none');
          }
        }
      }
    }
  },
);
