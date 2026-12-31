import { Vector3 } from 'three';
import { landmark } from './retarget.js';
import { validLines, point, forearm } from './video-direction.js';
const rad = Math.PI / 180;
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// Use the projected hand width perpendicular to the wrist-to-knuckle
// axis. A sighted approach must establish which end matches the tip.
function palm(frame) {
  const pts = [16, 18, 20, 22].map((k) => landmark(frame.world, k));
  if (!pts.every((p) => p && p.visibility > 0.35 && Number.isFinite(p.x + p.y + p.z))) return;
  const [w, little, index, thumb] = pts.map((p) => new Vector3(p.x, -p.y, -p.z));
  const along = index.add(little).multiplyScalar(0.5).sub(w);
  if (along.lengthSq() < 1e-6) return;
  const across = little.sub(thumb).projectOnPlane(along);
  if (Math.hypot(across.x, across.y) < 0.05 * along.length()) return;
  return Math.atan2(across.y, across.x);
}

// An overhead pass can leave both wrists near the crop. Strong lines
// there may belong to the other hand. Only bridge a brief loss with
// a calibrated grip and a visible, outward forearm on return.
export function repairOverhead(shot) {
  const { frames, first: start, last: end, rate, angle, depth: z, write: put, rays, aspect, limit } = shot;
  const margin = Math.ceil(0.1 * rate);
  const clear = (a, b) =>
    a >= start && b < end && shot.clear(Math.max(start, a - margin), Math.min(end, b + 1 + margin));
  function high(i) {
    const image = frames[i]?.image;
    const w = point(image, 16, 1, 1, 0.65),
      other = point(image, 15, 1, 1, 0.5);
    return w?.y < 0.08 && other?.y < 0.2;
  }
  function overhead(a, b) {
    if (b - a < 0.12 * rate || b - a > 0.35 * rate) return;
    const lead = Math.round(0.1 * rate);
    const first = a - lead,
      entry = first - Math.round(0.17 * rate);
    if (!clear(entry, b + lead)) return;
    let sum = 0,
      x = 0,
      y = 0,
      votes = 0;
    for (let i = entry; i < first; i++) {
      const h = palm(frames[i]);
      if (!Number.isFinite(h)) return;
      const d = turn(angle(i) - h);
      const line = frames[i].weapon;
      if (!validLines(line)) return;
      const strong = line[1] > 0.32 && Math.cos(line[0] * rad - angle(i)) > 0.94;
      if (
        !strong &&
        !rays(i)?.some((p) => p.clean >= 12 && p.score > 1 && Math.cos(p.angle * rad - angle(i)) > 0.96)
      )
        continue;
      votes++;
      x += Math.cos(d);
      y += Math.sin(d);
      sum += z(i);
    }
    if (
      votes < 3 ||
      Math.abs(sum) < 0.1 * votes ||
      Math.hypot(x, y) < 0.94 * votes ||
      Math.abs(x) < 0.88 * votes
    )
      return;
    const bias = Math.atan2(y, x),
      heads = [];
    let conflict = false;
    for (let i = first; i < b; i++) {
      const h = palm(frames[i]),
        line = frames[i].weapon;
      if (!Number.isFinite(h) || !validLines(line) || line[1] > 0.31) return;
      if (heads.length && Math.cos(h + bias - heads.at(-1)) < 0.55) return;
      // A continuous measured shaft is stronger evidence than the palm.
      const competing = rays(i)?.some(
        (p) =>
          p.score > 1.2 &&
          p.clean >= 12 &&
          Math.abs(p.offset) <= 3 &&
          Math.cos(p.angle * rad - h - bias) < 0.5,
      );
      if (conflict && competing) return;
      conflict = competing;
      heads.push(h + bias);
    }
    const exit = forearm(frames[b], aspect);
    if (
      !exit ||
      Math.sin(exit.angle) < 0.5 ||
      Math.cos(angle(b) - exit.angle) < 0.65 ||
      Math.cos(angle(b + 1) - exit.angle) < 0.94 ||
      Math.cos(angle(first - 1) - heads[0]) < 0.62 ||
      Math.cos(heads.at(-1) - exit.angle) > 0.2 ||
      Math.sign(sum) !== Math.sign(z(b)) ||
      Math.abs(z(b)) < 0.55
    )
      return;
    const pole = Math.sign(sum),
      arrival = angle(first - 1);
    for (let i = entry; i < first; i++) {
      // Approach the camera axis gradually instead of shrinking a visible entry.
      const max = Math.max(0.32, 0.94 - ((first - 1 - i) * 9.6) / rate);
      put(i, angle(i), Math.max(-max, Math.min(max, z(i))));
    }
    for (let i = first; i < b; i++) {
      const j = i - first;
      const prev = j ? heads[j - 1] : arrival;
      const next = heads[j + 1] ?? heads[j];
      const bearing = heads[j] + 0.25 * (turn(prev - heads[j]) + turn(next - heads[j]));
      const arc = turn(exit.angle - bearing);
      const join = Math.max(0, 1 - (b - i) / lead);
      const length = Math.max(0.13, 0.36 - ((i - first) * 1.65) / rate);
      put(i, bearing + arc * join, pole * Math.sqrt(1 - length * length));
    }
    put(b, exit.angle, z(b));
    // A descending strike may travel through motion blur. Require a
    // distant clear sighting before inferring this part of the arc.
    let last = b;
    for (let i = b + 2; i <= Math.min(end - 1, b + Math.round(rate * 0.23)); i++) {
      const seen = frames[i]?.weapon;
      if (!validLines(seen)) break;
      if (seen[1] < 0.32) continue;
      const goal = seen[0] * rad;
      const wrist = point(frames[i].image, 16, aspect, 1, 0.65);
      const motion = rays(i)?.some(
        (p) => p.score > 1.3 && p.clean >= 12 && Math.cos(p.angle * rad - goal) > 0.98,
      );
      const delta = turn(goal - exit.angle);
      if (
        wrist &&
        wrist.y - exit.wrist.y > 0.4 &&
        motion &&
        Math.abs(delta) > 2 &&
        i - b >= 4 &&
        clear(b, i)
      ) {
        for (let t = b + 1; t <= i; t++) {
          const f = (t - b - 1) / (i - b - 1);
          const twist = exit.angle + delta * f ** 1.5;
          put(t, twist, pole * (0.76 + 0.18 * Math.sin(Math.PI * f)));
        }
        last = i;
      }
      break;
    }
    limit(Math.max(start, entry - 1), Math.min(end, last + 2));
  }
  for (let i = start; i < end; ) {
    if (!high(i)) {
      i++;
      continue;
    }
    const first = i++;
    while (i < end && high(i)) i++;
    overhead(first, i);
  }
}
export function repairBriefDip(shot) {
  const { frames, first: start, last: end, rate, angle, depth: z, write: put, rays, limit } = shot;
  const margin = Math.ceil(0.1 * rate);
  const clear = (a, b) =>
    a >= start && b < end && shot.clear(Math.max(start, a - margin), Math.min(end, b + 1 + margin));
  // A persistent shaft can be weaker than a briefly crossing sleeve.
  for (let i = start + 2; i + 3 < end; i++) {
    const line = frames[i]?.weapon;
    if (!validLines(line) || line[1] > 0.25 || Math.abs(z(i)) < 0.68 || !clear(i - 2, i + 3)) continue;
    for (const ray of rays(i) ?? []) {
      const a = ray.angle * rad;
      if (ray.clean < 10 || ray.score < 0.68 || Math.abs(ray.offset) > 7 || Math.cos(a - angle(i)) > 0.7)
        continue;
      const keys = [];
      for (let t = i - 1; t <= i + 3; t++) {
        const match = rays(t)?.find(
          (p) =>
            p.clean >= 10 && p.score > 0.65 && Math.abs(p.offset) <= 7 && Math.cos(p.angle * rad - a) > 0.97,
        );
        const sight = frames[t].weapon;
        if (
          !match ||
          !validLines(sight) ||
          (sight[1] > 0.31 && Math.cos((sight[0] - match.angle) * rad) < 0.94)
        )
          break;
        keys.push(match.angle * rad);
      }
      if (
        keys.length !== 5 ||
        Math.cos(keys[0] - angle(i - 1)) < 0.9 ||
        Math.cos(angle(i - 2) - a) < 0.88 ||
        Math.cos(angle(i + 2) - a) < 0.93 ||
        Math.cos(angle(i + 3) - a) < 0.93
      )
        continue;
      for (let j = 0; j < 5; j++) {
        const t = i - 1 + j;
        put(t, keys[j], Math.max(-0.34, Math.min(0.34, z(t))));
      }
      limit(Math.max(start, i - 2 - margin), Math.min(end, i + 4 + margin));
      break;
    }
  }
}
