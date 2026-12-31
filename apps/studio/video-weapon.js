import { recoverClub } from './video-club.js';
import { settleGripSign } from './video-grip-sign.js';
import { recoverSecondaryGrip, secondaryVisible } from './video-secondary-grip.js';
import { accents } from './video-accent.js';
import { recoverMovingGrip } from './video-moving-grip.js';
import { recoverHandSweep } from './video-hand-sweep.js';
import { point, forearm, validLines, refineSwing } from './video-direction.js';
import { swingTracker } from './video-swing.js';
import { landmark } from './retarget.js';
import { MathUtils, Quaternion, Vector3 } from 'three';

// Angles are in the camera plane, with +Y up.
const directions = Array.from({ length: 180 }, (_, i) => [
  Math.cos((i * Math.PI) / 90),
  Math.sin((i * Math.PI) / 90),
]);
const { clamp } = MathUtils;

function ray(pixels, w, h, x, y, c, s, step, gap) {
  let light = 0,
    dark = 0,
    total = 0,
    last = -1,
    flat = 0;
  const dx = c * step,
    dy = -s * step;
  const near = Math.max(1.5, gap * 0.6);
  const farSide = Math.round(-s * gap) - Math.round(c * gap) * w;
  const nearSide = Math.round(-s * near) - Math.round(c * near) * w;
  const margin = Math.ceil(Math.max(near, gap)) + 1;
  for (let j = 0; j < 27; j++) {
    x += dx;
    y += dy;
    if (x < margin || y < margin || x >= w - margin || y >= h - margin) break;
    const k = Math.floor(x) + Math.floor(y) * w;
    const m = pixels[k];
    let low = 0,
      high = 0;
    for (let q = 0; q < 2; q++) {
      const offset = q === 0 ? farSide : nearSide,
        a = pixels[k - offset] - m,
        b = pixels[k + offset] - m;
      low = Math.max(low, Math.min(a, b));
      high = Math.max(high, Math.min(-a, -b));
    }
    const l = Math.min(1, Math.max(0, (low - 6) / 38)),
      d = Math.min(1, Math.max(0, (high - 6) / 38));
    const confidence = last < 0 ? 1 : clamp(1.25 - Math.abs(m - last) / 50, 0.2, 1);
    dark += l * confidence;
    light += d * confidence;
    flat += confidence;
    total++;
    last = m;
  }
  return total < 10 ? 0 : (Math.max(light, dark) / (total + 9)) * Math.min(1, flat / total + 0.12);
}

// When a textured or blurred shaft breaks the centre line, compare
// three-sample bands instead. Both the near grip and the full shaft
// must prefer the same, distinct end. Keep this below the shot-grip
// threshold. A direct sighting still requires neighbouring support.
function bandRay(pixels, w, h, cx, cy, torso, range, elbow, wrist, shoulder) {
  const half = Math.max(1, 0.015 * torso),
    gap = 0.075 * torso;
  const margin = Math.ceil(gap + half) + 1;
  const near = new Float32Array(directions.length);
  const full = new Float32Array(directions.length);
  function mean(index, side) {
    return (pixels[index] + pixels[index - side] + pixels[index + side]) / 3;
  }
  const armAngle = elbow ? Math.atan2(wrist.y - elbow.y, elbow.x - wrist.x) : undefined;
  for (const [i, [c, s]] of directions.entries()) {
    const side = Math.round(-s * half) - w * Math.round(c * half);
    const delta = Math.round(-s * gap) - w * Math.round(c * gap);
    const dx = torso * 0.042 * range * c,
      dy = -torso * 0.042 * range * s;
    const start = 0.15 * Math.min(1, range);
    const bias = armAngle !== undefined && Math.cos((i * Math.PI) / 90 - armAngle) > 0.965 ? 0.6 : 1;
    for (let j = -6; j <= 6; j++) {
      let x = cx + torso * (start * c - 0.022 * j * s),
        y = cy - torso * (start * s + 0.022 * j * c);
      const weight = (1 - 0.025 * Math.abs(j)) * bias;
      let dark = 0,
        light = 0,
        count = 0;
      for (let k = 0; k < 26; k++) {
        x += dx;
        y += dy;
        if (x < margin || x >= w - margin || y < margin || y >= h - margin) break;
        const index = Math.floor(x) + w * Math.floor(y);
        const mid = mean(index, side),
          a = mean(index + delta, side) - mid,
          b = mean(index - delta, side) - mid;
        dark += clamp((Math.min(a, b) - 5) / 40, 0, 1);
        light += clamp((-Math.max(a, b) - 5) / 40, 0, 1);
        count++;
        if (count === 15) near[i] = Math.max(near[i], (weight * Math.max(dark, light)) / count);
      }
      if (count >= 15) full[i] = Math.max(full[i], (weight * Math.max(dark, light)) / (count + 7));
    }
  }
  function peak(scores, minimum, lead) {
    let best = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
    if (scores[best] < minimum) return;
    for (let i = 0; i < scores.length; i++)
      if (Math.cos(((i - best) * Math.PI) / 90) < 0.92 && scores[best] - scores[i] < lead) return;
    return best * 2;
  }
  const a = peak(full, 0.32, 0.1),
    b = peak(near, 0.45, 0.04);
  if (a === undefined || b === undefined || Math.cos((a - b) * radians) < 0.94) return;
  // The edge of a shirt can look like a shaft running straight from
  // the wrist to the shoulder, even when the elbow lies to one side.
  const [c, s] = directions[a / 2];
  const x = shoulder.x - wrist.x,
    y = wrist.y - shoulder.y;
  if (x * c + y * s > torso * 0.4 && Math.abs(x * s - y * c) < gap) return;
  return a;
}

// Return a small set of candidate image directions. Store only the line
// evidence, never retain pixels or media references in the tracking bank.
const weaponRange = (profile) =>
  profile === 'short' ? 0.55 : profile === 'long' ? 1.55 : profile === 'standard' ? 1 : 0;
export function weaponEvidence(pixels, w, h, image, profile = 'standard', secondary = false) {
  const range = weaponRange(profile);
  if (!range) throw new Error('Choose a weapon size.');
  if (
    !image ||
    !pixels ||
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 32 ||
    h < 32 ||
    pixels.length !== w * h
  )
    return;
  const get = (i) => point(image, i, w, h);
  const hand = secondary ? 15 : 16;
  const wrist = get(hand),
    finger = get(hand + 4),
    little = get(hand + 2),
    elbow = get(hand - 2);
  if (!wrist) return;
  const left = get(11),
    right = get(12),
    hipL = get(23),
    hipR = get(24);
  if (!left || !right || !hipL || !hipR) return;
  const torso = clamp(
    Math.hypot(left.x + right.x - hipL.x - hipR.x, left.y + right.y - hipL.y - hipR.y) * 0.5,
    0.09 * h,
    0.44 * h,
  );
  const palm = finger && little ? { x: (finger.x + little.x) / 2, y: (finger.y + little.y) / 2 } : wrist;
  const cx = wrist.x + 0.65 * (palm.x - wrist.x),
    cy = wrist.y + 0.65 * (palm.y - wrist.y);
  // Scale the search along the shaft independently of the hand size.
  // At short range sample closer to the palm without shrinking its width.
  const step = torso * 0.046 * range;
  const start = 0.2 * Math.min(1, range);
  const scores = [];
  for (const [i, [c, s]] of directions.entries()) {
    let score = 0;
    const arm = elbow
      ? ((elbow.x - cx) * c - (elbow.y - cy) * s) / Math.max(1, Math.hypot(elbow.x - cx, elbow.y - cy))
      : 0;
    for (let offset = -6; offset <= 6; offset++) {
      const x = cx + torso * (start * c + 0.02 * offset * s),
        y = cy + torso * (-start * s + 0.02 * offset * c);
      score = Math.max(
        score,
        ray(pixels, w, h, x, y, c, s, step, 0.067 * torso) * (1 - 0.025 * Math.abs(offset)),
      );
    }
    scores[i] = score * (arm > 0.965 ? 0.6 : 1);
  }
  const candidates = [];
  for (let n = 0; n < 3; n++) {
    let best = -1,
      score = 0.17;
    for (let i = 0; i < scores.length; i++) {
      if (scores[i] > score) {
        score = scores[i];
        best = i;
      }
    }
    if (best < 0) break;
    candidates.push(best * 2, score);
    for (let j = -6; j <= 6; j++) scores[(best + j + 180) % 180] = 0;
  }
  if (!candidates.length || candidates[1] < 0.22) {
    const angle = bandRay(pixels, w, h, cx, cy, torso, range, elbow, wrist, secondary ? left : right);
    if (angle !== undefined) {
      // Under 0.25 to leave hand order unchanged. Consistent rays at
      // adjacent samples can still pass the 0.315 observation test.
      const merged = [angle, 0.248];
      for (let j = 0; j < candidates.length && merged.length < 6; j += 2)
        if (Math.cos((candidates[j] - angle) * radians) < 0.97) merged.push(candidates[j], candidates[j + 1]);
      return new Float32Array(merged);
    }
  }
  return candidates.length ? new Float32Array(candidates) : undefined;
}

export function weaponTracker(ctx, profile = 'standard', rate) {
  const { width: w, height: h } = ctx.canvas;
  const pixels = new Uint8Array(w * h);
  const sweep = swingTracker(w, h, weaponRange(profile), rate);
  return (image, frame) => {
    if (frame) {
      delete frame.swing;
      delete frame.accent;
      delete frame.otherPalm;
    }
    if (!image) return;
    const rgba = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0, k = 0; i < pixels.length; i++, k += 4)
      pixels[i] = (rgba[k] + 2 * rgba[k + 1] + rgba[k + 2]) >> 2;
    if (frame && rate >= 15) frame.accent = accents(image, rgba, w, h);
    sweep?.(frame, pixels);
    // Keep the secondary search separate from primary sightings. Its
    // direction is ambiguous until a visible grip confirms the same end.
    if (frame && rate >= 15 && secondaryVisible(image))
      frame.otherPalm = weaponEvidence(pixels, w, h, image, profile, true);
    return weaponEvidence(pixels, w, h, image, profile);
  };
}

const radians = Math.PI / 180;
const turn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
function support(lines, angle, directed = false) {
  let best = 0;
  if (validLines(lines))
    for (let j = 0; j < lines.length; j += 2) {
      const c = Math.cos(lines[j] * radians - angle);
      const dot = directed ? c : Math.abs(c);
      if (dot > 0.96) best = Math.max(best, (lines[j + 1] * (dot - 0.96)) / 0.04);
    }
  return best;
}

// Weak isolated contrasts are common on clothing and textured backgrounds.
// Prefer lines that agree across consecutive samples. Opposing rays can
// describe the two ends of one shaft and are distinct from a crossing line.
function observation(frames, i, start, end, rate, single) {
  const { weapon: lines, weaponAngle } = frames[i] ?? {};
  if (Number.isFinite(weaponAngle)) return { i, angle: turn(weaponAngle * radians), manual: true };
  if (!validLines(lines)) return;
  let best = 0,
    angle = 0;
  for (let j = 0; j < lines.length; j += 2) {
    const a = lines[j] * radians;
    let score = lines[j + 1];
    if (score < 0.21) continue;
    if (rate >= 8) {
      const before = i > start && !frames[i]?.cut ? support(frames[i - 1]?.weapon, a) : 0;
      const after = i + 1 < end && !frames[i + 1]?.cut ? support(frames[i + 1]?.weapon, a) : 0;
      // Three faint rays alternating ends are evidence for an axis,
      // not for a one-frame reversal of the weapon.
      if (
        score < 0.25 &&
        before > 0 &&
        after > 0 &&
        Math.max(before, after) < 0.25 &&
        !support(frames[i - 1]?.weapon, a, true) &&
        !support(frames[i + 1]?.weapon, a, true)
      )
        continue;
      score += 0.16 * (Math.min(0.4, before) + Math.min(0.4, after));
    }
    if (score > best) {
      best = score;
      angle = a;
    }
  }
  // A one-handed blade can disappear in blur beside a visible tip.
  // Recover only weak rays that repeat on the same end at a nearby sample.
  // Neither a crossing axis nor a bright pommel can boost the score.
  if (best < 0.315 && single && rate >= 8) {
    const radius = clamp(Math.round(rate * 0.07), 1, 2);
    for (let j = 0; j < lines.length; j += 2) {
      if (lines[j + 1] < 0.2) continue;
      const a = lines[j] * radians;
      let peak = 0,
        total = 0;
      for (let n = Math.max(start, i - radius); n <= Math.min(end - 1, i + radius); n++) {
        if (n === i) continue;
        const match = support(frames[n]?.weapon, a, true);
        peak = Math.max(peak, match);
        total += Math.min(0.4, match);
      }
      const score = lines[j + 1] + 0.2 * total;
      if (peak >= 0.28 && score > best) {
        best = score;
        angle = a;
      }
    }
  }
  if (best < 0.315) return;
  let forward = 0,
    back = 0,
    other = 0;
  for (let j = 0; j < lines.length; j += 2) {
    const dot = Math.cos(lines[j] * radians - angle);
    if (dot > 0.97) forward = Math.max(forward, lines[j + 1]);
    else if (dot < -0.97) back = Math.max(back, lines[j + 1]);
    else other = Math.max(other, lines[j + 1]);
  }
  if (best - other < 0.05) return;
  return { i, angle, forward, back };
}

// A long handle can extend past either hand. Use the thumb side of
// both palms to choose the forward end only if the wrists frequently
// line up with the shaft. Favour visible hands over uncertain ones.
function shotGrip(frames, start, end, aspect) {
  let weight = 0,
    votes = 0,
    observations = 0,
    aligned = 0,
    seen = 0;
  for (let i = start; i < end; i++) {
    const { image, world, weapon } = frames[i] ?? {};
    if (!world || !validLines(weapon) || weapon[1] < 0.25) continue;
    const a = point(image, 15, aspect, 1, 0),
      b = point(image, 16, aspect, 1, 0);
    if (!a || !b) continue;
    const x = a.x - b.x,
      y = b.y - a.y,
      angle = weapon[0] * radians;
    if (!Number.isFinite(x + y)) continue;
    seen++;
    const projection = x * Math.cos(angle) + y * Math.sin(angle);
    if (Math.abs(projection) < 0.9 * Math.max(0.02, Math.hypot(x, y))) continue;
    function joint(id) {
      const p = landmark(world, id);
      if (p && (p.visibility ?? 1) > 0 && Number.isFinite(p.x + p.y + p.z)) return new Vector3(p.x, p.y, p.z);
    }
    const left = joint(15),
      right = joint(16);
    if (!left || !right) continue;
    const axis = left.clone().sub(right);
    if (axis.length() < 0.1 || axis.length() > 0.75) continue;
    aligned++;
    axis.normalize();
    function palm(id, wrist) {
      const little = joint(id),
        index = joint(id + 2),
        thumb = joint(id + 4);
      if (!little || !index || !thumb) return;
      const fingers = index.lerp(little, 0.5).sub(wrist);
      if (fingers.lengthSq() < 1e-6) return;
      const across = thumb.sub(little).projectOnPlane(fingers.normalize());
      if (across.lengthSq() > 1e-6) return across.normalize().dot(axis);
    }
    const l = palm(17, left),
      r = palm(18, right);
    if (l === undefined || r === undefined) continue;
    observations++;
    const w = clamp(Math.min(a.visibility ?? 1, b.visibility ?? 1), 0, 1);
    weight += w;
    if (Math.abs(l + r) > 0.1) votes += w * Math.sign(l + r);
  }
  const automatic = observations >= Math.max(6, (end - start) / 8) && weight >= 3 && votes < -0.25 * weight;
  // A free hand may cross the shaft for a few samples. Decide whether
  // it is a useful guide over the whole shot, across gaps in detection.
  const paired = automatic || (seen >= 5 && aligned > seen * 0.4);
  return { automatic, paired, single: !paired && seen >= 5, aspect };
}

// A sleeve or bare forearm can form a strong line back from the wrist.
// Reject only a weak ray tightly overlapping an extended arm. A bent
// elbow, uncertain joint or strong shaft stays eligible for tracking.
function sleeveRay(frame, aspect, angle, score) {
  if (score >= 0.35) return false;
  const arm = forearm(frame, aspect);
  return arm && arm.span >= 0.055 && arm.extension > 0.9 && Math.cos(angle - arm.angle) < -0.97;
}

// When the forearm is almost parallel to the camera plane and the arm
// reaches well away from the body, a fallback pointing back up the arm
// is often the free hand. Require the 2D and depth estimates to agree.
function clearReach(frame, arm, aspect) {
  if (!(arm.extension > 0.7)) return false;
  const hip = point(frame.image, 24, aspect, 1, 0.4);
  if (!hip) return false;
  const { wrist, shoulder } = arm;
  const torso = Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y);
  if (torso < 0.05 || Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y) <= 0.8 * torso) return false;
  const w = landmark(frame.world, 16),
    e = landmark(frame.world, 14);
  if (!w || !e || (w.visibility ?? 1) <= 0 || (e.visibility ?? 1) <= 0) return false;
  return Math.abs(w.z - e.z) < 0.25 * Math.hypot(w.x - e.x, w.y - e.y, w.z - e.z);
}

// In a one-handed shot the free hand can point in the opposite direction
// for an entire swing. Build a fallback from the holding arm and any weak
// forward ray. Keep the fitted direction if neighbouring rays prefer it.
// This is a prior only. It never counts as a detected line or a manual pin.
function singleHandPrior(frames, i, start, end, rate, aspect, prior) {
  const limb = forearm(frames[i], aspect);
  if (!limb) return;
  const arm = limb.angle;
  const lines = frames[i]?.weapon;
  let heading = arm,
    best = 0;
  if (validLines(lines)) {
    for (let j = 0; j < lines.length; j += 2) {
      const direction = lines[j] * radians,
        agreement = Math.cos(direction - arm),
        score = lines[j + 1] + 0.06 * agreement;
      if (agreement > 0.6 && score > best) {
        heading = direction;
        best = score;
      }
    }
  }
  const radius = Math.min(12, Math.ceil(rate * 0.15));
  let preference = 0;
  for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
    const nearby = frames[j]?.weapon;
    if (!validLines(nearby) || nearby[1] < 0.25) continue;
    const direction = nearby[0] * radians;
    if (sleeveRay(frames[j], aspect, direction, nearby[1])) continue;
    preference += (Math.cos(direction - heading) - Math.cos(direction - prior)) / (1 + Math.abs(j - i));
  }
  // A guard held across the arm is plausible. In a complete dropout,
  // only replace a prior pointing back along the holding arm.
  if (preference === 0 && !validLines(lines) && Math.cos(arm - prior) >= -0.3) return;
  if (preference >= 0 || (Math.cos(prior - arm) < -0.7 && clearReach(frames[i], limb, aspect)))
    return heading;
}

// An inferred reversed two-hand grip may change when the performer swaps
// the lead hand. Only release the shot-wide assumption where the two wrists,
// forearm and distinctly stronger end of the shaft agree for several samples.
// The direction solver still decides the sign, including explicit reversal.
function releaseGripBias(rows, frames, aspect, rate) {
  let run = 0;
  for (const [j, row] of rows.entries()) {
    const arm = forearm(frames[row.i], aspect)?.angle;
    if (row.manual || arm === undefined || !point(frames[row.i]?.image, 15, aspect, 1, 0.4)) {
      run = 0;
      continue;
    }
    if (j && row.i - rows[j - 1].i > Math.max(1, 0.08 * rate)) run = 0;
    const alignment = Math.cos(arm - row.angle);
    if (
      row.support * alignment > 0.65 &&
      Math.abs(alignment) > 0.92 &&
      (row.forward - row.back) * alignment > 0.19
    ) {
      run++;
      if (run >= 3) {
        row.support = 0;
        if (run === 3) rows[j - 1].support = rows[j - 2].support = 0;
      }
    } else run = 0;
  }
}

// In an established two-hand grip the fitted hands can briefly converge
// or separate implausibly. Carry the observed hand order up to the crossing,
// but only while the current wrists still agree with the recent direction.
function recentGrip(frames, row, start, aspect, rate, c, s) {
  const radius = Math.min(3, Math.round(0.07 * rate));
  let votes = 0,
    current = 0;
  for (let j = Math.max(start, row.i - radius); j <= row.i; j++) {
    const image = frames[j]?.image;
    const left = point(image, 15, aspect, 1, 0.15),
      right = point(image, 16, aspect, 1, 0.15);
    if (!left || !right) continue;
    const dx = left.x - right.x,
      dy = right.y - left.y,
      distance = Math.hypot(dx, dy);
    const projection = (dx * c + dy * s) / Math.max(0.01, distance);
    if (j === row.i) current = projection;
    if (distance > 0.04 && Math.abs(projection) > 0.9) votes += Math.sign(projection);
  }
  return Math.abs(votes) >= 2 && Math.sign(votes) * current > 0.7 ? current : 0;
}

// Resolve which end is forward jointly over the shot. Switching ends
// costs more than following a moving shaft even when one end is briefly
// hidden. Discard history across long gaps. Manual marks fix the sign.
function orient(rows, positions, stride, rate, reverseGrip, frames, grip) {
  const { automatic, single, paired, aspect } = grip;
  // If the hands regularly align with the detected shaft, the second
  // hand resolves the sign better than either end's visible length.
  let supported = 0;
  for (const row of rows) {
    const k = row.i * stride;
    const x = positions[k + 33] - positions[k + 60],
      y = positions[k + 34] - positions[k + 61],
      z = positions[k + 35] - positions[k + 62];
    const span = Math.hypot(x, y);
    const c = Math.cos(row.angle),
      s = Math.sin(row.angle);
    let alignment = (x * c + y * s) / Math.max(0.08, span);
    const distance = Math.hypot(span, z);
    // Perspective and the fitted arm lengths can skew a wide grip.
    // If both wrists are visible and well separated, let the original
    // screen-space alignment compete with the reconstructed one.
    if (paired && distance > 0.3) {
      const image = frames[row.i]?.image;
      const left = point(image, 15, aspect, 1),
        right = point(image, 16, aspect, 1);
      if (left && right) {
        const dx = left.x - right.x,
          dy = right.y - left.y;
        const projection = (dx * c + dy * s) / Math.max(0.05, Math.hypot(dx, dy));
        if (Math.abs(projection) > Math.abs(alignment)) alignment = projection;
      }
    }
    row.support =
      (automatic || distance <= 0.85) && Math.abs(alignment) > (automatic ? 0.8 : 0.9) ? alignment : 0;
    // During an overhead crossing the fitted wrists can briefly overlap.
    // In a reversed two-hand grip, let a clear ray break that tie only
    // when the visible wrists and the holding forearm confirm the end.
    if (automatic && !row.manual && !row.support && row.forward >= 0.4 && row.forward - row.back > 0.2) {
      const arm = forearm(frames[row.i], aspect);
      const other = point(frames[row.i]?.image, 15, aspect, 1, 0.4);
      if (arm && other && Math.cos(arm.angle - row.angle) > 0.85) {
        const dx = other.x - arm.wrist.x,
          dy = arm.wrist.y - other.y;
        const projection = (dx * c + dy * s) / Math.max(Math.hypot(dx, dy), 0.03);
        if (projection < -0.7) row.support = projection;
      }
    }
    if (row.support) supported++;
    else if (paired && !automatic && !row.manual && row.forward < 0.55)
      row.support = recentGrip(frames, row, rows[0].i, aspect, rate, c, s);
  }
  const twoHands = !single && supported >= 3 && supported > rows.length * 0.55;
  if (automatic) releaseGripBias(rows, frames, aspect, rate);
  let last;
  for (const [index, row] of rows.entries()) {
    const k = row.i * stride + 72;
    const c = Math.cos(row.angle),
      s = Math.sin(row.angle);
    const prior = positions[k] * c + positions[k + 1] * s;
    let evidence = row.manual
      ? 0
      : (reverseGrip ? -1 : 1) *
          ((row.forward - row.back) * 3 + (twoHands || automatic ? (automatic ? -2 : 2) * row.support : 0)) +
        (single ? 0.1 : 0.5) * prior;
    // A foreshortened handle can give one stronger ray on the wrong
    // end. Discount an isolated reversal bracketed by agreeing rays
    // when at least one has independent support from the reversed grip.
    const next = rows[index + 1];
    if (
      automatic &&
      last &&
      next &&
      !row.manual &&
      !last.manual &&
      !next.manual &&
      !row.support &&
      next.i - last.i <= 0.1 * rate &&
      Math.cos(next.angle - last.angle) > 0.85 &&
      Math.max(Math.cos(last.angle - row.angle), Math.cos(next.angle - row.angle)) < -0.75 &&
      (last.support < -0.7 || next.support < -0.7) &&
      row.forward < Math.max(last.forward, next.forward)
    )
      evidence *= 0.5;
    const continuity = last
      ? Math.cos(row.angle - last.angle) * Math.min(1, (rate * 0.07) / (row.i - last.i))
      : 0;
    const a = last?.a ?? 0,
      b = last?.b ?? 0;
    row.a = evidence + Math.max(a + continuity, b - continuity);
    row.b = row.manual ? -Infinity : -evidence + Math.max(a - continuity, b + continuity);
    row.prevA = a + continuity < b - continuity;
    row.prevB = a - continuity < b + continuity;
    last = row;
  }
  let reverse = last.b > last.a;
  for (let j = rows.length - 1; j >= 0; j--) {
    const row = rows[j];
    if (reverse) row.angle += Math.PI;
    reverse = reverse ? row.prevB : row.prevA;
  }
}

// Call once per shot after FK. The fitted palm provides depth and the
// fallback through prolonged occlusion. A visible line constrains only
// its projected direction, not its length or depth.
export function applyWeaponTrack({
  frames,
  positions,
  stride,
  start,
  end,
  rate,
  aspect = 1,
  reverse = false,
}) {
  if (stride !== 75 || !(rate > 0) || end <= start) return 0;
  let count = 0,
    first = start;
  for (let i = start + 1; i <= end; i++) {
    if (i < end && !frames[i]?.cut) continue;
    const grip = shotGrip(frames, first, i, aspect);
    count += fitShot(frames, positions, stride, first, i, rate, reverse, grip);
    first = i;
  }
  return count;
}

// When the grip itself disappears, observations immediately before and
// after a short dropout are safer than the fitted off-hand. Require at
// least one strong sighting, compatible headings, and no manual endpoint.
// A visible hand or an extended gap leaves the existing fallback intact.
function hiddenGrip(frames, a, b, rate) {
  const span = b.i - a.i;
  if (
    span > 0.25 * rate ||
    a.manual ||
    b.manual ||
    Math.max(a.forward, b.forward) < 0.4 ||
    Math.cos(a.angle - b.angle) < 0.7
  )
    return false;
  let lost = 0;
  for (let i = a.i + 1; i < b.i; i++) {
    if (!validLines(frames[i]?.weapon) && !point(frames[i]?.image, 16, 1, 1, 0.25)) lost++;
  }
  return lost >= Math.max(2, (span - 1) / 2);
}

// Join slightly longer occlusions only when the same end of a one-handed
// shaft remains faintly visible throughout. Confirm every intermediate
// direction against the raw image, accounting for an explicit grip flip.
function visibleBridge(frames, a, b, rate, reverse, aspect) {
  const span = b.i - a.i;
  if (span > 0.3 * rate || a.manual || b.manual || Math.cos(a.angle - b.angle) < 0.9) return false;
  const delta = turn(b.angle - a.angle);
  for (let i = a.i + 1; i < b.i; i++) {
    const lines = frames[i]?.weapon;
    if (!validLines(lines)) return false;
    const angle = a.angle + (delta * (i - a.i)) / span;
    let supported = false;
    for (let j = 0; j < lines.length; j += 2) {
      const dot = Math.cos(lines[j] * radians - angle);
      if (
        lines[j + 1] >= 0.17 &&
        (reverse ? -dot : dot) > 0.8 &&
        !sleeveRay(frames[i], aspect, lines[j] * radians, lines[j + 1])
      )
        supported = true;
    }
    if (!supported) return false;
  }
  return true;
}

// A covered shaft can point the wrong way despite a credible arm path.
// Re-centre only between compatible sightings with a quiet wrist on
// both sides. Leave fast swings and out-and-back thrusts alone.
function recoverSwing(frames, positions, stride, start, end, rate, aspect, a, b) {
  const span = b.i - a.i;
  if (
    a.manual ||
    b.manual ||
    span > 0.85 * rate ||
    Math.max(a.forward, b.forward) < 0.4 ||
    Math.cos(a.angle - b.angle) < 0.65
  )
    return;
  let missing = 0;
  for (let i = a.i + 1; i < b.i; i++) if (!validLines(frames[i]?.weapon)) missing++;
  if (missing < Math.max(3, 0.45 * (span - 1))) return;

  const joint = (i, id) => point(frames[i]?.image, id, aspect, 1, 0.2);
  const distance = (p, q) => (p && q ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity);
  const trunk = (i) => distance(joint(i, 12), joint(i, 24));
  const scale = (trunk(a.i) + trunk(b.i)) / 2;
  const from = joint(a.i, 16),
    to = joint(b.i, 16);
  if (!Number.isFinite(scale) || scale < 0.05 || distance(from, to) > scale) return;
  function wristTravel(i, dir) {
    let path = 0;
    for (let j = 1; j <= Math.round(0.1 * rate); j++) {
      const k = i + j * dir;
      if (k < start || k >= end) break;
      path += distance(joint(k - dir, 16), joint(k, 16));
    }
    return path;
  }
  if (wristTravel(a.i, -1) + wristTravel(b.i, 1) > 0.8 * scale) return;

  const prior = (i) => Math.atan2(positions[i * stride + 73], positions[i * stride + 72]);
  const entry = prior(a.i + 1);
  let last = entry,
    travel = 0;
  for (let i = a.i + 1; i < b.i; i++) {
    const wrist = point(frames[i]?.image, 16, aspect, 1, 0.4);
    if (wrist) {
      const t = (i - a.i) / span;
      const dx = wrist.x - from.x - t * (to.x - from.x),
        dy = wrist.y - from.y - t * (to.y - from.y);
      if (Math.hypot(dx, dy) > 0.6 * scale) return;
    }
    const heading = prior(i);
    travel += Math.abs(turn(heading - last));
    if (travel > 1.2) return;
    last = heading;
  }
  // Retain the central half of the swing up to a constant rotation.
  // Taper its residual at each end without changing camera depth.
  const delta = turn(b.angle - a.angle),
    mid = entry + turn(last - entry) / 2;
  // Leave a plausible fallback alone instead of chasing small differences.
  if (Math.cos(a.angle + delta / 2 - mid) > 0.8) return;
  for (let i = a.i + 1; i < b.i; i++) {
    const k = i * stride + 72,
      t = (i - a.i) / span;
    const residual = turn(prior(i) - mid) - delta * (t - 0.5);
    const heading = a.angle + delta * t + residual * Math.min(1, 4 * t, 4 * (1 - t));
    const radius = Math.hypot(positions[k], positions[k + 1]);
    positions[k] = radius * Math.cos(heading);
    positions[k + 1] = radius * Math.sin(heading);
  }
}

// At a half turn the shorter arc can be on the wrong side. When two
// visible hands consistently cross on the other side, follow their sweep.
function swingArc(frames, grip, reverse, a, b) {
  let d = turn(b.angle - a.angle);
  if (a.manual || b.manual) return d;
  // At exactly 180 degrees, rounding can otherwise pick opposite arcs
  // when the user reverses both endpoints.
  if (Math.PI - Math.abs(d) < 1e-10) d = Math.PI;
  if (!grip.paired || grip.automatic || Math.cos(d) > -0.95 || b.i - a.i < 3) return d;
  let vote = 0;
  for (let i = a.i + 1; i < b.i; i++) {
    const l = point(frames[i]?.image, 15, grip.aspect, 1, 0.4),
      r = point(frames[i]?.image, 16, grip.aspect, 1, 0.4);
    if (!l || !r) continue;
    const x = l.x - r.x,
      y = r.y - l.y;
    if (Math.hypot(x, y) < 0.01) continue;
    vote += Math.sin(Math.atan2(y, x) - a.angle) * (reverse ? -1 : 1) * Math.sign(d);
  }
  return vote < -1 ? d - 2 * Math.PI * Math.sign(d) : d;
}

// At a crossing the off-hand prior can persist after the holding arm
// changes direction. Require several independent, same-end sightings on
// both sides of a missed sample. Never disturb a selected ray or a pin.
function crossingPrior(frames, i, start, end, rate, aspect, prior) {
  const arm = forearm(frames[i], aspect);
  if (!arm || arm.wrist.visibility < 0.6 || Math.cos(arm.angle - prior) > 0.5) return;
  const radius = clamp(Math.round(rate * 0.1), 2, 5);
  const first = Math.max(start, i - radius),
    last = Math.min(end - 1, i + radius);
  let crossing = false;
  const arms = [];
  for (let n = first; n <= last; n++) {
    if (Number.isFinite(frames[n]?.weaponAngle)) return;
    const other = forearm(frames[n], aspect);
    arms.push(other);
    if (other && Math.cos(other.angle - arm.angle) < 0) crossing = true;
  }
  if (!crossing) return;
  let heading,
    best = 0;
  for (let j = first; j <= last; j++) {
    const rays = frames[j]?.weapon;
    if (!validLines(rays)) continue;
    for (let q = 0; q < rays.length; q += 2) {
      const a = rays[q] * radians;
      if (Math.cos(a - arm.angle) < 0.75 || Math.cos(a - prior) > 0.5) continue;
      let count = 0,
        total = 0,
        agreement = 0,
        before = false,
        after = false;
      for (let n = first; n <= last; n++) {
        const lines = frames[n]?.weapon;
        if (!validLines(lines)) continue;
        let peak = 0;
        for (let k = 0; k < lines.length; k += 2) {
          const dot = Math.cos(lines[k] * radians - a);
          if (dot > 0.9) peak = Math.max(peak, lines[k + 1] * dot);
        }
        if (!peak) continue;
        count++;
        total += peak;
        if (n < i) before = true;
        if (n > i) after = true;
        const limb = arms[n - first];
        if (limb && Math.cos(limb.angle - a) > 0.75) agreement++;
      }
      if (count < 4 || !before || !after || total < 0.19 * count || agreement < 2) continue;
      const score = total + 0.1 * Math.cos(arm.angle - a) - 0.02 * Math.abs(i - j);
      if (score > best) {
        best = score;
        heading = a;
      }
    }
  }
  return heading;
}

function fitShot(frames, positions, stride, start, end, rate, reverse, grip) {
  if (grip.single) {
    for (let i = start; i < end; i++) {
      const k = i * stride + 72;
      const prior = Math.atan2(positions[k + 1], positions[k]);
      const angle = singleHandPrior(frames, i, start, end, rate, grip.aspect, prior);
      if (angle === undefined) continue;
      const span = Math.hypot(positions[k], positions[k + 1]);
      positions[k] = span * Math.cos(angle);
      positions[k + 1] = span * Math.sin(angle);
    }
  }
  if (reverse !== grip.automatic)
    for (let i = start; i < end; i++) {
      const k = i * stride + 72;
      for (let j = k; j < k + 3; j++) positions[j] = -positions[j];
    }
  let rows = [],
    matched = 0;
  const checkCrossing = rate >= 12 && !grip.automatic && (grip.single || grip.paired);
  const aligned = checkCrossing ? new Uint8Array(end - start) : null;
  function align(i, angle) {
    if (aligned) aligned[i - start] = 1;
    const k = i * stride + 72;
    const z = clamp(positions[k + 2], -0.88, 0.88);
    const span = Math.sqrt(1 - z * z);
    positions[k] = Math.cos(angle) * span;
    positions[k + 1] = Math.sin(angle) * span;
    positions[k + 2] = z;
  }
  let edge,
    fastExit = false;
  // A rapid reversal immediately beside a gap may continue through it.
  const turning = (anchor) =>
    rows.some(
      (row) =>
        Math.abs(row.i - anchor.i) <= Math.max(1, 0.1 * rate) && Math.cos(row.angle - anchor.angle) < -0.5,
    );
  function finish() {
    if (!rows.length) return;
    orient(rows, positions, stride, rate, reverse, frames, grip);
    let previous =
      edge &&
      (((grip.single || grip.paired) && hiddenGrip(frames, edge, rows[0], rate)) ||
        (grip.single && visibleBridge(frames, edge, rows[0], rate, reverse, grip.aspect)))
        ? edge
        : undefined;
    if (edge && !previous && !fastExit && !turning(rows[0]))
      recoverSwing(frames, positions, stride, start, end, rate, grip.aspect, edge, rows[0]);
    for (const row of rows) {
      if (previous) {
        const d = swingArc(frames, grip, reverse, previous, row);
        for (let i = previous.i + 1; i < row.i; i++)
          align(i, previous.angle + (d * (i - previous.i)) / (row.i - previous.i));
      }
      align(row.i, row.angle);
      previous = row;
    }
    edge = previous;
    fastExit = turning(edge);
    matched += rows.length;
    rows = [];
  }
  for (let i = start; i < end; i++) {
    const row = observation(frames, i, start, end, rate, grip.single);
    if (!row) continue;
    if (grip.single && !row.manual && sleeveRay(frames[i], grip.aspect, row.angle, row.forward)) {
      // A sustained, directed trail can cross the forearm during a real
      // backswing. Preserve it when the same end is independently visible.
      let neighbours = 0;
      const radius = Math.min(2, Math.round(0.07 * rate));
      for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++)
        if (j !== i && support(frames[j]?.weapon, row.angle, true) > 0.22) neighbours++;
      if (neighbours < 2) continue;
    }
    if (rows.length && i - rows.at(-1).i > Math.max(1, 0.19 * rate)) finish();
    rows.push(row);
  }
  finish();
  if (aligned) {
    const sign = reverse ? -1 : 1;
    for (let i = start; i < end; i++) {
      if (aligned[i - start]) continue;
      const k = i * stride + 72;
      const prior = Math.atan2(sign * positions[k + 1], sign * positions[k]);
      const heading = crossingPrior(frames, i, start, end, rate, grip.aspect, prior);
      if (heading === undefined) continue;
      const span = sign * Math.hypot(positions[k], positions[k + 1]);
      positions[k] = span * Math.cos(heading);
      positions[k + 1] = span * Math.sin(heading);
    }
  }
  if (rate >= 12 && (grip.single || grip.paired)) {
    const fit = { frames, positions, stride, start, end, rate, reverse };
    refineSwing(fit, grip);
    recoverHandSweep(fit, grip);
    recoverMovingGrip(fit, grip);
    recoverClub(fit, grip);
    settleGripSign(fit, grip);
    matched += recoverSecondaryGrip(fit);
  }
  return matched;
}

// Preserve clicked directions exactly. Join each pin to the first
// reachable automatic sample on either side, leaving the rest of the
// original swing alone. Overlapping joins use the shortest arc between
// pins, even when the chosen pins require a faster turn than the budget.
export function softenWeaponMarks({ frames, positions, stride, start, end, rate }) {
  const limit = 16 / rate;
  if (stride !== 75 || !(limit > 0 && limit < Math.PI) || end - start < 2) return;
  const first = new Vector3(),
    last = new Vector3(),
    value = new Vector3();
  const rotation = new Quaternion(),
    swing = new Quaternion();
  const offset = (i) => i * stride + 72;
  const read = (v, i) => v.fromArray(positions, offset(i)).normalize();
  function join(a, b, free = false) {
    const span = Math.abs(b - a);
    if (!span || (span === 1 && !free)) return;
    read(first, a);
    read(last, b);
    rotation.setFromUnitVectors(first, last);
    const angle = first.angleTo(last);
    const weight = free && angle > span * limit ? limit / angle : 1 / span;
    const direction = Math.sign(b - a);
    for (let j = 1; j <= (free ? span : span - 1); j++) {
      swing.identity().slerp(rotation, j * weight);
      value
        .copy(first)
        .applyQuaternion(swing)
        .toArray(positions, offset(a + j * direction));
    }
  }
  function reachable(a, b) {
    read(first, a);
    const direction = Math.sign(b - a);
    for (let i = a + direction; i !== b; i += direction) {
      if (first.angleTo(read(last, i)) <= limit * Math.abs(i - a)) return i;
    }
    return b;
  }
  function edge(pin, outside) {
    const target = reachable(pin, outside);
    if (target === outside) join(pin, outside - Math.sign(outside - pin), true);
    else join(pin, target);
  }
  let prior,
    from = start;
  for (let i = start; i <= end; i++) {
    if (i === end || frames[i]?.cut) {
      if (prior !== undefined) edge(prior, i);
      from = i;
      prior = undefined;
    }
    if (i === end || !Number.isFinite(frames[i]?.weaponAngle)) continue;
    if (prior === undefined) edge(i, from - 1);
    else {
      const a = reachable(prior, i),
        b = reachable(i, prior);
      if (a > b) join(prior, i);
      else {
        join(prior, a);
        join(i, b);
      }
    }
    prior = i;
  }
}

// The image fixes the projected angle, but not the depth. A low socket
// can put a long prop through the floor. Shorten its projection without
// changing that angle, and spend the remaining length in camera depth.
// Consider both sides of the camera plane near a collision. Dynamic
// programming trades departure from the estimated axis against sudden
// turns. Outside that short interval the only candidate is the input.
export function clearTrackedTip({ positions, rig, stride, start, end, rate = 30 }, front) {
  const { joint, length } = rig.prop;
  const depth = front ? 0 : 2,
    lateral = 2 - depth;
  const axis = (i) => (i + 1) * stride - 3;
  const height = (i) => positions[i * stride + 3 * joint + 1];
  const n = end - start;
  let count = 0;
  // Allow a turn into depth and back at the angular budget, plus a sample
  // to reconnect to the unchanged axis outside the clearance window.
  const margin = Math.max(3, Math.ceil((rate * 2 * Math.PI) / 16) + 1);
  const near = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (height(start + i) + length * positions[axis(start + i) + 1] >= 0) continue;
    count++;
    near[i] = 1;
  }
  if (!count) return 0;

  // Include the input, both exact floor tangencies, and 10-degree
  // increments of out-of-plane tilt. Only predecessor indices persist.
  const candidates = [0, 0, 0];
  for (let j = 1; j <= 8; j++) {
    const d = Math.sin((j * Math.PI) / 18);
    candidates.push(d, -d);
  }
  const m = candidates.length;
  const row = () => new Float64Array(m);
  const priorCost = row(),
    cost = row(),
    priorDepth = row(),
    priorRadius = row(),
    radius = row();
  const previous = new Uint8Array(n * m);
  const threshold = Math.cos(Math.min(Math.PI, 16 / rate));
  const minimumDepth = (i, dy) => {
    const projection = dy < 0 ? MathUtils.clamp(height(i) / (-dy * length), 0, 1) : 1;
    return Math.sqrt(Math.max(0, 1 - projection * projection));
  };
  // Downward projections can require nonzero depth even beyond the
  // collision window. Do not force an abrupt depth sign change at its
  // boundary. Keep both signs available until the shaft can rotate
  // through the camera plane in one sample.
  const crossing = Math.sin(Math.min(Math.PI / 2, 8 / rate));
  const blocked = (t) => {
    const i = start + t,
      base = axis(i);
    const y = positions[base + 1],
      radius = Math.hypot(positions[base + lateral], y);
    return radius > 0 && minimumDepth(i, y / radius) > crossing;
  };
  for (let t = 1; t < n; ++t) if (near[t - 1] && !near[t] && blocked(t)) near[t] = 1;
  for (let t = n - 2; t >= 0; --t) if (near[t + 1] && !near[t] && blocked(t)) near[t] = 1;
  // Taper the reconnection window after reaching clear space on
  // either side. A single linear pass in each direction handles
  // arbitrarily long runs without propagating the margin forever.
  for (let t = 0, until = -1; t < n; ++t) {
    if (near[t]) until = t + margin;
    else if (t <= until) near[t] = 2;
  }
  for (let t = n - 1, until = n; t >= 0; --t) {
    if (near[t] === 1) until = t - margin;
    else if (t >= until) near[t] = 2;
  }
  let px = 0,
    py = 0,
    best = 0;
  for (let t = 0; t < n; t++) {
    const i = start + t,
      base = axis(i);
    const x = positions[base + lateral],
      y = positions[base + 1],
      z = positions[base + depth];
    const norm = Math.hypot(x, y),
      ux = norm ? x / norm : 1,
      uy = norm ? y / norm : 0;
    const minimum = minimumDepth(i, uy);
    candidates[0] = z;
    candidates[1] = minimum;
    candidates[2] = -minimum;
    const dot = ux * px + uy * py;
    let low = Infinity;
    for (let j = 0; j < m; j++) {
      const d = candidates[j];
      if (j === 0 ? height(i) + length * y < 0 : !near[t] || norm === 0 || Math.abs(d) < minimum) {
        cost[j] = Infinity;
        continue;
      }
      const r = Math.sqrt(Math.max(0, 1 - d * d));
      radius[j] = r;
      let score = t ? Infinity : 0;
      if (t)
        for (let k = 0; k < m; k++) {
          if (priorCost[k] >= score) continue;
          const cosine = dot * r * priorRadius[k] + d * priorDepth[k];
          const excess = Math.max(0, threshold - cosine);
          // Each squared chord between unit vectors costs at most 4.
          // Any feasible path must beat even one forbidden transition.
          const penalty = excess > 1e-6 ? (4 * n + 1) * (1 + excess * excess) : 0;
          const next = priorCost[k] + penalty;
          if (next < score) {
            score = next;
            previous[t * m + j] = k;
          }
        }
      cost[j] = score + (z - d) ** 2 + (norm - r) ** 2;
      if (cost[j] < low) {
        low = cost[j];
        best = j;
      }
    }
    priorCost.set(cost);
    priorDepth.set(candidates);
    priorRadius.set(radius);
    px = ux;
    py = uy;
  }
  for (let t = n - 1; t >= 0; t--) {
    const i = t + start,
      base = axis(i);
    const x = positions[base + lateral],
      y = positions[base + 1];
    const norm = Math.hypot(x, y);
    if (best && norm > 0) {
      const d = best <= 2 ? (best === 1 ? 1 : -1) * minimumDepth(i, y / norm) : candidates[best];
      const ratio = Math.sqrt(Math.max(0, 1 - d * d)) / norm;
      positions[base + lateral] = x * ratio;
      positions[base + 1] = y * ratio;
      positions[base + depth] = d;
    }
    best = previous[t * m + best];
  }
  return count;
}
