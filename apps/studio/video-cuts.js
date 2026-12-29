import { landmark } from './retarget.js';

// Each observation is a 32 × 18 thumbnail. Keep only 8 × 6 local colour
// sums between samples. A moving arm can change a few tiles dramatically,
// so cap each tile's contribution and require a broad change.
const width = 32,
  height = 18;
function signature(pixels) {
  const sums = new Uint16Array(8 * 6 * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = 3 * (8 * Math.floor(y / 3) + Math.floor(x / 4));
      const offset = 4 * (y * width + x);
      for (let c = 0; c < 3; c++) sums[tile + c] += pixels[offset + c];
    }
  }
  return sums;
}

function difference(a, b) {
  let score = 0;
  for (let i = 0; i < a.length; i += 3) {
    const change = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    score += Math.min(80, change / (12 * 3));
  }
  return score / (8 * 6);
}

// Return the first sample of the new shot only after the change persists.
// Discard both edges of a flash instead of reporting the return as a cut.
export function cutDetector() {
  let previous,
    pending,
    priorChange = 0,
    index = 0;
  return (pixels, time) => {
    const current = signature(pixels);
    const change = previous ? difference(previous, current) : 0;
    let cut = -1;
    if (pending) {
      if (change > 0.6 * pending.change || difference(pending.before, current) < 0.6 * pending.change)
        pending = undefined;
      else if (time - pending.time >= 0.08) {
        cut = pending.index;
        pending = undefined;
      }
    } else if (change >= 26 && change > 1.7 * priorChange) {
      pending = { index, time, change, before: previous };
    }
    previous = current;
    priorChange = change;
    index++;
    return cut;
  };
}

export function videoCuts() {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const detect = cutDetector();
  return (source, time) => {
    ctx.drawImage(source, 0, 0, width, height);
    return detect(ctx.getImageData(0, 0, width, height).data, time);
  };
}

// Repeated takes often reuse the same camera and background. Look for
// a sudden sideways reset of both the hips and shoulders following a
// quiet frame. Require the new position to persist, reject vertical jumps,
// and allow one missed detection at the boundary between shots.
function torso(frame) {
  if (!frame?.image) return;
  const p = [11, 12, 23, 24].map((i) => landmark(frame.image, i));
  if (p.every((v) => v && Number.isFinite(v.x) && (v.visibility ?? 1) >= 0.55))
    return [(p[0].x + p[1].x) / 2, (p[2].x + p[3].x) / 2];
}

export function isShotBoundary(frames, i) {
  if (frames[i]?.cut) return true;
  if (i < 2 || !frames[i - 1]?.image || !frames[i] || frames[i].time - frames[i - 1].time > 0.2) return false;
  const start = frames[i].image ? i : i + 1;
  const before = torso(frames[i - 1]),
    after = torso(frames[start]);
  if (!before || !after) return false;
  const a = after[0] - before[0],
    b = after[1] - before[1];
  const shift = Math.min(Math.abs(a), Math.abs(b));
  if (a * b <= 0 || shift < 0.045) return false;
  const still = torso(frames[i - 2]),
    later = torso(frames[start + 1]);
  return (
    !!still &&
    !!later &&
    before.every(
      (x, j) => Math.abs(still[j] - x) < 0.3 * shift && (later[j] - x) * Math.sign(a) > 0.65 * shift,
    )
  );
}

// A take ends at the last actual sample before a cut. Never count the
// sampling gap across that boundary towards either take's minimum length.
export function shotCuts(frames, minSeconds = 0.2) {
  const cuts = [];
  let start = 0;
  for (let i = 1; i < frames.length; i++) {
    if (
      isShotBoundary(frames, i) &&
      frames[i - 1].time - frames[start].time >= minSeconds - 1e-9 &&
      frames.at(-1).time - frames[i].time >= minSeconds - 1e-9
    ) {
      cuts.push(i);
      start = i;
    }
  }
  return cuts;
}
