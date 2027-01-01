import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { captureAssets, notices } from './build-capture.mjs';

const sdk = process.env.WASI_SDK_PATH || 'build/tools/wasi-sdk-27.0-x86_64-windows';
const compiler = resolve(sdk, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
const revision = process.env.STUDIO_REVISION ?? 'local';
if (revision !== 'local' && !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision))
  throw new Error('STUDIO_REVISION must be a full Git commit ID.');
const modules = [
  'core/math',
  'core/model',
  'core/kinematics',
  'core/planning',
  'application/authoring',
  'core/simulation',
  'application/runtime',
  'adapters/preview',
];
mkdirSync('build', { recursive: true });
execFileSync(
  compiler,
  [
    '-std=c++20',
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-Werror',
    '-O3',
    '-ffp-contract=off',
    '-fno-exceptions',
    // A browser reactor has no stderr. A fatal libc++ failure traps in the worker.
    '-D_LIBCPP_VERBOSE_ABORT(...)=__builtin_trap()',
    '-fno-rtti',
    '-mexec-model=reactor',
    '-Wl,-z,stack-size=1048576',
    '-Wl,--wrap=__abort_message',
    '-Wl,--strip-all',
    ...modules.map((m) => '-I' + m + '/include'),
    'core/model/src/model.cpp',
    'core/kinematics/src/ik.cpp',
    'core/planning/src/motion.cpp',
    'application/authoring/src/take.cpp',
    'core/model/src/body.cpp',
    'core/model/src/physics.cpp',
    'core/model/src/muscle.cpp',
    'core/model/src/anatomy.cpp',
    'core/planning/src/jump.cpp',
    'core/planning/src/balance.cpp',
    'core/planning/src/landing.cpp',
    'core/planning/src/retime.cpp',
    'core/simulation/src/constraints.cpp',
    'core/simulation/src/mocap.cpp',
    'core/simulation/src/dynamics.cpp',
    'core/simulation/src/locomotion.cpp',
    'core/simulation/src/catch.cpp',
    'core/simulation/src/material.cpp',
    'application/runtime/src/door.cpp',
    'adapters/preview/src/experiments.cpp',
    'application/runtime/src/body_session.cpp',
    'adapters/preview/src/preview.cpp',
    'adapters/preview/src/recording.cpp',
    'adapters/studio/bridge.cpp',
    '-o',
    'build/studio.wasm',
  ],
  { stdio: 'inherit', env: { ...process.env, TMP: resolve('build'), TEMP: resolve('build') } },
);
const wasm = readFileSync('build/studio.wasm');
const imports = WebAssembly.Module.imports(new WebAssembly.Module(wasm));
if (imports.length) throw new Error('Unexpected host imports ' + JSON.stringify(imports));
if (process.argv.includes('--core')) process.exit(0);

const worker = await build({
  entryPoints: ['apps/studio/worker.js'],
  write: false,
  bundle: true,
  minify: true,
  target: 'es2022',
});

const bundle = await build({
  entryPoints: ['apps/studio/main.js'],
  write: false,
  bundle: true,
  minify: true,
  target: 'es2022',
  define: {
    AF_WORKER: JSON.stringify(worker.outputFiles[0].text),
    AF_WASM: JSON.stringify(wasm.toString('base64')),
  },
});
const read = (path) => readFileSync(path, 'utf8');
const assets = await captureAssets();
const html = read('apps/studio/studio.template.html')
  .replace('/*REVISION*/', revision)
  .replace('<!--CAPTURE-->', () => read('apps/studio/capture.template.html'))
  .replace('<!--GRAPH-->', () => read('apps/studio/graph.template.html'))
  .replace('/*POSE_ASSETS*/', () => assets)
  .replace('/*STYLES*/', () =>
    [
      'styles',
      'comparison',
      'muscles',
      'designer',
      'capture',
      'motion-guides',
      'contact-controls',
      'jump-arc',
      'animation-graph',
      'frame-controls',
      'timeline-zoom',
      'pose-strip',
      'playback-rate',
    ]
      .map((name) => read('apps/studio/' + name + '.css'))
      .join('\n'),
  )
  .replace('/*STUDIO*/', () => bundle.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script'));
writeFileSync(
  'ActionFigure.html',
  html + '\n<!--\n' + read('node_modules/three/LICENSE') + '\n' + notices() + '\n-->\n',
);
// Only create the checkout's shortcuts when the offline editor exists.
const launcher = read('apps/studio/launcher.template.html');
writeFileSync('index.html', launcher.replaceAll('{{editor}}', './ActionFigure.html'));
writeFileSync('apps/studio/index.html', launcher.replaceAll('{{editor}}', '../../ActionFigure.html'));
console.log('Built ActionFigure.html with', wasm.length, 'bytes of embedded WebAssembly');
