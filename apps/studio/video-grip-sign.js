import { validLines, point } from './video-direction.js';
import { swingLines } from './video-swing.js';
import { commitGrip } from './video-grip-path.js';
import { fitAimDepth } from './video-aim.js';
const rad = Math.PI / 180;
const turn = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// A shaft may turn through the dominant background line. In a validated
// moving-grip shot, accept a change of end only when the grip, knuckles
// and off hand agree and a rotating line follows the wrist.
export function settleAlignedGrip(fit, common) {
  const { frames, start, end, stride, rate, reverse, aspect, positions } = fit;
  const out = new Array(end - start),
    cues = new Array(end - start);
  const bearing = (a, b) => Math.atan2(a.y - b.y, b.x - a.x);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (let i = start; i < end; i++) {
    const f = frames[i],
      w = f.weapon;
    if (validLines(w) && w[1] > 0.32 && !common(w[0] * rad)) continue;
    const get = (j) => point(f.image, j, aspect, 1, 0.4);
    const wrist = get(16),
      other = get(15),
      index = get(20),
      pinky = get(18),
      elbow = get(14);
    if (
      !wrist ||
      !other ||
      !index ||
      !pinky ||
      !elbow ||
      distance(pinky, index) < 0.002 ||
      distance(other, wrist) < 0.02 ||
      distance(wrist, index) < 0.005
    )
      continue;
    const goal = bearing(wrist, other);
    const dot = (a, b) => Math.cos(bearing(a, b) - goal);
    if (dot(wrist, index) < 0.45 || dot(pinky, index) < 0.6 || dot(elbow, wrist) < 0) continue;
    const k = i * stride + 72,
      prior = Math.atan2(positions[k + 1], positions[k]) + (reverse ? Math.PI : 0);
    const row = (cues[i - start] = { wrist, goal, wrong: common(prior) && Math.cos(prior - goal) < -0.75 });
    let best = 0;
    for (const r of swingLines(frames, i, start, end) ?? []) {
      if (r.score < 0.55 || r.clean < 6 || Math.abs(r.offset) > 3 || r.background > 0.35) continue;
      const a = r.angle * rad,
        match = Math.cos(a - goal);
      const score = (r.score * match) / (1 + 0.08 * Math.abs(r.offset));
      if (match > 0.86 && score > best) {
        best = score;
        row.a = a;
      }
    }
  }
  for (let i = 0; i < cues.length; ) {
    const first = cues[i];
    if (!first) {
      i++;
      continue;
    }
    let j = i,
      strong = 0,
      wrong = 0,
      low = Infinity,
      high = -Infinity,
      travel = 0;
    while (j < cues.length && cues[j] && Math.cos(cues[j].goal - first.goal) > 0.65) {
      const row = cues[j++];
      if (row.wrong) wrong++;
      if (row.a === undefined) continue;
      strong++;
      const d = turn(row.a - first.goal);
      low = Math.min(low, d);
      high = Math.max(high, d);
      travel = Math.max(travel, distance(first.wrist, row.wrist));
    }
    if (
      j - i >= 0.2 * rate &&
      strong >= Math.max(3, 0.35 * (j - i)) &&
      wrong >= 0.1 * rate &&
      high - low > 0.25 &&
      travel > 0.08
    ) {
      // Limit the moving average to this uninterrupted run of agreement.
      for (let k = i; k < j; k++) {
        if (!cues[k].wrong) continue;
        const edge = Math.ceil(0.25 * rate);
        let nearby = false;
        for (let t = Math.max(i, k - edge); t <= Math.min(k + edge, j - 1); t++)
          if (cues[t].a !== undefined) {
            nearby = true;
            break;
          }
        if (!nearby) continue;
        let x = 0,
          y = 0;
        for (let t = Math.max(i, k - 2); t <= Math.min(k + 2, j - 1); t++) {
          const a = cues[t].a ?? cues[t].goal,
            weight = 3 - Math.abs(k - t);
          x += weight * Math.cos(a);
          y += weight * Math.sin(a);
        }
        out[k] = { angle: Math.atan2(y, x) };
      }
    }
    i = j;
  }
  commitGrip(fit, out);
}

// In an inferred two-handed hold the estimated hand order can oscillate
// behind an obstruction. Resolve just that sign when the same moving
// shaft is also supported by contrast for a sustained interval.
export function settleGripSign(fit, grip) {
  const { frames, start, end, rate, stride, positions, reverse } = fit;
  if (
    !grip.automatic ||
    stride !== 75 ||
    !(rate >= 15 && rate <= 30 && grip.aspect > 0 && Number.isFinite(grip.aspect)) ||
    !Array.isArray(frames) ||
    !(positions instanceof Float32Array) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > frames.length ||
    end - start < 0.3 * rate ||
    end * stride > positions.length
  )
    return;
  const sign = reverse ? -1 : 1;
  const rows = new Array(end - start);
  const angle = (i) => {
    const k = i * stride + 72;
    return Math.atan2(sign * positions[k + 1], sign * positions[k]);
  };
  // A conflicting moving line vetoes the estimate. No line is neutral.
  function proof(i, a, b = a) {
    const rays = swingLines(frames, start + i, start, end);
    const opposite = rays?.some((r) => r.score > 0.65 && r.clean >= 8 && Math.cos(a - r.angle * rad) < -0.95);
    if (opposite) return false;
    return rays?.find(
      (r) =>
        r.score > 0.75 &&
        r.clean >= 10 &&
        Math.abs(r.offset) <= 5 &&
        r.background < 0.25 &&
        Math.cos(a - r.angle * rad) > 0.98 &&
        Math.cos(b - r.angle * rad) > 0.98,
    );
  }
  for (let i = start; i < end; i++) {
    const f = frames[i],
      k = i * stride + 72;
    if (
      !f ||
      f.poseEdited ||
      Number.isFinite(f.weaponAngle) ||
      !Number.isFinite(f.time) ||
      (i > start && (f.cut || Math.abs((f.time - frames[i - 1].time) * rate - 1) > 0.2)) ||
      !(Math.abs(Math.hypot(positions[k], positions[k + 1], positions[k + 2]) - 1) < 1e-5)
    )
      return;
    const wrist = point(f.image, 16, grip.aspect, 1, 0.25);
    if (!wrist || !validLines(f.weapon) || f.weapon[1] < 0.21) continue;
    const a = f.weapon[0] * rad;
    const ray = proof(i - start, a);
    if (ray !== false)
      rows[i - start] = {
        a,
        h: angle(i),
        strong: !!ray,
        solid: f.weapon[1] > 0.32,
        weak: (wrist.visibility ?? 1) < 0.55,
      };
  }
  // A one-frame crossing may hide the contrast line, but never fill an
  // observation gap unless all three frames have the same moving ray.
  for (let i = 1; i < rows.length - 1; i++) {
    const a = rows[i - 1],
      b = rows[i + 1];
    if (
      !a?.strong ||
      !b?.strong ||
      rows[i]?.strong ||
      Math.cos(a.a - b.a) < 0.94 ||
      !point(frames[i + start].image, 16, grip.aspect, 1, 0.25)
    )
      continue;
    const ray = proof(i, a.a, b.a);
    if (ray) rows[i] = { a: ray.angle * rad, h: angle(i + start) };
  }
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; ) {
    if (!rows[i]) {
      i++;
      continue;
    }
    const first = i;
    let strong = 0,
      weak = 0,
      flips = 0;
    while (i < rows.length && rows[i]) {
      const r = rows[i];
      if (i > first) {
        const prev = rows[i - 1];
        if (Math.cos(r.a - prev.a) < 0.9) break;
        if (Math.cos(r.h - prev.h) < -0.8) flips++;
      }
      if (r.strong) strong++;
      if (r.weak) weak++;
      i++;
    }
    const n = i - first;
    if (n < 0.3 * rate || strong < 0.5 * n || weak < 0.25 * n || flips < 2) continue;
    // Use the same depth bound as a directly observed line. Preserve
    // the recorded angular motion when only the sign is in question.
    for (let j = first; j < i; j++) {
      const { a, h } = rows[j];
      const dot = Math.cos(h - a);
      const k = (start + j) * stride + 74;
      const z = positions[k] * sign;
      out[j] = {
        angle: dot > 0.94 ? h : dot < -0.94 ? h + Math.PI : a,
        z: Math.max(-0.88, Math.min(0.88, z)),
      };
    }
    // Bridge a brief pole collapse only if a visible wrist continues to
    // a neighbouring direction on the same side of the camera plane.
    const endAngle = out[i - 1].angle;
    let k = i;
    while (k < rows.length && k - i < 0.2 * rate) {
      const b = (start + k) * stride + 72;
      const f = frames[start + k];
      if (
        !point(f.image, 16, grip.aspect, 1, 0.4) ||
        (validLines(f.weapon) && f.weapon[1] >= 0.32) ||
        proof(k, endAngle) === false
      )
        break;
      if (Math.abs(positions[b + 2]) < 0.96) {
        const d = angle(start + k) - endAngle;
        if (Math.cos(d) > 0.8 && positions[b + 2] * sign * out[i - 1].z > 0)
          for (let j = i; j < k; j++) {
            const t = (j - i + 1) / (k - i + 1);
            out[j] = {
              angle: endAngle + t * turn(d),
              z: out[i - 1].z * (1 - t) + t * positions[b + 2] * sign,
            };
          }
        break;
      }
      k++;
    }
  }
  commitGrip(fit, out);
  crossing(fit, grip, rows);
}

// For a real reversal, both ends must be visible over several samples.
// The solved direction agrees at the outside of each run but reverses
// prematurely as the image foreshortens. Refit depth on this window only.
function crossing(fit, grip, rows) {
  const { frames, start, end, rate, stride, positions, reverse } = fit;
  const sign = reverse ? -1 : 1;
  const has = (i) => rows[i]?.solid;
  function run(i, d) {
    if (!has(i)) return;
    let n = 0,
      strong = 0;
    for (let j = i; j >= 0 && j < rows.length && n < Math.ceil(0.2 * rate); j += d) {
      if (!has(j) || Math.cos(rows[i].a - rows[j].a) < 0.9) break;
      strong += Number(!!rows[j].strong);
      n++;
    }
    if (n >= 3 && strong >= 2) return i + d * (n - 1);
  }
  for (let i = 0; i + 3 < rows.length; i++) {
    if (has(i + 1)) continue;
    const left = run(i, -1);
    if (left === undefined) continue;
    let j = i + 1;
    while (j < rows.length && !has(j) && j - i <= 0.12 * rate) j++;
    if (j >= rows.length || j - i > 0.12 * rate || Math.cos(rows[i].a - rows[j].a) > -0.8) continue;
    if (
      frames
        .slice(start + i + 1, start + j)
        .some(
          (f) => !point(f.image, 16, grip.aspect, 1, 0.25) || (validLines(f.weapon) && f.weapon[1] > 0.32),
        )
    )
      continue;
    const right = run(j, 1);
    if (right === undefined) continue;
    const err = (k) => Math.cos(rows[k].a - rows[k].h);
    if (err(left) < 0.9 || err(right) < 0.9 || Math.min(err(i), err(j)) > -0.8) continue;
    const pad = (t, d) => {
      if (t + d < 0 || t + d >= rows.length || !point(frames[start + t + d].image, 16, grip.aspect, 1, 0.25))
        return;
      const target = rows[t].a;
      const ray = swingLines(frames, start + t + d, start, end)?.find(
        (r) =>
          r.score > 0.8 &&
          r.clean >= 8 &&
          Math.abs(r.offset) <= 4 &&
          r.background < 0.25 &&
          Math.cos(r.angle * rad - target) > 0.97,
      );
      return ray?.angle === undefined ? undefined : ray.angle * rad;
    };
    const entrance = pad(left, -1),
      exit = pad(right, 1);
    const a = rows[i].a,
      d = turn(rows[j].a - a);
    const from = Math.max(0, left - Math.ceil(0.15 * rate)),
      stop = Math.min(rows.length, right + 1 + Math.ceil(0.15 * rate));
    const offset = (start + from) * stride,
      trial = positions.slice(offset, (start + stop) * stride);
    for (let t = left - Number(entrance !== undefined); t <= right + Number(exit !== undefined); t++) {
      const k = (t - from) * stride + 72;
      const h =
        t < left ? entrance : t > right ? exit : t > i && t < j ? a + (d * (t - i)) / (j - i) : rows[t].a;
      const len = sign * Math.hypot(trial[k], trial[k + 1]);
      trial[k] = len * Math.cos(h);
      trial[k + 1] = len * Math.sin(h);
    }
    fitAimDepth({
      frames: Array(stop - from).fill({ weaponAngle: 0 }),
      positions: trial,
      start: 0,
      end: stop - from,
      stride,
      rate,
      reverse,
    });
    // Refitting depth can move the ends of the window. Include the
    // untouched direction on each side when checking angular speed.
    let safe = true;
    const read = (k) => (k >= offset && k < offset + trial.length ? trial[k - offset] : positions[k]);
    const threshold = Math.cos(16 / rate) - 1e-6;
    for (let t = Math.max(from, 1); t <= Math.min(stop, rows.length - 1); t++) {
      const k = (start + t) * stride + 72;
      const dot = (j) => read(k + j) * read(k + j - stride);
      if (!(dot(0) + dot(1) + dot(2) >= threshold)) {
        safe = false;
        break;
      }
    }
    if (safe) positions.set(trial, offset);
    i = right;
  }
}
