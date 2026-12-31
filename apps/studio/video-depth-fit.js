import { landmark } from './retarget.js';
import { holdRadius } from './video-contacts.js';
import { massCenter } from './video-flight-fit.js';
import { settleDepthBreaks } from './video-depth-continuity.js';

// Apparent torso scale can vary as the performer folds over a planted
// foot. Only cancel depth motion that returns within the same support.
// Project each change onto the common direction of travel of the root
// and *every* grounded endpoint. Keep image X/Y, timing and joint angles.
export function fitDepth(input, support) {
  const { positions: p, rig, start, end, frames, stride, rate, aspect, forelegs, friction } = input;
  const { pads, plantEdges } = support;
  const n = end - start;
  if (
    !input.depth ||
    input.mode !== 'body' ||
    !plantEdges ||
    n < 10 ||
    !(rate >= 12 && rate <= 36) ||
    !(friction > 0)
  )
    return 0;
  const ids = pads.length === 2 ? [27, 28] : [27, 28, 28, 27];
  const step = new Float64Array(n);
  const leg = pads.map(
    (j) =>
      rig.joints[j - 1].p.distanceTo(rig.joints[j - 2].p) +
      rig.joints[j - 2].p.distanceTo(rig.joints[j - 3].p),
  );
  const stepSize = (foot) =>
    Math.min(Math.abs(p[foot + 2] - p[foot + 2 - stride]), Math.abs(p[foot + 5] - p[foot + 5 - stride]));
  let candidates;
  const limits = leg.map((length) => Math.max(0.2 * length, 3 / rate));
  const at = (i) => (start + i) * stride;
  const distance = (from, i, id) => {
    const a = landmark(frames[start + from]?.image, id),
      b = landmark(frames[start + i]?.image, id);
    for (const v of [a, b])
      if (!v || !((v.visibility ?? 1) >= 0.65 && v.x > 0.01 && v.x < 0.99 && v.y > 0.01 && v.y < 0.99))
        return Infinity;
    return Math.hypot(aspect * (a.x - b.x), a.y - b.y);
  };
  // Units here are metres per sample squared. Reserve half the
  // acceleration budget at a reversal for each side of the turn.
  const acc = Math.min(0.0045, 5 / (rate * rate));
  const span = Math.max(...rig.joints.map((j) => j.p.y));
  let prior,
    lastChanged = -2,
    count = 0;
  const centre = new Float64Array(3);
  function apply(a, b) {
    if (
      a.first <= lastChanged + 1 ||
      !(a.mask & b.mask) ||
      a.sign === b.sign ||
      b.first - a.last > 0.4 * rate ||
      b.last - a.first > 2 * rate ||
      Math.max(a.peak, b.peak) < 0.9
    )
      return false;
    const amount = Math.min(a.sum, b.sum, 0.18, 0.13 * span) * Math.min(friction / 0.8, 1);
    if (amount < 0.008) return false;
    // Equal and opposite integrated corrections preserve both endpoints.
    // Bound the gain analytically for each squared acceleration objective.
    const changes = new Float64Array(b.last - a.first + 3);
    let z = 0;
    for (let i = a.first; i < b.last; i++) {
      if (i <= a.last) z -= (a.sign * amount * step[i]) / a.sum;
      else if (i >= b.first) z -= (b.sign * amount * step[i]) / b.sum;
      changes[i - a.first + 1] = z;
    }
    let rootBefore = 0,
      comBefore = 0;
    let square = 0,
      rootDot = 0,
      comDot = 0;
    let last, prev;
    let supportMask = a.mask & b.mask;
    for (let i = a.first - 2; i <= b.last + 1; i++) {
      const row = at(i),
        f = frames[start + i];
      if (
        !f?.image ||
        f.cut ||
        f.poseEdited ||
        input.travel?.speed?.[i] ||
        !pads.some((j) => Math.min(p[row + 3 * j + 1], p[row + 3 * j + 4]) <= 1e-5)
      )
        return false;
      if (i >= a.first - 1 && i <= b.last) {
        for (const [slot, pad] of pads.entries()) {
          if (!(supportMask & (1 << slot))) continue;
          // A slow step or a slow-motion jump can pass a speed check
          // on each edge. Require the same observed hold across the gap.
          const k = row + 3 * pad,
            id = ids[slot];
          if (
            Math.min(p[k + 1], p[k + 4]) > 0.0005 ||
            !(distance(a.first - 1, i, id) <= holdRadius && distance(a.first - 1, i, id + 4) <= holdRadius)
          )
            supportMask &= ~(1 << slot);
        }
        if (!supportMask) return false;
      }
      for (let j = row + 2; j < row + 3 * rig.joints.length; j += 3)
        if (Math.abs(p[j]) >= 999.8) return false;
      const com = massCenter(input, start + i, centre)[2];
      if (i >= a.first) {
        const j = i - a.first,
          delta = changes[j + 1] - 2 * changes[j] + (changes[j - 1] ?? 0);
        square += delta * delta;
        const rootD2 = p[row + 2] - 2 * p[row + 2 - stride] + p[row + 2 - 2 * stride];
        const comD2 = com - 2 * last + prev;
        rootBefore += rootD2 ** 2;
        comBefore += comD2 ** 2;
        rootDot += delta * rootD2;
        comDot += delta * comD2;
      }
      prev = last;
      last = com;
    }
    const gain = Math.min(1, (-1.9 * Math.max(comDot, rootDot)) / square);
    if (!(gain * amount > 0.005)) return false;
    // Recheck the stored floats. At large world offsets rounding can
    // erase a small theoretical gain. Scratch holds at most two seconds
    // plus the neighbouring keys used by the acceleration stencil.
    const bank = p.subarray(at(a.first - 2), at(b.last + 2));
    const trial = bank.slice(),
      candidate = { ...input, positions: trial };
    let rootAfter = 0,
      comAfter = 0;
    for (let i = 0; i < trial.length / stride; i++) {
      const row = i * stride;
      if (i >= 2 && i < changes.length - 1) {
        const dz = gain * changes[i - 1];
        for (let j = row + 2; j < row + 3 * rig.joints.length; j += 3) trial[j] += dz;
      }
      const com = massCenter(candidate, i, centre)[2];
      if (i >= 2) {
        rootAfter += (trial[row + 2] - 2 * trial[row + 2 - stride] + trial[row + 2 - 2 * stride]) ** 2;
        comAfter += (com - 2 * last + prev) ** 2;
      }
      prev = last;
      last = com;
    }
    if (!(rootAfter < rootBefore && comAfter < comBefore)) return false;
    bank.set(trial);
    return true;
  }
  let run;
  function finish() {
    if (!run) return;
    const r = run;
    run = undefined;
    if (r.last - r.first < 3) return;
    for (let i = r.last; i >= r.first; i--) {
      step[i] = Math.min(step[i], i === r.last ? acc / 2 : step[i + 1] + acc);
      r.sum += step[i];
    }
    if (prior && apply(prior, r)) {
      count++;
      lastChanged = r.last;
      prior = undefined;
    } else prior = r;
  }
  for (let i = 2; i < n - 1; i++) {
    const row = at(i),
      dz = p[row + 2] - p[row + 2 - stride],
      sign = Math.sign(dz);
    let bound = Math.min(0.8 * Math.abs(dz), 1.25 / rate),
      seen = 0;
    for (const [slot, j] of pads.entries()) {
      const foot = row + 3 * j;
      let grounded = false;
      for (const m of [foot, foot + 3]) {
        if (Math.max(p[m + 1], p[m + 1 - stride]) > 0.0005) continue;
        grounded = true;
        bound = Math.min(bound, 0.92 * sign * (p[m + 2] - p[m + 2 - stride]));
      }
      if (!grounded || (forelegs === 'arms' && pads.length === 4 && slot % 2)) continue;
      const edge = i * pads.length + slot;
      const flanked = plantEdges[edge - pads.length] && plantEdges[edge + pads.length];
      if (
        (plantEdges[edge] || flanked) &&
        rate * distance(i - 1, i, ids[slot]) < 0.18 &&
        rate * distance(i - 1, i, ids[slot] + 4) < 0.18
      ) {
        seen |= 1 << slot;
        // A quiet image can hide a large depth discontinuity. Check
        // both ends of the foot to avoid reporting a pivot as a slide.
        if (flanked && stepSize(foot) > limits[slot]) {
          candidates ??= new Uint8Array(n);
          candidates[i] |= 1 << slot;
        }
      }
    }
    if (!seen || !(bound > 0)) {
      finish();
      continue;
    }
    if (run && (sign !== run.sign || !(run.mask & seen))) finish();
    run ??= { first: i, sign, sum: 0, peak: 0, mask: seen };
    run.mask &= seen;
    run.last = i;
    run.peak = Math.max(run.peak, Math.abs(dz) * rate);
    step[i] = Math.min(i === run.first ? acc / 2 : step[i - 1] + acc, bound);
  }
  finish();
  // Rank the residuals after every pair has been applied.
  if (candidates) {
    count += settleDepthBreaks(input, pads, candidates, ids, distance);
    const rank = () => {
      let peak = 0,
        sample;
      for (const [i, mask] of candidates.entries()) {
        if (!mask) continue;
        for (const [slot, j] of pads.entries()) {
          if (!(mask & (1 << slot))) continue;
          const foot = at(i) + 3 * j;
          // A subsequent slow-motion solve can release an apparent plant.
          if ([foot, foot - stride].some((k) => Math.min(p[k + 1], p[k + 4]) > 0.0005)) continue;
          const residual = stepSize(foot);
          if (residual > Math.max(peak, limits[slot])) {
            peak = residual;
            sample = start + i;
          }
        }
      }
      if (peak) input.onDepthSlip?.(sample, peak);
    };
    if (input.deferDepthReview) input.deferDepthReview(rank);
    else rank();
  }
  return count;
}
