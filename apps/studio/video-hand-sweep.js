import { repairOverhead, repairBriefDip } from './video-overhead.js';
import { landmark } from './retarget.js';
import { fitAimDepth } from './video-aim.js';
import { forearm, point, validLines } from './video-direction.js';
import { swingLines } from './video-swing.js';

const radians = Math.PI / 180;
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const agrees = (a, b, threshold) => Math.cos(a - b) >= threshold;

// Bound each repair by independent contrast and motion sightings from
// the same hand. Work in the unreversed grip, including the depth sign.
export function recoverHandSweep(fit, grip) {
  const { frames, positions, start, end, stride, rate, reverse } = fit;
  if (
    !grip.single ||
    stride !== 75 ||
    !(rate >= 15 && rate <= 30) ||
    !(grip.aspect > 0 && Number.isFinite(grip.aspect)) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > frames.length ||
    end - start < 6 ||
    typeof positions?.subarray !== 'function' ||
    positions.length < end * stride
  )
    return;
  const sign = reverse ? -1 : 1;
  const index = (i) => i * stride + 72;
  const angle = (i) => Math.atan2(sign * positions[index(i) + 1], sign * positions[index(i)]);
  const depth = (i) => sign * positions[index(i) + 2];
  function write(i, heading, z = depth(i)) {
    const k = index(i);
    const span = sign * Math.sqrt(Math.max(0, 1 - z * z));
    positions[k] = span * Math.cos(heading);
    positions[k + 1] = span * Math.sin(heading);
    positions[k + 2] = sign * z;
  }

  let first = start;
  for (let last = start + 1; last <= end; last++) {
    if (last < end && !frames[last]?.cut) continue;
    const rays = (i) => swingLines(frames, i, first, last);
    const clear = (from, to) => {
      if (from < first || to > last) return false;
      for (let t = from; t < to; ++t) {
        const f = frames[t],
          k = index(t);
        const length = Math.hypot(positions[k], positions[k + 1], positions[k + 2]);
        if (
          !f ||
          f.poseEdited ||
          Number.isFinite(f.weaponAngle) ||
          !(Math.abs(length - 1) < 1e-5) ||
          !Number.isFinite(f.time) ||
          (t > from && Math.abs((f.time - frames[t - 1].time) * rate - 1) > 0.2)
        ) {
          return false;
        }
      }

      return true;
    };
    // A short dense fit preserves projected bearings when an object points
    // at the camera. No keys or extra observations enter the recording.
    const limit = (from, stop) => {
      fitAimDepth({
        frames: Array(stop - from).fill({ weaponAngle: 0 }),
        positions: positions.subarray(from * stride, stop * stride),
        start: 0,
        end: stop - from,
        stride,
        rate,
        reverse,
      });
    };
    const shot = { frames, first, last, rate, aspect: grip.aspect, angle, depth, write, rays, clear, limit };
    const anchor = (i) => {
      if (i < first || i >= last) return false;
      const line = frames[i]?.weapon;
      if (!validLines(line) || line[1] < 0.3) return false;
      const direction = line[0] * radians;
      return (
        agrees(direction, angle(i), 0.95) &&
        rays(i)?.some(
          (p) =>
            p.clean >= 12 &&
            p.score >= 0.95 &&
            Math.abs(p.offset) <= 4 &&
            agrees(p.angle * radians, direction, 0.97),
        )
      );
    };
    // Work backwards so that the outgoing depth is available when
    // fitting a double reversal immediately before an occlusion.
    let next;
    for (let i = last - 1; i >= first; --i) {
      if (!anchor(i)) continue;
      const j = next;
      next = i;
      if (j === undefined || j - i < 3 || j - i > 0.6 * rate) continue;
      const margin = Math.ceil(0.1 * rate);
      let from = Math.max(first, i - margin);
      const to = Math.min(last, j + 1 + margin + 4);
      if (!clear(from, to)) continue;
      let tail = rearPass(shot, i, j) ?? lensCrossing(shot, i, j, anchor);
      // A compact crossing can rewrite the preceding margin. Give its
      // first tilt a full margin of untouched approach for the depth fit.
      if (tail === undefined) {
        const entrance = Math.max(first, from - margin);
        if (clear(entrance, from + 1)) {
          tail = compactPass(shot, i, j);
          if (tail !== undefined) from = entrance;
        }
      }
      tail ??= continueShaft(shot, i, j) ?? sleevePass(shot, i, j);
      if (tail === undefined) continue;
      limit(from, Math.min(to, tail + margin + 1));
    }
    repairOverhead(shot);
    repairBriefDip(shot);
    first = last;
  }
}

// A raised blade can emerge above a shoulder while a second shaft
// crosses below the hidden hand. Require upper rays throughout a turn
// away from the camera and reject gaps too wide for the measured arc.
function rearPass({ frames, rate, rays, angle, depth, write }, i, j) {
  const n = j - i;
  if (
    n <= 0.25 * rate ||
    Math.sin(angle(i)) < 0.5 ||
    Math.sin(angle(j)) < 0.5 ||
    !agrees(angle(i), angle(j), 0.85)
  )
    return;
  const keys = [{ t: i, a: angle(i) }];
  let hidden = 0,
    lost = 0;
  for (let t = i + 1; t < j; t++) {
    const { world, weapon } = frames[t];
    const [wrist, shoulder, other, hip] = [16, 12, 11, 24].map((k) => landmark(world, k));
    if (!wrist || !shoulder || !other || !hip || !validLines(weapon) || weapon[1] > 0.33) return;
    const length = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y, shoulder.z - hip.z);
    if (length > 0.15 && wrist.z > shoulder.z + 0.2 * length && other.x < shoulder.x) hidden++;
    if (Math.sin(angle(t)) < -0.25) lost++;
    const tip = rays(t)?.find(
      (p) => p.score > 0.5 && p.clean >= 6 && Math.abs(p.offset) <= 7 && Math.sin(p.angle * radians) > 0.55,
    );
    if (tip) keys.push({ t, a: tip.angle * radians });
  }
  keys.push({ t: j, a: angle(j) });
  if (
    hidden <= n * 0.6 ||
    lost < 2 ||
    keys.length < 6 ||
    keys.filter((v) => !agrees(v.a, angle(i), 0.5)).length < 2
  )
    return;
  for (let k = 1; k < keys.length; k++) {
    const a = keys[k - 1],
      b = keys[k];
    const seconds = (b.t - a.t) / rate;
    if (seconds > 0.17 || Math.abs(turn(b.a - a.a)) > 16 * seconds) return;
  }
  for (let k = 1; k < keys.length; k++) {
    const a = keys[k - 1],
      b = keys[k];
    for (let t = a.t + 1; t <= b.t && t < j; t++) {
      const z = depth(i) + ((depth(j) - depth(i)) * (t - i)) / n;
      write(t, a.a + (turn(b.a - a.a) * (t - a.t)) / (b.t - a.t), z);
    }
  }
  return j;
}

// A blade can point almost into the lens just before its other side
// appears. Protect the faint approach when both visible ends persist.
// Put the shortest projection on the weak exposure before the crossing.
function lensCrossing({ frames, rate, rays, angle, depth, write }, i, j, anchor) {
  const n = j - i;
  if (
    n > 0.2 * rate ||
    agrees(angle(i), angle(j), -0.7) ||
    !anchor(i - 1) ||
    !anchor(j + 1) ||
    !agrees(angle(i), angle(i - 1), 0.85) ||
    !agrees(angle(j), angle(j + 1), 0.85)
  )
    return;
  const keys = [];
  let pole = depth(i);
  for (let t = i + 1; t < j; t++) {
    const line = frames[t].weapon,
      tips = rays(t);
    if (!tips || !validLines(line) || line[1] > 0.3) return;
    pole += depth(t);
    for (let m = 0; m < line.length; m += 2) {
      const a = line[m] * radians;
      if (line[m + 1] < 0.18 || !agrees(a, angle(i), 0.7)) continue;
      if (tips.some((h) => h.score > 0.5 && h.clean >= 6 && agrees(h.angle * radians, a, 0.96))) {
        keys.push({ t, a });
        break;
      }
    }
  }
  if (
    keys.length < 2 ||
    Math.abs(pole) < 0.25 * n ||
    keys[0].t !== i + 1 ||
    keys.at(-1).t !== j - 1 ||
    keys.some((v) => !agrees(v.a, keys[0].a, 0.85) || agrees(v.a, angle(j), -0.9)) ||
    keys.every((v) => agrees(v.a, angle(v.t), 0.7))
  )
    return;
  for (let a = 0, t = i + 1; t < j; t++) {
    if (keys[a + 1]?.t === t) a++;
    write(t, keys[a].a);
  }
  const back =
    anchor(j + 3) &&
    anchor(j + 4) &&
    !agrees(angle(j), angle(j + 3), -0.75) &&
    agrees(angle(j + 3), angle(j + 4), 0.85) &&
    frames[j + 2].weapon?.[1] < 0.3;
  const tail = j + (back ? 4 : 1);
  // Leaving a nonzero angular distance from the pole keeps the bearing
  // defined. Reserve the same margin on its neighbours for a half-turn.
  const epsilon = 0.05;
  for (let t = i; t <= tail; t++) {
    const gap = Math.min(Math.abs(t - (j - 1)), back ? Math.abs(t - (j + 2)) : Infinity);
    const tilt = Math.max(epsilon, (gap * 16) / rate - epsilon);
    if (tilt < Math.PI / 2) write(t, angle(t), Math.sign(pole) * Math.cos(tilt));
    else if (t === i) write(i, angle(i), depth(i - 1));
  }
  return tail;
}

// An offhand shaft can win the contrast vote a few samples early.
// Follow a secondary line only if motion confirms it at least twice
// before it fades, and the stronger direction stays nearly stationary.
function alternateShaft({ frames, angle, rays }, from, end) {
  let prior = angle(from);
  const branch = [];
  if (end - from < 3 || agrees(prior, angle(end), 0.9) || !agrees(prior, angle(end), 0.5)) return;
  for (let t = from + 1; t <= end; ++t) {
    const line = frames[t].weapon;
    if (!validLines(line) || !agrees(angle(t), angle(end), 0.98)) return;
    let hit;
    for (let k = 2; k < line.length; k += 2) {
      const a = line[k] * radians;
      if (line[k + 1] < 0.2 || !agrees(a, prior, 0.95) || agrees(a, angle(t), 0.97)) continue;
      if (
        t < end &&
        !rays(t)?.some((p) => p.score > 0.9 && p.clean >= 10 && agrees(a, p.angle * radians, 0.98))
      )
        continue;
      hit = a;
      break;
    }
    if (hit === undefined) return;
    branch.push(hit);
    prior = hit;
  }
  return branch;
}

// A grip can cross the camera axis beneath a second, stationary line.
// The turning forearm and repeated close rays must lead into a longer,
// newly visible shaft. Preserve the sign of the outgoing camera depth.
function compactPass(shot, i, j) {
  const { frames, first, rate, aspect, rays, angle, depth, write } = shot;
  const incoming = angle(i);
  if (j - i < 0.18 * rate || j - i > 0.45 * rate || agrees(incoming, angle(j), -0.85)) return;
  const arm = (t) => forearm(frames[t], aspect);
  const keys = [];
  let repeated = 0;
  for (let t = i + 1; t < j; ++t) {
    const limb = arm(t),
      line = frames[t].weapon,
      tips = rays(t);
    if (!limb || limb.wrist.visibility < 0.55 || !validLines(line) || line[1] > 0.33 || !tips) return;
    const tip = tips.find(
      (p) =>
        p.clean >= 12 &&
        p.score > 0.95 &&
        Math.abs(p.offset) <= 6 &&
        agrees(p.angle * radians, angle(j), 0.95),
    );
    if (tip && keys.length >= 2) {
      repeated++;
      const a = tip.angle * radians;
      keys.push({ t, a: agrees(angle(t), a, 0.98) ? angle(t) : a });
      continue;
    }
    if (repeated) return;
    const c = frames[t].swing.compact;
    if (!Number.isFinite(c)) continue;
    const b = c * radians;
    if (
      !(limb.extension > 0.6) ||
      !agrees(b, angle(j), 0.85) ||
      agrees(b, angle(t), -0.7) ||
      !agrees(b, limb.angle, 0.65)
    )
      return;
    const a = agrees(b, limb.angle, 0.95) ? limb.angle : b + 0.4 * turn(limb.angle - b);
    keys.push({ t, a });
  }
  if (repeated < 2 || keys[0].t < i + 3) return;
  const pivot = keys[0].t - 1;
  const mid = arm(pivot);
  const sign = Math.sign(depth(j));
  if (
    !(mid.extension > 0.6) ||
    !agrees(mid.angle, keys[0].a, 0) ||
    !agrees(mid.angle, incoming, 0) ||
    !agrees(angle(pivot), incoming, 0.9) ||
    agrees(mid.angle, incoming, 0.7) ||
    depth(pivot) * sign < 0.25
  )
    return;
  keys.unshift({ t: pivot, a: mid.angle });
  keys.push({ t: j, a: angle(j) });
  for (let k = 1; k < keys.length; k++) if (keys[k].t - keys[k - 1].t > 0.1 * rate) return;

  // Keep a short projection at the pivot. Open it towards the clear
  // shaft, interpolating each measured heading on the shorter arc.
  const step = 16 / rate,
    z = sign * Math.cos((2 * step) / 3);
  for (let k = 1; k < keys.length; k++) {
    const a = keys[k - 1],
      b = keys[k];
    for (let t = a.t; t < b.t; t++)
      write(
        t,
        a.a + (turn(b.a - a.a) * (t - a.t)) / (b.t - a.t),
        z + ((depth(j) - z) * (t - pivot)) / (j - pivot),
      );
  }
  const from = Math.max(first, i - Math.ceil(0.1 * rate));
  const branch = alternateShaft(shot, from, i);
  // Reserve a fifth of the approach budget for changes in bearing.
  const apex = Math.asin(z),
    budget = 0.8 * step * (i + 1 - from);
  const delta = Math.asin(Math.max(-1, Math.min(1, depth(from)))) - apex;
  const enter = apex + Math.max(-budget, Math.min(budget, delta));
  for (let t = from; t < pivot; t++) {
    let heading = branch?.[t - from - 1] ?? angle(t);
    if (t > i) {
      const line = frames[t].weapon;
      for (let k = 0; k < line.length; k += 2) {
        const d = line[k] * radians;
        if (agrees(d, arm(t).angle, 0.9) && agrees(d, incoming, 0.85)) {
          heading = d;
          break;
        }
      }
    }
    const u = Math.min(1, (t - from) / (i + 1 - from));
    write(t, heading, Math.sin(enter + (apex - enter) * u));
  }
  return j;
}

// Interpolation can start a turn too soon. Follow a continuing shaft
// only across weak observations, preserving the first clear return.
function continueShaft({ frames, first, rate, rays, angle, write }, i, j) {
  if (j - i > 0.2 * rate) return;
  const reversal = !agrees(angle(i), angle(j), -0.85);
  const keys = [];
  for (let t = i + 1; t < j; t++) {
    const line = frames[t].weapon,
      ray = rays(t)?.[0];
    if (!validLines(line) || !ray) return;
    if (reversal && t > i + 1) {
      if (line[1] < 0.3 || !agrees(line[0] * radians, angle(t), 0.98) || !agrees(angle(t), angle(j), 0.85))
        return;
      continue;
    }
    const a = ray.angle * radians;
    if (
      line[1] >= 0.3 ||
      ray.score < 1 ||
      ray.clean < 12 ||
      Math.abs(ray.offset) > 6 ||
      !agrees(a, angle(i), 0.85) ||
      agrees(a, angle(t), 0.9)
    )
      return;
    if (!reversal && !line.some((x, k) => k % 2 === 0 && agrees(x * radians, a, 0.95))) return;
    keys.push({ t, a });
  }
  if (reversal) {
    // One extra exposure needs a sustained line before it and two
    // sightings on the returning side of the camera axis.
    if (
      j - i < 4 ||
      i === first ||
      !rays(i - 1)?.some((p) => p.clean >= 12 && p.score >= 1 && agrees(p.angle * radians, keys[0].a, 0.95))
    )
      return;
  } else if (!agrees(keys[0].a, angle(i), 0.97) || !agrees(keys.at(-1).a, angle(j), 0.25)) return;
  for (const { t, a } of keys) write(t, a);
  return j;
}

// A wide extension can make the moving sleeve look like the stronger
// end. Require a continuous run pointing back along the arm, bracketed
// by two outward near-grip measurements on each side.
function sleevePass({ frames, last, rate, aspect, rays, angle, depth, write }, i, j) {
  if (j - i < 0.23 * rate || !agrees(angle(i), angle(j), 0.65)) return;
  const arm = (t) => forearm(frames[t], aspect);
  let a, b;
  for (let t = i + 1; t < j; t++) {
    const limb = arm(t),
      other = point(frames[t].image, 15, aspect, 1, 0.4);
    if (
      !limb ||
      limb.wrist.visibility < 0.5 ||
      !other ||
      Math.hypot(other.x - limb.wrist.x, other.y - limb.wrist.y) < 0.1
    )
      return;
    if (agrees(angle(t), limb.angle, -0.9)) continue;
    if (b !== undefined && b !== t - 1) return;
    a ??= t;
    b = t;
  }
  if (a === undefined || b - a < 2 || b - a > 0.18 * rate || b + 2 > j || a - 2 <= i) return;
  const before = arm(a - 2).wrist,
    after = arm(b + 1).wrist;
  if (Math.hypot(before.x - after.x, before.y - after.y) < 0.1) return;
  const compact = (t) => {
    const value = frames[t].swing?.compact;
    if (Number.isFinite(value) && rays(t)) return value * radians;
  };
  if (![a - 2, a - 1, b + 1, b + 2].every((t) => agrees(compact(t), arm(t)?.angle, 0.7))) return;
  const proposed = [];
  for (let t = a - 2; t <= b; t++) {
    const c = compact(t),
      limb = arm(t),
      line = frames[t].weapon;
    if (!Number.isFinite(c) || !validLines(line)) return;
    const outward = rays(t).find(
      (v) =>
        v.clean >= 10 &&
        v.score > 0.65 &&
        Math.abs(v.offset) <= 4 &&
        agrees(v.angle * radians, limb.angle, 0.7) &&
        line.some((x, k) => k % 2 === 0 && agrees(x * radians, v.angle * radians, 0.97)),
    );
    if (outward) proposed.push(outward.angle * radians);
    else if (t < a) proposed.push(c);
    else {
      if (
        line[1] > 0.5 ||
        !agrees(c, angle(t), 0.94) ||
        agrees(c, limb.angle, -0.8) ||
        !agrees(c, line[0] * radians, 0.93)
      )
        return;
      proposed.push(c + Math.PI);
    }
  }
  for (let t = a - 2; t <= b; t++) write(t, proposed[t - a + 2]);
  // A returning long shaft supports a larger projection. Keep its
  // depth sign, then let the local fit check the available turn budget.
  for (let t = b; t <= j; t++) {
    const p = rays(t)?.find(
      (v) =>
        v.score > 0.9 &&
        v.clean >= 12 &&
        Math.abs(v.offset) <= 3 &&
        agrees(v.angle * radians, angle(t), 0.95),
    );
    if (p) write(t, angle(t), Math.max(-0.6, Math.min(0.6, depth(t))));
  }
  if (j + 2 < last && frames[j + 1].weapon?.[1] < 0.3) {
    const next = rays(j + 1)?.find(
      (v) =>
        v.clean >= 12 &&
        v.score > 0.9 &&
        agrees(v.angle * radians, angle(j + 2), 0.98) &&
        agrees(v.angle * radians, angle(j), 0.45),
    );
    if (next) {
      write(j + 1, next.angle * radians);
      return j + 1;
    }
  }
  return j;
}
