import { landmark } from './retarget.js';
const directions = Array.from({ length: 120 }, (_, i) => [
  Math.cos((i * Math.PI) / 60),
  -Math.sin((i * Math.PI) / 60),
]);
const positive = (d) => Math.min(1, Math.max(0, d));
// Compare the palm area with the central interval of four neighbouring
// exposures. Distance outside this interval rejects stationary detail
// and tolerates one outlier (e.g. the same blade on a nearby frame).
function motionRay([a, b, mid, c, d], w, h, image, g, range = 1, offsets, cue) {
  const visible = (id, minimum = 0.27) => {
    const p = landmark(image, id);
    return p && (p.visibility ?? 1) >= minimum && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1
      ? { x: p.x * w, y: p.y * h }
      : null;
  };
  const r = visible(16),
    left = visible(11),
    right = visible(12),
    hipL = visible(23),
    hipR = visible(24);
  if (!r || !left || !right || !hipL || !hipR) return;
  const finger = visible(20),
    little = visible(18),
    elbow = visible(14);
  const cx = finger && little ? r.x * 0.4 + (finger.x + little.x) * 0.3 : r.x;
  const cy = finger && little ? r.y * 0.4 + (finger.y + little.y) * 0.3 : r.y;
  const torso = Math.max(
    0.09 * h,
    Math.min(
      0.44 * h,
      Math.hypot(left.x + right.x - hipL.x - hipR.x, left.y + right.y - hipL.y - hipR.y) * 0.5,
    ),
  );
  const radius = torso * (0.6 + 1.5 * range) + 5;
  const x1 = Math.max(0, Math.floor(cx - radius)),
    x2 = Math.min(w, Math.ceil(cx + radius));
  const y1 = Math.max(0, Math.floor(cy - radius)),
    y2 = Math.min(h, Math.ceil(cy + radius));
  const [da, db, dc, dd] = offsets;
  const first = Math.max(x1, -Math.min(...offsets));
  const last = Math.min(x2, w - Math.max(...offsets));
  let sum = 0;
  for (let j = y1; j < y2; j++)
    for (let k = w * j + x1; k < w * j + x2; k++) {
      if (k < w * j + first || k >= w * j + last) {
        g[k] = 0;
        continue;
      }
      const u = Math.min(Math.max(a[k + da], b[k + db]), Math.max(c[k + dc], d[k + dd]));
      const v = Math.max(Math.min(a[k + da], b[k + db]), Math.min(c[k + dc], d[k + dd]));
      const delta = Math.abs(mid[k] - (u + v) * 0.5) - 0.5 * Math.abs(u - v);
      const score = positive((delta - 7) / 32);
      g[k] = score;
      sum += score;
    }
  const busy = sum / ((x2 - x1) * (y2 - y1));
  if (busy < 0.001 || busy > 0.42) return;
  const toE = elbow ? Math.atan2(cy - elbow.y, elbow.x - cx) : null;
  const toS = Math.atan2(cy - right.y, right.x - cx);
  // A narrow moving strip must separate from both flanks. Reward
  // consistent light or dark contrast and continuity along the shaft.
  const scores = [];
  let shortScore = 0;
  const margin = Math.ceil(0.22 * torso) + 3;
  for (let i = 0; i < directions.length; i++) {
    const [cos, sin] = directions[i];
    const shift = (r) => Math.round(-sin * r * torso) + w * Math.round(cos * r * torso);
    const near = shift(0.018),
      far = shift(0.1),
      ext = shift(0.16);
    const step = range * 0.044 * torso;
    let best = 0,
      details;
    for (let offset = -9; offset <= 9; offset++) {
      const ox = cx - offset * 0.04 * torso * sin,
        oy = cy + offset * 0.04 * torso * cos;
      let dark = 0,
        bright = 0,
        nearRun = 0,
        farRun = 0,
        energy = 0,
        glint = 0,
        clean = 0,
        n = 0,
        background = 0,
        distal = 0,
        prox = 0;
      for (let j = 0; j < 27; j++) {
        const len = torso * 0.22 + j * step;
        const x = Math.floor(ox + cos * len),
          y = Math.floor(oy + sin * len);
        if (x < margin || x >= w - margin || y < margin || y >= h - margin) break;
        const k = x + w * y;
        const m = (g[k] + g[k + near] + g[k - near]) / 3;
        const f = 0.5 * (g[k - far] + g[k + far]);
        const z = 0.5 * (g[k - ext] + g[k + ext]);
        const noise = 0.68 * f + 0.32 * z;
        background += noise;
        const net = m - noise;
        const isol = Math.min(1, m * 2) * (1 - noise) * (1 - noise);
        if (m > 0.15 && noise < 0.13) clean++;

        const z1 = (g[k - far] + g[k - ext]) * 0.5,
          z2 = (g[k + far] + g[k + ext]) * 0.5;
        const narrow = m * (1 - z1) * (1 - z2);
        const core = (mid[k] + mid[k + near] + mid[k - near]) / 3;
        const bg1 = (mid[k - far] + mid[k - ext]) * 0.5,
          bg2 = (mid[k + far] + mid[k + ext]) * 0.5;
        dark += positive((Math.min(bg1, bg2) - core) / 36) * narrow;
        bright += positive((core - Math.max(bg1, bg2)) / 36) * narrow;
        const hit = positive(m * 1.9) * (1 - z1) * (1 - z2);
        if (j >= 10) farRun += hit;
        else nearRun += hit;
        energy += isol;
        glint += m * (1 - noise) * (1 - noise);
        if (j >= 9) distal += net;
        else prox += net;

        // Projected length may collapse during a camera-axis crossing.
        // Keep the strongest compact shaft separately from long rays.
        if (j === 5 && Math.abs(offset) <= 2) {
          const contrast = Math.max(dark, bright);
          const strength = (contrast + nearRun + 0.5 * clean + prox) / 6 - 0.075 * Math.abs(offset);
          if (strength > shortScore) {
            shortScore = strength;
            cue.compact =
              strength >= 1.5 && contrast >= 2.5 && clean >= 3 && background <= 1.2 ? i * 3 : undefined;
          }
        }
        n++;
      }
      if (n < 12) continue;
      const nearScore = prox / 9,
        farScore = distal / (n - 9);
      const score =
        (energy * 0.3 +
          glint * 0.55 +
          clean * 0.55 +
          Math.max(bright, dark) +
          0.62 * Math.min(farRun, nearRun * 1.5)) /
          (n + 2) -
        0.018 * Math.abs(offset) +
        0.33 * Math.min(nearScore, farScore) +
        0.18 * farScore;
      if (score > best) {
        best = score;
        details = { offset, clean, background: background / n };
      }
    }
    const angle = (i * Math.PI) / 60,
      arm = toE == null ? 0 : Math.cos(angle - toE),
      chest = Math.cos(angle - toS);
    if (best >= 0.5)
      scores.push({ angle: i * 3, score: best * (arm > 0.89 || chest > 0.91 ? 0.78 : 1), ...details });
  }
  scores.sort((a, b) => b.score - a.score);
  // Suppress nearby maxima before saving just the strongest alternatives.
  const peaks = [];
  for (let i = 0; i < scores.length && peaks.length < 4; i++) {
    const p = scores[i];
    let clear = true;
    for (let j = 0; j < i; j++)
      if (Math.cos(((p.angle - scores[j].angle) * Math.PI) / 180) >= 0.94) {
        clear = false;
        break;
      }
    if (clear) peaks.push(p);
  }
  if (peaks.length) return peaks;
}

// Own at most 21 greyscale frames and one scratch plane per scan,
// independent of recording length. No frame retains a pixel buffer.
// A discontinuous seek or missing pose has to warm up the window again.
export function swingTracker(width, height, range, rate) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !(range > 0 && range <= 1.55) ||
    !(rate >= 12 && rate <= 31 && width >= 32 && height >= 32 && width * height <= 800 * 800)
  )
    return;
  const step = Math.min(5, Math.round(rate / 6));
  const capacity = 4 * step + 1,
    size = width * height;
  const pool = [],
    window = [],
    scratch = new Float32Array(size);
  return (frame, pixels) => {
    if (!frame?.image || frame.poseEdited || !Number.isFinite(frame.time) || pixels?.length !== size) {
      window.length = 0;
      return;
    }
    const last = window.at(-1);
    if (last && Math.abs((frame.time - last.frame.time) * rate - 1) > 0.15) window.length = 0;
    const slot =
      window.length === capacity
        ? window.shift()
        : (pool[window.length] ??= { pixels: new Uint8Array(size) });
    slot.pixels.set(pixels);
    slot.frame = frame;
    window.push(slot);
    if (window.length < capacity || window.some(({ frame }, i) => i && frame.cut)) return;
    const centre = window[step * 2].frame;
    const samples = [0, 1, 2, 3, 4].map((i) => window[i * step].pixels);

    const offsets = cameraOffsets(window, width, step, rate);
    const cue = { from: window[0].frame.time, to: frame.time };
    const lines = motionRay(samples, width, height, centre.image, scratch, range, offsets, cue);
    if (lines) centre.swing = { lines, ...cue };
  };
}

// The user can split a take or add a cut after pixels were sampled.
// Reject any window whose exposures straddle the new boundary.
export function swingLines(frames, i, start, end) {
  const cue = frames[i]?.swing;
  if (
    !cue ||
    !(
      cue.from >= frames[start]?.time &&
      cue.to <= frames[end - 1]?.time &&
      cue.from < frames[i].time &&
      cue.to > frames[i].time
    )
  )
    return;
  const lines = cue.lines;
  if (
    Array.isArray(lines) &&
    lines.length > 0 &&
    lines.length <= 4 &&
    lines.every(
      (p) =>
        p &&
        Number.isFinite(p.angle) &&
        Number.isFinite(p.score) &&
        Number.isFinite(p.background) &&
        Number.isInteger(p.clean) &&
        Number.isInteger(p.offset),
    )
  )
    return lines;
}

// Pan is the horizontal movement of the scenery since the last
// exposure in image widths. Sample each neighbour at the same
// background point as the centre. Ignore sparse or conflicting flow.
function cameraOffsets(window, width, step, rate) {
  const flow = window.slice(1).map(({ frame }) => frame.pan);
  const seen = flow.filter((v) => Number.isFinite(v) && Math.abs(v) < 0.04).sort((a, b) => a - b);
  if (seen.length < 0.6 * flow.length) return [0, 0, 0, 0];
  const median = seen[seen.length >> 1];
  if (
    Math.abs(median) * rate < 0.035 ||
    seen.filter((v) => Math.sign(median) * v * rate > 0.018).length < 0.65 * seen.length
  )
    return [0, 0, 0, 0];
  const drift = [0];
  for (const v of flow) {
    const use = Number.isFinite(v) && Math.abs(v - median) <= Math.max(1 / 320, Math.abs(median));
    drift.push(drift.at(-1) + (use ? v : median));
  }
  return [0, 1, 3, 4].map((j) => Math.round(width * (drift[j * step] - drift[2 * step])));
}
