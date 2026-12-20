import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Core, defaults, fresh, rigs, steps } from '../apps/studio/core.js';

const core = new Core(readFileSync('build/studio.wasm'));
const directory = 'out/Recovery';
mkdirSync(directory, { recursive: true });

function publish(name, source) {
  const project = core.load(JSON.parse(source));
  const { kick, cycles } = project.physics;
  const trial = core.simulate(project);
  const calm = core.simulate({ ...project, physics: { ...project.physics, kick: 0 } });
  const end = steps * cycles;
  const tick = end / 4;
  const first = trial.frames[0].stats;
  const side = (i) => trial.frames[i].stats.y - calm.frames[i].stats.y;
  if (
    trial.frames.length !== end + 1 ||
    calm.frames.length !== end + 1 ||
    trial.frames.some(
      ({ stats }, i) =>
        i > 0 && !(stats.force > 0 && stats.z > first.z * 0.85 && stats.motorWork === 0 && stats.guide === 0),
    ) ||
    side(tick - 1) !== 0 ||
    !(side(tick) * kick > 0)
  )
    throw new Error('Invalid recovery in ' + name);
  const dt = trial.frames[0].duration / end;
  const offset = (i, axis) => trial.frames[i].stats[axis] - calm.frames[i].stats[axis];
  for (let i = end - steps / 4 + 1; i <= end; i++) {
    const delta = ['x', 'y', 'z'].map((axis) => offset(i, axis) - offset(i - 1, axis));
    if (!(Math.hypot(...delta) / dt < 0.06)) throw new Error('Residual drift in ' + name);
  }
  writeFileSync(directory + '/' + name + '.af.json', source);
}

for (const [species, [label]] of rigs.entries()) {
  const { muscles } = core.anatomy(species);
  for (const acting of [false, true]) {
    const name = label.toLowerCase() + (acting ? '-prop' : '');
    const physics = {
      ...defaults,
      assisted: false,
      muscleOnly: true,
      cycles: 5,
      kick: acting ? -0.1 : 0.1,
    };
    const project = { ...fresh(species), acting, travel: true, physics, muscles, preview: 'muscles' };
    publish(name, JSON.stringify(project, null, 2) + '\n');
  }
}

// Keep the original floating-point coefficients, edited keys and retiming.
publish('slow-crocodile-fish', readFileSync('fixtures/walk/crocodile-fish.af.json', 'utf8'));
console.log('Verified 12 kick recoveries and the slow crocodile project in', directory);
