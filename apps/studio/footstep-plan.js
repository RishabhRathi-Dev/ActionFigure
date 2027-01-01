import { MathUtils } from 'three';
import { compileClipKeys, maxClipKeys, validClipOffset } from './clip-keys.js';
import { PoseFitError } from './core.js';
import { contactChannel, contactGap, contactSole, contactTime, footContacts } from './foot-contact-edit.js';
import { beginFootPlacement, footprintPins } from './foot-placement-edit.js';
import { falloffWeight } from './path-falloff.js';

const mid = (s) => s.heel.clone().lerp(s.toe, 0.5);
const ease = (u) => 1 - falloffWeight(u);
const height = (u, amplitude) => Math.max(0.0008, 16 * amplitude * (u * (1 - u)) ** 2);
const heading = (sole) => Math.atan2(sole.heel.z - sole.toe.z, sole.toe.x - sole.heel.x);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const length = (sole) => Math.hypot(sole.toe.x - sole.heel.x, sole.toe.z - sole.heel.z);

// The rig rotates the sole around its heel. Compensate the horizontal
// projection of any pitch change when the toe bears the load instead.
function target(sole, heel, yaw, width, rise) {
  if (sole.toe.y < sole.heel.y) {
    const delta = width - length(sole);
    heel.x += Math.cos(yaw) * delta;
    heel.z -= Math.sin(yaw) * delta;
  }
  heel.y = sole.heel.y - sole.clear + rise;
  return { heel, turn: angle(yaw - heading(sole)) };
}

function context(clip, joint) {
  const { source, keys = source.editorKeys ?? [] } = clip;
  const { joints } = source.rig;
  if (!joints[joint]?.foot) throw new Error('Choose a foot to plan a step.');
  if (keys.some((k) => !k.offset && k.joint >= joint - 2 && k.joint <= joint))
    throw new Error('Remove leg rotation keys before planning this step.');
  const authored = clip.authored ?? compileClipKeys(source, keys);
  const pose = clip.evaluator?.pose ?? authored.pose;
  const holds = footContacts(source, { pose });
  const own = holds.filter((h) => h.joint === joint);
  const supports = [];
  for (const h of holds) {
    if (h.joint === joint) continue;
    const prior = supports.at(-1);
    if (prior && h.first <= prior.last) prior.last = Math.max(prior.last, h.last);
    else supports.push({ first: h.first, last: h.last });
  }
  const pins = footprintPins(source, keys, joint);
  for (let i = 1; i < source.count; i++) if (contactGap(source, i)) pins.add(i - 1).add(i);
  const free = (from, to) =>
    ![...pins].some((i) => from <= i && i <= to) &&
    !(source.landing && from < source.landing.last && to > source.landing.first);
  const time = (i) => contactTime(source, i);
  const foot = (i) => contactSole(source, pose(i), joint);
  const ankle = joints[joint - 1].p,
    bend = joints[joint - 2].p;
  const leg = ankle.distanceTo(bend) + bend.distanceTo(joints[joint - 3].p);
  const { key, retain, yaw, prior } = contactChannel(source, keys, joint, authored);
  const planned = source.selfAnimated || prior.some((k) => k.footstep);

  // Replace only this foot's generated channel inside the two guards.
  // A constant target on a neutral clip needs just its two endpoints.
  function write(from, to, target) {
    const result = keys.filter((k) => !k.contact || k.joint !== joint || k.step < from || k.step > to);
    retain(result, from, -1);
    retain(result, to, 1);
    const fixed = new Set(result.filter((k) => k.joint === joint).map((k) => k.step));
    let previous, pending;
    for (let i = from; i <= to; i++) {
      if (fixed.has(i)) continue;
      const offset = authored.offset?.(joint, i) ?? [0, 0, 0];
      let turn = yaw(i);
      const next = target(i);
      if (next) {
        const base = authored.pose(i).joints[joint].p;
        offset[0] += next.heel.x - base.x;
        offset[1] += next.heel.y - base.y;
        offset[2] += next.heel.z - base.z;
        turn += next.turn ?? 0;
      }
      if (!validClipOffset(offset, planned)) return;
      const k = key(i, offset, turn);
      if (source.selfAnimated) k.footstep = true;
      const same =
        previous &&
        !k.route &&
        previous.heading === k.heading &&
        Math.abs(angle((k.yaw ?? 0) - (previous.yaw ?? 0))) < 1e-9 &&
        offset.every((v, n) => Math.abs(v - previous.offset[n]) < 1e-9);
      if (same && i < to) {
        pending = k;
        continue;
      }
      if (pending && !same) result.push(pending);
      pending = null;
      result.push(k);
      previous = k;
      if (result.length > maxClipKeys) throw new Error('Remove a few keys before planning this step.');
    }
    try {
      const curve = compileClipKeys(source, result);
      for (let i = from; i <= to; i++) curve.pose(i, true);
      return result;
    } catch (error) {
      if (!(error instanceof PoseFitError)) throw error;
    }
  }
  return { source, keys, joint, own, supports, pins, free, time, foot, leg, write, authored };
}

// Pick a supported launch and landing in seconds, even after a time warp.
// Keep a short double support when the opposite foot just touched down.
function splitPlans(s, step) {
  const plans = [];
  let cursor = 0;
  for (const hold of s.own) {
    while (s.supports[cursor]?.last < hold.first) ++cursor;
    for (let i = cursor; i < s.supports.length && s.supports[i].first < hold.last; i++) {
      const support = s.supports[i];
      let from = Math.max(hold.first + 1, support.first);
      const end = Math.min(hold.last - 2, support.last);
      for (const pin of s.pins) if (pin > from && pin <= hold.last) from = pin;
      if (end - from < 5 || s.time(end) - s.time(from) < 0.055) continue;
      while (
        from + 5 < end &&
        s.time(from) - s.time(support.first) < 0.06 &&
        s.time(end) - s.time(from) > 0.22
      )
        ++from;
      let first = from + 5;
      while (first < end && s.time(first) - s.time(from) < 0.24) ++first;
      first = MathUtils.clamp(step, first, end);
      while (from + 5 < first && s.time(first) - s.time(from + 1) >= 0.24) ++from;
      if (!s.free(from + 1, hold.last)) continue;
      const score = Math.abs(s.time(first) - s.time(step)) + (first < step ? 0.32 : 0);
      plans.push({ from, first, last: hold.last, score });
    }
  }
  return plans.sort((a, b) => a.score - b.score);
}

function split(s, { from, first, last }) {
  const { source, joint, leg, time } = s;
  const duration = time(first) - time(from);
  const lift = Math.min(0.065 * leg, 0.28 * duration);
  const keys = s.write(from, first, (i) => {
    if (i === from || i === first) return;
    const sole = s.foot(i);
    const rise = height((time(i) - time(from)) / duration, lift);
    return { heel: sole.heel.setY(sole.heel.y + rise - sole.clear) };
  });
  if (!keys) return;
  const interval = { joint, first, last, plant: true, lift: true };
  const place = beginFootPlacement({ source, keys }, interval, first);
  const foot = s.foot(first);
  const stride = Math.min(0.16 * leg, 0.72 * duration);
  const direction = foot.toe.clone().sub(foot.heel).setY(0).normalize();
  // On a blank take, pass the leading foot instead of bringing the two
  // feet together on every second landing. Measure authored offsets so
  // the hind legs of a quadruped keep their natural spacing.
  let lead = 0;
  if (source.selfAnimated) {
    const own = s.authored.offset?.(joint, from) ?? [0, 0, 0];
    const others = new Set(s.keys.filter((k) => k.footstep && k.joint !== joint).map((k) => k.joint));
    for (const other of others) {
      const shift = s.authored.offset(other, from);
      lead = Math.max(lead, (shift[0] - own[0]) * direction.x + (shift[2] - own[2]) * direction.z);
    }
  }
  direction.multiplyScalar(stride + Math.min(stride, lead));
  const result = place({ dx: direction.x, dz: direction.z });
  return { keys: result.keys, step: first, first, last, limited: result.limited };
}

// Split an existing swing into two arcs meeting a stationary foot. Use
// the observed pitch at each sample and correct for toe support.
function insert(s, step) {
  const { time, leg } = s;
  if (s.own.some((h) => h.first <= step && h.last >= step)) return;
  const left = s.own.findLast((h) => h.last < step),
    right = s.own.find((h) => h.first > step);
  let from = left?.last ?? 0;
  let to = right?.first ?? s.source.count - 1;
  // A raised leg can have no previous or following footfall at all.
  // Keep a local swing instead of rewriting minutes of unrelated poses.
  if (!left && time(step) - time(from) > 0.45) {
    from = step;
    while (from > 0 && time(step) - time(from) < 0.3) --from;
  }
  if (!right && time(to) - time(step) > 0.55) {
    to = step;
    while (to < s.source.count - 1 && time(to) - time(step) < 0.4) ++to;
  }
  if (
    to - from < 11 ||
    !s.free(from + 1, to - 1) ||
    !s.supports.some((h) => h.first <= from + 1 && h.last >= to - 1)
  )
    return;
  let low = from + 4,
    high = to - 4;
  while (low < high && time(low) - time(from) < 0.08) low++;
  while (low < high && time(to) - time(high) < 0.08) high--;
  if (high - low < 2) return;
  const first = MathUtils.clamp(step, low, high - 2);
  let last = first + 2;
  while (last < high && time(last) - time(first) < 0.09) last++;
  const a = s.foot(from),
    b = s.foot(to);
  if (a.floor !== b.floor) return;
  const u = ((time(first) + time(last)) / 2 - time(from)) / (time(to) - time(from));
  const center = a.heel.clone().lerp(b.heel, u);
  const turn = angle(heading(b) - heading(a));
  const start = s.foot(first);
  const keys = s.write(from, to, (i) => {
    if (i === from || i === to) return;
    const sole = s.foot(i);
    const duration = i < first ? time(first) - time(from) : time(to) - time(last);
    const phase =
      i < first ? (time(first) - time(i)) / duration : i > last ? (time(i) - time(last)) / duration : 0;
    const end = i < first ? a : b;
    const weight = ease(phase);
    const heel = center.clone().lerp(end.heel, weight);
    const yaw = heading(a) + turn * (u * (1 - weight) + (i > last ? weight : 0));
    const rise = weight * end.clear + (phase ? height(phase, Math.min(0.09 * leg, duration * 0.5)) : 0);
    return target(sole, heel, yaw, MathUtils.lerp(length(start), length(sole), weight), rise);
  });
  if (keys) return { keys, step: first, first, last, limited: false };
}

// Connect retained footprints with a single smooth flight. If the other
// legs do not cover the discarded stance, extend one of the neighboring
// holds across it instead. A missing launch or landing means a continuous
// hold all the way to the corresponding clip boundary.
function bridge(s, from, to, lift, land) {
  const a = s.foot(from),
    b = s.foot(to);
  if (a.floor !== b.floor) return;
  const duration = lift !== undefined && land !== undefined ? s.time(land) - s.time(lift) : 0;
  const turn = angle(heading(b) - heading(a));
  return s.write(from, to, (i) => {
    const u =
      lift === undefined
        ? 1
        : land === undefined
          ? 0
          : MathUtils.clamp((s.time(i) - s.time(lift)) / duration, 0, 1);
    if ((i === from && !u) || (i === to && u === 1)) return;
    const sole = s.foot(i);
    const weight = ease(u);
    const yaw = heading(a) + turn * weight;
    const heel = a.heel.clone().lerp(b.heel, weight);
    const rise =
      MathUtils.lerp(a.clear, b.clear, weight) +
      (u > 0 && u < 1 ? height(u, Math.min(0.085 * s.leg, 0.4 * duration)) : 0);
    return target(sole, heel, yaw, MathUtils.lerp(length(a), length(b), weight), rise);
  });
}

function remove(s, step, interval) {
  const { own, source, joint, time } = s;
  const index = own.findIndex((h) =>
    interval ? h.first <= interval.last && interval.first <= h.last : h.first <= step && step <= h.last,
  );
  if (index < 0) throw new Error('Choose a planted footprint to remove.');
  const { first, last } = own[index];
  if (!s.free(first, last)) throw new Error('This footprint includes a protected pose.');
  const result = (keys) => ({ keys, first, last, step: MathUtils.clamp(step, first, last), limited: false });
  const left = own[index - 1],
    right = own[index + 1];
  const from = left?.last ?? 0,
    to = right?.first ?? source.count - 1;
  const supported = (a, b) => s.supports.some((h) => h.first <= a && h.last >= b);
  // First try restoring the recorded swing or neutral stance. Keep
  // unrelated authored channels and never remove the last support.
  if (s.free(left ? from + 1 : from, right ? to - 1 : to)) {
    const keys = s.keys.filter((k) => !k.contact || k.joint !== joint || k.step < from || k.step > to);
    // Stripping a guard can silently delete a neighboring yaw or stretch
    // its interpolation. Only restore a bare source channel when all
    // retained anchors have their original placement.
    const changed = s.keys.some(
      (k) =>
        k.joint === joint &&
        ((left && k.step <= from) || (right && k.step >= to)) &&
        (k.yaw || k.offset.some(Boolean)),
    );
    if (!changed && keys.length < s.keys.length && !keys.some((k) => k.joint === joint)) {
      const restored = footContacts(source, { pose: compileClipKeys(source, keys).pose, joint });
      const covers = (a, b) => restored.some((h) => h.first <= a && h.last >= b);
      if (
        restored.length === own.length - 1 &&
        (supported(first, last) || covers(first, last)) &&
        own.every((h, i) => i === index || covers(h.first, h.last))
      )
        return result(keys);
    }
    if (left && right && supported(first, last) && time(to) - time(from) < 0.7) {
      const keys = bridge(s, from, to, from, to);
      if (keys) return result(keys);
    }
    if (left) {
      const keys = bridge(s, from, to, last, last === to ? undefined : to);
      if (keys) return result(keys);
    }
    if (right) {
      const keys = bridge(s, from, to, first === from ? undefined : from, first);
      if (keys) return result(keys);
    }
  }
  if (!supported(first, last))
    throw new Error('Another foot must support the body before removing this step.');
  let low = first,
    high = last;
  while (low > from && time(first) - time(low) < 0.2 && !s.pins.has(low)) --low;
  while (high < to && time(high) - time(last) < 0.2 && !s.pins.has(high)) ++high;
  const keys = s.write(low, high, (i) => {
    const sole = s.foot(i);
    const u =
      i < first
        ? (time(first) - time(i)) / (time(first) - time(low))
        : i > last
          ? (time(i) - time(last)) / (time(high) - time(last))
          : 0;
    return { heel: sole.heel.setY(sole.heel.y + 0.045 * s.leg * falloffWeight(u)) };
  });
  if (!keys) throw new Error('This leg cannot reach a safe swing.');
  return result(keys);
}

export function beginFootstep(clip, joint, step, action, interval) {
  if (!Number.isInteger(step) || step < 0 || step >= clip.source.count || !['add', 'remove'].includes(action))
    throw new Error('Choose a valid sample for this footstep.');
  const s = context(clip, joint);
  let base = action === 'remove' ? remove(s, step, interval) : insert(s, step);
  if (!base)
    for (const plan of splitPlans(s, step)) {
      base = split(s, plan);
      if (base) break;
    }
  if (!base) throw new Error('Choose a longer supported span without protected poses.');
  const { first, last, keys } = base;
  const authored = compileClipKeys(s.source, keys);
  const pivot = mid(
    action === 'add' ? contactSole(s.source, authored.pose(base.step), joint) : s.foot(base.step),
  );
  const place =
    action === 'add' &&
    beginFootPlacement(
      { source: s.source, keys, authored },
      { joint, first, last, plant: true, lift: true },
      base.step,
    );
  return {
    step: base.step,
    first,
    last,
    pivot,
    adjust({ dx = 0, dz = 0, yaw = 0 } = {}) {
      if (place && (dx !== 0 || dz !== 0 || yaw !== 0)) return place({ dx, dz, yaw });
      return { ...base, dx: 0, dz: 0, yaw: 0, pivot: pivot.clone() };
    },
  };
}
