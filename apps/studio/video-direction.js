import { landmark } from './retarget.js';
import { fitAimDepth } from './video-aim.js';
import { swingLines } from './video-swing.js';

const radians = Math.PI / 180;
const turn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function point(image, id, w, h, threshold = 0.28) {
  const p = landmark(image, id);
  return p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) > threshold
    ? { x: p.x * w, y: p.y * h, visibility: p.visibility }
    : null;
}

export function forearm(frame, aspect) {
  const wrist = point(frame?.image, 16, aspect, 1, 0.4),
    elbow = point(frame?.image, 14, aspect, 1, 0.4);
  if (!wrist || !elbow) return;
  const x = wrist.x - elbow.x,
    y = elbow.y - wrist.y;
  // Coordinates are normalized by image height. An arm pointed at the
  // camera has an unstable heading even when both detections are strong.
  const span = Math.hypot(x, y);
  if (span <= 0.035) return;
  const shoulder = point(frame.image, 12, aspect, 1, 0.4);
  let extension;
  if (shoulder) {
    const dx = elbow.x - shoulder.x,
      dy = shoulder.y - elbow.y;
    const upper = Math.hypot(dx, dy);
    if (upper > 0.025) extension = (x * dx + y * dy) / (span * upper);
  }
  return { angle: Math.atan2(y, x), span, extension, wrist, shoulder };
}

export function validLines(lines) {
  return (
    (Array.isArray(lines) || lines instanceof Float32Array) &&
    lines.length > 0 &&
    lines.length <= 6 &&
    lines.length % 2 === 0 &&
    lines.every(Number.isFinite)
  );
}

// A wrist hidden behind the torso may be fitted on its silhouette.
// With the hands far apart in depth, a line towards the visible hand
// is a poor guide. Look for a blade emerging away from that silhouette.
function silhouetteVote(frame, aspect) {
  const lines = frame?.weapon;
  if (!validLines(lines) || lines[1] >= 0.35 || frame.poseEdited || Number.isFinite(frame.weaponAngle))
    return;
  const joint = (id) => point(frame.image, id, aspect, 1);
  const w = joint(16),
    other = joint(15),
    shoulder = joint(12),
    hip = joint(24),
    far = joint(11);
  if (!w || !other || !shoulder || !hip || !far || !(w.visibility < 0.65)) return;
  const x = hip.x - shoulder.x,
    y = hip.y - shoulder.y,
    scale = x * x + y * y;
  if (scale < 0.05 ** 2 || Math.hypot(other.x - w.x, other.y - w.y) < 0.5 * Math.sqrt(scale)) return;
  const dx = w.x - shoulder.x,
    dy = w.y - shoulder.y;
  const t = (dx * x + dy * y) / scale;
  if (t < 0 || t > 1 || Math.abs(dx * y - dy * x) > 0.25 * scale) return;
  const side = (shoulder.x - far.x) * y - (shoulder.y - far.y) * x;
  if (Math.abs(side) < 0.1 * scale) return;
  const a = landmark(frame.world, 12),
    b = landmark(frame.world, 24);
  const grip = landmark(frame.world, 16),
    free = landmark(frame.world, 15);
  if (!a || !b || !grip || !free) return;
  const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (!(length > 0.15 && grip.z > a.z + t * (b.z - a.z) + 0.2 * length && grip.z - free.z > length)) return;
  const outward = Math.atan2(side * x, side * y);
  const across = Math.atan2(w.y - other.y, other.x - w.x);
  let u = 0,
    v = 0;
  for (let j = 0; j < lines.length; j += 2) {
    const angle = lines[j] * radians,
      score = lines[j + 1];
    if (
      score < 0.2 ||
      score > 1 ||
      Math.cos(angle - outward) < 0.15 ||
      Math.abs(Math.cos(angle - across)) > 0.9
    )
      continue;
    u += score ** 2 * Math.cos(angle);
    v += score ** 2 * Math.sin(angle);
  }
  return { u, v };
}

function recoverSilhouette(frames, positions, stride, start, end, rate, reverse, aspect) {
  const radius = Math.min(6, Math.round(rate * 0.15)),
    votes = [];
  for (let i = start; i < end; i++) votes.push(silhouetteVote(frames[i], aspect));
  for (let i = start; i < end; i++) {
    if (!votes[i - start]) continue;
    let x = 0,
      y = 0,
      count = 0;
    // Empty sightings inside the overlap are allowed. Never borrow a
    // direction across a gap, strong detection, mark, or visible wrist.
    for (const dir of [-1, 1]) {
      for (let j = dir < 0 ? 0 : 1; j <= radius; j++) {
        const vote = votes[i - start + dir * j];
        if (!vote) break;
        if (!vote.u && !vote.v) continue;
        x += vote.u / (1 + j) ** 2;
        y += vote.v / (1 + j) ** 2;
        count++;
      }
    }
    const norm = Math.hypot(x, y);
    if (count < 2 || !(norm >= 1e-8 && Number.isFinite(norm))) continue;
    const k = i * stride + 72,
      sign = reverse ? -1 : 1;
    const span = Math.hypot(positions[k], positions[k + 1]);
    if (sign * (positions[k] * x + positions[k + 1] * y) >= 0.98 * span * norm) continue;
    positions[k] = (sign * span * x) / norm;
    positions[k + 1] = (sign * span * y) / norm;
  }
}

// A fast pass through the camera axis can look like the opposite end
// of the same line. Trust a one-hand swing only when the elbow, wrist,
// index finger and repeated rays agree. A genuine gap or pin opts out.
function crossingTargets({ frames, positions, stride, start, end, rate, reverse }, aspect) {
  const radius = Math.min(6, Math.round(0.15 * rate));

  const sign = reverse ? -1 : 1;
  const bearing = (i) => Math.atan2(sign * positions[i * stride + 73], sign * positions[i * stride + 72]);
  const arms = [];
  for (let i = start; i < end; i++) {
    const arm = forearm(frames[i], aspect);
    if (!arm || arm.wrist.visibility < 0.5) continue;
    const index = point(frames[i]?.image, 20, aspect, 1, 0.4);
    if (!index) continue;
    const dx = index.x - arm.wrist.x,
      dy = arm.wrist.y - index.y;
    if (Math.hypot(dx, dy) > 0.005 && Math.cos(Math.atan2(dy, dx) - arm.angle) > 0.75) arms[i] = arm.angle;
  }

  function candidate(i, arm) {
    const heading = bearing(i),
      agreement = Math.cos(arm - heading);
    if (agreement > 0.9) return;
    if (
      agreement > 0 &&
      !(i > start && Math.cos(bearing(i - 1) - heading) < -0.25) &&
      !(i + 1 < end && Math.cos(bearing(i + 1) - heading) < -0.25)
    )
      return;
    let crossing = false,
      aligned = 0,
      sightings = 0,
      total = 0,
      x = 0,
      y = 0;
    for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
      const lines = frames[j]?.weapon;
      if (!validLines(lines) || frames[j]?.poseEdited || Number.isFinite(frames[j]?.weaponAngle)) return;
      if (arms[j] !== undefined) {
        const dot = Math.cos(arms[j] - arm);
        if (dot < -0.5) crossing = true;
        if (dot > 0.8) aligned++;
      }
      let best = 0,
        angle;
      for (let n = 0; n < lines.length; n += 2) {
        const a = lines[n] * radians,
          dot = Math.cos(a - arm);
        if (j === i && lines[n + 1] >= 0.33 && Math.cos(a - heading) > 0.85) return;
        if (dot > 0.7 && lines[n + 1] * dot > best) {
          best = lines[n + 1] * dot;
          angle = a;
        }
      }
      if (!best) continue;
      const weight = best / (1 + Math.abs(j - i));
      x += weight * Math.cos(angle);
      y += weight * Math.sin(angle);
      sightings++;
      total += best;
    }
    if (!crossing || aligned < 2 || sightings < 2 || total < 0.34) return;
    // When the heading already fits, protect it by adjusting depth alone.
    return agreement > 0.7 ? heading : Math.atan2(y, x);
  }

  const targets = [];
  for (let i = start; i < end; i++) {
    if (arms[i] === undefined) continue;
    const angle = candidate(i, arms[i]);
    if (angle !== undefined) targets.push({ i, angle });
  }
  return targets;
}

function contrast(lines, a) {
  let best = 0;
  for (let n = 0; n < lines.length; n += 2)
    if (Math.cos(a - lines[n] * radians) > 0.97) best = Math.max(best, lines[n + 1]);
  return best;
}
function repeatedLine({ frames, start, end }, grip, i, radius, rays, prior, right, hidden) {
  const f = frames[i]; // A faint blade can leave a coherent trail on both detectors as it
  // comes out from behind the body. Require a repeat across exposures.
  if (!silhouetteVote(f, grip.aspect))
    for (const p of rays) {
      const a = p.angle * radians;
      if (
        p.score < 0.52 ||
        p.clean < 8 ||
        p.background > 0.3 ||
        Math.abs(p.offset) > 6 ||
        !contrast(f.weapon, a) ||
        Math.cos(prior - a) > -0.1
      )
        continue;
      let n = 0;
      for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
        if (i === j || !validLines(frames[j]?.weapon)) continue;
        if (
          swingLines(frames, j, start, end)?.some(
            (q) =>
              q.clean >= 9 &&
              q.score > 0.55 &&
              Math.cos(q.angle * radians - a) > 0.8 &&
              contrast(frames[j].weapon, q.angle * radians),
          )
        )
          n++;
      }
      if (
        n &&
        ((grip.single && right.visibility < 0.45) ||
          (grip.automatic && hidden) ||
          (grip.single && p.clean >= 16 && f.weapon[1] < 0.3))
      ) {
        return p;
      }
    }
}
function shoulderLine({ frames, start, end }, i, radius, tip) {
  let count = 0;
  for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
    const q = swingLines(frames, j, start, end)?.[0];
    if (q && q.clean >= 10 && Math.cos((q.angle - tip.angle) * radians) > 0.95) count++;
  }
  if (count >= 3 && tip.score > 0.7 && Math.cos(tip.angle * radians) < -0.7) return tip;
}
// On a fast translation, a blurred shaft can trail a close grip.
function trailingLine(r, l, right, left, height, rate, rays, prior) {
  if (!r || !l) return;
  const dx = (r.x - right.x + l.x - left.x) * 0.5,
    dy = (right.y - r.y + left.y - l.y) * 0.5;
  if (Math.hypot(dx, dy) * rate <= 10 * height) return;
  const trail = Math.atan2(dy, dx);
  return rays.find(
    (p) =>
      p.score >= 0.55 &&
      Math.cos(p.angle * radians - trail) > 0.91 &&
      Math.cos(p.angle * radians - prior) < -0.6,
  );
}
// Match the same end at the next exposure. Only a hidden shoulder
// pass may coast, with the prediction bounded from the last sighting.
function continueLine(f, i, prev, rays, prior, grip, radius, behindShoulder, rate) {
  if (!prev || i - prev.i > radius) return;
  if (grip.single && f.weapon[1] < 0.3) {
    const link = rays.find(
      (r) =>
        Math.abs(r.offset) <= 5 &&
        r.clean >= 12 &&
        r.score >= 1 &&
        Math.cos(r.angle * radians - prev.angle) > 0.9 &&
        contrast(f.weapon, r.angle * radians),
    );
    if (link) return { i, angle: link.angle * radians };
    const predicted = (prev.predicted ?? 0) + i - prev.i;
    if (
      behindShoulder &&
      predicted <= Math.round(0.1 * rate) &&
      Math.cos(prev.angle) < -0.7 &&
      Math.cos(prev.angle - prior) < -0.5
    )
      return { i, angle: prev.angle, predicted };
  }
  const angle = f.weapon[0] * radians;
  if (
    grip.paired &&
    f.weapon[1] >= 0.3 &&
    Math.cos(angle - prev.angle) > 0.94 &&
    Math.cos(angle - prior) < -0.6
  )
    return { i, angle };
}

// Keep a moving line separate from the single-exposure estimator. It
// must not vote on hand order for an entire take. In particular a staff
// can move at both ends, even if just one end catches the light.
function movingTargets(fit, grip) {
  const { frames, start, end, rate, positions, stride, reverse } = fit;
  const sign = reverse ? -1 : 1;
  const angle = (i) => Math.atan2(sign * positions[i * stride + 73], sign * positions[i * stride + 72]);
  const radius = Math.max(1, Math.round(0.07 * rate));
  const targets = [];
  for (let i = start; i < end; i++) {
    const f = frames[i],
      rays = swingLines(frames, i, start, end);
    if (!rays || !validLines(f?.weapon) || f.weapon[1] > 0.4) continue;
    let locked = false;
    const guard = Math.ceil(0.15 * rate);
    for (let j = Math.max(i - guard, start); j <= Math.min(i + guard, end - 1); j++)
      if (Number.isFinite(frames[j]?.weaponAngle) || frames[j]?.poseEdited) locked = true;
    if (locked) continue;
    const pt = (id, j = i) => point(frames[j]?.image, id, grip.aspect, 1, 0);
    const right = pt(16),
      left = pt(15),
      ls = pt(11),
      rs = pt(12),
      lh = pt(23),
      rh = pt(24);
    if (!left || !right || !ls || !rs || !lh || !rh) continue;
    const height = Math.hypot(ls.x + rs.x - lh.x - rh.x, ls.y + rs.y - lh.y - rh.y) / 2;
    if (!(height > 0.04)) continue;
    const farHand = landmark(f.world, 15),
      freeShoulder = landmark(f.world, 11);
    const hidden = left.visibility < 0.5 && farHand && freeShoulder && farHand.z > freeShoulder.z + 0.1;
    const close = Math.hypot(right.x - left.x, left.y - right.y) < 0.5 * height;
    const prior = angle(i);
    let hit = repeatedLine(fit, grip, i, radius, rays, prior, right, hidden);
    // When the near hand crosses at shoulder height with the back
    // turned, the apparent wrist can lie inside the far shoulder.
    // Require three matching exposures to extend a sighting past it.
    const behindShoulder = grip.single && hidden && ls.x < rs.x && Math.abs(right.y - rs.y) < 0.25 * height;
    if (behindShoulder && f.weapon[1] < 0.3) hit = shoulderLine(fit, i, radius, rays[0]) ?? hit;
    if (right.visibility < 0.45) {
      if (hit) targets.push({ i, angle: hit.angle * radians });
      continue;
    }
    if (i > start && grip.paired && close && left.visibility >= 0.5 && f.weapon[1] < 0.27)
      hit = trailingLine(pt(16, i - 1), pt(15, i - 1), right, left, height, rate, rays, prior) ?? hit;
    let best = hit?.score ?? 0,
      target = hit && hit.angle * radians;
    for (const ray of rays) {
      const { angle: degrees, score, offset, background, clean } = ray;
      if (Math.abs(offset) > 5 || background > 0.16 || score < 0.55 || clean < 10) continue;
      const a = degrees * radians;
      let agrees = 0;
      for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
        if (
          i !== j &&
          swingLines(frames, j, start, end)?.some(
            (q) => q.background < 0.16 && q.clean >= 10 && Math.cos(q.angle * radians - a) > 0.91,
          )
        )
          agrees++;
      }
      const same = contrast(f.weapon, a),
        opposite = contrast(f.weapon, a + Math.PI);
      const clear = score > 1 && clean >= 18 && background < 0.1;
      if (grip.single) {
        if (contrast(f.weapon, prior) >= 0.33 && same < 0.33) continue;
        const arm = forearm(f, grip.aspect);
        // An extended forearm confirms the end only if a near-centred
        // line also reappears against a quiet background.
        const extended =
          right.visibility >= 0.6 &&
          arm?.extension > 0.9 &&
          Math.cos(arm.angle - a) > 0.92 &&
          Math.cos(prior - a) < 0.5 &&
          agrees >= 1 &&
          background < 0.1 &&
          Math.abs(offset) <= 2 &&
          f.weapon[1] < 0.3;
        const hiddenElbow =
          !arm &&
          score > 0.85 &&
          clean >= 12 &&
          background < 0.05 &&
          agrees >= 3 &&
          [-2, -1, 1, 2].some((offset) => {
            const j = i + offset;
            return (
              j >= start && j < end && validLines(frames[j]?.weapon) && contrast(frames[j].weapon, a) > 0.3
            );
          });
        if (!extended && !hiddenElbow && !clear && !(same > 0.23 && background < 0.05 && agrees)) continue;
        if (!extended && !hiddenElbow && !same && (!agrees || clean < 20)) continue;
        // Reject a competing moving prop across a stable direction.
        const adjacent = [i - 1, i + 1];
        if (
          !same &&
          Math.cos(a - prior) < -0.5 &&
          adjacent.every((j) => j >= start && j < end && Math.cos(angle(j) - prior) > 0.9) &&
          adjacent.some((j) => validLines(frames[j]?.weapon) && contrast(frames[j].weapon, prior) >= 0.33)
        )
          continue;
      } else if (grip.automatic) {
        if (!close || ray !== rays[0] || same <= opposite || Math.cos(a - prior) >= -0.5) continue;
        if (!(score > 0.85 && clean >= 13) && !(hidden && agrees >= 2)) continue;
      } else if (!(close && clear && agrees && background < 0.06 && !same && !opposite)) continue;
      const weight = score + same - background;
      if (weight > best) {
        target = a;
        best = weight;
      }
    }
    if (!best) {
      const next = continueLine(f, i, targets.at(-1), rays, prior, grip, radius, behindShoulder, rate);
      if (next) targets.push(next);
      continue;
    }
    if (
      Math.cos(target - prior) > 0.9 &&
      [i - 1, i + 1].every((j) => j < start || j >= end || Math.cos(angle(j) - prior) > -0.1)
    )
      continue;
    targets.push({ i, angle: target });
  }
  return targets;
}

// Use a local depth fit around changes, leaving the original exposure
// times, manual keys and observed-frame count intact. A short gap may
// only be filled between agreeing headings with weak intervening rays.
function constrainSwing(fit, targets) {
  if (!targets.length) return;
  const { frames, positions, stride, rate, start, end, reverse } = fit;
  const near = Math.round(0.1 * rate),
    sign = reverse ? -1 : 1;
  const local = [],
    marker = { weaponAngle: 0 };
  let previous;
  function align(i, angle) {
    const k = i * stride + 72;
    const span = sign * Math.hypot(positions[k], positions[k + 1]);
    positions[k] = span * Math.cos(angle);
    positions[k + 1] = span * Math.sin(angle);
    for (let j = Math.max(start, i - near); j <= Math.min(end - 1, i + near); j++)
      if (!Number.isFinite(frames[j]?.weaponAngle)) local[j] = marker;
  }
  for (const key of targets) {
    if (previous && key.i - previous.i <= near && Math.cos(key.angle - previous.angle) > 0.85) {
      const delta = turn(key.angle - previous.angle);
      for (let j = previous.i + 1; j < key.i; j++) {
        if (frames[j]?.weapon?.[1] < 0.33 && !Number.isFinite(frames[j]?.weaponAngle))
          align(j, previous.angle + (delta * (j - previous.i)) / (key.i - previous.i));
      }
    }
    align(key.i, key.angle);
    previous = key;
  }
  fitAimDepth({ ...fit, frames: local });
}

// As an extended arm swings away from the other hand a faint blade
// can shorten to a point. A line that then follows the sleeve may
// retain the old sign. Require an independent outward trail past the turn.
function sleeveTargets({ frames, positions, stride, start, end, rate, reverse }, aspect) {
  const near = Math.min(5, Math.round(rate * 0.1));
  const radius = Math.min(8, Math.round(rate * 0.15));
  const sign = reverse ? -1 : 1;
  function sample(i) {
    const frame = frames[i],
      lines = frame?.weapon;
    if (!validLines(lines) || frame.poseEdited || lines[1] >= 0.4 || Number.isFinite(frame.weaponAngle))
      return;
    const arm = forearm(frame, aspect),
      other = point(frame.image, 15, aspect, 1, 0.4);
    if (!arm || !other || !(arm.extension > 0.85) || arm.span < 0.055 || arm.wrist.visibility < 0.6) return;
    const dx = other.x - arm.wrist.x,
      dy = arm.wrist.y - other.y;
    const across = Math.atan2(dy, dx),
      side = Math.sin(arm.angle - across);
    if (Math.hypot(dx, dy) < 0.1 || Math.abs(side) < 0.7) return;
    const outer = arm.angle + (Math.sign(side) * Math.PI) / 2;
    let best = 0,
      ray;
    for (let j = 0; j < lines.length; j += 2) {
      const angle = lines[j] * radians,
        dot = Math.cos(angle - outer);
      if (dot > 0.7 && lines[j + 1] >= 0.17 && lines[j + 1] * dot > best) {
        best = lines[j + 1] * dot;
        ray = angle;
      }
    }
    const k = i * stride + 72;
    const heading = Math.atan2(sign * positions[k + 1], sign * positions[k]);
    return {
      outer,
      ray,
      heading,
      sleeve: -Math.cos(heading - arm.angle),
      across: Math.cos(heading - across),
    };
  }
  const rows = [],
    targets = [];
  for (let i = start; i < end; i++) rows[i] = sample(i);

  for (let i = start + 1; i < end - 1; i++) {
    const v = rows[i];
    if (
      !v ||
      !rows[i - 1] ||
      !rows[i + 1] ||
      v.across < 0.7 ||
      v.sleeve > 0.75 ||
      v.sleeve + 0.05 >= rows[i - 1].sleeve ||
      v.sleeve >= rows[i + 1].sleeve
    )
      continue;
    let before = 0,
      after = 0,
      sleeve = 0;
    for (const dir of [-1, 1])
      for (let j = 1; j <= radius; j++) {
        const q = rows[i + dir * j];
        if (!q || Math.cos(q.outer - v.outer) < 0.8) break;
        if (dir > 0 && q.sleeve > 0.9) sleeve++;
        if (q.ray !== undefined && dir < 0) before++;
        if (q.ray !== undefined && dir > 0) after++;
      }
    if (before < 2 || after < 2 || sleeve < 2) continue;
    // Work in the local outward half-plane so the median is well
    // defined at +/-pi. Fade back to the projected fit within 0.25 s.
    const limit = Math.min(end - 1, i + radius + near);
    for (let j = i; j <= limit; j++) {
      const row = rows[j];
      if (!row || Math.cos(row.outer - v.outer) < 0.8) break;
      const pool = [];
      for (let n = Math.max(start, j - near); n <= Math.min(end - 1, j + near); n++) {
        if (frames[n]?.poseEdited || Number.isFinite(frames[n]?.weaponAngle)) {
          pool.length = 0;
          break;
        }
        const ray = rows[n]?.ray;
        if (ray !== undefined && Math.cos(ray - row.outer) > 0.5) pool.push(turn(ray - row.outer));
      }
      if (pool.length < 2) break;
      pool.sort((a, b) => a - b);
      const m = pool.length >> 1;
      const target = row.outer + 0.5 * (pool[m] + pool[pool.length - 1 - m]);
      const angle = row.heading + turn(target - row.heading) * Math.min(1, (limit + 1 - j) / near);
      targets.push({ i: j, angle });
    }
    i = limit;
  }
  return targets;
}

// A foreshortened handle can reverse while the long shaft disappears.
// Check two exposures before and after. A sleeve or an isolated line
// cannot establish a new heading without an independent contrast ray.
function compactTargets({ frames, positions, stride, start, end, rate, reverse }, aspect) {
  const out = [],
    sign = reverse ? -1 : 1;
  const heading = (i) => Math.atan2(sign * positions[i * stride + 73], sign * positions[i * stride + 72]);
  const near = [];
  for (let i = start; i < end; i++) {
    const f = frames[i],
      q = f?.swing?.compact;
    if (
      !Number.isFinite(q) ||
      !swingLines(frames, i, start, end) ||
      !validLines(f.weapon) ||
      Number.isFinite(f.weaponAngle) ||
      f.poseEdited
    )
      continue;
    near[i] = q * radians;
  }
  for (let i = start + 2; i < end - 2; i++) {
    const a = near[i];
    if (
      a === undefined ||
      ![near[i - 2], near[i - 1], near[i + 1], near[i + 2]].every(Number.isFinite) ||
      !(
        Math.cos(a - near[i - 1]) < -0.9 &&
        Math.cos(a - near[i - 2]) < -0.9 &&
        Math.cos(a - near[i + 1]) > 0.9 &&
        Math.cos(a - near[i + 2]) > 0.9
      )
    )
      continue;
    if (Math.cos(heading(i - 1) - a) > -0.7 || Math.cos(heading(i) - a) > 0.9) continue;
    const margin = Math.round(0.1 * rate);
    let locked = false;
    for (let j = Math.max(start, i - margin); j <= Math.min(end - 1, i + 2 + margin); j++)
      if (frames[j]?.poseEdited || Number.isFinite(frames[j]?.weaponAngle)) locked = true;
    if (locked) continue;
    let alt = 0;
    for (let j = i; j <= i + 2; j++) if (contrast(frames[j].weapon, a)) alt++;
    if (!alt) continue;
    const arm = forearm(frames[i], aspect);
    if (!arm || (arm.extension > 0.85 && Math.cos(arm.angle - a) < -0.8)) continue;
    for (let j = i; j <= i + 2; j++) {
      if (frames[j].weapon[1] >= 0.3) break;
      out.push({ i: j, angle: near[j] });
    }
  }
  return out;
}

export function refineSwing(fit, grip) {
  if (grip.single) {
    const { frames, positions, stride, start, end, rate, reverse } = fit;
    recoverSilhouette(frames, positions, stride, start, end, rate, reverse, grip.aspect);
    constrainSwing(fit, crossingTargets(fit, grip.aspect));
  }
  const moving = movingTargets(fit, grip);
  constrainSwing(fit, moving);
  if (grip.automatic) constrainSwing(fit, sweepRelease(fit, grip, moving));
  if (!grip.automatic) constrainSwing(fit, sleeveTargets(fit, grip.aspect));
  if (grip.single) constrainSwing(fit, compactTargets(fit, grip.aspect));
}

// A blurred blade can keep moving while the two wrists cross. Follow
// repeated evidence in front of the forearm only when the palms almost
// coincide, the grip travels rapidly, and a second detector agrees.
function sweepRelease(fit, grip, moving) {
  const { frames, start, end, rate } = fit;
  const radius = Math.round(rate * 0.14);
  const samples = [];
  for (let i = start; i < end; i++) {
    const f = frames[i],
      lines = swingLines(frames, i, start, end);
    if (!validLines(f?.weapon) || Number.isFinite(f.weaponAngle) || f.poseEdited) continue;
    const arm = forearm(f, grip.aspect),
      left = point(f.image, 15, grip.aspect, 1, 0.45);
    const [a, b, c, d] = [11, 12, 23, 24].map((id) => point(f.image, id, grip.aspect, 1));
    if (!arm || !left || !a || !b || !c || !d) continue;
    const h = Math.hypot(a.x + b.x - c.x - d.x, a.y + b.y - c.y - d.y) / 2;
    if (!(h > 0.05 && Math.hypot(left.x - arm.wrist.x, left.y - arm.wrist.y) < 0.48 * h)) continue;
    const cand = (lines ?? []).filter(
      (p) => p.score >= 0.55 && Math.cos(p.angle * radians - arm.angle) > 0.45,
    );
    samples[i] = { x: (left.x + arm.wrist.x) / 2, y: (left.y + arm.wrist.y) / 2, h, cand };
  }
  const targets = [];
  for (let i = start; i < end; i++) {
    const base = samples[i],
      f = frames[i];
    if (!base || f.weapon[1] >= 0.3) continue;
    let best = 0,
      goal;
    for (const ray of base.cand) {
      const angle = ray.angle * radians;
      let speed = 0,
        n = 1,
        active = 0,
        strength = 0;
      for (let j = Math.max(start, i - radius); j <= Math.min(i + radius, end - 1); j++) {
        if (Number.isFinite(frames[j]?.weaponAngle) || frames[j]?.poseEdited) {
          n = 0;
          break;
        }
        const q = samples[j];
        if (!q) continue;
        if (j !== i)
          speed = Math.max(
            speed,
            (rate * Math.hypot(base.x - q.x, base.y - q.y)) / (Math.abs(j - i) * base.h),
          );
        let weight = 0;
        for (const p of q.cand) {
          const a = p.angle * radians;
          if (Math.cos(a - angle) < 0.78) continue;
          weight = Math.max(weight, contrast(frames[j].weapon, a));
        }
        if (j !== i && q.cand.some((p) => Math.cos(p.angle * radians - angle) > 0.78)) n++;
        if (weight) active++;
        strength += weight;
      }
      if (speed > 6 && n >= 3 && active >= 2 && strength > best) {
        best = strength;
        goal = angle;
      }
    }
    if (best) targets.push({ i, angle: goal });
  }
  // Require a trace across more than one frame. An isolated ray
  // is too easy to confuse with a sleeve.
  const release = targets.filter(({ i, angle }, k) =>
    [targets[k - 1], targets[k + 1]].some(
      (t) => t && Math.abs(t.i - i) === 1 && Math.cos(t.angle - angle) > 0.78,
    ),
  );
  // A fast cut can take the grip through an interval where neither
  // detector has a clean view. Join confirmed sides only across a
  // short weak interval. Don't borrow a direction from a manual pin.
  const joined = [];
  let cursor = 0;
  for (const key of release) {
    while (cursor < moving.length && moving[cursor].i < key.i) cursor++;
    const entry = moving[cursor - 1];
    if (entry && entry.i > (joined.at(-1)?.i ?? -1) && key.i - entry.i <= radius && key.i - entry.i >= 3) {
      const arc = turn(key.angle - entry.angle);
      let weak = Math.abs(arc) < 0.93 * Math.PI;
      for (let i = entry.i + 1; i < key.i; i++)
        if (
          !validLines(frames[i]?.weapon) ||
          frames[i].weapon[1] > 0.27 ||
          frames[i].poseEdited ||
          Number.isFinite(frames[i].weaponAngle)
        )
          weak = false;
      if (weak)
        for (let i = entry.i + 1; i < key.i; i++)
          joined.push({ i, angle: entry.angle + (arc * (i - entry.i)) / (key.i - entry.i) });
    }
    joined.push(key);
  }
  return joined;
}
