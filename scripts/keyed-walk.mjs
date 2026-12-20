// A small weight shift paired with a guarded lift of the left toe.
// The toe returns to level before the next stance on every bundled rig.
export function keyedWalk(take) {
  return {
    ...take,
    speed: 0.95,
    keys: [
      { joint: 1, step: 40, degrees: [0, 0.6, 0] },
      { joint: 1, step: 75, degrees: [0, -0.6, 0.25] },
      { joint: 7, step: 74, degrees: [0, 0, 0] },
      { joint: 7, step: 88, degrees: [0, -10, 0] },
      { joint: 7, step: 99, degrees: [0, 0, 0] },
    ],
    preview: 'physics',
  };
}
