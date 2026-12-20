import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Core, steps } from '../apps/studio/core.js';

const exe = 'actionfigure-scenarios' + (process.platform === 'win32' ? '.exe' : '');
const cli = ['Release/', '']
  .map((dir) => fileURLToPath(new URL('../build/native/' + dir + exe, import.meta.url)))
  .find(existsSync);
const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));

test('invalid experiment inputs never publish a partial trace', () => {
  const saved = core.experiment(0, 3);
  for (const input of [
    [-1, 0],
    [0, 6],
    [1, 0.0 / 0],
    [2, 4],
    [3, 9],
    [4, Infinity],
    [5, 0],
    [0.5, 1],
  ])
    assert.throws(() => core.experiment(...input));
  assert.deepEqual(saved, core.experiment(0, 3));
});

for (const [kind, [name, values]] of [
  ['catch', [0, 0.05, 1, 3, 5]],
  ['door', [0, 30, 50, 90, 100]],
  ['reach', [0, 0.5, 1, 2, 3]],
  ['strap', [10, 14.5, 15, 25, 44.5, 45, 60]],
  ['cape', [0, 0.1, 1, 4, 8, 10]],
].entries()) {
  test(
    name + ' matches native and WebAssembly across all channels',
    { skip: !cli && 'Build actionfigure-scenarios first' },
    () => {
      for (const value of values) {
        const { seconds, columns } = core.experiment(kind, value);
        const rows = execFileSync(cli, [name, String(value)], { encoding: 'utf8' })
          .trim()
          .split(/\r?\n/)
          .slice(1);
        assert.equal(rows.length, steps + 1);
        rows.forEach((row, index) => {
          const data = row.split(',').map(Number);
          assert.equal(data.length, 4);
          const actual = [(index * seconds) / steps, ...columns.map((c) => c[index])];
          data.forEach((v, j) =>
            assert.ok(Math.abs(v - actual[j]) < 1e-9, name + ' sample ' + index + ' column ' + j),
          );
        });
      }
    },
  );
}
