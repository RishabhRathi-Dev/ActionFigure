import { point, validLines } from './video-direction.js';
import { commitGrip } from './video-grip-path.js';
import { swingLines } from './video-swing.js';

const rad = Math.PI / 180;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const heading = (a, b) => Math.atan2(a.y - b.y, b.x - a.x);

// A close two-hand grip can look single-handed along the camera axis.
// Require both wrists AND fingertips to stay together in the image.
// One wrist may be obscured by the other. Do not infer separation from
// depth estimates of those overlapping landmarks.
function sampleGrip({ frames, start, end }, i, aspect) {
  const joints = [15, 16, 19, 20, 11, 12, 13, 14, 23, 24].map((j) => point(frames[i].image, j, aspect, 1, 0));
  if (!joints.every(Boolean)) return;
  const [left, right, fingerL, fingerR, shoulderL, shoulderR, elbowL, elbowR, hipL, hipR] = joints;
  const hips = middle(hipL, hipR),
    scale = distance(middle(shoulderL, shoulderR), hips);
  if (
    scale < 0.05 ||
    Math.max(left.visibility ?? 1, right.visibility ?? 1) < 0.45 ||
    distance(left, right) > 0.43 * scale ||
    distance(fingerL, fingerR) > 0.6 * scale
  )
    return;
  const wrist = middle(left, right);
  const row = {
    arm: heading(middle(elbowL, elbowR), wrist),
    x: (wrist.x - hips.x) / scale,
    y: (wrist.y - hips.y) / scale,
  };
  const rays = swingLines(frames, i, start, end);
  if (!rays) return row;
  for (const ray of rays) {
    if (ray.score < 0.73 || ray.clean < 13 || Math.abs(ray.offset) > 8 || ray.background > 0.2) continue;
    const a = ray.angle * rad;
    // Near a sleeve require a longer uninterrupted trace.
    if (ray.clean < 18 && [elbowL, elbowR].some((p) => Math.cos(a - heading(wrist, p)) > 0.92)) continue;
    row.cue = a;
    row.score = ray.score;
    break;
  }
  return row;
}

function confirm(rows, first, end, rate) {
  const radius = Math.ceil(0.13 * rate);
  let good = 0,
    strong = 0,
    initial,
    turned = false;
  for (let i = first; i < end; i++) {
    const row = rows[i];
    if (row.cue === undefined) continue;
    let n = 0,
      x = 0,
      y = 0;
    for (let j = Math.max(first, i - radius); j <= Math.min(end - 1, i + radius); j++) {
      const other = rows[j];
      if (other.cue === undefined || Math.cos(other.cue - row.cue) < 0.93) continue;
      const weight = other.score / (1 + Math.abs(j - i));
      n++;
      x += weight * Math.cos(other.cue);
      y += weight * Math.sin(other.cue);
    }
    if (n < 3) continue;
    row.anchor = Math.atan2(y, x);
    good++;
    if (row.score >= 1.1) strong++;
    initial ??= row.anchor;
    if (Math.cos(row.anchor - initial) < 0.94) turned = true;
  }
  return turned && good >= Math.max(0.5 * rate, 0.15 * (end - first)) && strong >= 0.3 * rate;
}

// An isolated clear sighting outranks the proposed fit. A repeated
// undirected line may instead be static scenery behind the grip.
function distinct(fit, i, angle) {
  const { frames, start, end, rate } = fit;
  const w = frames[i].weapon;
  if (!validLines(w) || w[1] < 0.35 || Math.cos(w[0] * rad - angle) > 0.94) return false;
  const radius = Math.ceil(0.2 * rate);
  let votes = 0;
  for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
    const other = frames[j].weapon;
    if (validLines(other) && other[1] >= 0.24 && Math.abs(Math.cos((other[0] - w[0]) * rad)) > 0.98) votes++;
  }
  return votes < radius;
}

function recoverInterval(fit, rows, first, end) {
  const { start, rate, stride, positions, reverse } = fit;
  let prior;
  for (let i = first; i < end; i++) {
    const row = rows[i];
    if (row.anchor === undefined) continue;
    row.angle = row.anchor;
    if (prior !== undefined && i - prior < 0.22 * rate) {
      const a = rows[prior].anchor,
        d = row.anchor - a;
      const delta = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(delta) < 0.45)
        for (let j = prior + 1; j < i; j++) rows[j].angle = a + (delta * (j - prior)) / (i - prior);
    }
    prior = i;
  }
  // Carry a hold only while the forearm and torso-relative grip agree.
  // Leave a consistent existing heading alone, including small gestures.
  for (const step of [-1, 1]) {
    let anchor;
    for (let j = step === 1 ? first : end - 1; j < end && j >= first; j += step) {
      const row = rows[j];
      if (row.anchor !== undefined) {
        anchor = j;
        continue;
      }
      if (anchor === undefined) continue;
      const key = rows[anchor];
      if (Math.abs(j - anchor) > rate || distance(row, key) > 0.1 || Math.cos(row.arm - key.arm) < 0.98) {
        anchor = undefined;
        continue;
      }
      const k = (start + j) * stride + 72;
      const bearing = Math.atan2(positions[k + 1], positions[k]) + (reverse ? Math.PI : 0);
      if (row.angle === undefined && Math.cos(bearing - key.anchor) < 0.96) row.angle = key.anchor;
    }
  }
  for (let j = first; j < end; j++) {
    const row = rows[j];
    if (row.angle !== undefined && distinct(fit, start + j, row.angle)) row.angle = undefined;
  }
}

export function recoverClub(fit, grip) {
  const { frames, positions, stride, start, end, rate } = fit;
  if (
    !(grip.single || grip.paired) ||
    !(grip.aspect > 0 && Number.isFinite(grip.aspect)) ||
    stride !== 75 ||
    !(rate >= 15 && rate <= 30) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > frames.length ||
    positions.length < stride * end ||
    end - start < 1.25 * rate
  )
    return;
  const rows = new Array(end - start);
  for (let i = start; i < end; i++) {
    const frame = frames[i],
      k = i * stride + 72;
    const norm = Math.hypot(positions[k], positions[k + 1], positions[k + 2]);
    if (
      !frame ||
      frame.poseEdited ||
      Number.isFinite(frame.weaponAngle) ||
      !Number.isFinite(frame.time) ||
      !(Math.abs(norm - 1) < 1e-5) ||
      (i > start && (frame.cut || Math.abs((frame.time - frames[i - 1].time) * rate - 1) > 0.2))
    )
      return;
    rows[i - start] = sampleGrip(fit, i, grip.aspect);
  }
  let found = false;
  for (let i = 0; i < rows.length; ) {
    if (!rows[i]) {
      i++;
      continue;
    }
    const first = i;
    while (i < rows.length && rows[i]) i++;
    if (i - first < 1.25 * rate || !confirm(rows, first, i, rate)) continue;
    recoverInterval(fit, rows, first, i);
    found = true;
  }
  if (found) commitGrip(fit, rows);
}
