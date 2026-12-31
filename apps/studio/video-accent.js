import { commitGrip } from './video-grip-path.js';
import { swingLines } from './video-swing.js';
import { point } from './video-direction.js';
// Quantize chromatic pixels into overlapping bins. Retain a direction
// only for compact accents separated from the body and background.
export function accents(image, rgba, w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || !rgba || rgba.length !== 4 * w * h)
    return;
  const get = (id) => point(image, id, w, h, 0.25);
  const l = get(11),
    r = get(12),
    a = get(23),
    b = get(24),
    wrist = get(16),
    elbow = get(14);
  if (!l || !r || !a || !b || !wrist || !elbow) return;
  const mag = Math.hypot(l.x + r.x - a.x - b.x, l.y + r.y - a.y - b.y) / 2;
  if (!(mag > 24)) return;
  const t = Math.min(mag, 0.46 * h);
  const cx = wrist.x,
    cy = wrist.y;
  const bins = Array.from({ length: 24 }, () => ({ x: 0, y: 0, n: 0, d: 0, w: 0, far: 0 }));
  const step = Math.max(
    1,
    Math.floor(t / 75),
    Math.min(Math.floor(t / 36), Math.floor(Math.sqrt((w * h) / 220000))),
  );
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      const k = 4 * (w * y + x),
        red = rgba[k],
        green = rgba[k + 1],
        blue = rgba[k + 2],
        hi = Math.max(red, green, blue),
        c = hi - Math.min(red, green, blue);
      if (c < 32 || c < hi * 0.2 || hi < 65) continue;
      const hue =
        red === hi ? (green - blue) / c : green === hi ? 2 + (blue - red) / c : 4 + (red - green) / c;
      const group = (Math.floor(hue * 4) + 24) % 24;
      const dx = (x - cx) / t,
        dy = (cy - y) / t,
        d = dx * dx + dy * dy;
      for (let j = 0; j <= 1; j++) {
        const bin = bins[(group + j) % 24];
        if (d < 0.1 || d > 2.5) {
          bin.far++;
          continue;
        }
        bin.n++;
        bin.w += c;
        bin.x += dx * c;
        bin.y += dy * c;
        bin.d += d * c;
      }
    }
  const out = [];
  const arm = Math.atan2(cy - elbow.y, elbow.x - cx);
  for (let j = 0; j < bins.length; j++) {
    const { x, y, n, w: weight, d, far } = bins[j];
    if (n < 5 || n > 0.35 * (t / step) ** 2 || far > n * 2) continue;
    const size = n * (step / t) ** 2;
    const length = Math.hypot(x, y) / weight,
      dev = Math.sqrt(Math.max(0, d / weight - length * length));
    const angle = Math.atan2(y, x);
    if (length < 0.34 || length > 1.5 || dev > Math.min(0.35, 0.52 * length) || Math.cos(angle - arm) > 0.9)
      continue;
    const score =
      ((weight / n) * Math.min(1, Math.sqrt(size / 0.012)) * length) / (0.1 + dev) / (1 + far / n);
    if (score > 65) out.push({ j, angle, score, size, length });
  }
  out.sort((a, b) => b.score - a.score);
  if (out.length)
    return new Float32Array(
      out.slice(0, 3).flatMap(({ j, angle, score, length }) => [j, angle, score, length]),
    );
}

// Test whether an isolated spot of color moves with the observed shaft.
// A sleeve or shirt alone cannot trigger a correction. Require the patch
// to sweep a range of directions with independent moving lines.
export function followAccent(fit) {
  const { frames, start, end, rate, stride } = fit;
  const count = end - start;
  if (stride !== 75 || count < rate || !(rate >= 15 && rate <= 30)) return;
  const valid = (row) =>
    row instanceof Float32Array && row.length <= 12 && row.length % 4 === 0 && row.every(Number.isFinite);
  const bins = Array.from({ length: 24 }, () => ({
    count: 0,
    prior: -2,
    links: 0,
    hits: 0,
    x: 0,
    y: 0,
    energy: 0,
  }));
  for (let i = start; i < end; i++) {
    const f = frames[i];
    if (!f || f.poseEdited || Number.isFinite(f.weaponAngle) || (i > start && f.cut)) return;
    const row = f.accent;
    if (!valid(row)) continue;
    const lines = swingLines(frames, i, start, end);
    for (let k = 0; k < row.length; k += 4) {
      const b = bins[row[k]],
        a = row[k + 1];
      if (!b || b.prior === i) continue;
      if (b.prior === i - 1 && Math.cos(b.angle - a) > 0.94) b.links++;
      b.prior = i;
      b.angle = a;
      b.count++;
      b.x += Math.cos(a);
      b.y += Math.sin(a);
      b.energy += Math.min(400, row[k + 2]);
      if (
        lines?.some(
          (p) =>
            p.score > 0.5 &&
            p.clean >= 4 &&
            Math.abs(p.offset) <= 7 &&
            Math.cos((p.angle * Math.PI) / 180 - a) > 0.93,
        )
      )
        b.hits++;
    }
  }
  let winner,
    best = 0;
  for (const [index, b] of bins.entries()) {
    if (
      b.count < Math.max(rate, 0.2 * count) ||
      b.hits < 0.35 * b.count ||
      b.links < 0.55 * b.count ||
      Math.hypot(b.x, b.y) > 0.8 * b.count
    )
      continue;
    if (b.energy > best) {
      winner = index;
      best = b.energy;
    }
  }
  if (winner === undefined) return;
  const keys = new Array(count);
  const supported = (i, a) =>
    swingLines(frames, i, start, end)?.some(
      (p) =>
        p.score > 0.5 &&
        p.clean >= 4 &&
        Math.abs(p.offset) <= 7 &&
        Math.cos((p.angle * Math.PI) / 180 - a) > 0.93,
    );
  // An adjacent color bin may follow a lighting change, but it must
  // still connect to the dominant hue or to independent moving lines.
  function nearHue(i, a) {
    for (let t = Math.max(start, i - Math.floor(0.24 * rate)); t <= Math.min(end - 1, i + 0.24 * rate); t++) {
      const row = frames[t].accent;
      if (!valid(row)) continue;
      for (let k = 0; k < row.length; k += 4)
        if (row[k] === winner && Math.cos(row[k + 1] - a) > 0.8) return true;
    }
    return false;
  }
  function offHand(f, a, length) {
    const get = (id) => point(f.image, id, fit.aspect, 1, 0.25);
    const [l, r, p, q, w] = [11, 12, 23, 24, 16].map(get);
    if (!l || !r || !p || !q || !w) return true;
    const torso = Math.min(0.46, 0.5 * Math.hypot(l.x + r.x - p.x - q.x, l.y + r.y - p.y - q.y));
    const x = w.x + torso * length * Math.cos(a),
      y = w.y - torso * length * Math.sin(a);
    return [15, 17, 19].map(get).some((u) => u && Math.hypot(u.x - x, u.y - y) < 0.23 * torso);
  }

  let last;
  for (let i = start; i < end; i++) {
    const f = frames[i],
      row = f.accent;
    if (!f.image) {
      last = undefined;
      continue;
    }
    if (!valid(row)) continue;
    let angle;
    for (let k = 0; k < row.length; k += 4) {
      const gap = Math.abs(row[k] - winner);
      const a = row[k + 1];
      if (offHand(f, a, row[k + 3])) continue;
      if (!gap || (angle === undefined && (gap === 1 || gap === 23) && (supported(i, a) || nearHue(i, a))))
        angle = a;
    }
    if (angle === undefined) continue;
    const j = i - start;
    if (last && j - last.index <= 0.24 * rate) {
      const d = angle - last.angle,
        delta = Math.atan2(Math.sin(d), Math.cos(d)),
        gap = j - last.index;
      if (Math.abs(delta) < Math.min(1.6, 0.35 + (gap * 14) / rate)) {
        for (let t = 0; t <= gap; t++) keys[last.index + t] = { angle: last.angle + (delta * t) / gap };
      }
    }
    last = { index: j, angle };
  }

  // Follow a color sighting through short changes in lighting. A moving
  // line must continue its direction and be supported near the hand.
  // A matching color after a dropout might belong to a different
  // object. Require independent evidence in each continuous run.
  for (let first = 0; first < count; ) {
    if (!keys[first]) {
      first++;
      continue;
    }
    let endKey = first,
      seen = false;
    while (endKey < count && keys[endKey]) {
      if (supported(start + endKey, keys[endKey].angle)) seen = true;
      endKey++;
    }
    if (!seen) keys.fill(undefined, first, endKey);
    first = endKey;
  }
  const bridge = keys.slice();
  for (const step of [1, -1]) {
    let last, seen;
    for (let i = step === 1 ? 0 : count - 1; i >= 0 && i < count; i += step) {
      if (keys[i]) {
        last = seen = i;
        continue;
      }
      const f = frames[start + i];
      if (!f.image) {
        last = undefined;
        continue;
      }
      if (last === undefined || Math.abs(i - last) > 0.85 * rate || Math.abs(i - seen) > 0.24 * rate)
        continue;
      const rays = swingLines(frames, i + start, start, end);
      const finger = point(f.image, 20, fit.aspect, 1, 0.24),
        little = point(f.image, 18, fit.aspect, 1, 0.24),
        wrist = point(f.image, 16, fit.aspect, 1, 0.4);
      if (!rays || !finger || !wrist || !little) continue;
      const prior = bridge[seen].angle;
      let best = 0,
        next;
      for (const p of rays) {
        if (p.score < 0.46 || p.clean < 4) continue;
        const a = (p.angle * Math.PI) / 180;
        const dot = Math.cos(a - prior);
        if (dot < 0.83) continue;
        const match = (u, v) =>
          Math.hypot(u.x - v.x, u.y - v.y) > 0.002 ? Math.cos(Math.atan2(u.y - v.y, v.x - u.x) - a) : -1;
        if (Math.max(match(little, finger), match(wrist, finger)) < 0.82) continue;
        const score = (1 + p.score) * dot ** 6;
        if (score > best) {
          best = score;
          next = a;
        }
      }
      if (next === undefined) continue;
      const delta = Math.atan2(Math.sin(next - prior), Math.cos(next - prior));
      for (let j = seen + step; ; j += step) {
        if (!bridge[j]) bridge[j] = { angle: prior + (delta * (j - seen)) / (i - seen) };
        if (j === i) break;
      }
      seen = i;
    }
  }

  // Never allow a distant color match to override an existing direction
  // corroborated by an unambiguous moving shaft.
  for (let i = 0; i < count; i++) {
    if (!bridge[i]) continue;
    const k = (i + start) * stride + 72,
      sign = fit.reverse ? -1 : 1;
    const current = Math.atan2(sign * fit.positions[k + 1], sign * fit.positions[k]);
    if (
      Math.cos(current - bridge[i].angle) < 0.65 &&
      swingLines(frames, start + i, start, end)?.some(
        (p) =>
          p.score > 0.9 &&
          p.clean >= 12 &&
          Math.abs(p.offset) <= 5 &&
          Math.cos((p.angle * Math.PI) / 180 - current) > 0.95,
      )
    )
      bridge[i] = undefined;
  }
  // Suppress brief excursions between near-identical protected anchors.
  // Removing only a single conflicting key can otherwise cause jitter.
  const p = fit.positions;
  for (let i = 0; i < count; ) {
    if (!bridge[i]) {
      i++;
      continue;
    }
    const first = i;
    while (i < count && bridge[i]) i++;
    if (!first || i === count || i - first > 0.1 * rate) continue;
    const a = (first + start - 1) * stride + 72,
      b = (i + start) * stride + 72;
    if (p[a] * p[b] + p[a + 1] * p[b + 1] + p[a + 2] * p[b + 2] > 0.94) bridge.fill(undefined, first, i);
  }
  commitGrip(fit, bridge);
}
