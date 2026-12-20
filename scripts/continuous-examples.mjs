import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, defaults, fresh, maxWalkCycles, rigs, steps } from '../apps/studio/core.js';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/Walks';
mkdirSync(directory, { recursive: true });
let count = 0;
for (const [species, [label]] of rigs.entries()) {
  const { muscles } = core.anatomy(species);
  const physics = { ...defaults, assisted: false, muscleOnly: true, cycles: maxWalkCycles };
  for (const acting of [false, true]) {
    const name = label.toLowerCase() + (acting ? '-prop' : '');
    const profile = { ...fresh(species), travel: true, acting, physics, muscles, preview: 'muscles' };
    const path = directory + '/' + name;
    writeFileSync(path + '.af.json', JSON.stringify(profile, null, 2) + '\n');
    const saved = core.load(JSON.parse(readFileSync(path + '.af.json', 'utf8')));
    const trial = core.simulate(saved);
    if (
      trial.frames.length !== maxWalkCycles * steps + 1 ||
      trial.firstLimit ||
      trial.frames.slice(1).some((f) => f.stats.motorWork !== 0 || f.stats.guide !== 0 || !f.stats.force)
    )
      throw new Error(name + ' failed continuous support');
    for (let i = 0; i < maxWalkCycles; ++i) {
      if (trial.frames[steps * i + 45].muscles[0].tension < 0.009 * muscles[0].capacity)
        throw new Error(name + ' missing activation on stride ' + (i + 1));
    }
    const bytes = bake(core, saved, trial);
    const { issues } = await validateBytes(bytes);
    if (issues.numErrors || issues.numWarnings) throw new Error(name + ' ' + JSON.stringify(issues));
    writeFileSync(path + '.glb', bytes);
    count++;
  }
}
console.log('Wrote', count, 'continuous five-cycle walks with editable projects in', directory);
