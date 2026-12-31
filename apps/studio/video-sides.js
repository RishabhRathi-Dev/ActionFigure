import { landmark, setLandmark } from './retarget.js';

const pairs = [11, 13, 15, 23, 25, 27];

// Use the torso's own vertical, so a leaning performer or tilted
// camera does not by itself change which shoulder appears on the left.
function sample(frame, aspect, tracking) {
  if (!frame?.world || !frame.image || frame.poseEdited || (tracking && Number.isFinite(frame.weaponAngle)))
    return;
  const points = [];
  for (const id of pairs)
    for (const j of [id, id + 1]) {
      const p = landmark(frame.image, j);
      if (p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) >= 0.5)
        points[j] = { x: p.x * aspect, y: -p.y };
    }
  const a = points[11],
    b = points[12],
    c = points[23],
    d = points[24];
  if (!a || !b || !c || !d) return;
  const x = (a.x + b.x + c.x + d.x) / 4,
    y = (a.y + b.y + c.y + d.y) / 4;
  const dx = (a.x + b.x - c.x - d.x) / 2,
    dy = (a.y + b.y - c.y - d.y) / 2;
  const h = Math.hypot(dx, dy);
  if (h < 0.05) return;
  const width = ((a.x - b.x) * dy - (a.y - b.y) * dx) / (h * h);
  // A collapsed 3D shoulder or pelvis is a poor vote for anatomical
  // sides. Limit unusually wide detections to one vote per sample.
  function span(id) {
    const l = landmark(frame.world, id),
      r = landmark(frame.world, id + 1);
    if (!l || !r) return 0;
    const size = Math.hypot(l.x - r.x, l.y - r.y, l.z - r.z);
    return Number.isFinite(size) ? size : 0;
  }
  const shoulders = span(11);
  if (!shoulders) return;
  const l = landmark(frame.world, 11),
    r = landmark(frame.world, 12);
  const yaw = Math.atan2(l.z - r.z, l.x - r.x);
  const weight = (Math.min(1, shoulders / 0.32) * Math.min(1, span(23) / 0.2)) ** 4;
  return { points, x, y, h, width, weight, shoulders, yaw };
}

// Reject smooth spins through profile. The detector must jump by
// more than 18 rad/s and also collapse or reverse the shoulder axis.
function abrupt(a, b, rate) {
  const turn = Math.acos(Math.cos(b.yaw - a.yaw));
  const ratio = Math.min(a.shoulders, b.shoulders) / Math.max(a.shoulders, b.shoulders);
  return turn * rate > 18 && (turn > 1.4 || ratio < 0.87);
}

// Compare translated pairs in torso units. Require a simultaneous
// shoulder and elbow exchange, with other limbs corroborating it.
function exchanged(a, b) {
  const h = Math.max(a.h, b.h);
  if (Math.hypot(a.x - b.x, a.y - b.y) > 0.2 * h) return false;
  function distance(i, j) {
    const p = a.points[i],
      q = b.points[j];
    return Math.hypot(p.x - a.x - q.x + b.x, p.y - a.y - q.y + b.y) / (2 * h);
  }
  let count = 0,
    total = 0,
    gain = 0;
  for (const id of pairs) {
    if (!a.points[id] || !a.points[id + 1] || !b.points[id] || !b.points[id + 1]) {
      if (id === 13) return false;
      continue;
    }
    const same = distance(id, id) + distance(id + 1, id + 1);
    const reduction = same - distance(id, id + 1) - distance(id + 1, id);
    if ((id === 11 && reduction <= 0.12) || (id === 13 && reduction <= 0.15)) return false;
    count++;
    total += same;
    gain += reduction;
  }
  return count >= 4 && total > 0.34 * count && gain > 0.09 * count;
}

// The torso and the hands can reacquire on different frames.
// Keep both arm labels if the adjacent corrected elbows and wrists
// independently agree that swapping them would introduce a crossing.
function consistentArms(frames, i, sides, sign, aspect) {
  for (const id of [13, 15]) {
    const a = landmark(frames[i].image, id),
      b = landmark(frames[i].image, id + 1);
    if (!a || !b || Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.55) return false;
    const x = (a.x - b.x) * aspect,
      y = a.y - b.y;
    for (const j of [i - 1, i + 1]) {
      const l = landmark(frames[j].image, id),
        r = landmark(frames[j].image, id + 1);
      if (!l || !r || Math.min(l.visibility ?? 1, r.visibility ?? 1) < 0.55) return false;
      const dx = (l.x - r.x) * aspect,
        dy = l.y - r.y;
      const dot = (dx * x + dy * y) * (sides[j] * sign < 0 ? -1 : 1);
      if (!(dot > 0.7 * Math.hypot(x, y) * Math.hypot(dx, dy))) return false;
    }
  }
  return true;
}

function relabel(frame, sign, keepArms) {
  const out = { ...frame };
  const depth = (id) => landmark(frame.world, id)?.z;
  const faceDepth = depth(0) - (depth(7) + depth(8)) / 2;
  const reverseFace = sign * faceDepth > 0;
  for (const key of ['image', 'world']) {
    const old = frame[key];
    const points = old instanceof Float32Array ? old.slice() : old.map((p) => p && { ...p });
    out[key] = points;
    // Image labels can reverse while the inferred left/right depth
    // order persists. Retain that depth and reverse the face direction.
    for (let j = 7; j <= 32; j++) {
      if (j === 9 || j === 10 || (keepArms && j >= 13 && j <= 22)) continue;
      const p = landmark(old, j),
        q = landmark(old, j % 2 ? j + 1 : j - 1);
      if (p && q) setLandmark(points, j, { ...q, z: p.z });
    }
    const nose = landmark(old, 0),
      a = landmark(old, 7),
      b = landmark(old, 8);
    if (reverseFace && nose && a && b && Number.isFinite(a.z + b.z - nose.z))
      setLandmark(points, 0, { ...nose, z: a.z + b.z - nose.z });
  }
  // A ray searched near the other wrist cannot confirm this grip.
  if (!keepArms) {
    delete out.weapon;
    delete out.otherPalm;
    delete out.swing;
    delete out.accent;
    delete out.weaponProfile;
  }
  return out;
}

// A real turn can change shoulder order once. Require at least two
// abrupt exchanges and a decisive vote. Store only one sign per frame.
export function repairBodyCrossings(frames, edges, rate, aspect, tracking = false) {
  if (rate < 18) return frames;
  let result = frames;
  const sides = new Int8Array(frames.length);
  for (let shot = 1; shot < edges.length; shot++) {
    let previous,
      adjacent,
      fast = false,
      first,
      last,
      swaps = 0,
      total = 0,
      vote = 0,
      positive = 0,
      negative = 0;
    function finish() {
      if (
        swaps >= 2 &&
        (vote > 0 ? positive : negative) >= 0.75 &&
        Math.abs(vote) >= Math.max(0.8, 0.14 * total)
      ) {
        if (result === frames) result = frames.slice();
        const sign = Math.sign(vote);
        for (let j = first; j <= last; j++)
          if (sides[j] * sign < 0) {
            const keepArms = j > first && j < last && consistentArms(frames, j, sides, sign, aspect);
            result[j] = relabel(frames[j], sign, keepArms);
          }
      }
      previous = adjacent = undefined;
      fast = false;
      positive = negative = swaps = total = vote = 0;
    }
    for (let i = edges[shot - 1]; i < edges[shot]; i++) {
      const row = sample(frames[i], aspect, tracking);
      if (!row) {
        finish();
        continue;
      }
      if (adjacent && abrupt(adjacent, row, rate)) fast = true;
      adjacent = row;
      sides[i] = Math.sign(row.width);
      if (Math.abs(row.width) < 0.21) continue;
      if (previous && i - last > Math.ceil(0.05 * rate)) finish();
      if (previous && sides[i] !== sides[last]) {
        if (fast && exchanged(previous, row)) swaps++;
        else finish();
      }
      if (!previous) first = i;
      last = i;
      previous = adjacent = row;
      fast = false;
      if (sides[i] > 0) positive = Math.max(positive, row.weight);
      else negative = Math.max(negative, row.weight);
      total += row.weight;
      vote += row.weight * sides[i];
    }
    finish();
  }
  return result;
}
