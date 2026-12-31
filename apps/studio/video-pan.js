// Track texture near the floor, outside the performer's silhouette.
// Keep two small luminance images regardless of recording duration.
// Displacement is in image widths, positive when the scenery moves right.
const width = 320,
  height = 180;

function match(prev, next, x, y, scores) {
  const at = y * width + x;
  // Flat walls and horizontal lines do not constrain horizontal pan.
  let contrast = 0;
  for (let j = -3; j <= 3; j += 2)
    for (let i = -5; i <= 5; i += 2) {
      const k = at + j * width + i;
      contrast += Math.abs(prev[k - 1] - prev[k + 1]);
    }
  if (contrast < 105) return;
  const error = (dx, dy) => {
    let cost = 0;
    const step = dy * width + dx;
    for (let j = -3; j <= 3; j += 2)
      for (let i = -5; i <= 5; i++) {
        const k = at + j * width + i;
        cost += Math.abs(prev[k] - next[k + step]);
      }
    return cost;
  };
  // A repeating floor texture may match several different offsets.
  // Prefer an exact stationary match and reject ambiguous motion.
  if (error(0, 0) === 0) return 0;
  scores.fill(Infinity);
  let dx = 0,
    dy = 0,
    best = Infinity;
  for (let j = -2; j <= 2; j++)
    for (let i = -12; i <= 12; i++) {
      const cost = error(i, j);
      scores[i + 12] = Math.min(scores[i + 12], cost);
      if (cost < best) {
        best = cost;
        dx = i;
        dy = j;
      }
    }
  if (Math.abs(dx) === 12 || best > Math.min(500, contrast * 1.15)) return;
  for (let i = -12; i <= 12; i++) if (Math.abs(i - dx) > 1 && scores[i + 12] <= best * 1.08 + 24) return;
  const a = error(dx - 1, dy),
    b = error(dx + 1, dy);
  const curve = a + b - 2 * best;
  if (curve < 48) return;
  return dx + (0.5 * (a - b)) / curve;
}

export function floorFlow(previous, current, left, right, row) {
  const values = [],
    scores = new Float64Array(25);
  const y = Math.max(24, Math.min(height - 22, Math.round(height * row)));
  for (let j = y - 16; j <= y + 16; j += 8)
    for (let x = 24; x <= width - 24; x += 16) {
      if (x > width * left - 20 && x < width * right + 20) continue;
      const d = match(previous, current, x, j, scores);
      if (Number.isFinite(d)) values.push(d);
    }
  if (values.length < 5) return;
  values.sort((a, b) => a - b);
  const mid = 0.5 * (values[values.length >> 1] + values[(values.length - 1) >> 1]);
  if (
    values.filter((x) => Math.abs(x - mid) <= Math.max(1, Math.abs(mid) * 0.35)).length <
    0.6 * values.length
  )
    return;
  return mid / width;
}

export function panTracker() {
  const sample = document.createElement('canvas');
  sample.width = width;
  sample.height = height;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  let prev = new Uint8Array(width * height),
    curr = prev.slice(),
    ready = false;
  return (source, points) => {
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    for (let j = 0; j < curr.length; j++)
      curr[j] = (pixels[4 * j] + 2 * pixels[4 * j + 1] + pixels[4 * j + 2]) >> 2;
    let pan;
    if (ready && points?.[27] && points[28]) {
      const x = [23, 24, 25, 26, 27, 28, 31, 32].map((id) => points[id]?.x).filter(Number.isFinite);
      const y = Math.max(points[27].y, points[28].y);
      if (x.length >= 4 && y > 0.25 && y < 1.05)
        pan = floorFlow(prev, curr, Math.min(...x), Math.max(...x), y);
    }
    ready = true;
    [prev, curr] = [curr, prev];
    return pan;
  };
}
