// Mirror a GitHub project site, with no special WebAssembly headers and
// no fallback to files in the checkout. Chrome supplies the video locally.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const html = await readFile('dist/pages/index.html');
assert.ok(html.equals(await readFile('ActionFigure.html')), 'Staged Studio is out of date');
let loads = 0;
const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/ActionFigure/') {
    ++loads;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  } else if (request.method === 'GET' && request.url === '/favicon.ico') {
    response.writeHead(204).end();
  } else {
    response.writeHead(404).end();
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const child = fork('tests/capture-ui.mjs', ['--jump'], {
    env: { ...process.env, AF_TEST_PAGES_PORT: String(server.address().port) },
  });
  const [code, signal] = await once(child, 'exit');
  assert.equal(code, 0, `Hosted Studio failed (${signal ?? code})`);
  assert.equal(loads, 1);
  console.log('Pages smoke test passed under /ActionFigure/ with a single HTML request.');
} finally {
  server.close();
}
