// Solve a padded neighbourhood of the visible 181 samples on long takes.
// Compile keys on the complete source first so keys and flight endpoints
// beyond the window still shape the interpolation inside it.
export function timingWindow(source, step) {
  if (!Number.isInteger(step) || source.count <= 721) return;
  const count = 541;
  const first = Math.max(0, Math.min(step - 270, source.count - count));
  const end = first + count;
  const stride = source.track.positions.length / source.count;
  const clock = (values) => values.subarray(first, end).map((t) => t - values[first]);
  const times = clock(source.times);
  const landing = source.landing;
  const local = {
    ...source,
    count,
    times,
    poseTimes: source.poseTimes && clock(source.poseTimes),
    rig: { ...source.rig, duration: times.at(-1) },
    track: { positions: source.track.positions.subarray(first * stride, end * stride) },
    // A raised landing still defines the floor beyond the jump. A
    // one-interval span has no airborne interior when entirely outside.
    landing: landing && {
      ...landing,
      first: Math.max(0, Math.min(count - 2, landing.first - first)),
      last: Math.max(1, Math.min(count - 1, landing.last - first)),
    },
    pinSteps: source.pinSteps?.filter((i) => i >= first && i < end).map((i) => i - first),
  };
  function bake(curve) {
    const positions = new Float32Array(count * stride);
    let cursor = 0;
    for (let i = first; i < end; ++i) {
      const pose = curve.pose(i, true);
      for (const joint of pose.joints) {
        joint.p.toArray(positions, cursor);
        cursor += 3;
      }
      if (pose.prop) {
        pose.prop.axis.toArray(positions, cursor);
        cursor += 3;
      }
    }
    return { ...local, track: { positions } };
  }
  return {
    first,
    source: local,
    // Keep the balance solver's reach limits in the original time cells
    // as the crop moves with the cursor.
    poseOrigin: (source.poseTimes ?? source.times)[first],
    muscles: { offset: source.times[first], duration: source.rig.duration },
    bake,
    pins: (keys) =>
      keys.filter((k) => k.step >= first && k.step < end).map((k) => ({ ...k, step: k.step - first })),
  };
}
