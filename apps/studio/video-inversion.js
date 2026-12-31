import { landmark, packLandmarks, setLandmark, landmarkIds } from './retarget.js';

function visible(p, threshold) {
  return p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) > threshold;
}
function axis(frame, aspect) {
  const p = (i) => landmark(frame?.image, i);
  const a = p(11),
    b = p(12),
    c = p(23),
    d = p(24);
  if (![a, b, c, d].every((q) => visible(q, 0.45))) return;
  const x = (c.x + d.x) / 2,
    y = (c.y + d.y) / 2;
  const u = aspect * ((a.x + b.x) / 2 - x),
    v = y - (a.y + b.y) / 2;
  const length = Math.hypot(u, v);
  if (length < 0.045) return;
  return { x, y, length, v, angle: Math.atan2(u, v) };
}

// A single inverted detection is often a mislabelled frame. Ask for
// a non-temporal fit only around a sustained inversion with supports
// on both sides. The optical cut detector always takes precedence.
export function inversionWindows(frames, aspect, rate) {
  const result = [];
  if (!(rate >= 15 && rate <= 36)) return result;
  for (let i = 1; i < frames.length; i++) {
    if (!(axis(frames[i], aspect)?.v < -0.05 && axis(frames[i - 1], aspect)?.v < -0.05)) continue;
    let a = i - 1,
      b = i;
    while (a > 0 && i - a <= rate * 0.85 && !frames[a]?.cut && !(axis(frames[a], aspect)?.v > 0.09)) --a;
    while (
      b + 1 < frames.length &&
      b - i <= rate * 0.85 &&
      !frames[b + 1]?.cut &&
      !(axis(frames[b], aspect)?.v > 0.09)
    )
      ++b;
    if (axis(frames[a], aspect)?.v > 0.09 && axis(frames[b], aspect)?.v > 0.09) {
      let start = Math.max(0, a - Math.ceil(0.55 * rate)),
        end = Math.min(frames.length, b + Math.ceil(0.35 * rate));
      if (!frames.slice(start + 1, end).some((f) => f?.cut) && start >= (result.at(-1)?.end ?? 0))
        result.push({ start, end });
    }
    i = b;
  }
  return result;
}
function support(frame) {
  const feet = [27, 28, 31, 32].map((j) => landmark(frame?.image, j)).filter((p) => visible(p, 0.4));
  if (feet.length < 2) return;
  return Math.max(...feet.map((q) => q.y));
}
export function inversion(frames, aspect, start, end, rate) {
  if (
    !Array.isArray(frames) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    !(
      start >= 0 &&
      end <= frames.length &&
      end - start >= 5 &&
      rate >= 15 &&
      rate <= 36 &&
      aspect >= 0.05 &&
      aspect <= 20
    )
  )
    return;
  const path = [];
  let min = 0,
    high = 0,
    middle;
  for (let i = start; i < end; i++) {
    const f = frames[i],
      v = axis(f, aspect);
    if (!v || !f.world || f.poseEdited || (i > start && f.cut) || Number.isFinite(f.weaponAngle)) return;
    const prev = path.at(-1);
    if (prev) {
      const d = v.angle - prev.angle;
      const delta = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(delta) > 1.65 || Math.hypot(aspect * (v.x - prev.x), v.y - prev.y) > 0.9 * v.length)
        return;
      v.angle = prev.angle + delta;
    }
    v.floor = support(f);
    const feet = [27, 28].map((j) => landmark(f.image, j));
    if (
      feet.every((q) => visible(q, 0.2) && q.y < v.y - v.length * 0.45) &&
      feet.some((q) => (q.visibility ?? 1) > 0.45)
    )
      high++;
    if (v.v < min) {
      min = v.v;
      middle = path.length;
    }
    path.push(v);
  }
  const spin = Math.abs(path.at(-1).angle - path[0].angle);
  if (!middle || high < 2 || !(spin >= Math.PI * 1.5 && spin <= Math.PI * 2.5)) return;
  const dir = Math.sign(path.at(-1).angle - path[0].angle);
  // Identify the last high toe before it rises away from support and
  // the first toe back at floor height. Allow different landing levels.
  function edge(step) {
    for (let k = middle + step; k >= 2 && k + 2 < path.length; k += step) {
      const p = path[k],
        q = path[k - step];
      if (!(p.floor > p.y + p.length * 1.15 && p.floor - q.floor > 0.1 * p.length)) continue;
      if (p.angle * dir < -0.55 || (step > 0 && p.angle * dir < 4) || (step < 0 && p.angle * dir > 1.2))
        continue;
      const outward = path.slice(Math.min(k, k + 2 * step), Math.max(k, k + 2 * step) + 1);
      // During a hard arrival the toe can roll down after first contact.
      // Accept a sharp drop in speed only when the sole then rebounds
      // toward this level. Keep smooth descents airborne.
      const speed = p.floor - q.floor;
      const follow = path[k + step].floor - p.floor;
      const braking =
        step > 0 &&
        speed > 0.4 * p.length &&
        follow > 0 &&
        follow < 0.55 * speed &&
        Math.abs(path[k + 2].floor - p.floor) < 0.5 * follow;
      if (
        outward.every((v) => Math.abs(v.floor - p.floor) < 0.45 * p.length) &&
        (follow < 0.1 * p.length || braking)
      )
        return k;
    }
  }
  const a = edge(-1),
    b = edge(1);
  if (!((b - a) / rate >= 0.3 && (b - a) / rate < 1.2)) return;
  // Reject an inversion that doubles back instead of completing the turn.
  for (let i = a + 1; i <= b; i++) if (dir * (path[i].angle - path[i - 1].angle) < -0.35) return;
  const raw = path
    .slice(a, b + 1)
    .map(
      (v, i) => v.angle - path[a].angle - ((path[b].angle - path[a].angle - dir * 2 * Math.PI) * i) / (b - a),
    );
  // Tuck frames often repeat when the camera drops a sample. Spread a
  // one-frame jump in angular speed without shifting either contact.
  const angle = raw.map((x, i) =>
    i === 0 ? 0 : i === raw.length - 1 ? dir * 2 * Math.PI : 0.25 * raw[i - 1] + 0.5 * x + 0.25 * raw[i + 1],
  );
  return { first: start + a, last: start + b, angle };
}
export function unwind(frames, aspect, turn) {
  const { first, last, angle } = turn;
  for (let i = first + 1; i < last; i++) {
    const frame = frames[i],
      a = angle[i - first],
      c = Math.cos(a),
      s = Math.sin(a);
    const hip = axis(frame, aspect);
    function rotate(source, x, y, k) {
      const out = source instanceof Float32Array ? source.slice() : packLandmarks(source);
      for (const j of landmarkIds) {
        const p = landmark(out, j);
        if (!p) continue;
        const u = (p.x - x) * k,
          v = p.y - y;
        setLandmark(out, j, { ...p, x: x + (c * u + s * v) / k, y: y + c * v - s * u });
      }
      return out;
    }
    // Image rays use degrees with +Y up, the opposite of detector pixels.
    const weapon = frame.weapon?.slice();
    if (weapon)
      for (let k = 0; k < weapon.length; k += 2) weapon[k] = (weapon[k] + (a * 180) / Math.PI + 720) % 360;
    frames[i] = {
      ...frame,
      weapon,
      otherPalm: undefined,
      swing: undefined,
      accent: undefined,
      image: rotate(frame.image, hip.x, hip.y, aspect),
      world: rotate(frame.world, 0, 0, 1),
    };
  }
}
