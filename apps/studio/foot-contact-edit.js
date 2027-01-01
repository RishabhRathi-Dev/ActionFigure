import { MathUtils } from 'three';
import { compileClipKeys, maxClipKeys, validClipOffset } from './clip-keys.js';
import { clipFloor } from './clip-placement.js';
import { PoseFitError } from './core.js';
import { timingInterval } from './recording-limits.js';
import { trackedPose } from './tracked-preview.js';

const tolerance = 0.0005;
const seconds = (s, i) => s.times?.[i] ?? (i * s.rig.duration) / (s.count - 1);
const gap = (s, i) => {
  if (i <= 0 || i >= s.count) return false;
  return (
    !timingInterval(seconds(s, i) - seconds(s, i - 1)) ||
    (s.poseTimes && !timingInterval(s.poseTimes[i] - s.poseTimes[i - 1]))
  );
};

function sole(source, pose, joint) {
  const heel = pose.joints[joint].p,
    toe = pose.joints[joint + 1].p;
  const floor = clipFloor(source, heel);
  const clear = Math.min(heel.y, toe.y) - floor;
  const valid = floor === clipFloor(source, toe) && clear >= -tolerance;
  const mask = valid ? Number(heel.y - floor <= tolerance) + 2 * Number(toe.y - floor <= tolerance) : 0;
  return { heel: heel.clone(), toe: toe.clone(), mask, clear, floor };
}

function legLength({ joints }, joint) {
  const ankle = joints[joints[joint].parent];
  const bend = joints[ankle.parent];
  return ankle.p.distanceTo(bend.p) + bend.p.distanceTo(joints[bend.parent].p);
}

function travel(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// A toe can hold the body while its heel rolls up. Track each bearing
// point separately and combine adjacent spans that share a support pose.
export function footContacts(source, { pose, first = 0, last = source.count - 1, joint } = {}) {
  if (last <= first) return [];
  const read =
    pose ??
    (source.editorKeys?.length
      ? compileClipKeys(source, source.editorKeys).pose
      : (i) => trackedPose(source, i));
  const start = read(first);
  const feet = start.joints.flatMap((j, i) =>
    j.foot && (joint === undefined || joint === i) && start.joints[i + 1]?.parent === i
      ? [{ joint: i, scale: Math.max(0.25, legLength(start, i) / 0.927), prior: sole(source, start, i) }]
      : [],
  );
  const stops = new Set(source.pinSteps);
  const intervals = [];
  function finish(foot) {
    const span = foot.span;
    foot.span = null;
    if (!span || foot.sliding) return;
    span.plant = (span.first > first || first === 0) && !gap(source, span.first) && !stops.has(span.first);
    span.lift =
      (span.last < last || last === source.count - 1) && !gap(source, span.last + 1) && !stops.has(span.last);
    intervals.push(span);
  }
  for (let i = first + 1; i <= last; i++) {
    const frame = read(i);
    const dt = seconds(source, i) - seconds(source, i - 1);
    const capture = source.poseTimes ? source.poseTimes[i] - source.poseTimes[i - 1] : dt;
    const cut = gap(source, i) || (source.landing && i > source.landing.first && i <= source.landing.last);
    for (const foot of feet) {
      const { prior, joint, scale } = foot;
      const next = sole(source, frame, joint);
      foot.prior = next;
      let mask = cut || prior.floor !== next.floor ? 0 : prior.mask & next.mask;
      const speed = scale * Math.min(0.025, 0.18 * dt, 0.18 * capture) + 0.0002;
      const heelTravel = travel(prior.heel, next.heel),
        toeTravel = travel(prior.toe, next.toe);
      if (heelTravel > speed) mask &= ~1;
      if (toeTravel > speed) mask &= ~2;
      if (!mask) {
        finish(foot);
        continue;
      }
      const site = mask === 1 || (mask === 3 && heelTravel <= toeTravel) ? 'heel' : 'toe';
      if (!foot.span) {
        foot.span = { joint, first: i - 1, plantSite: site };
        foot.sliding = false;
        foot.anchor = null;
      }
      // Quiet local velocity alone would classify a slow slide as a plant.
      if (!foot.anchor || foot.span.liftSite !== site) foot.anchor = prior[site];
      if (travel(foot.anchor, next[site]) > 0.004 * scale) foot.sliding = true;
      foot.span.last = i;
      foot.span.liftSite = site;
    }
  }
  for (const foot of feet) finish(foot);
  return intervals.sort((a, b) => a.first - b.first || a.joint - b.joint);
}

export { gap as contactGap, seconds as contactTime, sole as contactSole };

// Long neutral holds need just two knots. Check the recorded leg as well
// as the channel, since an authored clip may contain a real rolling sole.
export function stillLeg(source, joint, prior) {
  if (!source.selfAnimated || source.landing) return false;
  if (
    prior.length &&
    (prior.length !== 2 ||
      prior[0].step !== 0 ||
      prior[1].step !== source.count - 1 ||
      prior[0].yaw !== prior[1].yaw ||
      prior[0].heading !== prior[1].heading ||
      prior[0].offset.some((v, i) => v !== prior[1].offset[i]))
  )
    return false;
  const p = source.track.positions,
    stride = p.length / source.count;
  for (let i = 1; i < source.count; ++i) {
    if (gap(source, i)) return false;
    for (let k = 3 * (joint - 3); k < 3 * (joint + 2); ++k) if (p[k] !== p[i * stride + k]) return false;
  }
  return true;
}

export function contactChannel(source, keys, joint, authored) {
  const prior = keys.filter((k) => k.joint === joint).sort((a, b) => a.step - b.step);
  const planned = prior.some((k) => k.footstep);
  const routed = prior.some((k) => k.heading !== undefined);
  const strokes = new Map(prior.filter((k) => k.route).map((k) => [k.step, k.route]));
  const yaw = (step) => authored.yaw?.(joint, step) ?? 0;
  const heading = (step) =>
    authored.heading?.(joint, step) ?? (planned && !source.selfAnimated ? 0 : undefined);
  const key = (step, offset, angle = yaw(step)) => ({
    joint,
    step,
    degrees: [0, 0, 0],
    offset,
    contact: true,
    ...(planned && { footstep: true }),
    ...(routed && { heading: heading(step) }),
    ...(strokes.has(step) && { route: strokes.get(step) }),
    ...(angle && { yaw: Math.atan2(Math.sin(angle), Math.cos(angle)) }),
  });

  // A new guard splits an existing placement curve. Retain the original
  // samples on its far side, including the implicit quarter-second fade
  // around a distant, isolated key. Never stretch that fade to the guard.
  function retain(result, bound, side) {
    if (!prior.length || prior.some((k) => k.step === bound)) return;
    const left = prior.findLast((k) => k.step < bound);
    const right = prior.find((k) => k.step > bound);
    const neighbor = side < 0 ? left : right;
    const here = authored.offset(joint, bound);
    if (
      heading(bound) === neighbor?.heading &&
      yaw(bound) === (neighbor?.yaw ?? 0) &&
      here.every((v, i) => v === (neighbor?.offset[i] ?? 0))
    )
      return;
    const implicit = !left || !right;
    const from = implicit && neighbor ? neighbor.step : bound;
    const direction = from === bound ? side : -side;
    const to = from === bound ? neighbor?.step : bound;
    const authoredTime = (i) => source.poseTimes?.[i] ?? seconds(source, i);
    for (let i = from + direction; i !== to && i >= 0 && i < source.count; i += direction) {
      result.push(key(i, authored.offset(joint, i)));
      if (result.length > maxClipKeys || (implicit && Math.abs(authoredTime(i) - authoredTime(from)) >= 0.25))
        break;
    }
  }
  return { prior, key, retain, yaw };
}

// Orient both handles toward their adjacent swing. Positive indices
// extend the hold, negative ones release part of it into the swing.
function contactDrag({ source, keys = source.editorKeys ?? [], evaluator }, interval, edge) {
  const { joint, first, last } = interval;
  if (
    !source.rig.joints[joint]?.foot ||
    first < 0 ||
    last >= source.count ||
    first >= last ||
    !['plant', 'lift'].includes(edge)
  )
    throw new Error('Choose a planted foot interval.');
  const sign = edge === 'lift' ? 1 : -1;
  const origin = sign > 0 ? last : first;
  const at = (j) => origin + sign * j;
  const time = (j) => sign * (seconds(source, at(j)) - seconds(source, origin));
  const stops = new Set([...(source.pinSteps ?? []), ...keys.filter((k) => !k.contact).map((k) => k.step)]);
  if (interval[edge] === false || stops.has(origin)) throw new Error('This contact is protected.');
  if (keys.some((k) => !k.offset && k.joint >= joint - 2 && k.joint <= joint))
    throw new Error('Remove leg rotation keys before moving this foot.');
  const authored = compileClipKeys(source, keys);
  const pose = evaluator?.pose ?? authored.pose;
  const cache = new Map();
  const sample = (j) => {
    if (!cache.has(j)) cache.set(j, sole(source, pose(at(j)), joint));
    return cache.get(j);
  };
  const anchor = sample(0);
  const site = interval[edge + 'Site'] ?? (anchor.mask & 1 ? 'heel' : 'toe');
  const leg = legLength(source.rig, joint);
  const edgeStep = sign > 0 ? source.count - 1 : 0;
  const staticEdge = origin === edgeStep;
  let end = 0;
  while (at(end) !== edgeStep && end < 240 && time(end) < 0.42) {
    const next = at(end + 1);
    if (gap(source, Math.max(at(end), next))) break;
    if (sample(end + 1).floor !== anchor.floor) break;
    ++end;
    if (sample(end).mask || stops.has(next)) break;
  }
  // Leave at least two samples on the support and enough time to swing.
  const duration = time(end);
  let min = first - last + 1,
    max = 0;
  for (const i of stops) {
    const j = sign * (i - origin);
    if (j < 0) min = Math.max(min, j);
  }
  if (!staticEdge) {
    let inward = 0;
    while (inward > min && time(inward - 1) >= -duration) --inward;
    min = inward;
    while (max + 2 < end && time(max + 1) <= 0.4 * duration) ++max;
  }
  const stride = source.track.positions.length / source.count;
  const { prior, key, retain, yaw } = contactChannel(source, keys, joint, authored);
  const planned = prior.some((k) => k.footstep);
  const sparse = staticEdge && stillLeg(source, joint, prior);

  function proposal(shift) {
    const from = Math.min(shift, 0);
    const start = time(shift);
    const span = duration - start;
    const keep = keys.filter((k) => {
      const j = sign * (k.step - origin);
      return k.joint !== joint || !k.contact || j < from || j > end;
    });
    const fixed = new Set(keep.filter((k) => k.joint === joint).map((k) => k.step));
    const result = [...keep];
    retain(result, at(from), -sign);
    retain(result, at(end), sign);
    let index = 0;
    for (let j = from; j <= end; j++) {
      const i = at(j);
      if (fixed.has(i)) continue;
      if (j === from || (j === end && !staticEdge)) {
        result.push(key(i, authored.offset?.(joint, i) ?? [0, 0, 0]));
        continue;
      }
      const elapsed = time(j) - start;
      const current = sample(j);
      let point = anchor[site],
        angle = yaw(origin),
        height = 0;
      if (j > shift) {
        if (staticEdge) {
          const u = MathUtils.smoothstep(elapsed, 0, 0.16);
          height = 0.055 * leg * u;
        } else {
          // Re-time the measured swing in actual seconds. The cubic
          // clock reaches the unchanged outer sample at unit speed.
          const u = elapsed / span;
          const stamp = duration * u + start * u * u * (1 - u);
          while (index + 1 < end && time(index + 1) < stamp) ++index;
          const a = sample(index),
            b = sample(index + 1);
          const blend = (stamp - time(index)) / (time(index + 1) - time(index));
          point = a[site].clone().lerp(b[site], blend);
          const left = yaw(at(index)),
            turn = yaw(at(index + 1)) - left;
          angle = left + Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
          height = MathUtils.lerp(index ? a.clear : 0, b.clear, blend);
        }
        height = Math.max(tolerance + 0.0002, height);
      }
      const k = i * stride + 3 * joint;
      const raw = source.track.positions;
      const dx = current.heel.x - current[site].x,
        dz = current.heel.z - current[site].z;
      const turn = angle - yaw(i),
        c = Math.cos(turn),
        s = Math.sin(turn);
      const offset = [
        point.x + c * dx + s * dz - raw[k],
        current.heel.y - raw[k + 1] + height - current.clear,
        point.z - s * dx + c * dz - raw[k + 2],
      ];
      if (!validClipOffset(offset, planned)) return;
      result.push(key(i, offset, angle));
      if (result.length > maxClipKeys) return;
      if (sparse && elapsed >= 0.16 && j < end - 1) j = end - 1;
    }
    if (result.length > maxClipKeys) return;
    try {
      const curve = compileClipKeys(source, result);
      for (let j = from; j <= end; j++) {
        const frame = curve.pose(at(j), true);
        if (j > 0 && j <= shift) {
          const support = sole(source, frame, joint);
          if (!support.mask || travel(support[site], anchor[site]) > tolerance) return;
        }
        if (sparse && keys.length === prior.length && time(j) - start >= 0.16 && j < end - 1) j = end - 1;
      }
      return result;
    } catch (error) {
      if (!(error instanceof PoseFitError)) throw error;
    }
  }

  return (step) => {
    if (!Number.isFinite(step)) throw new Error('Choose a contact sample.');
    const wanted = Math.round(step);
    const shift = MathUtils.clamp(sign * (wanted - origin), min, max);
    let accepted = 0,
      next = keys;
    // Never clamp one frame separately: reduce the complete gesture
    // when the fitted legs reach their limit or a protected pose.
    let high = Math.abs(shift),
      n = high;
    while (high > accepted) {
      const value = proposal(Math.sign(shift) * n);
      if (value) {
        accepted = n;
        next = value;
      } else high = n - 1;
      n = Math.ceil((accepted + high) / 2);
    }
    const moved = at(Math.sign(shift) * accepted);
    return {
      keys: next,
      step: moved,
      limited: moved !== wanted,
      first: sign < 0 ? moved : first,
      last: sign > 0 ? moved : last,
    };
  };
}

// Reopening a completed gesture must not resample the same swing on
// every drag. Reuse the source only if it reproduces all of this foot's
// generated keys. Overlapping edits and deliberate changes remain intact.
export function beginFootContact(clip, interval, edge) {
  const { source, keys = source.editorKeys ?? [] } = clip;
  const { joint, first, last } = interval;
  const name = edge === 'plant' ? 'first' : 'last';
  const origin = interval[name];
  const own = (k) => k.contact && k.joint === joint;
  const prior = new Map(keys.filter(own).map((k) => [k.step, k.offset]));
  if (prior.has(origin) && !keys.some((k) => own(k) && (k.yaw || k.heading !== undefined))) {
    const retained = keys.filter((k) => !own(k));
    const evaluator = compileClipKeys(source, retained);
    const spans = footContacts(source, {
      joint,
      pose: evaluator.pose,
      first: Math.max(0, Math.min(...prior.keys()) - 2),
      last: Math.min(source.count - 1, Math.max(...prior.keys()) + 2),
    });
    const base = spans.find((s) => s[edge] && s.first <= last && s.last >= first && prior.has(s[name]));
    if (base && base[name] !== origin && interval[edge] !== false) {
      const original = {
        ...base,
        first: name === 'first' ? base.first : first,
        last: name === 'last' ? base.last : last,
      };
      const replay = contactDrag({ source, keys: retained, evaluator }, original, edge);
      const generated = replay(origin).keys.filter(own);
      if (
        generated.length === prior.size &&
        generated.every((k) => k.offset.every((v, i) => Math.abs(v - prior.get(k.step)?.[i]) <= tolerance))
      ) {
        return (step) => (step === origin ? { keys, first, last, step, limited: false } : replay(step));
      }
    }
  }
  return contactDrag(clip, interval, edge);
}

export const moveFootContact = (clip, interval, edge, step) => beginFootContact(clip, interval, edge)(step);
