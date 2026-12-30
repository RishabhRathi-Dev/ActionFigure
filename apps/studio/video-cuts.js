import { landmark } from './retarget.js';

// Camera changes can rearrange detail while keeping almost identical
// average colours. Compare thumbnail pixels before averaging. The cap
// prevents even a high-contrast arm crossing the shot from dominating.
const width = 96,
  height = 54;

function difference(a, b) {
  let score = 0;
  for (let i = 0; i < a.length; i += 4) {
    const change = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    score += Math.min(60, change / 3);
  }
  return score / (a.length / 4);
}

// Return the first sample of the new shot only after the change persists.
// Discard both edges of a flash instead of reporting the return as a cut.
export function cutDetector() {
  let previous,
    pending,
    priorChange = 0,
    index = 0;
  return (current, time) => {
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
      pending = { index, time, change, before: previous.slice() };
    }
    // The decoder may reuse its buffer. Keep one owned thumbnail, plus
    // the pre-cut thumbnail only while a candidate awaits confirmation.
    previous ??= new Uint8ClampedArray(current.length);
    previous.set(current);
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
  if (!p.every((v) => v && Number.isFinite(v.x) && Number.isFinite(v.y) && (v.visibility ?? 1) >= 0.55))
    return;
  return [0, 2].map((j) => ({ x: (p[j].x + p[j + 1].x) / 2, y: (p[j].y + p[j + 1].y) / 2 }));
}

const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// A single-person tracker may reacquire a bystander after losing its
// target. Flag a sustained move of both torso centres across a short
// dropout. A change of shot or a fast camera move can look similar.
export function possibleSubjectChange(frames, i) {
  if (i < 2 || frames[i]?.image || !frames[i - 1]?.image || frames[i - 1].cut) return false;
  let next = i;
  while (next < frames.length && !frames[next]?.image) {
    if (frames[next]?.cut || next - i >= 5) return false;
    next++;
  }
  if (
    !frames[next + 1] ||
    frames[next].cut ||
    frames[next + 1].cut ||
    !(frames[next].time - frames[i - 1].time <= 0.21)
  )
    return false;
  const before = torso(frames[i - 1]),
    after = torso(frames[next]);
  if (!before || !after) return false;
  const threshold = Math.max(0.18, 2 * Math.max(distance(...before), distance(...after)));
  if (before.some((p, j) => distance(p, after[j]) < threshold)) return false;
  const prior = torso(frames[i - 2]),
    later = torso(frames[next + 1]);
  return (
    !!prior &&
    !!later &&
    before.every(
      (p, j) => distance(prior[j], p) < threshold * 0.25 && distance(later[j], after[j]) < threshold * 0.25,
    )
  );
}

export function isShotBoundary(frames, i) {
  if (frames[i]?.cut) return true;
  // Longer gaps warrant review too, but splitting at their start
  // can leave too few valid poses in a short final take.
  if (!frames[i]?.image && (frames[i + 1]?.image || frames[i + 2]?.image) && possibleSubjectChange(frames, i))
    return true;
  // A pose tracker may reacquire the subject one sample early or late.
  // Prefer the precise optical edit when both signals are available.
  if (frames[i - 1]?.cut || frames[i + 1]?.cut) return false;
  if (i < 2 || !frames[i - 1]?.image || !frames[i] || frames[i].time - frames[i - 1].time > 0.2) return false;
  const start = frames[i].image ? i : i + 1;
  const before = torso(frames[i - 1]),
    after = torso(frames[start]);
  if (!before || !after) return false;
  const a = after[0].x - before[0].x,
    b = after[1].x - before[1].x;
  const shift = Math.min(Math.abs(a), Math.abs(b));
  if (a * b <= 0 || shift < 0.02) return false;
  const still = torso(frames[i - 2]),
    later = torso(frames[start + 1]);
  if (!still || !later) return false;
  const largest = Math.max(Math.abs(a), Math.abs(b));
  if (
    before.some(
      (p, j) => distance(still[j], p) >= 0.3 * largest || (later[j].x - p.x) * Math.sign(a) <= 0.65 * shift,
    )
  )
    return false;
  if (largest >= 0.045) {
    // A fast lateral sprint can start abruptly. If both body centres
    // continue at speed for two more samples this is continuous motion.
    const next = torso(frames[start + 2]);
    return (
      !next ||
      !after.every(
        (p, j) =>
          (later[j].x - p.x) * Math.sign(a) > 0.5 * shift &&
          (next[j].x - later[j].x) * Math.sign(a) > 0.5 * shift,
      )
    );
  }

  // For smaller resets require quiet samples on both sides. Reject
  // predominantly vertical motion and jitter on a close-up subject.
  const size = Math.min(distance(...before), distance(...after));
  return (
    shift > 0.1 * size &&
    after.every((p, j) => Math.abs(p.y - before[j].y) < 2 * largest && distance(p, later[j]) < 0.55 * shift)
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
