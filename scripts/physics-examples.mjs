import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/PhysicsExamples';
mkdirSync(directory, { recursive: true });
let count = 0;
for (const [species, [label]] of rigs.entries()) {
  for (const [motion, movement] of Object.entries({ walk: 0, jump: 1, leap: 2, free: 0 })) {
    for (const acting of [false, true]) {
      const take = { ...fresh(species), acting, travel: true };
      const path = directory + '/' + label.toLowerCase() + '-' + motion + (acting ? '-prop' : '') + '.glb';
      const trial = core.simulate(take, { movement, assisted: motion !== 'free' });
      const bytes = bake(core, take, trial);
      const { issues } = await validateBytes(bytes);
      if (issues.numErrors || issues.numWarnings) throw new Error(path + ' ' + JSON.stringify(issues));
      writeFileSync(path, bytes);
      ++count;
    }
  }
}
console.log('Wrote', count, 'validated world-space physics clips to', directory);
