import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, fresh, rigs } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/PhysicsExamples';
mkdirSync(directory, { recursive: true });
let count = 0;
for (const [species, [label]] of rigs.entries()) {
  for (const [movement, motion] of ['walk', 'jump', 'leap'].entries()) {
    for (const assisted of [true, false]) {
      // Keep the original "-free" name for unassisted walks.
      const name = assisted ? motion : motion === 'walk' ? 'free' : 'free-' + motion;
      for (const acting of [false, true]) {
        const take = { ...fresh(species), acting, travel: true };
        const path = directory + '/' + label.toLowerCase() + '-' + name + (acting ? '-prop' : '') + '.glb';
        const trial = core.simulate(take, { movement, assisted });
        if (trial.frames.some(({ stats }) => stats.guide !== 0) !== assisted)
          throw new Error(path + ' has unexpected stance assistance');
        const end = trial.frames.at(-1);
        if (movement && (!(end.stats.force > 0) || !end.joints.some((j) => j.foot && j.planted)))
          throw new Error(path + ' finished without ground support');
        const bytes = bake(core, take, trial);
        const { issues } = await validateBytes(bytes);
        if (issues.numErrors || issues.numWarnings) throw new Error(path + ' ' + JSON.stringify(issues));
        writeFileSync(path, bytes);
        ++count;
      }
    }
  }
}
console.log('Wrote', count, 'validated world-space physics clips to', directory);
