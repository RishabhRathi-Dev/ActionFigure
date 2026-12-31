// Keep the captured jump in its measured world frame. Fit the inverse
// horizontal rigid transform from the aligned and original entry poses,
// using every joint to avoid dependence on a particular hip or stance.
export function rebaseApproach(bank, aligned, original) {
  const { joints, prop } = original.rig;
  const stride = 3 * (joints.length + Number(!!prop));
  const a = aligned.track.positions,
    b = original.track.positions;
  let dot = 0,
    cross = 0;
  for (let i = 3; i < 3 * joints.length; i += 3) {
    const x = a[i] - a[0],
      z = a[i + 2] - a[2];
    const u = b[i] - b[0],
      v = b[i + 2] - b[2];
    dot += x * u + z * v;
    cross += x * v - z * u;
  }
  const norm = Math.hypot(dot, cross);
  if (!(norm > 1e-10)) throw new Error('Cannot determine the heading of the raised landing.');
  const c = dot / norm,
    s = cross / norm;
  for (let k = 0; k < bank.length; k += 3) {
    const axis = prop && k % stride === stride - 3;
    const x = bank[k] - (axis ? 0 : a[0]),
      z = bank[k + 2] - (axis ? 0 : a[2]);
    bank[k] = x * c - z * s + (axis ? 0 : b[0]);
    bank[k + 2] = x * s + z * c + (axis ? 0 : b[2]);
  }
}

// Only the final two rows supply the outgoing pose and its velocity.
export function flatExit(clip) {
  const stride = clip.track.positions.length / clip.count;
  const positions = clip.track.positions.slice(-2 * stride);
  for (const row of [0, stride])
    for (let k = 1; k < 3 * clip.rig.joints.length; k += 3) positions[row + k] -= clip.landing.height;
  return {
    rig: clip.rig,
    count: 2,
    times: Float64Array.of(0, clip.times.at(-1) - clip.times.at(-2)),
    track: { positions },
  };
}

// Restore height once, excluding the exact captured rows and prop axes.
// Check both bones and the segments swept between samples across the lip.
export function restoreStage(bank, { joints, prop }, { height, edge, direction, first, last }, end) {
  const stride = 3 * (joints.length + Number(!!prop));
  const fail = () => {
    throw new Error(
      'The path crosses the raised landing edge or misses its support. Adjust the clips or trims.',
    );
  };
  const clear = (x, y, u, v) => {
    if ((x < 0 && u < 0) || (x >= 0 && u >= 0)) return;
    if (y + ((v - y) * x) / (x - u) < height - 1e-6) fail();
  };
  const tip = 3 * joints.length;
  const x = (r, k) =>
    direction * ((k === tip ? bank[r + 3 * prop.joint] + prop.length * bank[r + k] : bank[r + k]) - edge);
  const y = (r, k) =>
    k === tip ? bank[r + 3 * prop.joint + 1] + prop.length * bank[r + k + 1] : bank[r + k + 1];
  for (let r = 0; r < bank.length; r += stride) {
    const i = r / stride;
    if (i > end) for (let k = 1; k < tip; k += 3) bank[r + k] += height;
    for (let k = 0; k < stride; k += 3) {
      const u = x(r, k),
        v = y(r, k);
      if (v < (u >= 0 || i >= last ? height : 0) - 1e-6) fail();
      const parent = k === tip ? prop.joint : joints[k / 3].parent;
      if (parent >= 0) clear(u, v, x(r, 3 * parent), y(r, 3 * parent));
      if (r) clear(u, v, x(r - stride, k), y(r - stride, k));
      // No ordinary grounded foot can rely on the wrong support plane.
      if (k < tip && (joints[k / 3].foot || joints[parent]?.foot)) {
        if (i <= first && u >= 0 && v < height + 0.0005) fail();
        if (i >= last && u < 0 && v < height + 0.0005) fail();
      }
    }
  }
}
