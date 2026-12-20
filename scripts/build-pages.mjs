// Stage just the self-contained editor. Never include repository files or
// local recordings in an archive that might later be published.
import { copyFile, lstat, mkdir, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = new URL('../ActionFigure.html', import.meta.url);
const output = new URL('../dist/pages/', import.meta.url);
const entry = new URL('index.html', output);

for (const dir of [new URL('../', output), output]) {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory())
    throw new Error('Expected a local directory at ' + fileURLToPath(dir));
}
for (const item of await readdir(output, { withFileTypes: true })) {
  if (item.name !== 'index.html' || !item.isFile() || (await lstat(entry)).nlink !== 1) {
    throw new Error('Unexpected entry in dist/pages. Move it outside the publication folder first.');
  }
}
await copyFile(source, entry);
console.log('Staged dist/pages/index.html (' + (await stat(entry)).size + ' bytes). No upload performed.');
