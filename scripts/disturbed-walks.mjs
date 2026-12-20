import { defaults } from '../apps/studio/core.js';
import { keyedWalk } from './keyed-walk.mjs';

// A small difference at startup can grow for hundreds of ticks after a push.
// Use the original project for both readers, including the exact binary64
// boundary speeds and the sign of the mass-scaled lateral impulse.
export function disturbedWalks(core, take) {
  const duration = [1.08, 1.38, 1.66, 0.94, 1.86, 2.12][take.species];
  const muscles = core.anatomy(take.species).muscles;
  const base = keyedWalk({ ...take, muscles });
  const weakened = {
    capacity: 1.013,
    condition: { point: 3, channel: 2, scale: 0.993157458, responseMs: 2.0005 },
  };
  const walk = (kick, speed, cycles, load, drive = 'muscles', overrides = {}) => ({
    ...base,
    speed,
    keys: speed === 1 ? [] : base.keys,
    physics: {
      ...defaults,
      assisted: drive === 'guided',
      muscleOnly: drive === 'muscles',
      kick: take.acting ? kick : -kick,
      load,
      cycles,
      ...overrides,
    },
  });
  return [
    walk(0.3, 1, 1, 1, 'guided'),
    walk(-0.3, 1, 1, 1, 'motors'),
    walk(0.3, 1, 1, 1),
    walk(-0.00312512345678921, 0.935, 5, 1.0231, 'muscles', weakened),
    walk(0.005000000000000003, 0.465, 3, 2),
    walk(-0.18784185720247584, duration / 1.5, 1, 1.131),
    walk(0.071, 2, 1, 0.1, 'guided'),
    walk(-0.131, 2, 1, 1, 'motors'),
    walk(0.112, 1.4379, 2, 1.01, 'muscles', weakened),
    walk(-0.103, 0.77777, 4, 1.4891),
  ];
}
