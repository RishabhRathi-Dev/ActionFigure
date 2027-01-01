import { MathUtils, Vector3 } from 'three';
import { compileClipKeys, maxClipKeys, validClipOffset } from './clip-keys.js';
import { clipFloor } from './clip-placement.js';
import { PoseFitError } from './core.js';
import { contactGap, contactTime, footContacts } from './foot-contact-edit.js';
import { footprintPins } from './foot-placement-edit.js';
import { falloffWeight } from './path-falloff.js';

const up = new Vector3(0, 1, 0);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const heading = (a, b) => Math.atan2(a.z - b.z, b.x - a.x);
const center = (points) =>
  points
    .reduce((sum, p) => sum.add(p), new Vector3())
    .divideScalar(points.length)
    .setY(0);
const ease = (u) => 1 - falloffWeight(u);
const lengthLimit = 'Route shortened to fit the remaining frames.';
const reachLimit = 'Route reduced to stay within reach.';

// Resample by distance before filtering so slow, densely sampled mouse
// motion has the same influence as a fast stroke. Keep both endpoints.
function stroke(origin, points, spacing, limit) {
  const uniform = [origin];
  const width = spacing / 5;
  let previous = origin,
    distance = 0,
    until = width;
  for (const p of points) {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p.z)) throw new Error('Invalid route point.');
    const next = new Vector3(p.x, origin.y, p.z);
    const length = previous.distanceTo(next);
    if (!Number.isFinite(length)) throw new Error('Invalid route point.');
    if (!length) continue;
    while (until <= length) {
      uniform.push(previous.clone().lerp(next, until / length));
      until += width;
      if (uniform.length > limit * 10 + 12) break;
    }
    if (uniform.length > limit * 10 + 12) break;
    until -= length;
    previous = next;
  }
  if (uniform.length <= limit * 10 + 12 && uniform.at(-1).distanceTo(previous) > 1e-6) uniform.push(previous);
  const smooth = uniform.map((p, i) => {
    if (!i || i === uniform.length - 1) return p;
    return p
      .clone()
      .multiplyScalar(6)
      .addScaledVector(uniform[i - 1], 4)
      .addScaledVector(uniform[i + 1], 4)
      .add(uniform[Math.max(i - 2, 0)])
      .add(uniform[Math.min(i + 2, uniform.length - 1)])
      .divideScalar(16);
  });
  const lengths = [0];
  for (let i = 1; i < smooth.length; ++i) lengths.push((distance += smooth[i].distanceTo(smooth[i - 1])));
  function sample(d) {
    if (d <= 0) return origin.clone();
    if (d >= distance) return smooth.at(-1).clone();
    let lo = 0,
      hi = lengths.length - 1;
    while (hi > lo + 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] > d) hi = mid;
      else lo = mid;
    }
    return smooth[lo].clone().lerp(smooth[hi], (d - lengths[lo]) / (lengths[hi] - lengths[lo]));
  }
  function tangent(d) {
    return heading(sample(d - spacing * 0.48), sample(d + spacing * 0.48));
  }
  return {
    distance,
    sample,
    tangent,
    path(d) {
      return [...smooth.filter((_, i) => lengths[i] < d - 1e-6), sample(d)];
    },
  };
}

function prepare(clip, joint, step) {
  const { source, keys = source.editorKeys ?? [] } = clip;
  const { rig, count, track } = source;
  const end = count - 1;
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  if (pads.length < 2 || !pads.includes(joint)) throw new Error('Choose a supported foot to draw a route.');
  if (!Number.isInteger(step) || step < 0 || step > end - 3)
    throw new Error('Move earlier to leave room for steps.');
  if (source.landing && source.landing.last >= step) throw new Error('Draw a route after landing.');
  const authored = clip.authored ?? compileClipKeys(source, keys);
  if (
    keys.some((k) => k.joint === 0 && !k.offset) &&
    authored.angles(0, step).some((value) => Math.abs(value) > 1e-7)
  )
    throw new Error('Start after the keyed pelvis rotation has finished.');
  const time = (i) => contactTime(source, i);
  const stride = track.positions.length / count;
  const raw = (j, i) => new Vector3().fromArray(track.positions, i * stride + j * 3);
  const start = authored.pose(step, true).joints;
  const origin = center(pads.map((j) => start[j].p)).setY(clipFloor(source, start[joint].p));
  for (const j of pads) {
    if (clipFloor(source, start[j].p) !== origin.y || clipFloor(source, start[j + 1].p) !== origin.y)
      throw new Error('Begin with both feet on the same surface.');
  }
  const feet = pads.map((j) => {
    const ankle = rig.joints[j - 1].p,
      bend = rig.joints[j - 2].p,
      hip = rig.joints[j - 3].p;
    const leg = ankle.distanceTo(bend) + bend.distanceTo(hip);
    const reach =
      Math.sqrt(Math.max(0, leg ** 2 - (hip.y - ankle.y) ** 2)) -
      Math.hypot(hip.x - ankle.x, hip.z - ankle.z);
    const rest = raw(j, step);
    const offset = start[j].p.clone().sub(rest);
    return {
      joint: j,
      leg,
      reach,
      rest,
      offset,
      yaw: authored.yaw?.(j, step) ?? 0,
      heading: authored.heading?.(j, step) ?? 0,
    };
  });
  let moving = false;
  for (let i = step + 1; i <= end; ++i) {
    if (contactGap(source, i)) throw new Error('Draw a route after the last recording cut.');
    if (!moving)
      for (const { joint: j, rest } of feet) {
        const k = i * stride + j * 3;
        if (
          track.positions[k] !== rest.x ||
          track.positions[k + 1] !== rest.y ||
          track.positions[k + 2] !== rest.z
        ) {
          moving = true;
          break;
        }
      }
  }
  for (const j of pads) {
    if ([...footprintPins(source, keys, j)].some((i) => i > step))
      throw new Error('Move past the protected pose to draw a route.');
    if (keys.some((k) => !k.offset && k.joint >= j - 2 && k.joint <= j))
      throw new Error('Remove leg rotation keys before drawing a route.');
  }
  const keep = keys.filter((k) => {
    if (!pads.includes(k.joint) || k.step < step) return true;
    const f = feet.find((f) => f.joint === k.joint);
    if (
      !k.footstep ||
      (k.step !== step && k.step !== end) ||
      k.offset.some((v, i) => Math.abs(v - f.offset.getComponent(i)) > 1e-6) ||
      Math.abs(angle((k.yaw ?? 0) - f.yaw)) > 1e-6 ||
      Math.abs(angle((k.heading ?? 0) - f.heading)) > 1e-6
    )
      throw new Error('Start after the existing foot placements to keep them intact.');
    return false;
  });
  const leg = Math.min(...feet.map((f) => f.leg));
  const margin = Math.max(0.03 * leg, Math.min(...feet.map((f) => f.reach)));
  const restCenter = center(feet.map((f) => f.rest));
  const forward = center(
    feet.map((f) =>
      raw(f.joint + 1, step)
        .sub(f.rest)
        .setY(0)
        .normalize(),
    ),
  );
  const reference = Math.atan2(-forward.z, forward.x);
  if (
    !moving &&
    feet.some((f) => Math.abs(Math.min(start[f.joint].p.y, start[f.joint + 1].p.y) - origin.y) > 0.0005)
  )
    throw new Error('Begin the route with every foot planted.');
  const radius = Math.max(...feet.map((f) => f.rest.distanceTo(restCenter)));
  const multiple = pads.length > 2;
  const spacing = Math.min(leg * (multiple ? 0.13 : 0.205), margin * (multiple ? 0.36 : 0.72));
  const turn = Math.min(0.56, ((multiple ? 0.42 : 0.78) * margin) / Math.max(radius, 0.08));
  const facing = authored.route?.(step)?.heading ?? 0;
  const budget = maxClipKeys - keep.length - 2 * pads.length;
  if (budget < 10) throw new Error('Remove a few edits to make room for the route.');
  return {
    source,
    keys,
    authored,
    keep,
    origin,
    spacing,
    facing,
    turn,
    leg,
    raw,
    time,
    feet,
    step,
    end,
    budget,
    joint,
    moving,
    restCenter,
    reference,
  };
}

// Schedule in playback seconds, independent of the capture sample rate.
// Double support lets the load transfer before the next leg releases.
function slots(model) {
  const { step, end, time, feet, joint, leg } = model;
  const multiple = feet.length > 2;
  const speed = MathUtils.clamp(Math.sqrt(leg / 0.927), 0.72, 1.32);
  const swing = (multiple ? 0.134 : 0.206) * speed;
  const pause = (multiple ? 0.032 : 0.052) * speed;
  const available = [];
  const first = feet.findIndex((f) => f.joint === joint);
  let i = step,
    budget = model.budget;
  while (i < end) {
    const prior = i;
    do {
      ++i;
    } while (i < end && time(i) - time(prior) < pause - 1e-7);
    const from = i;
    while (i < end && (i - from < 4 || time(i) - time(from) < swing - 1e-7)) ++i;
    if (i >= end - 1) break;
    budget -= i - from + 1;
    if (budget < 0) {
      model.limitReason = 'Route shortened to fit the key budget.';
      break;
    }
    available.push({ from, step: i, foot: feet[(first + available.length) % feet.length] });
  }
  if (available.length < feet.length) throw new Error('Leave enough time for every foot to land.');
  return available;
}

// For captures keep the observed swing windows, including lead-in and
// trailing swings. A final single contact needs its own quiet sample.
function recorded(model) {
  const { step, end, source, feet, raw } = model;
  const holds = footContacts(source, { pose: model.authored.pose, first: step });
  const events = [];
  let budget = model.budget;
  for (const foot of feet) {
    const j = foot.joint;
    let from = step;
    function swing(touch, last, terminal = false) {
      if (touch - from < 4) return;
      const anchor = raw(j, touch);
      const amount = anchor.clone().sub(raw(j, from)).setY(0).length();
      // A toe can stay planted while the heel rises. Turn the whole
      // recorded roll about its touchdown, not about a moving heel.
      const roll = [];
      let lastDelta = new Vector3();
      if (!terminal)
        for (let i = touch + 1; i <= last; i++) {
          const delta = raw(j, i).sub(anchor).setY(0);
          if (delta.distanceToSquared(lastDelta) < 1e-14) continue;
          if ((roll.at(-1)?.i ?? touch) < i - 1) roll.push({ i: i - 1, delta: lastDelta });
          roll.push({ i, delta });
          lastDelta = delta;
        }
      events.push({ foot, from, step: touch, amount, last, roll, terminal });
      budget -= touch - from + 1 + roll.length;
    }
    for (const hold of holds.filter((h) => h.joint === j)) {
      swing(hold.first, hold.last);
      from = hold.last;
    }
    if (end - from > 5 && Math.abs(Math.min(raw(j, end).y, raw(j + 1, end).y) - model.origin.y) < 0.001)
      swing(end - 1, end, true);
  }
  if (!events.length) throw new Error('Choose an earlier point with a recorded swing.');
  if (budget < 0) throw new Error('Trim the recording to leave room for the route.');
  model.limitReason = 'Route shortened to fit the recorded strides.';
  events.sort((a, b) => a.step - b.step || a.foot.joint - b.foot.joint);
  return events;
}

// Follow the stroke by arc length. Insert small turning steps rather
// than snapping a foot through a half-turn or crossing the support leg.
function walking(model, curve, events, spacing) {
  const { feet, restCenter, turn } = model;
  const free = events.length - feet.length + 1;
  const count = Math.max(1, Math.round(curve.distance / spacing));
  const interval = Math.min(curve.distance / count, spacing * 1.25);
  const targets = [];
  let distance = 0,
    yaw = model.facing;
  function land() {
    const event = events[targets.length];
    const offset = event.foot.rest.clone().sub(restCenter).setY(0).applyAxisAngle(up, yaw);
    const heel = curve.sample(distance).add(offset);
    const shift = heel.sub(event.foot.rest).setY(0);
    targets.push({ ...event, offset: shift, yaw, heading: yaw });
  }
  for (let n = 1; n <= count && targets.length < free; n++) {
    const d = n === count ? curve.distance : interval * n;
    const goal = curve.tangent(d) - model.reference;
    const delta = angle(goal - yaw);
    const turns = Math.ceil(Math.abs(delta) / turn);
    const steps = Math.max(1, turns);
    const previous = distance;
    for (let k = 1; k <= steps && targets.length < free; k++) {
      yaw = angle(yaw + delta / steps);
      distance = MathUtils.lerp(previous, d, k / steps);
      land();
    }
  }
  for (let i = 1; i < feet.length; i++) land();
  return { targets, distance };
}

function recording(model, curve, events, stride) {
  const { raw, feet, spacing } = model;
  const natural = events.reduce((s, t) => s + Math.max(spacing, t.amount / feet.length), 0);
  const distance = Math.min(curve.distance, natural * 1.2 * stride);
  const startTime = model.time(model.step),
    total = model.time(events.at(-1).step) - startTime;
  const targets = events.map((event) => {
    const { foot, step: i } = event;
    const where = (distance * (model.time(i) - startTime)) / total;
    const heel = raw(foot.joint, i);
    const base = center(feet.map((f) => raw(f.joint, i)));
    const toe = raw(foot.joint + 1, i);
    const yaw = angle(curve.tangent(where) - heading(heel, toe));
    const along = toe.clone().sub(heel).setY(0).normalize();
    const relative = heel.clone().sub(base).setY(0);
    relative.addScaledVector(along, relative.dot(along) * (stride - 1));
    const position = relative.applyAxisAngle(up, yaw).add(curve.sample(where));
    const offset = position
      .sub(heel)
      .setY(event.terminal ? model.origin.y - Math.min(heel.y, raw(foot.joint + 1, i).y) : 0);
    return { ...event, offset, yaw, heading: yaw };
  });
  // The final supporting heels touch down at different moments. Match
  // their mean to the end of the drawn path without changing stance width.
  const terminal = feet.map((f) => targets.findLast((t) => t.foot === f));
  const actual = center(
    feet.map(({ joint, offset }, k) => {
      const final = terminal[k];
      return raw(joint, final?.terminal ? model.end - 1 : model.end).add(final?.offset ?? offset);
    }),
  );
  const count = terminal.filter(Boolean).length;
  const residual = curve
    .sample(distance)
    .sub(actual)
    .setY(0)
    .multiplyScalar(feet.length / count);
  for (const target of terminal) if (target) target.offset.add(residual);
  return { targets, distance };
}

function author(model, plan, gain) {
  const { source, feet, raw, time, step, end, moving } = model;
  const keys = [...model.keep],
    landings = [];
  const first = Math.min(...plan.targets.map((t) => t.from));
  const last = plan.targets.at(-1).step;
  for (const foot of feet) {
    const joint = foot.joint;
    let current = foot,
      previous;
    function key(i, offset, yaw, direction) {
      if (!validClipOffset(offset, true)) throw new Error('The route exceeds the travel limit.');
      const k = {
        joint,
        step: i,
        degrees: [0, 0, 0],
        offset,
        contact: true,
        footstep: true,
        heading: direction,
        ...(yaw && { yaw }),
      };
      if (previous?.step === i) keys.pop();
      keys.push(k);
      previous = k;
    }
    key(step, foot.offset.toArray(), foot.yaw, foot.heading);
    const local = plan.targets.filter((e) => e.foot === foot);
    for (const [index, event] of local.entries()) {
      const { from, step: touch } = event;
      const offset = foot.offset.clone().lerp(event.offset, gain);
      const yaw = angle(MathUtils.lerp(model.facing + angle(foot.yaw - model.facing), event.turn, gain));
      const direction = angle(
        MathUtils.lerp(model.facing + angle(foot.heading - model.facing), event.turn, gain),
      );
      if (event.terminal) offset.y = event.offset.y;
      const duration = time(touch) - time(from);
      const rise = Math.min(0.07 * foot.leg, 0.3 * duration);
      key(from, current.offset.toArray(), current.yaw, current.heading);
      for (let i = from + 1; i < touch; i++) {
        const u = (time(i) - time(from)) / duration;
        const w = ease(u);
        const lift = 16 * rise * (u * (1 - u)) ** 2;
        const v = current.offset.clone().lerp(offset, w);
        const clear = Math.min(raw(joint, i).y, raw(joint + 1, i).y) - model.origin.y;
        v.y = Math.max(v.y, Math.max(0.0008, lift) - clear);
        key(
          i,
          v.toArray(),
          angle(current.yaw + angle(yaw - current.yaw) * w),
          angle(current.heading + angle(direction - current.heading) * w),
        );
      }
      key(touch, offset.toArray(), yaw, direction);
      current = { offset, yaw, heading: direction };
      for (const { i, delta } of event.roll ?? []) {
        current.offset = delta.clone().applyAxisAngle(up, yaw).sub(delta).add(offset);
        key(i, current.offset.toArray(), yaw, direction);
      }
      const heel = raw(joint, touch);
      const toe = raw(joint + 1, touch)
        .sub(heel)
        .applyAxisAngle(up, yaw);
      const pivot = heel.add(offset).addScaledVector(toe, 0.5);
      landings.push({
        joint,
        step: touch,
        first: touch,
        last: event.last ?? local[index + 1]?.from ?? end,
        pivot,
        yaw,
      });
    }
    const final = current.offset.clone();
    if (local.at(-1)?.terminal) final.add(raw(joint, end - 1)).sub(raw(joint, end));
    key(end, final.toArray(), current.yaw, current.heading);
  }
  landings.sort((a, b) => a.step - b.step);
  const authored = compileClipKeys(source, keys);
  const measured = moving && gain < 1 ? [model.origin.clone()] : undefined;
  try {
    for (let i = first; i <= (moving ? end : last); i++) {
      const pose = authored.pose(i, true);
      if (measured) {
        const p = center(feet.map((f) => pose.joints[f.joint].p)).setY(model.origin.y);
        if (i === end || measured.at(-1).distanceTo(p) > model.spacing * 0.2) measured.push(p);
      }
      if (source.landing)
        for (const { joint } of feet)
          for (const j of [joint, joint + 1])
            if (clipFloor(source, pose.joints[j].p) !== model.origin.y) return;
    }
  } catch (error) {
    if (error instanceof PoseFitError) return;
    throw error;
  }
  return { keys, first, last, step: last, landings, measured };
}

export function beginFootstepRoute(clip, joint, step) {
  const model = prepare(clip, joint, step);
  const { origin, spacing, moving } = model;
  const events = moving ? recorded(model) : slots(model);
  return {
    origin: origin.clone(),
    spacing,
    adjust(points, { stride = 1 } = {}) {
      if (!Number.isFinite(stride) || !Array.isArray(points)) throw new Error('Invalid route.');
      stride = MathUtils.clamp(stride, 0.7, 1.3);
      const curve = stroke(origin, points, spacing * stride, events.length * 4);
      if (curve.distance < spacing * 0.14)
        return {
          keys: model.keys,
          step,
          first: step,
          last: step,
          landings: [],
          path: [origin.clone()],
          limited: false,
          reason: 'Draw a longer route.',
        };
      const plan = moving
        ? recording(model, curve, events, stride)
        : walking(model, curve, events, spacing * stride);
      // Scale a continuous heading through the seam at ±π. Scaling each
      // wrapped angle independently would make a reduced U-turn reverse.
      let turn = model.facing;
      for (const event of plan.targets) event.turn = turn += angle(event.heading - turn);
      for (const gain of [1, 0.75, 0.5, 0.25]) {
        const edit = author(model, plan, gain);
        if (!edit) continue;
        const limited = gain < 1 || plan.distance < curve.distance - 1e-5;
        const reason = gain < 1 ? reachLimit : limited ? (model.limitReason ?? lengthLimit) : '';
        const path = curve.path(plan.distance);
        if (gain < 1) for (const p of path) p.lerp(origin, 1 - gain);
        const { measured, ...result } = edit;
        // Persist the accepted centerline, including its fixed origin.
        // Subsequent edits start from this geometry without filtering
        // a saved stroke through the freehand smoother a second time.
        const line = measured ?? path;
        const accepted =
          line.length <= 129
            ? line
            : Array.from({ length: 129 }, (_, i) => line[Math.round((i * (line.length - 1)) / 128)]);
        const anchor = edit.keys.find((k) => k.step === step && k.joint === joint);
        anchor.route = { points: accepted.map((p) => [p.x, p.z]), stride, end: edit.last };
        return { ...result, path: accepted, limited, reason };
      }
      throw new Error('The feet cannot reach this route. Try a gentler turn.');
    },
  };
}
