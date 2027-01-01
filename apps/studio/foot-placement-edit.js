import { PoseFitError } from './core.js';
import { compileClipKeys, maxClipKeys, validClipOffset } from './clip-keys.js';
import {
  contactChannel,
  contactGap,
  contactSole,
  contactTime,
  footContacts,
  stillLeg,
} from './foot-contact-edit.js';
import { falloffWeight } from './path-falloff.js';

const midpoint = (foot) => foot.heel.clone().lerp(foot.toe, 0.5);

export function footprintPins(source, keys, joint, first = 0, last = source.count - 1) {
  // An independently keyed wrist or tail must not lock a planted leg
  // for the duration of a custom take. Keep its key (and solver pin)
  // intact. A key on this limb or its ancestors controls the stance.
  const pins = new Set(source.pinSteps);
  const { joints } = source.rig;
  const chain = new Set();
  for (let i = joint; i >= 0; i = joints[i].parent) chain.add(i);
  const knee = joints[joints[joint].parent].parent;
  function controlsLeg(index) {
    if (chain.has(index)) return true;
    for (let i = index; i >= 0; i = joints[i].parent) if (i === knee) return true;
    return false;
  }
  for (const k of keys) {
    if (k.contact) continue;
    if (k.step < first || k.step > last || controlsLeg(k.joint)) pins.add(k.step);
  }
  return pins;
}

// A route can end in thousands of identical poses. Both the recorded
// joints and every channel driving the pelvis must be constant before
// the two endpoint IK fits can stand for the entire hold.
function constantLanding(source, keys, first, last) {
  if (!source.selfAnimated || source.landing || last - first < 64) return false;
  const left = new Map(),
    right = new Map();
  for (const key of keys) {
    const { joint, step } = key;
    if (!key.contact || (step > first && step < last)) return false;
    if (step <= first && step > (left.get(joint)?.step ?? -1)) left.set(joint, key);
    if (step >= last && step < (right.get(joint)?.step ?? Infinity)) right.set(joint, key);
  }
  for (const joint of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(joint),
      b = right.get(joint);
    if ((a?.yaw ?? 0) !== (b?.yaw ?? 0)) return false;
    if (a?.heading !== b?.heading) return false;
    for (let k = 0; k < 3; k++) if ((a?.offset[k] ?? 0) !== (b?.offset[k] ?? 0)) return false;
    if (a?.footstep !== b?.footstep && (a?.offset.some(Boolean) || b?.offset.some(Boolean))) return false;
  }
  const { positions } = source.track;
  const stride = positions.length / source.count;
  for (let k = (first + 1) * stride; k < (last + 1) * stride; k++)
    if (positions[k] !== positions[k - stride]) return false;
  return true;
}

// Measured soles carry their own pitch and roll. Apply one world-space
// rigid transform to the entire hold and transport the pivot with the
// swinging foot so a turn cannot whip a distant toe around the plant.
export function beginFootPlacement(clip, interval, step) {
  const { source, keys = source.editorKeys ?? [] } = clip;
  const { joint } = interval;
  let { first, last } = interval;
  if (
    !source.rig.joints[joint]?.foot ||
    !Number.isInteger(step) ||
    !(0 <= first && first <= step && step <= last && last < source.count)
  )
    throw new Error('Choose a sample inside a planted footprint.');
  if (keys.some((k) => !k.offset && k.joint >= joint - 2 && k.joint <= joint))
    throw new Error('Remove leg rotation keys before moving this foot.');
  const authored = clip.authored ?? compileClipKeys(source, keys);
  const pose = clip.evaluator?.pose ?? authored.pose;
  const { prior, key, retain, yaw: angle } = contactChannel(source, keys, joint, authored);
  const stationary = stillLeg(source, joint, prior);
  const traveling = keys.some((k) => k.footstep);
  const planned = traveling && prior.some((k) => k.footstep);
  if (stationary) {
    first = 0;
    last = source.count - 1;
  } else if ((!interval.plant && first > 0) || (!interval.lift && last < source.count - 1)) {
    // The viewport only caches a local set of samples. Never split a
    // longer stance and drag just the visible section along the floor.
    const full = footContacts(source, { pose, joint }).find((s) => s.first <= step && step <= s.last);
    if (!full) throw new Error('Choose a stable foot contact.');
    first = full.first;
    last = full.last;
  }
  const pins = planned ? footprintPins(source, keys, joint) : footprintPins(source, keys, joint, first, last);
  if (
    contactGap(source, first) ||
    contactGap(source, last + 1) ||
    [...pins].some((i) => first <= i && i <= last)
  )
    throw new Error('This footprint includes a protected pose.');
  const foot = (i) => contactSole(source, pose(i), joint);
  const picked = foot(step);
  if (!picked.mask) throw new Error('Choose a planted heel or toe.');
  const pivot = midpoint(picked);
  const time = (i) => contactTime(source, i);

  function guard(edge, sign) {
    let i = edge;
    while (i + sign >= 0 && i + sign < source.count && Math.abs(time(i) - time(edge)) < 0.24) {
      if (contactGap(source, Math.max(i, i + sign))) break;
      i += sign;
      const other = foot(i);
      if (pins.has(i) || other.mask || other.floor !== picked.floor) break;
    }
    return i;
  }
  const from = guard(first, -1),
    to = guard(last, 1);
  const keep = keys.filter((k) => k.joint !== joint || !k.contact || k.step < from || k.step > to);
  retain(keep, from, -1);
  retain(keep, to, 1);
  const start = midpoint(foot(first)),
    end = midpoint(foot(last));
  const rows = [];
  const sparse = traveling
    ? pose === authored.pose && constantLanding(source, keys, first, last)
    : stationary;
  for (let i = from; i <= to; ++i) {
    if (sparse && first < i && i < last) continue;
    const edge = i < first ? first : i > last ? last : i;
    const weight =
      i === edge ? 1 : falloffWeight((time(i) - time(edge)) / (time(i < first ? from : to) - time(edge)));
    const offset = authored.offset?.(joint, i) ?? [0, 0, 0];
    const yaw = angle(i);
    if (!weight) {
      if (!keep.some((k) => k.joint === joint && k.step === i)) keep.push(key(i, offset, yaw));
      continue;
    }
    const frame = authored.pose(i);
    const visible = pose === authored.pose ? frame : pose(i);
    const sole = contactSole(source, visible, joint);
    const base = frame.joints[joint].p;
    const center =
      i === edge
        ? pivot
        : pivot
            .clone()
            .add(midpoint(sole))
            .sub(i < first ? start : end);
    const ankle = frame.joints[joint - 1].p;
    const bend = frame.joints[joint - 2].p;
    const hip = frame.joints[joint - 3].p;
    rows.push({
      i,
      weight,
      yaw,
      offset,
      heel: sole.heel,
      base,
      center,
      ankle,
      hip,
      reach: hip.distanceTo(bend) + bend.distanceTo(ankle),
    });
  }

  function proposal(dx, dz, yaw) {
    const result = [...keep];
    let previous, omitted;
    for (const row of rows) {
      const { i, weight, offset, base, heel, center, ankle, hip, reach } = row;
      const turn = weight * yaw,
        c = Math.cos(turn),
        s = Math.sin(turn);
      const x = heel.x - center.x,
        z = heel.z - center.z;
      const tx = heel.x - base.x + weight * dx + (c - 1) * x + s * z;
      const tz = heel.z - base.z + weight * dz - s * x + (c - 1) * z;
      const ty = heel.y - base.y;
      // A planned walk translates the pelvis with its feet. Only the
      // complete IK pass below can measure reach on that moving base.
      const ax = ankle.x - base.x,
        az = ankle.z - base.z;
      if (
        !traveling &&
        Math.hypot(
          base.x + tx + c * ax + s * az - hip.x,
          ankle.y + ty - hip.y,
          base.z + tz - s * ax + c * az - hip.z,
        ) >
          reach + 1e-6
      )
        return;
      const moved = [offset[0] + tx, offset[1] + ty, offset[2] + tz];
      if (!validClipOffset(moved, planned)) return;
      const next = key(i, moved, row.yaw + turn);
      // Keep both ends of a run of identical contact targets. A rolling
      // sole retains a sample wherever its required offset changes.
      const same =
        previous &&
        !next.route &&
        previous.yaw === next.yaw &&
        previous.heading === next.heading &&
        moved.every((v, k) => Math.abs(v - previous.offset[k]) < 1e-9);
      if (first < i && i < last && same) {
        omitted = next;
        continue;
      }
      if (omitted && !same) result.push(omitted);
      omitted = null;
      result.push(next);
      previous = next;
      if (result.length > maxClipKeys) throw new Error('Remove a few keys before moving this footprint.');
    }
    try {
      const curve = compileClipKeys(source, result);
      for (const { i } of rows) {
        const frame = curve.pose(i, true);
        if (i >= first && i <= last) {
          const moved = contactSole(source, frame, joint);
          if (!moved.mask || moved.floor !== picked.floor) return;
        }
      }
      return result;
    } catch (error) {
      if (!(error instanceof PoseFitError)) throw error;
    }
  }

  return ({ dx = 0, dz = 0, yaw = 0 }) => {
    if (![dx, dz, yaw].every(Number.isFinite)) throw new Error('Invalid footprint movement.');
    let accepted = 0,
      result = keys;
    if (dx || dz || yaw) {
      let high = Math.min(1, 2 / Math.hypot(dx, dz), Math.PI / Math.abs(yaw));
      for (let n = 0; n < 12; ++n) {
        const gain = n ? (accepted + high) / 2 : high;
        const candidate = proposal(gain * dx, gain * dz, gain * yaw);
        if (candidate) {
          accepted = gain;
          result = candidate;
          if (!n) break;
        } else high = gain;
      }
    }
    return {
      keys: result,
      step,
      first,
      last,
      pivot: pivot.clone(),
      limited: !!(dx || dz || yaw) && accepted < 1,
      dx: accepted * dx,
      dz: accepted * dz,
      yaw: accepted * yaw,
    };
  };
}
