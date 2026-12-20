// From the repository root after building WASM, native CLI and Godot:
// node scripts/check-walk-parity.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { disturbedWalks } from './disturbed-walks.mjs';

const { values: options } = parseArgs({
  options: {
    godot: { type: 'string', default: 'build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe' },
    project: { type: 'string', default: 'build/godot-player/live' },
    native: { type: 'string', default: 'build/native/Release/actionfigure-physics.exe' },
    wasm: { type: 'string', default: 'build/studio.wasm' },
    output: { type: 'string', default: 'build' },
    captures: { type: 'string' },
  },
});
// Each invocation has isolated inputs and binary samples. Keep a failing run for diagnosis.
const core = new Core(readFileSync(options.wasm));
const folder = mkdtempSync(resolve(options.output, 'walk-parity-'));
const cases = [];
for (const species of rigs.keys()) {
  for (const acting of [false, true]) {
    const take = { ...fresh(species), acting, travel: true };
    const projects = options.captures
      ? [JSON.parse(readFileSync(join(options.captures, cases.length + '.af.json'), 'utf8'))]
      : disturbedWalks(core, take);
    for (const project of projects) {
      if (options.captures) {
        assert.equal(project.species, species);
        assert.equal(project.acting, acting);
        assert.ok(project.keys.length && project.preview === 'physics');
      }
      const stem = join(folder, String(cases.length));
      writeFileSync(stem + '.af.json', JSON.stringify(project));
      cases.push(stem);
    }
  }
}
if (options.captures) {
  const raised = JSON.parse(readFileSync(join(options.captures, 'ArmRaise.af.json'), 'utf8'));
  assert.equal(raised.keys.length, 96);
  for (const acting of [false, true]) {
    const stem = join(folder, String(cases.length));
    writeFileSync(stem + '.af.json', JSON.stringify({ ...raised, acting }));
    cases.push(stem);
  }
}
assert.equal(cases.length, options.captures ? 14 : 120);
console.log('Walk parity inputs:', folder);
const script = fileURLToPath(new URL('../hosts/godot/check-walk-parity.gd', import.meta.url));
const output = execFileSync(
  resolve(options.godot),
  [
    '--headless',
    '--path',
    resolve(options.project),
    '--quit-after',
    '30',
    '--log-file',
    join(folder, 'godot.log'),
    '--script',
    script,
    '--',
    folder.replaceAll('\\', '/'),
    ...(options.captures ? ['--captures'] : []),
  ],
  { encoding: 'utf8', timeout: 300000, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
);
const summary = output.match(/^AF_GODOT_DISTURBED_OK variants=(\d+) mesh_midpoint_m=[0-9.]+/m);
assert.equal(Number(summary?.[1]), cases.length);
assert.ok(summary, 'Godot did not finish the project, stage and live take comparisons');
console.log(summary[0]);

// Native CSV and AFBody history are forward, left, up in world space.
// Restore the treadmill-relative WASM poses and map their Y-up basis.
// WASM exposes only the vertical component of the ground reaction.
const bounds = {
  native_m: 1e-8,
  wasm_m: 1e-8,
  prop_m: 1e-8,
  com_m: 1e-8,
  time_s: 1e-8,
  force_N: 1e-5,
  guide_N: 1e-5,
  tracking_m: 1e-8,
  stretch_m: 1e-8,
  slip_mps: 1e-8,
  mass_kg: 1e-8,
};
const peaks = Object.fromEntries(Object.keys(bounds).map((name) => [name, 0]));
const totals = { frames: 0, ticks: 0, points: 0, props: 0, pads: 0 };
const csvHeader =
  'frame,time_s,point,parent,x_m,y_m,z_m,loaded_pad,mass_kg,prop_kg,com_x,com_y,com_z,floor_x_N,floor_y_N,floor_z_N,guide_N,tracking_m,stretch_m,slip_m_s,contacts';

function check(metric, delta, at) {
  const error = Math.abs(delta);
  if (!(error <= bounds[metric]))
    throw new Error(`${at}: ${metric} error ${error} exceeds ${bounds[metric]}`);
  peaks[metric] = Math.max(peaks[metric], error);
}

function checkFrame(row, csv, stats, dt, at) {
  const [tick, x, y, z, fx, fy, fz, contacts, force, guide, tracking, stretch, slip] = row;
  check('time_s', tick * dt - csv[1], at);
  check('mass_kg', stats.mass - csv[8], at);
  check('mass_kg', stats.propMass - csv[9], at);
  check('com_m', Math.hypot(x - csv[10], y - csv[11], z - csv[12]), at);
  check('com_m', Math.hypot(x - stats.x, y - stats.y, z - stats.z), at);
  check('force_N', Math.hypot(fx - csv[13], fy - csv[14], fz - csv[15]), at);
  check('force_N', fz - stats.force, at);
  assert.equal(force, fz, at);
  assert.equal(contacts, +csv[20], at);
  for (const [metric, value, native, web] of [
    ['guide_N', guide, csv[16], stats.guide],
    ['tracking_m', tracking, csv[17], stats.error],
    ['stretch_m', stretch, csv[18], stats.stretch],
    ['slip_mps', slip, csv[19], stats.slip],
  ]) {
    check(metric, value - native, at);
    check(metric, value - web, at);
  }
}

function compare(stem) {
  const file = stem + '.af.json';
  const project = JSON.parse(readFileSync(file, 'utf8'));
  const { frames, cycles } = core.simulate(project);
  const count = frames[0].joints.length + Number(project.acting);
  const csv = execFileSync(resolve(options.native), ['--project', file], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 60000,
    windowsHide: true,
  })
    .trimEnd()
    .split(/\r?\n/);
  assert.equal(csv.shift(), csvHeader);
  assert.equal(cycles, project.physics.cycles ?? 1);
  assert.equal(frames.length, cycles * steps + 1);
  assert.equal(csv.length, frames.length * count);
  // See check-walk-parity.gd _sample for the row layout.
  const width = 13 + 6 * count;
  const bytes = readFileSync(stem + '.samples');
  assert.equal(bytes.byteLength, 8 * (4 + frames.length * width));
  const values = new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8);
  const [ticks, dt, kick, mass] = values;
  assert.ok(Number.isSafeInteger(ticks) && ticks > 0 && dt > 0, stem);
  assert.equal(ticks, frames[0].stats.ticks);
  assert.equal(kick, project.physics.kick);
  assert.equal(ticks % (cycles * steps), 0);
  check('time_s', ticks * dt - frames[0].duration, stem);
  check('mass_kg', mass - frames[0].stats.mass, stem);
  totals.ticks += ticks;
  for (const [index, frame] of frames.entries()) {
    const start = 4 + index * width;
    const row = values.subarray(start, start + width);
    const at = stem + ' sample ' + index;
    assert.equal(row[0], (index * ticks) / (frames.length - 1), at);
    const travel = (frame.travel * index) / (frames.length - 1);
    let pads = 0;
    const ground = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      const fields = csv[index * count + i].split(',');
      assert.equal(fields.length, 21, at);
      assert.equal(+fields[0], index, at);
      if (!i) checkFrame(row, fields, frame.stats, dt, at);
      const joint = frame.joints[i];
      assert.equal(fields[2], joint?.name ?? 'Prop centre', at);
      assert.equal(+fields[3], joint?.parent ?? frame.prop.joint, at);
      const j = 13 + 3 * i;
      const k = j + 3 * count;
      const loaded = row[k + 2] > 1e-10;
      for (let axis = 0; axis < 3; axis++) {
        const impulse = row[k + axis];
        assert.ok(Number.isFinite(impulse), at);
        if (loaded) ground[axis] += impulse / dt;
      }
      const planted = joint?.foot && loaded ? 1 : 0;
      assert.equal(planted, +fields[7], at);
      assert.equal(planted, Number(joint?.planted ?? false), at);
      pads += planted;
      const expected = (joint ?? frame.joints[frame.prop.joint]).p.clone();
      if (!joint) {
        expected.addScaledVector(frame.prop.axis, frame.prop.length / 2);
        totals.props++;
      }
      const x = row[j];
      const y = row[j + 1];
      const z = row[j + 2];
      const native = Math.hypot(x - fields[4], y - fields[5], z - fields[6]);
      const wasm = Math.hypot(x - (expected.x + travel), y + expected.z, z - expected.y);
      check('native_m', native, at);
      check('wasm_m', wasm, at);
      if (!joint) check('prop_m', Math.max(native, wasm), at);
    }
    for (let axis = 0; axis < 3; axis++) check('force_N', ground[axis] - row[4 + axis], at);
    assert.equal(pads, row[7], at);
    totals.points += count;
    totals.pads += pads;
    totals.frames++;
  }
}

for (const stem of cases) compare(stem);
if (options.captures) {
  assert.equal(totals.frames, 1694);
  assert.equal(totals.props, 847);
} else {
  assert.equal(totals.frames, 28920);
  assert.equal(totals.points, 1065220);
  assert.equal(totals.props, 14460);
}
console.log('AF_WALK_PARITY_OK variants=' + cases.length, JSON.stringify({ ...totals, ...peaks }));
for (const stem of cases) {
  unlinkSync(stem + '.af.json');
  unlinkSync(stem + '.samples');
}
unlinkSync(join(folder, 'godot.log'));
rmdirSync(folder);
