import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
const dest = process.argv[2] ?? 'build';
mkdirSync(dest, { recursive: true });
for (const [species, [name]] of rigs.entries()) {
  for (const acting of [false, true]) {
    const take = { ...fresh(species), acting };
    const file = name.toLowerCase() + (acting ? '' : '-walk');
    writeFileSync(dest + '/' + file + '.glb', bake(core, take));
  }
}
