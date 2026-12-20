import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { validateBytes } from 'gltf-validator';
import { Core, defaults, fresh, rigs } from '../apps/studio/core.js';
import { keyedWalk } from './keyed-walk.mjs';
import { bake } from '../apps/studio/glb.js';

const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/PhysicsExamples';
mkdirSync(directory, { recursive: true });
const anatomyFolder = 'out/Anatomy';
mkdirSync(anatomyFolder, { recursive: true });
const projects = 'out/Projects';
mkdirSync(projects, { recursive: true });
const keyed = 'out/KeyedWalks';
mkdirSync(keyed, { recursive: true });
let count = 0;
for (const [species, [label]] of rigs.entries()) {
  const { muscles } = core.anatomy(species);
  const profile = {
    ...fresh(species),
    travel: true,
    acting: true,
    muscles,
    physics: { ...defaults, assisted: false, muscleOnly: true },
    preview: 'muscles',
  };
  const file = anatomyFolder + '/' + label.toLowerCase() + '.af.json';
  writeFileSync(file, JSON.stringify(profile, null, 2) + '\n');
  const saved = core.load(JSON.parse(readFileSync(file, 'utf8')));
  for (const [movement, motion] of ['walk', 'jump', 'leap'].entries()) {
    for (const drive of ['guided', 'free', 'muscle', 'anatomy']) {
      const assisted = drive === 'guided';
      const calibrated = drive === 'anatomy';
      const muscleOnly = drive === 'muscle' || calibrated;
      const name = assisted ? motion : motion === 'walk' ? drive : drive + '-' + motion;
      for (const acting of [false, true]) {
        const take = {
          ...(calibrated ? saved : fresh(species)),
          acting,
          travel: true,
          physics: { ...defaults, movement, assisted, muscleOnly },
        };
        const path = directory + '/' + label.toLowerCase() + '-' + name + (acting ? '-prop' : '') + '.glb';
        const trial = core.simulate(take);
        if (calibrated && !movement) {
          const project = keyedWalk(trial.take);
          const result = core.simulate(project);
          const stem = keyed + '/' + label.toLowerCase() + (acting ? '-prop' : '');
          const glb = bake(core, result.take, result);
          const { issues } = await validateBytes(glb);
          if (issues.numErrors || issues.numWarnings) throw new Error(stem + ' ' + JSON.stringify(issues));
          writeFileSync(stem + '.af.json', JSON.stringify(project, null, 2) + '\n');
          writeFileSync(stem + '.glb', glb);
        }
        if (calibrated) {
          const file =
            projects + '/' + label.toLowerCase() + '-' + motion + (acting ? '-prop' : '') + '.af.json';
          writeFileSync(file, JSON.stringify({ ...trial.take, preview: 'physics' }, null, 2) + '\n');
        }
        if (
          muscleOnly &&
          trial.frames
            .slice(1)
            .some(({ stats }) => stats.motorWork !== 0 || stats.peakTension <= 0 || stats.saturated)
        )
          throw new Error(path + ' has an invalid muscle drive');
        if (
          calibrated &&
          (trial.firstLimit ||
            !trial.frames.some((frame) => frame.muscles[0].tension > 0.009 * muscles[0].capacity))
        )
          throw new Error(path + ' missed the calibrated pulse');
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
