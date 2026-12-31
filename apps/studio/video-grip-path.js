import { Quaternion, Vector3 } from 'three';

// Each observation uses a shot-relative index and the canonical grip.
// Missing entries are immutable anchors, including those beside gaps.
export function commitGrip({ positions, stride, start, end, rate, reverse }, observations) {
  if (
    !(rate >= 15 && rate <= 30) ||
    stride !== 75 ||
    observations.length !== end - start ||
    start < 0 ||
    end * stride > positions.length
  )
    return;
  for (let i = 0; i < observations.length; i++) {
    const o = observations[i];
    if (o?.angle !== undefined && (!Number.isFinite(o.angle) || !Number.isFinite(o.z ?? 0))) return;
  }
  const sign = reverse ? -1 : 1;
  // Only corrected samples may move. Keep a reachable path to the next
  // untouched direction. Skip a run if its endpoints already turn too fast.
  const limit = 16 / rate;
  const prev = new Vector3(),
    next = new Vector3(),
    key = new Vector3();
  const spin = new Quaternion(),
    identity = new Quaternion();
  const read = (v, i) =>
    v
      .fromArray(positions, (start + i) * stride + 72)
      .multiplyScalar(sign)
      .normalize();
  function towards(a, b, t) {
    // Compute the rotation before copying a. The destination b may be key.
    spin.setFromUnitVectors(a, b).slerp(identity, 1 - t);
    key.copy(a).applyQuaternion(spin);
  }
  for (let i = 0; i < observations.length; ) {
    if (observations[i]?.angle === undefined) {
      i++;
      continue;
    }
    let stop = i + 1;
    while (stop < observations.length && observations[stop]?.angle !== undefined) stop++;
    const right = stop < observations.length;
    if (i) read(prev, i - 1);
    if (right) read(next, stop);
    if (i && right && prev.angleTo(next) > limit * (stop - i + 1)) {
      i = stop;
      continue;
    }
    for (; i < stop; i++) {
      const k = (start + i) * stride + 72;
      const z = Math.max(-1, Math.min(1, observations[i].z ?? sign * positions[k + 2])),
        span = Math.sqrt(1 - z * z),
        a = observations[i].angle;
      key.set(span * Math.cos(a), span * Math.sin(a), z);
      const theta = i ? prev.angleTo(key) : 0;
      if (theta > limit) towards(prev, key, limit / theta);
      if (right && next.angleTo(key) > limit * (stop - i)) {
        if (i) towards(prev, next, 1 / (stop - i + 1));
        else towards(next, key, (limit * stop) / next.angleTo(key));
      }
      prev.copy(key);
      key.multiplyScalar(sign).toArray(positions, k);
    }
  }
}
