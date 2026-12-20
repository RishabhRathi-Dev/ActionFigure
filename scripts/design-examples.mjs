// Editable cross-host examples. Each carries a custom two-sided crest,
// a timed pull running from the spine to one new bone and a matching bake.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, defaults, rigs } from '../apps/studio/core.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
mkdirSync('out/Custom', { recursive: true });
for (const [species, [name]] of rigs.entries()) {
  const take = newSkeleton(core, species, 'Kite ' + name, false);
  const { bones } = take.design;
  const mass = Math.max(0.05, bones[2].mass * 0.022);
  const size = Math.max(0.08, 2 * bones[2].radius);
  const joint = bones.length;
  for (const side of [1, -1]) {
    bones.push({
      name: side === 1 ? 'Left crest' : 'Right crest',
      parent: 2,
      source: -1,
      offset: [-size * 0.6, side * size, size * 0.94],
      radius: size * 0.09,
      mass,
      scale: 1,
    });
  }
  core.load(take);
  const pull = {
    ...core.musclePresets(species)[0],
    name: 'Crest pull',
    origin: { joint: 1, fraction: 0.4 },
    insertion: { joint, fraction: 0.78 },
    capacity: mass * 20,
    excitation: 0.38,
    onset: 0.18,
    release: 0.55,
    stiffness: 0,
    damping: 0,
  };
  pull.restLength = core.fitMuscle(species, pull);
  for (const acting of [false, true]) {
    const trial = core.simulate({
      ...take,
      acting,
      muscles: [pull],
      physics: { ...defaults, muscleOnly: true, assisted: false },
    });
    const bytes = bake(core, trial.take, trial);
    if ((await validateBytes(bytes)).issues.numErrors || !trial.frames.some((f) => f.muscles[0].tension > 0))
      throw new Error(name);
    const file = 'out/Custom/' + name.toLowerCase() + (acting ? '-prop' : '');
    writeFileSync(file + '.af.json', JSON.stringify({ ...trial.take, preview: 'muscles' }, null, 2) + '\n');
    writeFileSync(file + '.glb', bytes);
  }
}
console.log('12 custom projects and validated GLBs with a timed crest pull');
