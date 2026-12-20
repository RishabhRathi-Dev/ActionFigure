import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';

// A short pull during a loaded walk, one editable profile per character.
// Preview it through the same solver as Studio before writing the take.
const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/Profiles';
mkdirSync(directory, { recursive: true });
const controls = ['Right elbow', 'Tail', 'Neck', 'Left knee', 'Neck', 'Trunk'];
for (const [species, [name]] of rigs.entries()) {
  const muscles = core.musclePresets(species);
  const route = muscles.find((m) => m.name === controls[species]);
  if (!route) throw new Error(name + ' preset missing');
  Object.assign(route, { excitation: 0.3, onset: 0.18, release: 0.55 });
  const take = core.load({
    ...fresh(species),
    acting: true,
    travel: true,
    muscles,
    physics: { ...defaults, assisted: false },
  });
  const { frames } = core.simulate(take);
  const index = muscles.indexOf(route);
  const force = (i) => frames[i].muscles[index].tension;
  if (
    force(20) !== 0 ||
    !(force(60) > 0 && force(110) < force(60) * 0.01) ||
    frames.some((f) => f.stats.guide !== 0 || f.stats.error > 0.08) ||
    frames.filter((f) => f.joints.some((j) => j.planted)).length < 119
  )
    throw new Error(name + ' muscle preview failed');
  writeFileSync(
    directory + '/' + name.toLowerCase() + '.af.json',
    JSON.stringify({ ...take, preview: 'physics' }, null, 2) + '\n',
  );
  console.log(name, route.name, force(60).toFixed(2) + ' N at step 60');
}
