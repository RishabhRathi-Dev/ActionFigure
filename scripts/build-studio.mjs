import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const sdk = process.env.WASI_SDK_PATH || 'build/tools/wasi-sdk-27.0-x86_64-windows';
const compiler = resolve(sdk, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
const modules = ['core/math', 'core/model', 'core/kinematics', 'core/planning', 'application/authoring'];
mkdirSync('build', { recursive: true });
execFileSync(
  compiler,
  [
    '-std=c++20',
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-Werror',
    '-Oz',
    '-fno-exceptions',
    '-fno-rtti',
    '-mexec-model=reactor',
    '-Wl,-z,stack-size=262144',
    '-Wl,--strip-all',
    ...modules.map((m) => '-I' + m + '/include'),
    'core/model/src/model.cpp',
    'core/kinematics/src/ik.cpp',
    'core/planning/src/motion.cpp',
    'application/authoring/src/take.cpp',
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

const bundle = await build({
  entryPoints: ['apps/studio/main.js'],
  write: false,
  bundle: true,
  minify: true,
  target: 'es2022',
  define: { AF_WASM: JSON.stringify(wasm.toString('base64')) },
});
const read = (path) => readFileSync(path, 'utf8');
const html = read('apps/studio/index.html')
  .replace('/*STYLES*/', () => read('apps/studio/styles.css'))
  .replace('/*STUDIO*/', () => bundle.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script'));
writeFileSync('ActionFigure.html', html + '\n<!--\n' + read('node_modules/three/LICENSE') + '\n-->\n');
console.log('Built ActionFigure.html with', wasm.length, 'bytes of embedded WebAssembly');
