import { followAccent } from './video-accent.js';
import { commitGrip } from './video-grip-path.js';
import { settleAlignedGrip } from './video-grip-sign.js';
import { point, validLines } from './video-direction.js';
import { swingLines } from './video-swing.js';
const rad = Math.PI / 180;
const turn = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// A fixed background can outvote a moving handle in frame-by-frame
// contrast. Test the dominant *undirected* axis across the shot. This
// includes rotated footage. Never replace a supported stationary grip.
export function recoverMovingGrip({ frames, start, end, rate, positions, stride, reverse }, grip) {
  if (
    !(rate >= 15 && rate <= 30) ||
    end - start < rate ||
    stride !== 75 ||
    !Number.isFinite(grip.aspect) ||
    grip.aspect <= 0
  )
    return;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > frames.length ||
    positions.length < stride * end
  )
    return;
  // Estimate the winning axis from doubled angles. Using a bin edge
  // biases near-threshold headings differently under camera rotation.
  const votes = new Uint32Array(30),
    xx = new Float64Array(30),
    yy = new Float64Array(30);
  let visible = 0;
  for (let i = start; i < end; i++) {
    const f = frames[i],
      w = f?.weapon,
      k = i * stride + 72;
    const length = Math.hypot(positions[k], positions[k + 1], positions[k + 2]);
    if (
      !f ||
      !(Math.abs(length - 1) < 1e-5) ||
      (i > start && f.cut) ||
      f.poseEdited ||
      Number.isFinite(f.weaponAngle) ||
      !Number.isFinite(f.time) ||
      (i > start && Math.abs((f.time - frames[i - 1].time) * rate - 1) > 0.2)
    )
      return;
    if (!validLines(w) || w[1] < 0.24) continue;
    visible++;
    const bin = ((Math.floor(w[0] / 6) % 30) + 30) % 30;
    for (const b of [bin, (bin + 1) % 30]) {
      votes[b]++;
      xx[b] += Math.cos(w[0] * (2 * rad));
      yy[b] += Math.sin(w[0] * (2 * rad));
    }
  }
  const count = Math.max(...votes);
  // Partial netting or a fence may cover just part of the frame.
  // Colour alone cannot settle these intermittent sightings.
  const partial = count * 2 < end - start;
  if (partial && (!grip.single || count < Math.max(rate / 2, (end - start) / 5, visible / 2))) return;
  const winner = votes.indexOf(count),
    backdrop = 0.5 * Math.atan2(yy[winner], xx[winner]);
  const fit = { frames, start, end, rate, positions, stride, reverse, aspect: grip.aspect };
  if (!grip.single) return followAccent(fit);
  const common = (a) => Math.abs(Math.cos(a - backdrop)) > 0.94;
  if (count >= rate && end - start >= 2 * rate) settleAlignedGrip(fit, common);
  // Replacing the axis as well as its polarity takes stronger evidence.
  if (partial && count * 3 < 2 * visible) return;
  let n = 0,
    support = 0,
    biasX = 0,
    biasY = 0,
    cx = 0,
    cy = 0,
    min = Infinity,
    max = -Infinity;
  const observations = new Array(end - start);
  for (let i = start; i < end; i++) {
    const f = frames[i],
      rays = swingLines(frames, i, start, end);
    const wrist = point(f.image, 16, grip.aspect, 1, 0.5),
      index = point(f.image, 20, grip.aspect, 1, 0.35);
    if (!wrist || !index) continue;
    const x = index.x - wrist.x,
      y = wrist.y - index.y;
    const weak = Math.hypot(x, y) < 0.005;
    const hand = Math.atan2(y, x);
    const record = { hand, weak };
    observations[i - start] = record;
    if (!rays || weak) continue;
    const across = wrist.x * Math.sin(backdrop) + wrist.y * Math.cos(backdrop);
    let best = 0.32;
    for (const p of rays) {
      if (p.score < 0.47 || p.clean < 4 || Math.abs(p.offset) > 7) continue;
      const a = p.angle * rad,
        d = turn(a - hand);
      if (common(a)) {
        if (Math.cos(a - hand) > 0.7 && !record.confirmed) {
          support++;
          record.confirmed = true;
        }
        continue;
      }
      if (Math.abs(d) > 0.75) continue;
      const score = (p.score * Math.cos(d) ** 2) / (1 + 0.06 * Math.abs(p.offset));
      if (score > best) {
        best = score;
        record.observed = a;
      }
    }
    if (record.observed === undefined) continue;
    min = Math.min(min, across);
    max = Math.max(max, across);
    n++;
    biasX += Math.cos(record.observed - hand);
    biasY += Math.sin(record.observed - hand);
    cx += Math.cos(hand);
    cy += Math.sin(hand);
  }
  // The grip must cross the repeating line and change direction while
  // other evidence follows it. A long hold alone proves neither.
  if (
    n < Math.max(0.5 * rate, 0.12 * (end - start)) ||
    max - min < 0.12 ||
    Math.hypot(biasX, biasY) < 0.9 * n ||
    Math.hypot(cx, cy) > 0.87 * n ||
    support > n / 2
  )
    return partial ? undefined : followAccent(fit);
  const bias = Math.atan2(biasY, biasX);
  const radius = Math.ceil(rate * 0.35);
  // Use only neighbouring directions with a consistent hand pose.
  // Never propagate a candidate through a gap in the observations.

  for (let i = 0; i < observations.length; i++) {
    const rec = observations[i];
    if (!rec || rec.confirmed || rec.weak) continue;
    const w = frames[start + i].weapon;
    if (validLines(w) && w[1] > 0.32 && !common(w[0] * rad)) continue;
    let matches = 0,
      x = 0,
      y = 0;
    let from = i,
      to = i;
    while (from > Math.max(0, i - radius) && observations[from - 1]) from--;
    while (to < Math.min(observations.length - 1, i + radius) && observations[to + 1]) to++;
    for (let j = from; j <= to; j++) {
      const p = observations[j];
      if (p?.observed === undefined || Math.cos(p.hand - rec.hand) < 0.6) continue;
      const weight = 1 / (1 + Math.abs(j - i));
      const d = turn(p.observed - p.hand);
      matches++;
      x += weight * Math.cos(d);
      y += weight * Math.sin(d);
    }
    if (matches < 3) continue;
    rec.angle = rec.hand + Math.atan2(y + 0.25 * Math.sin(bias), x + 0.25 * Math.cos(bias));
  }
  recoverFoldedGrip({ observations, frames, start, end, rate, aspect: grip.aspect, common });
  if (partial) {
    // Keep only sustained departures from a solved background line.
    // At the pole a small change in depth can reverse the projection.
    const supported = (i) => {
      const a = observations[i]?.angle,
        k = (start + i) * stride + 72;
      return (
        a !== undefined &&
        !common(a) &&
        Math.abs(positions[k + 2]) <= 0.95 &&
        common(Math.atan2(positions[k + 1], positions[k]))
      );
    };
    let first = 0;
    for (let i = 0; i <= observations.length; i++) {
      if (i < observations.length && supported(i)) continue;
      if (i - first < 0.12 * rate) observations.fill(undefined, first, i);
      if (i < observations.length) observations[i] = undefined;
      first = i + 1;
    }
  }
  commitGrip(fit, observations);
  if (!partial) followAccent(fit);
}

// When the wrist folds back, the line from wrist to fingertip turns
// before the handle. Look for a sustained moving shaft across the
// knuckles. Reject the forearm itself, even when it gives a strong ray.
function recoverFoldedGrip({ observations, frames, start, end, rate, aspect, common }) {
  const radius = Math.ceil(0.14 * rate);
  function cue(i) {
    const rec = observations[i],
      f = frames[start + i];
    if (!rec || rec.confirmed || rec.observed !== undefined || !f) return;
    if (validLines(f.weapon) && f.weapon[1] > 0.32 && !common(f.weapon[0] * rad)) return;
    const r = swingLines(frames, start + i, start, end)?.[0];
    if (!r || r.score < 0.55 || r.clean < 7 || Math.abs(r.offset) > 9) return;
    const a = r.angle * rad;
    if (common(a) || (!rec.weak && Math.cos(rec.hand - a) > 0.65)) return;
    const get = (j) => point(f.image, j, aspect, 1, 0.35);
    const pinky = get(18),
      index = get(20),
      elbow = get(14),
      wrist = get(16);
    if (!pinky || !index || !elbow || !wrist) return;
    const arm = Math.atan2(wrist.y - elbow.y, elbow.x - wrist.x);
    if (Math.cos(a - arm) > 0.92) return;
    const x = index.x - pinky.x,
      y = pinky.y - index.y;
    const across = Math.hypot(x, y) > 0.002 && Math.cos(a - Math.atan2(y, x)) > 0.85;
    return { a, across };
  }
  const cues = observations.map((_, i) => cue(i));
  for (let i = 0; i < cues.length; i++) {
    const p = cues[i];
    if (!p) continue;
    let n = 0,
      matches = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(cues.length - 1, i + radius); j++) {
      if (!cues[j] || Math.cos(cues[j].a - p.a) < 0.86) continue;
      n++;
      if (cues[j].across) matches++;
    }
    if (n >= 3 && matches >= 2) observations[i].fold = p.a;
  }

  let prev;
  for (let i = 0; i < cues.length; i++) {
    const p = observations[i];
    const sight = frames[start + i].weapon;
    if (
      !p ||
      (validLines(sight) && sight[1] > 0.32 && !common(sight[0] * rad)) ||
      p.confirmed ||
      p.observed !== undefined
    ) {
      prev = undefined;
      continue;
    }
    if (p.fold === undefined) continue;
    if (prev !== undefined && i - prev <= radius && Math.cos(p.fold - observations[prev].fold) > 0.8) {
      const a = observations[prev].fold;
      for (let j = prev; j <= i; j++) {
        observations[j].angle = a + (turn(p.fold - a) * (j - prev)) / (i - prev);
      }
    }
    prev = i;
  }
}
