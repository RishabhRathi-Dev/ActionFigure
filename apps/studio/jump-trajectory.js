import { jumpMoments } from './jump-phases.js';

// Store a landing as ordinary position keys. Copies, playback and export
// all read the same track, with no editor-only transform on the figure.
function translate(key, x, y, z) {
  const [a, b, c] = key.offset;
  return { ...key, offset: [a + x, b + y, c + z] };
}

function shiftLanding(keys, joints, jump, last, x, z) {
  if (Math.hypot(x, z) < 1e-8) return keys;
  const { landing, absorb, recover } = jump;
  const loop = last === undefined;
  const channels = joints.flatMap((j, i) => (!i || j.foot ? [i] : []));
  const moved = keys.map((k) => {
    if (!k.offset || !channels.includes(k.joint)) return k;
    // A repeating stride must return home after absorbing the impact.
    // A recording continues in the new location, including later jumps.
    const carry = loop ? k.step === landing || k.step === absorb : k.step >= landing;
    return carry ? translate(k, x, 0, z) : k;
  });
  for (const joint of channels) {
    const point = (step) => moved.find((k) => k.joint === joint && k.step === step);
    const hold = (step, offset) => {
      if (step === undefined || point(step)) return;
      moved.push({ joint, step, degrees: [0, 0, 0], offset });
    };
    if (loop) {
      // Synchronize the feet with the pelvis through the compression
      // and the return to the unshifted walk, even across step zero.
      const contact = point(landing).offset;
      hold(absorb, [...contact]);
      if (recover !== undefined) hold(recover, [contact[0] - x, 0, contact[2] - z]);
    } else {
      // Clip curves normally fade to zero beyond their last correction.
      // Pin the new ground displacement at the last sample to avoid that
      // implicit return. Later edits update the same pin.
      hold(last, [x, 0, z]);
    }
  }
  return moved;
}

// A diagonal lift places the apex under the pointer. Continue that
// horizontal velocity until touchdown instead of retracing the ascent.
export function carryJump(keys, joints, step, clock, move, [from, to]) {
  if (Math.hypot(move.x, move.z) < 1e-8) return keys;
  const jump = jumpMoments(keys, joints, !!clock.period).find((j) => j.apex === step);
  if (!jump) return keys;
  const [start, end] = clock.contacts;
  const ratio = 1 - clock.seconds(end) / clock.seconds(start);
  const shift = joints[0].p.clone().add(move).sub(from).multiplyScalar(ratio).add(from).sub(to);
  // Reaching the end of the position range should stop forward travel
  // smoothly without losing height, changing the tuck or reversing.
  for (const axis of [0, 2]) {
    let low = -2,
      high = 2;
    for (const k of keys) {
      if (
        !k.offset ||
        (clock.period ? k.step !== jump.landing && k.step !== jump.absorb : k.step < jump.landing)
      )
        continue;
      low = Math.max(low, -2 - k.offset[axis]);
      high = Math.min(high, 2 - k.offset[axis]);
    }
    const wanted = shift.getComponent(axis);
    const limit = Math.max(low, Math.min(high, wanted));
    if (limit === wanted) continue;
    shift.setComponent(axis, limit);
    keys = keys.map((key) => {
      if (key.step !== step || !key.offset) return key;
      const offset = [...key.offset];
      offset[axis] += (limit - wanted) / ratio;
      return { ...key, offset };
    });
  }
  return shiftLanding(keys, joints, jump, clock.last, shift.x, shift.z);
}

// The edit is always relative to the pointer-down snapshot. The legs keep
// their authored fold relative to the pelvis, and the timing stays fixed.
export function editJump(keys, joints, profile, height, range, side = 0) {
  const { jump, peak, start, end, fraction, last } = profile;
  const root = keys.find((k) => !k.joint && k.step === jump.apex);
  const high = keys.filter((k) => k.step === jump.apex && k.offset);
  const max = 2 - Math.max(...high.map((k) => k.offset[1]));
  const min = root.flight ? -2 - root.offset[1] : 0.002 - root.offset[1];
  const dy = Math.min(max, Math.max(min, height - profile.height));
  const straighten = root.flight || range !== profile.range || side !== 0;
  const dx = straighten ? start.x + range * fraction - peak.x : 0;
  const dz = straighten ? start.z + (end.z + side - start.z) * fraction - peak.z : 0;
  const moved = keys.map((k) => (high.includes(k) ? translate(k, dx, dy, dz) : k));
  const result = shiftLanding(moved, joints, jump, last, range - profile.range, side);
  if (!withinReach(result)) throw new Error('Shorten the jump to keep position keys within 2 m.');
  return result;
}

export function withinReach(keys) {
  return keys.every((k) => !k.offset || k.offset.every((x) => Math.abs(x) <= 2));
}

// Only the copy receives corrections. Its original captured positions,
// including the measured knee tuck and the landing, stay untouched.
export function trialJumpKeys(joints, { takeoff, apex, landing }) {
  return joints.flatMap((j, joint) =>
    !joint || j.foot
      ? [takeoff, apex, landing].map((step) => ({
          joint,
          step,
          degrees: [0, 0, 0],
          offset: [0, 0, 0],
          ...(!joint && step === apex && { flight: true }),
        }))
      : [],
  );
}
