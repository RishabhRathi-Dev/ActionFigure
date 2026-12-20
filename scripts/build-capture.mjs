import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';

const modelUrl =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const digest = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';
const cache = 'build/pose_landmarker_lite.task';

async function model() {
  let data;
  if (existsSync(cache)) data = readFileSync(cache);
  else {
    const response = await fetch(modelUrl);
    if (!response.ok) throw new Error('Unable to download Pose Landmarker Lite. See README.md.');
    data = Buffer.from(await response.arrayBuffer());
  }
  if (createHash('sha256').update(data).digest('hex') !== digest)
    throw new Error('Incorrect Pose Landmarker Lite checksum.');
  if (!existsSync(cache)) writeFileSync(cache, data);
  return data;
}

// Keep the model inert until the user actually tracks a video. A single HTML
// file works with file:// without fetching or uploading anything at runtime.
export async function captureAssets() {
  const root = 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal';
  const script = await build({
    entryPoints: ['apps/studio/pose-worker.js'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    define: { AF_VISION_LOADER: JSON.stringify(readFileSync(root + '.js', 'utf8')) },
  });
  const assets = [script.outputFiles[0].contents, readFileSync(root + '.wasm'), await model()];
  return assets.map((asset) => gzipSync(asset, { level: 9 }).toString('base64')).join('.');
}

export const notices = () =>
  'MediaPipe Tasks Vision 0.10.21, copyright The MediaPipe Authors.\n' +
  'Pose Landmarker Lite, float16 revision 1, Google MediaPipe.\n' +
  modelUrl +
  '\nLoader and model are compressed for offline use.\n' +
  readFileSync('node_modules/playwright/LICENSE', 'utf8');
