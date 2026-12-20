// Match a small texture patch around each marked endpoint. The search is
// bounded in both space and time. Low contrast and off-screen points fail
// explicitly, so a bad track cannot silently drift for the rest of a take.
const radius = 7;
const inside = (img, x, y) => x >= radius && y >= radius && x + radius < img.width && y + radius < img.height;
export function markPatch(img, p) {
  const x = Math.round(p.x),
    y = Math.round(p.y);
  if (!inside(img, x, y)) throw new Error('Mark a point farther from the edge of the video.');
  const values = [];
  const sum = [0, 0, 0];
  let squared = 0;
  for (let j = -radius; j <= radius; j += 2)
    for (let i = -radius; i <= radius; i += 2) {
      const index = 4 * ((y + j) * img.width + x + i);
      for (let k = 0; k < 3; ++k) {
        const v = img.data[index + k];
        values.push(v);
        sum[k] += v;
        squared += v * v;
      }
    }
  const n = values.length;
  const variance = squared / n - sum.reduce((s, v) => s + 3 * (v / n) ** 2, 0);
  if (variance < 25) throw new Error('Choose a textured point such as a seam or a high contrast marker.');
  return { x, y, values, variance };
}
export function followPatch(img, patch) {
  const { x, y, values } = patch;
  let best = Infinity,
    px = x,
    py = y;
  const check = (cx, cy) => {
    if (!inside(img, cx, cy)) return;
    let score = 0.025 * ((x - cx) ** 2 + (y - cy) ** 2) * values.length,
      index = 0;
    for (let j = -radius; j <= radius; j += 2) {
      for (let i = -radius; i <= radius; i += 2) {
        const offset = 4 * ((cy + j) * img.width + cx + i);
        for (let k = 0; k < 3; k++) {
          const delta = img.data[offset + k] - values[index++];
          score += delta * delta;
        }
      }
      if (score >= best) return;
    }
    best = score;
    px = cx;
    py = cy;
  };
  const range = Math.max(12, Math.min(36, Math.ceil(img.width * 0.05)));
  check(x, y);
  for (let a = -range; a <= range; ++a) for (let b = -range; b <= range; ++b) check(x + a, y + b);
  const error = Math.sqrt(best / values.length);
  if (error > 55 || error ** 2 > 0.75 * patch.variance)
    throw new Error('Tracking lost. Trim the selection or choose clearer marks.');
  return { ...patch, x: px, y: py, confidence: 1 - error / 70 };
}
