import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';

const wasm = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const exe = process.platform === 'win32' ? 'actionfigure-physics.exe' : 'actionfigure-physics';
const cli = ['Release/', '']
  .map((dir) => fileURLToPath(new URL(`../build/native/${dir}${exe}`, import.meta.url)))
  .find(existsSync);

for (const [species, [name, prop]] of rigs.entries()) {
  for (const acting of [false, true]) {
    test(`${name} ${acting ? prop : 'empty'} reports floor peaks between samples`, () => {
      const core = new Core(wasm);
      const take = { ...fresh(species), acting };
      const walks = { ...defaults, assisted: false, muscleOnly: true, cycles: 2 };
      for (const options of [defaults, { ...defaults, movement: 1 }, { ...defaults, movement: 2 }, walks]) {
        const { frames, floorPeak: peak } = core.simulate(take, options);
        const { ticks } = frames[0].stats;
        const { duration } = frames[0];
        const stride = ticks / (frames.length - 1);
        assert.equal(frames.length, steps * (options.cycles ?? 1) + 1);
        assert.ok(Number.isInteger(stride));
        assert.ok(Number.isInteger(peak.tick) && peak.tick > 0 && peak.tick <= ticks);
        assert.ok(Math.abs(peak.seconds - (duration * peak.tick) / ticks) < 1e-12);
        const sampled = Math.max(...frames.map((frame) => frame.stats.force));
        assert.ok(Number.isFinite(peak.forceN) && peak.forceN >= sampled);
        if (peak.tick % stride === 0) assert.equal(frames[peak.tick / stride].stats.force, peak.forceN);
        if (!species && !acting && options === defaults) assert.ok(peak.forceN > sampled);
        if (!cli) continue;
        const args = [name.toLowerCase(), ['walk', 'jump', 'leap'][options.movement], '--floor-peak'];
        if (acting) args.push('--prop');
        if (options.muscleOnly) args.push('--muscles', '--cycles', '2');
        const native = JSON.parse(execFileSync(cli, args, { encoding: 'utf8' }));
        assert.equal(native.ticks, ticks);
        assert.equal(native.tick, peak.tick);
        assert.ok(Math.abs(native.duration - duration) < 1e-12);
        assert.ok(Math.abs(native.seconds - peak.seconds) < 1e-12);
        // Powered launches use the same finite-difference projection in all drive modes.
        const tolerance = options.movement ? 1e-4 * frames[0].stats.mass : 1e-5;
        assert.ok(Math.abs(native.forceN - peak.forceN) <= tolerance, args.join(' '));
      }
    });
  }
}

test('A peak report cannot share stdout with a drive trace', { skip: !cli }, () => {
  for (const args of [
    ['--floor-peak', '--floor-peak'],
    ['--floor-peak', '--trace', '1'],
    ['--trace', '1', '--floor-peak'],
  ]) {
    const result = spawnSync(cli, ['human', 'walk', '--muscles', ...args]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout.length, 0);
  }
});
