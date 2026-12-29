// Mirror a GitHub project site, with no special WebAssembly headers and
// no fallback to files in the checkout. Chrome supplies the video locally.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { liveOrigin, siteBase } from '../scripts/pages-base.mjs';

const live = process.argv.includes('--live');
// A live check only needs the sources and the expected commit. Local builds
// can encode different gzip headers from the Linux release.
const revision = live
  ? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  : (process.env.STUDIO_REVISION ?? 'local');
const pages = new Map();
if (!live) {
  const files = [
    'index.html',
    '404.html',
    'ActionFigure.html',
    'studio/index.html',
    'apps/studio/index.html',
  ];
  const staged = await readdir('dist/pages', { recursive: true });
  assert.deepEqual(
    staged.map((path) => path.replaceAll('\\', '/')).sort(),
    [...files, 'studio', 'apps', 'apps/studio'].sort(),
    'Unexpected Pages artifact contents',
  );
  for (const file of files) pages.set(siteBase + file, await readFile('dist/pages/' + file));
  assert.ok(
    pages.get(siteBase + 'index.html').equals(await readFile('ActionFigure.html')),
    'Staged Studio is out of date',
  );
}

// Serve only staged files. Model the directory redirects and custom error
// document supplied by Pages, without rewriting missing paths to index.html.
let loads = 0;
const server = createServer((request, response) => {
  const { pathname, search } = new URL(request.url, 'http://127.0.0.1');
  if (request.method !== 'GET') return response.writeHead(405).end();
  if (pathname === '/favicon.ico') return response.writeHead(204).end();
  ++loads;
  if (pages.has(pathname + '/index.html')) {
    return response.writeHead(301, { Location: pathname + '/' + search }).end();
  }
  const content = pages.get(pathname.endsWith('/') ? pathname + 'index.html' : pathname);
  response.writeHead(content ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(content ?? pages.get(siteBase + '404.html'));
});

async function checkRoutes(origin) {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-compositing'],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultNavigationTimeout(60000);
    const errors = [];
    const home = origin + siteBase;
    let downloading = false;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.context().route(/^https?:/i, (route) => {
      const request = route.request();
      if (
        (request.isNavigationRequest() || (downloading && request.url() === home + 'index.html')) &&
        request.method() === 'GET' &&
        new URL(request.url()).origin === origin
      )
        return route.continue();
      errors.push('Unexpected network request: ' + request.url());
      return route.abort();
    });
    const suffix = '?source=docs&next=https%3A%2F%2Fexample.invalid%2F#jump%20notes';
    async function ready(expected) {
      await page.waitForURL((url) => url.href === expected);
      await page.locator('#rig5').waitFor();
      assert.equal(await page.locator('#rigs button').count(), 6);
      assert.equal(await page.locator('#fatal').isVisible(), false);
      assert.equal(page.url(), expected);
    }
    // Slashless paths exercise the 301 and then the directory's index.
    if (siteBase !== '/') {
      await page.goto(home.slice(0, -1) + suffix);
      await ready(home + suffix);
    }
    await page.goto(home + 'index.html' + suffix);
    await ready(home + 'index.html' + suffix);
    for (const alias of ['ActionFigure.html', 'studio', 'studio/index.html', 'apps/studio']) {
      await page.goto(home + alias + suffix, { waitUntil: 'commit' });
      await ready(home + suffix);
    }

    const missing = home + 'unknown/nested/page';
    assert.equal((await page.goto(missing)).status(), 404);
    assert.equal(page.url(), missing);
    // The legacy URL must not remain in history and trap Back in a redirect.
    await page.goto(home + 'apps/studio/index.html' + suffix, { waitUntil: 'commit' });
    await ready(home + suffix);
    await page.reload();
    await ready(home + suffix);
    await page.goBack();
    assert.equal(page.url(), missing);
    await page.locator('a[href="' + siteBase + '"]').click();
    await ready(home);
    await page.locator('#help').click();
    await page.locator('#guideSearch').fill('offline use');
    const link = page.locator('#offlineDownload a');
    assert.equal(await link.evaluate((a) => a.href), home + 'index.html');
    downloading = true;
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    assert.equal(download.suggestedFilename(), 'ActionFigure.html');
    const offline = await readFile(await download.path());
    downloading = false;
    assert.ok(offline.includes(`<meta name="actionfigure-revision" content="${revision}">`));
    if (!live) assert.ok(offline.equals(pages.get(siteBase + 'index.html')), 'Incorrect offline editor');
    assert.deepEqual(errors, []);
    console.log(
      'Pages aliases, query, fragment, reload, Back, 404 recovery and download passed at ' + siteBase,
    );
  } finally {
    await browser.close();
  }
}

async function checkJump(args, env) {
  const child = fork('tests/capture-ui.mjs', ['--jump', ...args], { env });
  const [code, signal] = await once(child, 'exit');
  assert.equal(code, 0, `Hosted Studio failed (${signal ?? code})`);
}

if (live) {
  assert.equal(siteBase, '/ActionFigure/', 'Use the production project path for live checks.');
  await checkJump(['--live'], { ...process.env, STUDIO_REVISION: revision });
  console.log('Verified published Studio revision ' + revision + ' at ' + liveOrigin + siteBase);
  await checkRoutes(liveOrigin);
} else {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { port } = server.address();
    await checkJump([], { ...process.env, AF_TEST_PAGES_PORT: String(port) });
    assert.equal(loads, 1);
    console.log('Pages smoke test passed under ' + siteBase + ' with a single HTML request.');
    await checkRoutes('http://127.0.0.1:' + port);
  } finally {
    server.close();
  }
}
