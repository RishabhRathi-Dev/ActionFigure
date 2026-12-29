import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pagesBase } from '../scripts/pages-base.mjs';

test('Reject invalid release metadata before invoking the compiler', () => {
  const result = spawnSync(process.execPath, ['scripts/build-studio.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, STUDIO_REVISION: '"><script>', WASI_SDK_PATH: 'missing-sdk' },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /STUDIO_REVISION must be a full Git commit ID/);
});

test('Pages bases accept a domain root or a single repository name', () => {
  assert.equal(pagesBase(''), '/');
  assert.equal(pagesBase('/'), '/');
  assert.equal(pagesBase('/ActionFigure'), '/ActionFigure/');
  assert.equal(pagesBase('/My.Project-1_/'), '/My.Project-1_/');
  for (const path of ['//other.test', 'relative', '/a/b', '/..', '/./', '/%2f', '/x?y', '/x#top', '/"><a>'])
    assert.throws(() => pagesBase(path), /PAGES_BASE_PATH/);
});

test('Pages requires a built editor and refuses to overwrite a folder containing a recording', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'actionfigure-pages-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'scripts'));
  for (const file of ['build-pages.mjs', 'pages-base.mjs'])
    await copyFile(new URL('../scripts/' + file, import.meta.url), join(root, 'scripts', file));
  const stage = () =>
    spawnSync(process.execPath, ['scripts/build-pages.mjs'], { cwd: root, encoding: 'utf8' });
  const editor = join(root, 'ActionFigure.html');
  const output = join(root, 'dist', 'pages');
  const extra = join(output, 'apps', 'studio', 'take.afmotion.json');
  const missing = stage();
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /npm run build before staging/);
  await writeFile(editor, 'original');
  const first = stage();
  assert.equal(first.status, 0, first.stderr);
  await writeFile(extra, 'private');
  await writeFile(editor, 'updated');
  const second = stage();
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /Unexpected entry in dist\/pages/);
  assert.equal(await readFile(join(output, 'index.html'), 'utf8'), 'original');
  assert.equal(await readFile(extra, 'utf8'), 'private');
});
