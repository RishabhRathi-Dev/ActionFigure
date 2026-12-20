import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Core, defaults, fresh, restoreVectors, rigs, steps } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';
import { keyedWalk } from '../scripts/keyed-walk.mjs';
import { jointTrace } from '../apps/studio/drive.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const exe = process.platform === 'win32' ? 'actionfigure-physics.exe' : 'actionfigure-physics';
const cli = ['Release/', '']
  .map((dir) => fileURLToPath(new URL(`../build/native/${dir}${exe}`, import.meta.url)))
  .find(existsSync);
const motions = ['walk', 'jump', 'leap'];
const subjects = ['Human', 'Dinosaur', 'Crocodile', 'Cheetah', 'Giraffe', 'Elephant'];
const matrix = subjects.flatMap((name, species) =>
  motions.flatMap((motion, movement) =>
    [false, true].map((acting) => ({
      take: { ...fresh(species), acting, travel: true },
      movement,
      label: `${name} ${motion}${acting ? ' with ' + rigs[species][1] : ''}`,
      args: [name.toLowerCase(), motion, ...(acting ? ['--prop'] : [])],
    })),
  ),
);

function near(actual, expected, label, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: got ${actual}, expected ${expected}`);
}

function position(joint, frame, index, travel, intervals) {
  const world = joint.p.clone();
  if (travel) world.x += (frame.travel * index) / intervals;
  return world;
}

function checkPhysicalFrames({ frames, take, movement, muscleOnly, cycles }) {
  assert.equal(frames.length, steps * cycles + 1);
  const start = frames[0];
  assert.ok(start.duration > 0 && Number.isFinite(start.duration));
  assert.ok(start.stats.mass > start.stats.propMass);
  assert.equal(start.stats.propMass > 0, take.acting);
  let airborne = 0;
  for (const [index, frame] of frames.entries()) {
    const { joints, prop, stats } = frame;
    assert.ok(Object.values(stats).every(Number.isFinite));
    if (muscleOnly) {
      assert.equal(stats.guide, 0);
      assert.equal(stats.motorWork, 0);
      assert.equal(stats.saturated, 0);
      assert.equal(stats.routes, index ? 6 * (joints.length + Number(take.acting) - 1) : 0);
      if (index) {
        assert.ok(stats.peakTension > 0 && stats.peakTension <= (stats.mass - stats.propMass) * 8 * 9.81);
        assert.ok(stats.peakActivation > 0 && stats.peakActivation <= 1);
        assert.equal(frame.drive.length, 2 * stats.routes);
        const activation = frame.drive.filter((_, i) => i % 2 === 0);
        const tension = frame.drive.filter((_, i) => i % 2 === 1);
        assert.ok(activation.every((n) => n >= 0 && n <= 1));
        assert.ok(tension.every((n) => n >= 0));
        assert.equal(Math.max(...activation), stats.peakActivation);
        assert.equal(Math.max(...tension), stats.peakTension);
      }
    } else {
      assert.equal(stats.routes, 0);
      assert.equal(stats.locomotorWork, 0);
    }
    assert.equal(stats.mass, start.stats.mass);
    assert.equal(stats.propMass, start.stats.propMass);
    assert.equal(frame.duration, start.duration);
    assert.equal(frame.travel, start.travel);
    assert.equal(joints.length, start.joints.length);
    assert.equal(Boolean(prop), take.acting);
    if (prop) {
      assert.equal(prop.joint, start.prop.joint);
      assert.equal(prop.kind, start.prop.kind);
      near(prop.axis.length(), 1, 'attachment axis');
    }
    assert.ok(stats.stretch >= 0 && stats.stretch < 1e-6);
    const pads = joints.filter((j) => j.foot);
    assert.equal(pads.length, take.species < 2 ? 2 : 4);
    for (const [i, joint] of joints.entries()) {
      assert.ok(joint.p.toArray().every(Number.isFinite));
      assert.ok(joint.p.y >= -1e-6, 'penetrating the floor');
      if (joint.planted) {
        assert.ok(joint.foot);
        near(joint.p.y, 0, 'loaded pad height', 1e-6);
      }
      if (i > 0) {
        const initial = start.joints[i];
        const rest = initial.p.distanceTo(start.joints[initial.parent].p);
        near(joint.p.distanceTo(joints[joint.parent].p), rest, 'rod length', 1e-6);
      }
    }
    if (index && movement === 0)
      assert.ok(
        pads.some((j) => j.planted),
        'missing support',
      );
    if (movement && pads.every((j) => j.p.y > 0.01)) {
      ++airborne;
      assert.equal(stats.force, 0);
      assert.equal(stats.guide, 0);
    }
  }
  if (movement) assert.ok(airborne > 3, 'no flight');
  if (muscleOnly) assert.ok(frames.some(({ stats }) => Math.abs(stats.locomotorWork) > 1e-6));
  assert.ok(
    frames.at(-1).joints.some((j) => j.planted),
    'final pose lacks support',
  );
}

// Read the GLB through a separate animation engine. Compare every sampled
// world position, including the final root displacement and distal prop tip.
async function checkBake(core, trial, bytes = bake(core, trial.take, trial)) {
  const { take, frames } = trial;
  const { issues } = await validateBytes(bytes, { format: 'glb' });
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages));
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  assert.equal(animations.length, 1);
  const [clip] = animations;
  assert.equal(clip.duration, Math.fround(frames[0].duration));
  const nodes = new Map();
  scene.traverse((node) => {
    if (node !== scene) nodes.set(node.userData.name, node);
  });
  assert.equal(nodes.size, frames[0].joints.length + Number(take.acting));
  assert.equal(clip.tracks.length, 2 * nodes.size);
  const times = clip.tracks[0].times;
  assert.equal(times.length, frames.length);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const check = (actual, expected, label) => near(actual.distanceTo(expected), 0, label, 3e-6);
  try {
    for (const [index, frame] of frames.entries()) {
      near(times[index], (frame.duration * index) / (frames.length - 1), 'sample time', 1e-6);
      mixer.setTime(times[index]);
      scene.updateMatrixWorld(true);
      for (const j of frame.joints) {
        const node = nodes.get(j.name);
        const p = new Vector3().setFromMatrixPosition(node.matrixWorld);
        check(p, position(j, frame, index, take.travel, frames.length - 1), j.name);
      }
      if (frame.prop) {
        const { joint, axis, length } = frame.prop;
        const grip = frame.joints[joint];
        const prop = nodes.get('Prop ' + rigs[take.species][1]);
        assert.equal(prop.parent, nodes.get(grip.name));
        const tip = new Vector3(0, prop.userData.length, 0).applyMatrix4(prop.matrixWorld);
        check(
          tip,
          position(grip, frame, index, take.travel, frames.length - 1).addScaledVector(axis, length),
          'prop tip',
        );
      }
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
  }
}

const variants = matrix.flatMap((entry) => [
  { ...entry, assisted: true },
  { ...entry, assisted: false, label: entry.label + ' unassisted', args: [...entry.args, '--unassisted'] },
  {
    ...entry,
    assisted: false,
    muscleOnly: true,
    label: entry.label + ' muscles only',
    args: [...entry.args, '--muscles'],
  },
]);

for (const { label, take, movement, assisted, muscleOnly = false } of variants) {
  test(`${label} physical GLB round-trips every sample`, async () => {
    const core = new Core(wasm);
    const trial = core.simulate(take, { movement, assisted, muscleOnly });
    checkPhysicalFrames(trial);
    if (muscleOnly) {
      assert.equal(trial.firstLimit, undefined);
      const point = trial.frames[0].joints.length - Number(!take.acting);
      const lines = jointTrace(trial, point).trim().split('\n');
      assert.equal(lines.length, steps + 1);
      const last = lines.at(-1).split(',').map(Number);
      assert.deepEqual(last.slice(0, 6), [
        take.species,
        movement,
        Number(take.acting),
        point,
        steps,
        trial.frames[steps].stats.ticks,
      ]);
      near(last[6], trial.frames[steps].duration, 'trace duration');
      assert.deepEqual(last.slice(7), [...trial.frames[steps].drive.slice(-12)]);
    }
    await checkBake(core, trial);
  });
}

// CSV is world space, forward-left-up in metres. WASM joint positions are
// treadmill-relative and Y-up. Its COM statistics remain in native axes.
function checkNative({ frames, take, movement }, args, world = true) {
  // The nonlinear launch projection is sensitive to roundoff in finite
  // differences. Compare its output in metres and newtons per kilogram.
  const freeJump =
    movement !== 0 &&
    (args.includes('--unassisted') ||
      args.includes('--muscles') ||
      (args.includes('--project') && take.physics?.assisted === false));
  const metres = freeJump ? 1e-6 : 1e-8;
  const text = execFileSync(cli, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const lines = text.trimEnd().split(/\r?\n/);
  const header = lines.shift();
  assert.equal(
    header,
    'frame,time_s,point,parent,x_m,y_m,z_m,loaded_pad,mass_kg,prop_kg,com_x,com_y,com_z,floor_x_N,floor_y_N,floor_z_N,guide_N,tracking_m,stretch_m,slip_m_s,contacts',
  );
  const count = frames[0].joints.length + Number(take.acting);
  assert.equal(lines.length, count * frames.length);
  for (const [index, frame] of frames.entries()) {
    for (let i = 0; i < count; i++) {
      const [
        sample,
        seconds,
        label,
        parent,
        x,
        y,
        z,
        pad,
        mass,
        propMass,
        cx,
        cy,
        cz,
        ,
        ,
        force,
        guide,
        error,
        stretch,
        slip,
        contacts,
      ] = lines[index * count + i].split(',');
      assert.equal(+sample, index);
      const joint = frame.joints[i];
      const prop = frame.prop;
      const expected = position(joint ?? frame.joints[prop.joint], frame, index, world, frames.length - 1);
      if (!joint) expected.addScaledVector(prop.axis, prop.length / 2);
      assert.equal(label, joint?.name ?? 'Prop centre');
      assert.equal(+parent, joint?.parent ?? prop.joint);
      // The two solvers can disagree on the first touching pad when the
      // whole ground reaction is below one millionth of body weight.
      const touching = freeJump && Math.max(+force, frame.stats.force) < 1e-6 * +mass * 9.81;
      if (!touching) assert.equal(+pad, Number(joint?.planted ?? false));
      else if (+pad || joint?.planted) assert.ok(joint?.foot && Math.abs(joint.p.y) < metres);
      const actual = new Vector3(+x, +z, -y);
      near(actual.distanceTo(expected), 0, `${label} at frame ${index}`, metres);
      if (i !== 0) continue;
      const s = frame.stats;
      near(+seconds, (index * frame.duration) / (frames.length - 1), 'time');
      near(+mass, s.mass, 'total mass');
      near(+propMass, s.propMass, 'load');
      near(+cx, s.x - (world ? 0 : (frame.travel * index) / (frames.length - 1)), 'COM forward', metres);
      near(+cy, s.y, 'COM lateral', metres);
      near(+cz, s.z, 'COM vertical', metres);
      near(+force, s.force, 'ground load', freeJump ? 1e-4 * s.mass : 1e-5);
      near(+guide, s.guide, 'guide force', 1e-5);
      near(+error, s.error, 'tracking error', metres);
      near(+stretch, s.stretch, 'rod stretch');
      // The new calibrated and kicked launches include transient contacts.
      // Allow one micrometre per second only for those project imports.
      near(+slip, s.slip, 'pad slip', freeJump && args.includes('--project') ? 1e-6 : 1e-8);
      if (!touching) assert.equal(+contacts, frame.joints.filter((j) => j.planted).length);
    }
  }
}

test(
  'all 108 WASM physics clips agree with native CSV',
  {
    skip: !cli && 'Build actionfigure-physics for native parity checks',
  },
  () => {
    const core = new Core(wasm);
    for (const { label, take, movement, args, assisted, muscleOnly = false } of variants) {
      try {
        checkNative(core.simulate(take, { movement, assisted, muscleOnly }), args);
      } catch (error) {
        throw new Error(`${label} parity failed`, { cause: error });
      }
    }
  },
);

test(
  'Portable physical projects replay authored keys, speed, gravity and treadmill in the native worker',
  { skip: !cli },
  async () => {
    const folder = mkdtempSync('build/portable-');
    const clip = folder + '/Baked 力.glb';
    const path = folder + '/Rig 力.af.json';
    const core = new Core(wasm);
    try {
      for (const { take, movement } of matrix) {
        core.load(take);
        const head = core.sample(0).joints.findIndex((joint) => joint.name === 'Head');
        assert.ok(head > 0);
        const project = {
          ...take,
          speed: movement ? 1 : 0.9,
          travel: movement !== 0,
          keys: movement
            ? []
            : [
                { joint: head, step: 40, degrees: [0, 1, 0] },
                { joint: head, step: 75, degrees: [-0.25, 0.25, 0.5] },
              ],
          muscles: core.anatomy(take.species).muscles,
          physics: {
            ...defaults,
            movement,
            load: 1.05,
            kick: 0.005,
            gravity: movement ? 9.81 : 9.75,
            assisted: false,
            muscleOnly: true,
            cycles: movement ? 1 : 2,
            condition: { point: 5, channel: 4, scale: 0.95, responseMs: 1.95 },
          },
        };
        if (!movement) {
          const keys = [
            { joint: 1, step: 40, degrees: [0, 0.04, 0] },
            { joint: 1, step: 75, degrees: [-0.01, 0.01, 0.02] },
          ];
          const anchored = core.simulate({ ...project, keys });
          assert.deepEqual(anchored.take.keys, keys);
          for (const frame of anchored.frames.slice(1)) {
            assert.equal(frame.stats.guide, 0);
            assert.equal(frame.stats.motorWork, 0);
            assert.ok(frame.joints.some((joint) => joint.planted));
            assert.ok(frame.joints.every((j) => j.p.y >= -1e-8));
          }
          writeFileSync(path, JSON.stringify(anchored.take));
          checkNative(anchored, ['--project', path, '--bake'], false);
          await checkBake(core, anchored);
        }
        const trial = core.simulate(project);
        writeFileSync(path, JSON.stringify(trial.take));
        checkNative(trial, ['--project', path, '--bake'], project.travel);
        assert.equal(execFileSync(cli, ['--project', path, '--glb', clip]).length, 0);
        await checkBake(core, trial, new Uint8Array(readFileSync(clip)));
        if (!project.travel) checkNative(trial, ['--project', path]);
        const trace = execFileSync(cli, ['--project', path, '--trace', '5'], { encoding: 'utf8' })
          .trim()
          .split(/\r?\n/);
        const reference = jointTrace(trial, 5).trim().split(/\r?\n/);
        assert.equal(trace.length, reference.length);
        assert.equal(trace[0], reference[0]);
        for (let i = 1; i < trace.length; ++i) {
          const a = trace[i].split(',').map(Number),
            b = reference[i].split(',').map(Number);
          assert.deepEqual(a.slice(0, 6), b.slice(0, 6));
          near(a[6], b[6], 'time', 1e-12);
          for (let k = 7; k < 19; ++k)
            near(a[k], b[k], 'project channel', k % 2 ? 2e-6 : 1e-4 * trial.frames[0].stats.mass);
        }
      }
      const saved = readFileSync(path);
      assert.equal(spawnSync(cli, ['--project', path, '--glb', path]).status, 2);
      assert.deepEqual(saved, readFileSync(path));
      const accepted = readFileSync(clip);
      writeFileSync(path, '{}');
      assert.equal(spawnSync(cli, ['--project', path, '--glb', clip]).status, 2);
      assert.deepEqual(accepted, readFileSync(clip));
      for (const patch of [
        { acting: 1 },
        { version: 1.2 },
        { travel: null },
        { speed: 0 },
        { species: 6 },
        { physics: { ...defaults, gravity: 30.01 } },
        { physics: { ...defaults, movement: 1, gravity: 8 } },
        { physics: { ...defaults, muscleOnly: 1 } },
        { physics: { ...defaults, kick: true } },
        { physics: { ...defaults, cycles: 1.5 } },
        { physics: { ...defaults, condition: { point: 0, channel: -1, scale: 1, responseMs: 2 } } },
        { keys: [{ joint: 1, step: 0, degrees: [0, 0, 180.01] }] },
      ]) {
        const data = { ...fresh(), ...patch };
        assert.throws(() => core.load(data));
        writeFileSync(path, JSON.stringify(data));
        const result = spawnSync(cli, ['--project', path], { encoding: 'utf8' });
        assert.equal(result.status, 2);
        assert.equal(result.stdout, '');
      }
    } finally {
      if (existsSync(clip)) unlinkSync(clip);
      if (existsSync(path)) unlinkSync(path);
      rmdirSync(folder);
    }
  },
);

// A small difference at startup can grow for hundreds of ticks after a push.
// Use the original project for both readers, including the exact binary64
// boundary speeds and the sign of the mass-scaled lateral impulse.
function disturbedWalks(core, take) {
  const duration = [1.08, 1.38, 1.66, 0.94, 1.86, 2.12][take.species];
  const muscles = core.anatomy(take.species).muscles;
  const base = keyedWalk({ ...take, muscles });
  const weakened = {
    capacity: 1.013,
    condition: { point: 3, channel: 2, scale: 0.993157458, responseMs: 2.0005 },
  };
  const walk = (kick, speed, cycles, load, drive = 'muscles', overrides = {}) => ({
    ...base,
    speed,
    keys: speed === 1 ? [] : base.keys,
    physics: {
      ...defaults,
      assisted: drive === 'guided',
      muscleOnly: drive === 'muscles',
      kick: take.acting ? kick : -kick,
      load,
      cycles,
      ...overrides,
    },
  });
  return [
    walk(0.3, 1, 1, 1, 'guided'),
    walk(-0.3, 1, 1, 1, 'motors'),
    walk(0.3, 1, 1, 1),
    walk(-0.00312512345678921, 0.935, 5, 1.0231, 'muscles', weakened),
    walk(0.005000000000000003, 0.465, 3, 2),
    walk(-0.18784185720247584, duration / 1.5, 1, 1.131),
    walk(0.071, 2, 1, 0.1, 'guided'),
    walk(-0.131, 2, 1, 1, 'motors'),
    walk(0.112, 1.4379, 2, 1.01, 'muscles', weakened),
    walk(-0.103, 0.77777, 4, 1.4891),
  ];
}

test('Disturbed WASM walks match the native solver through the final stride', { skip: !cli }, async (t) => {
  const folder = mkdtempSync('build/disturbed-');
  const path = folder + '/take.af.json';
  const core = new Core(wasm);
  try {
    for (const { take, movement, label } of matrix) {
      if (movement) continue;
      for (const project of disturbedWalks(core, take)) {
        const { kick, cycles, muscleOnly, assisted } = project.physics;
        const drive = assisted ? 'guided' : muscleOnly ? 'muscles' : 'motors';
        await t.test(`${label}, ${drive}, ${cycles} × ${project.speed}, kick ${kick}`, () => {
          const text = JSON.stringify(project);
          writeFileSync(path, text);
          const trial = core.simulate(JSON.parse(text));
          assert.equal(trial.frames.length, steps * cycles + 1);
          if (muscleOnly) {
            // A fallen body can still complete a run with perfect cross-host
            // agreement. Require support and height through the disturbance.
            // A toe can carry the load even with the heel unplanted.
            const start = trial.frames[0].stats;
            for (const { stats } of trial.frames.slice(1)) {
              assert.equal(stats.guide, 0);
              assert.equal(stats.motorWork, 0);
              assert.ok(stats.force > 0 && stats.z > 0.85 * start.z, 'lost upright support');
            }
            if (cycles > 1) {
              const last = trial.frames.at(-1);
              const previous = trial.frames.at(-steps - 1);
              near(last.stats.z / start.z, 1, 'recovered height', 0.05);
              const advance = last.stats.x - previous.stats.x;
              near(advance / (last.travel / cycles), 1, 'last stride after kick', 0.08);
            }
          }
          checkNative(trial, ['--project', path]);
        });
      }
    }
  } finally {
    if (existsSync(path)) unlinkSync(path);
    rmdirSync(folder);
  }
});

test('Keyed toe lift survives a spine edit in native and Studio muscle walks', { skip: !cli }, async () => {
  const folder = mkdtempSync('build/toe-');
  const path = folder + '/lift.af.json';
  const core = new Core(wasm);
  try {
    for (const { take, movement } of matrix) {
      if (movement) continue;
      const data = keyedWalk({
        ...take,
        physics: { ...defaults, assisted: false, muscleOnly: true },
        muscles: core.anatomy(take.species).muscles,
      });
      const trial = core.simulate(data);
      const { joints } = trial.frames[88];
      const axis = joints[7].p.clone().sub(joints[6].p).normalize();
      near((Math.asin(axis.y) * 180) / Math.PI, 10, 'toe lift', 2);
      assert.ok(trial.frames.slice(1).every((f) => f.joints.some((j) => j.planted)));
      writeFileSync(path, JSON.stringify(data));
      checkNative(trial, ['--project', path], true);
      await checkBake(core, trial);
      const down = [{ joint: 7, step: 0, degrees: [0, 4, 0] }];
      assert.throws(() => core.simulate({ ...data, keys: down }));
    }
  } finally {
    if (existsSync(path)) unlinkSync(path);
    rmdirSync(folder);
  }
});

test('Native joint traces agree with Studio for limbs and grips', { skip: !cli }, () => {
  const core = new Core(wasm);
  for (const { label, take, movement, args } of matrix) {
    for (const cycles of movement ? [1] : [1, 5]) {
      const trial = core.simulate(take, { movement, assisted: false, muscleOnly: true, cycles });
      const first = trial.frames[0];
      const point = take.acting ? first.joints.length : 5;
      const command = [...args, '--muscles', '--trace', String(point)];
      if (cycles > 1) command.push('--cycles', String(cycles));
      const native = execFileSync(cli, command, { encoding: 'utf8' }).trim().split(/\r?\n/);
      const web = jointTrace(trial, point).trim().split(/\r?\n/);
      assert.equal(native.shift(), web.shift());
      assert.equal(native.length, steps * cycles);
      assert.equal(native.length, web.length);
      for (const [index, row] of native.entries()) {
        const a = row.split(',').map(Number);
        const b = web[index].split(',').map(Number);
        assert.equal(a.length, 19);
        assert.deepEqual(a.slice(0, 6), b.slice(0, 6));
        near(a[6], b[6], 'elapsed seconds', 1e-12);
        for (let i = 7; i < 19; i++) {
          // Compare tension in N/kg to allow for different body sizes.
          near(a[i], b[i], label + ' channel ' + i, i % 2 ? 2e-6 : 1e-4 * first.stats.mass);
        }
      }
    }
  }
});

test('Drive export rejects malformed samples, incomplete trials and unavailable points', () => {
  const core = new Core(wasm);
  const trial = core.simulate(fresh(), { assisted: false, muscleOnly: true });
  const last = trial.frames.at(-1);
  for (const ticks of [steps, 100 * steps]) {
    const frames = trial.frames.map((f) => ({ ...f, stats: { ...f.stats, ticks } }));
    assert.throws(() => jointTrace({ ...trial, frames }, 1));
  }
  for (const change of [
    { cycles: 2 },
    { muscleOnly: false },
    { movement: -1 },
    { frames: trial.frames.slice(1) },
  ])
    assert.throws(() => jointTrace({ ...trial, ...change }, 1));
  for (const [field, key, value] of [
    [last.stats, 'ticks', 1],
    [last.stats, 'routes', 0],
    [last, 'duration', 1000],
    [last.drive, 0, NaN],
    [last.drive, 0, 1.001],
    [last.drive, 1, Infinity],
    [last.drive, 1, -0.1],
  ]) {
    const saved = field[key];
    field[key] = value;
    assert.throws(() => jointTrace(trial, 1));
    field[key] = saved;
  }
  if (!cli) return;
  const zero = execFileSync(
    cli,
    ['human', 'walk', '--muscles', '--prop', '--condition', '16', '5', '-0', '2', '--trace', '16'],
    { encoding: 'utf8' },
  );
  assert.doesNotMatch(zero, /,-/);
  assert.ok(
    zero
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .every((line) => line.endsWith(',0,0')),
  );
  const grip = String(last.joints.length);
  for (const flags of [
    ['--trace', '5'],
    ['--unassisted', '--trace', '1'],
    ...['0', '-1', '1.5', '1e1', '81', grip, '', '4294967297'].map((point) => [
      '--muscles',
      '--trace',
      point,
    ]),
    ['--muscles', '--trace', '1', '--trace', '1'],
    ['--muscles', '--trace'],
  ]) {
    const result = spawnSync(cli, ['human', 'walk', ...flags], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
  }
});

const continuous = { ...defaults, assisted: false, muscleOnly: true, cycles: 5 };
for (const { take, movement, args, label } of matrix) {
  if (movement) continue;
  test(label + ' five continuous muscle cycles retain every sample in GLB and drive CSV', async () => {
    const core = new Core(wasm);
    const input = { ...take, physics: continuous };
    const trial = core.simulate(input);
    assert.equal(trial.cycles, 5);
    assert.equal(trial.firstLimit, undefined);
    checkPhysicalFrames(trial);
    const single = core.simulate(take, { ...continuous, cycles: 1 });
    const first = trial.frames[0],
      last = trial.frames.at(-1);
    assert.equal(last.duration, single.frames[0].duration * trial.cycles);
    assert.equal(last.travel, single.frames[0].travel * trial.cycles);
    assert.equal(last.stats.ticks, single.frames[0].stats.ticks * trial.cycles);
    near(last.stats.x - first.stats.x, last.travel, 'world displacement', 0.02);
    near(last.joints[0].p.x, first.joints[0].p.x, 'treadmill displacement', 0.02);
    assert.deepEqual(trial.frames[steps].drive, single.frames[steps].drive);
    assert.notDeepEqual(trial.frames[steps + 1].drive, single.frames[1].drive);
    const point = first.joints.length - Number(!take.acting);
    const trace = jointTrace(trial, point).trim().split('\n');
    assert.equal(trace.length, 601);
    for (let i = 1; i < trace.length; i++) {
      const row = trace[i].split(',').map(Number);
      assert.equal(row[4], i);
      assert.equal(row[5], (last.stats.ticks * i) / 600);
      near(row[6], (last.duration * i) / 600, 'drive sample time');
      assert.deepEqual(row.slice(7), [...trial.frames[i].drive.slice(-12)]);
    }
    await checkBake(core, trial);
    if (cli) checkNative(trial, [...args, '--muscles', '--cycles', '5']);
  });
}

test('Keyed and retimed walks carry authored activation across seams', async () => {
  const core = new Core(wasm);
  const muscles = core.anatomy(0).muscles;
  Object.assign(muscles[0], { onset: 0.55, release: 1, activationTime: 0.15 });
  const data = {
    ...fresh(),
    speed: 0.75,
    acting: true,
    muscles,
    keys: [{ joint: 20, step: 40, degrees: [0, 2, 0] }], // Sword hand
    physics: { ...continuous, cycles: 3 },
  };
  const trial = core.simulate(data);
  const restored = core.load(JSON.parse(JSON.stringify(trial.take)));
  assert.equal(restored.physics.cycles, 3);
  assert.deepEqual(restored.keys, data.keys);
  const frames = trial.frames;
  assert.equal(frames.length, 361);
  const unkeyed = core.simulate({ ...data, keys: [] });
  for (const sample of [40, 160, 280]) {
    assert.ok(frames[sample].prop.axis.distanceTo(unkeyed.frames[sample].prop.axis) > 0.01);
  }
  let activation = 0;
  const dt = frames[0].duration / 360;
  for (let i = 1; i < frames.length; i++) {
    const command = (i - 1) % steps >= 66 ? muscles[0].excitation : 0;
    activation = command + (activation - command) * Math.exp(-dt / muscles[0].activationTime);
    near(frames[i].muscles[0].activation, activation, 'continuous activation', 1e-11);
  }
  const worker = restoreVectors(structuredClone(trial));
  assert.deepEqual(worker.frames.at(-1), frames.at(-1));
  await checkBake(core, worker);
  assert.throws(() => bake(core, data, { ...trial, cycles: 2 }));
  assert.throws(() => bake(core, data, { ...trial, frames: frames.slice(0, 121) }));
  assert.throws(() => bake(core, { ...data, physics: continuous }, trial));
});

test('Cycle count is bounded, walk-only and omitted for legacy trials', () => {
  const core = new Core(wasm);
  const loaded = core.load({ ...fresh(), physics: { ...continuous, cycles: 1 } });
  assert.equal('cycles' in loaded.physics, false);
  const before = core.sample(0.25);
  for (const patch of [
    { cycles: 0 },
    { cycles: -1 },
    { cycles: 1.5 },
    { cycles: 6 },
    { cycles: Infinity },
    { cycles: '2' },
    { cycles: null },
    { movement: 1 },
    { movement: 2 },
    { muscleOnly: false },
    { muscleOnly: false, assisted: true },
  ]) {
    const physics = { ...continuous, ...patch };
    assert.throws(() => core.load({ ...fresh(1), physics }));
    assert.throws(() => core.simulate(fresh(1), physics));
    assert.deepEqual(core.sample(0.25), before);
  }
});

test('reducing installed tension limits recruitment and survives a project round trip', () => {
  const core = new Core(wasm);
  const take = { ...fresh(), acting: true };
  const drive = { assisted: false, muscleOnly: true };
  const normal = core.simulate(take, drive);
  const physics = { ...drive, capacity: 0.2, movement: 0, friction: 0.8, load: 1, kick: 0, strength: 1 };
  const project = core.load({ ...take, physics });
  const limited = core.simulate(project);
  const reloaded = core.load(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(reloaded.physics, { ...physics, gravity: 9.81 });
  assert.deepEqual(core.simulate(reloaded), limited);
  assert.ok(limited.frames.some(({ stats }) => stats.saturated > 0));
  assert.ok(limited.frames.every(({ stats }) => stats.peakTension <= 0.2 * 8 * 9.81 * 75 + 1e-8));
  const peakError = ({ frames }) => Math.max(...frames.map(({ stats }) => stats.error));
  assert.ok(peakError(limited) > peakError(normal) + 0.01);
  const passive = core.simulate(take, { ...drive, capacity: 0 });
  assert.ok(peakError(passive) > 0.5);
  for (const { stats } of passive.frames) {
    assert.equal(stats.guide, 0);
    assert.equal(stats.motorWork, 0);
    assert.equal(stats.locomotorWork, 0);
    assert.equal(stats.peakTension, 0);
  }
  assert.throws(() => bake(core, { ...project, physics: { ...physics, capacity: 1 } }, limited));
  if (cli) checkNative(limited, ['human', 'walk', '--prop', '--muscles', '--capacity', '0.2']);
});

test('unassisted trajectories complete with zero guide and bounded fixed rates', () => {
  const core = new Core(wasm);
  for (const { take, movement } of matrix)
    for (const kick of [0, 0.1]) {
      const { frames } = core.simulate(take, { movement, kick, assisted: false });
      const { ticks } = frames[0].stats;
      assert.equal(ticks % steps, 0);
      assert.ok(ticks / frames[0].duration >= 240 - 1e-7 && ticks / frames[0].duration <= 2000);
      for (const { stats } of frames) {
        assert.equal(stats.ticks, ticks);
        assert.equal(stats.guide, 0);
        assert.ok(Number.isFinite(stats.error) && stats.stretch <= 1e-6);
      }
    }
});

test('worker copies retain keyed load, kick and retimed in-place motion', async () => {
  const core = new Core(wasm);
  const take = { ...fresh(), acting: true, speed: 0.75 };
  const base = core.simulate(take);
  const hand = base.frames[0].prop.joint;
  take.keys.push({ joint: hand, step: 40, degrees: [0, 10, 0] });
  const trial = core.simulate(take, { kick: 0.1, load: 1.5 });
  near(trial.frames[0].stats.propMass, base.frames[0].stats.propMass * 1.5, 'edited load');
  assert.ok(trial.frames[0].prop.axis.distanceTo(base.frames[0].prop.axis) > 0.05);
  const copy = restoreVectors(structuredClone(trial));
  assert.deepEqual(copy, trial);
  const unperturbed = core.simulate(take, { load: 1.5 });
  assert.deepEqual(copy.frames[29], unperturbed.frames[29]);
  assert.ok(copy.frames[30].stats.y > unperturbed.frames[30].stats.y);
  await checkBake(core, copy);
});

test('invalid physics requests and stale bakes cannot corrupt a completed trial', () => {
  const core = new Core(wasm);
  const take = { ...fresh(5), acting: true };
  const trial = core.simulate(take);
  const original = structuredClone(trial);
  for (const bad of [
    { movement: -1 },
    { movement: 3 },
    { movement: 1.5 },
    { assisted: 1 },
    { muscleOnly: 1 },
    { muscleOnly: true, assisted: true },
    { capacity: 1.2 },
    { muscleOnly: true, assisted: false, capacity: Infinity },
    { muscleOnly: true, assisted: false, capacity: -0.1 },
    { muscleOnly: true, assisted: false, capacity: 2.1 },
    { strength: NaN },
    { strength: 2.01 },
    { strength: -1 },
    { friction: Infinity },
    { friction: -0.1 },
    { friction: 2.01 },
    { load: 0.09 },
    { load: 5.01 },
    { kick: -0.31 },
    { kick: 0.31 },
  ])
    assert.throws(() => core.simulate(take, bad));
  for (const preview of ['muscles', 'physics']) {
    const draft = { ...take, speed: 0.8, physics: { ...defaults, movement: 1 } };
    assert.throws(() => core.load({ ...draft, preview }), /Jumps need/);
    assert.equal(core.load(draft).speed, 0.8);
  }
  assert.throws(() => core.simulate({ ...take, speed: 0.8 }, { movement: 1 }));
  assert.throws(() =>
    core.simulate({ ...take, keys: [{ joint: 2, step: 1, degrees: [0, 0, 0] }] }, { movement: 2 }),
  );
  assert.throws(() => bake(core, { ...take, action: 0.4 }, trial));
  assert.throws(() => bake(core, take, { ...trial, frames: trial.frames.slice(1) }));
  assert.deepEqual(structuredClone(trial), original);
  assert.deepEqual(core.simulate(take), trial);
});

test('physics project inputs are checked before replacing a loaded revision', () => {
  const core = new Core(wasm);
  const data = {
    ...fresh(1),
    acting: true,
    physics: { movement: 1, friction: 0.8, strength: 1, assisted: true, kick: 0, load: 1 },
  };
  const active = core.load(data);
  assert.equal(active.physics.muscleOnly, false);
  assert.equal(active.physics.capacity, 1);
  const before = core.sample(0.5);
  for (const physics of [
    false,
    null,
    [],
    {},
    { ...data.physics, strength: 2.2 },
    { ...data.physics, gravity: 0 },
    ...[-1, 30.01, NaN, '9.81', null].map((gravity) => ({ ...data.physics, movement: 0, gravity })),
    { ...data.physics, kick: NaN },
    { ...data.physics, muscleOnly: true },
    { ...data.physics, muscleOnly: true, assisted: false, capacity: null },
  ])
    assert.throws(() => core.load({ ...fresh(0), physics }));
  assert.throws(() => core.simulate({ ...fresh(0), speed: 2 }, { movement: 2 }));
  assert.deepEqual(core.sample(0.5), before);
  assert.equal(core.simulate(active).movement, 1);
});
