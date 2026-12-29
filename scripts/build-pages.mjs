import { copyFile, lstat, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { siteBase } from './pages-base.mjs';

const source = new URL('../ActionFigure.html', import.meta.url);
const output = new URL('../dist/pages/', import.meta.url);

const editor = await lstat(source).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
if (!editor?.isFile() || editor.nlink !== 1)
  throw new Error('Expected a local ActionFigure.html. Run npm run build before staging Pages.');

// The checkout's index redirects *to* ActionFigure.html. On Pages the
// editor lives at index.html, so generate the opposite redirects here.
const routes = new Map([
  ['ActionFigure.html', './'],
  ['studio/index.html', '../'],
  ['apps/studio/index.html', '../../'],
]);

function redirect(home) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>Open ActionFigure Studio</title>
  <script>
    const home = new URL('${home}', location.href);
    if (home.protocol === 'file:') home.pathname += 'index.html';
    home.search = location.search;
    home.hash = location.hash;
    location.replace(home.href);
  </script>
  <noscript><meta http-equiv="refresh" content="0;url=${home}"></noscript>
</head>
<body><a href="${home}">Open ActionFigure Studio</a></body>
</html>
`;
}

// A missing URL can have any depth. Its return link needs the configured
// base, not a relative guess at how many directories to climb.
const missing = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Page not found · ActionFigure</title>
  <style>
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#17181e;
           color:#edeef6; font:1rem/1.5 system-ui,sans-serif; }
    main { padding:2rem; max-width:30rem; }
    strong { color:#b39aff; }
    h1 { line-height:1.2; margin:.6em 0; }
    p { color:#c4c6d4; }
    a { display:inline-block; margin-top:.6em; padding:.65em 1.1em; border-radius:.5em;
        color:#17181e; background:#b39aff; text-decoration:none; font-weight:600; }
    a:hover, a:focus-visible { background:#d0c4ff; }
  </style>
</head>
<body>
  <main>
    <strong>ActionFigure · 404</strong>
    <h1>Page not found</h1>
    <p>Open Studio to start a new take or load a project saved on your device.</p>
    <a href="${siteBase}">Open Studio →</a>
  </main>
</body>
</html>
`;

// Never publish extra files or follow links into the checkout. Validate
// the entire tree before overwriting a prior build.
const files = new Set(['index.html', '404.html', ...routes.keys()]);
const directories = new Set(['apps/', 'apps/studio/', 'studio/']);

async function checkDirectory(folder, prefix = '') {
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const name = prefix + item.name;
    const path = new URL(item.name + (item.isDirectory() ? '/' : ''), folder);
    if (item.isDirectory() && directories.has(name + '/')) await checkDirectory(path, name + '/');
    else if (!item.isFile() || !files.has(name) || (await lstat(path)).nlink !== 1)
      throw new Error('Unexpected entry in dist/pages: ' + name);
  }
}

for (const dir of [new URL('../', output), output]) {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a local folder: ' + dir);
}
await checkDirectory(output);
for (const dir of directories) await mkdir(new URL(dir, output), { recursive: true });
await copyFile(source, new URL('index.html', output));
for (const [path, home] of routes) await writeFile(new URL(path, output), redirect(home));
await writeFile(new URL('404.html', output), missing);
console.log('Staged Studio (' + (await stat(source)).size + ' bytes) for ' + siteBase + ' in dist/pages.');
