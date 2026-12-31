import { MathUtils, Vector3 } from 'three';
import { markClipContacts } from './clip-contacts.js';
import { fitClipSupports } from './clip-support.js';
import { trackedPose } from './tracked-preview.js';
import { massCenter } from './video-flight-fit.js';

const up = new Vector3(0, 1, 0);
const flat = (p) => p.clone().setY(0);
const yaw = (a, b) => Math.atan2(a.x * b.z - a.z * b.x, a.dot(b));
const ease = MathUtils.smoothstep;

// Read anatomical axes through parent links, independent of display names.
// The first half of the pad list is the left side of each compiled rig.
function boundary(clip, last) {
  const i = last ? clip.count - 1 : 0;
  const { joints } = markClipContacts(clip, i, trackedPose(clip, i));
  const pads = joints.flatMap((j, k) => (j.foot ? [k] : []));
  const sites = new Map();
  const mounts = [];
  let span = 0;
  for (const pad of pads) {
    const foot = joints[pad],
      ankle = joints[foot.parent],
      bend = joints[ankle.parent],
      mount = joints[bend.parent];
    mounts.push(mount.p);
    span = Math.max(span, ankle.p.distanceTo(bend.p) + bend.p.distanceTo(mount.p));
    if (foot.planted) sites.set(pad, Math.abs(foot.p.y) <= 0.0005 ? pad : pad + 1);
  }
  const side = new Vector3();
  if (!(mounts.length % 2))
    for (let k = 0; k < mounts.length / 2; k++) side.add(mounts[k + mounts.length / 2]).sub(mounts[k]);
  const root = joints[0].p;
  const next = last ? i - 1 : i + 1;
  const dt = clip.times[next] - clip.times[i];
  const neighbor = trackedPose(clip, next).joints;
  const velocity = (j) => neighbor[j].p.clone().sub(joints[j].p).divideScalar(dt);
  const speed = velocity(0).setY(0);
  return { joints, root, pads, sites, side: side.setY(0), span, speed, velocity };
}

// Bring the destination into the outgoing character's world frame. Match
// a credible common support exactly. In a handoff with no shared support,
// integrate the mean boundary velocity over the blend instead of snapping
// the incoming root to the same point.
export function alignState(from, to, seconds) {
  const a = boundary(from, true),
    b = boundary(to, false);
  const common = a.pads.flatMap((j) =>
    a.sites.has(j) && a.sites.get(j) === b.sites.get(j) ? [a.sites.get(j)] : [],
  );
  const span = Math.max(0.1, a.span);
  let angle = a.side.lengthSq() * b.side.lengthSq() > 1e-12 ? yaw(a.side, b.side) : 0;
  // When both feet agree on a rigid stance, the pelvis may still be
  // twisting above it. Prefer the plant axis only for small differences.
  for (let k = 1; k < common.length; k++) {
    const axis = (p) => flat(p.joints[common[k]].p).sub(flat(p.joints[common[0]].p));
    const x = axis(a),
      z = axis(b).applyAxisAngle(up, angle);
    if (x.length() > 0.05 * span && Math.abs(x.length() - z.length()) < 0.001 && Math.abs(yaw(x, z)) < 0.25) {
      angle += yaw(x, z);
      break;
    }
  }
  // Limit the projected step to leave reach for the trailing ankle.
  b.speed.applyAxisAngle(up, angle);
  const carry = b.speed
    .clone()
    .add(a.speed)
    .multiplyScalar(seconds / 2)
    .clampLength(0, span * Math.min(0.43, 2 * seconds));
  const offsets = common.map((j) =>
    flat(a.joints[j].p)
      .sub(flat(a.root))
      .sub(flat(b.joints[j].p).sub(flat(b.root)).applyAxisAngle(up, angle)),
  );
  const matching =
    (common.length >= 2 || (common.length === a.sites.size && common.length === b.sites.size)) &&
    offsets.every((v) => v.distanceTo(offsets[0]) < 0.0005);
  // Two matching steps may have the same stance relative to the hips,
  // yet arrive and leave at speed. Continue the stride in world space.
  const continuing =
    matching &&
    offsets.length &&
    offsets[0].length() < 0.02 * span &&
    a.speed.length() > 0.15 * span &&
    b.speed.length() > 0.15 * span &&
    a.speed.dot(b.speed) > 0.65 * a.speed.length() * b.speed.length();
  let delta = carry,
    best = Infinity;
  for (const offset of offsets) {
    if (continuing) break;
    const gap = offset.distanceTo(carry);
    if (!matching && (offset.dot(carry) < -0.01 * span * carry.length() || gap > 0.35 * span)) continue;
    if (gap < best && offset.length() <= span * Math.min(0.45, 1.8 * seconds) + carry.length()) {
      best = gap;
      delta = offset;
    }
  }
  const origin = flat(a.root).add(delta),
    pivot = flat(b.root);
  const positions = to.track.positions.slice();
  const stride = 3 * (to.rig.joints.length + Number(!!to.rig.prop));
  const p = new Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    p.fromArray(positions, i);
    if (to.rig.prop && i % stride === stride - 3) p.applyAxisAngle(up, angle);
    else p.sub(pivot).applyAxisAngle(up, angle).add(origin);
    p.toArray(positions, i);
  }
  return { ...to, track: { ...to.track, positions } };
}

function legPlan(a, b, pad, slot) {
  const start = a.sites.get(pad),
    end = b.sites.get(pad);
  const site = start ?? end ?? pad;
  const from = flat(a.joints[site].p),
    to = flat(b.joints[site].p);
  const travel = from.distanceTo(to);
  const locked = start !== undefined && end !== undefined && travel < 0.0005;
  const clearance = (frame) => Math.max(0, Math.min(frame.joints[pad].p.y, frame.joints[pad + 1].p.y));
  return {
    pad,
    site,
    from,
    to,
    start,
    end,
    travel,
    locked,
    before: a.velocity(site),
    after: b.velocity(site),
    first: slot === 0 || slot === 3,
    low: clearance(a),
    high: clearance(b),
  };
}

// Keep one support while the other steps into position.
function plan(s, i, legs, masses) {
  const pose = trackedPose(s, i);
  const { joints } = pose;
  const duration = s.times.at(-1),
    t = s.times[i] / duration;
  const offsets = [],
    pressure = new Vector3();
  let load = 0;
  for (const leg of legs) {
    const { pad, site, from, to, start, end, travel, locked } = leg;
    const low = Math.min(joints[pad].p.y, joints[pad + 1].p.y);
    const here = flat(joints[site].p);
    const shift = new Vector3();
    let u = 0;
    // Give even quick steps some ground clearance, scaled by limb and travel.
    const arc = (u, rate) =>
      4 *
      u *
      (1 - u) *
      Math.min(0.09 * s.span, 0.22 * travel, Math.max(0.03 * s.span, rate * duration * duration));
    if (start !== undefined && end !== undefined) {
      const short = s.alternating && (!s.otherSupport || travel < 0.8 * s.span);
      u = locked
        ? t
        : short
          ? s.shared
            ? leg.first
              ? ease(t, 0.06, 0.75)
              : ease(t, 0.25, 0.94)
            : leg.first
              ? ease(t, 0.03, 0.49)
              : ease(t, 0.51, 0.97)
          : ease(t, s.restStart ? 0.17 : 0.07, s.restEnd ? 0.83 : 0.93);
      const rise = locked || u === 0 || u === 1 ? 0 : Math.max(0.0006, arc(u, short ? 0.35 : 0.9));
      shift
        .lerpVectors(from, to, u)
        .sub(here)
        .setY(rise - low);
    } else if (start !== undefined || end !== undefined) {
      const departing = start !== undefined;
      const enter = s.alternating && !s.shared ? 0.52 : 0.12;
      u = departing ? ease(t, enter, 1) : ease(t, 0, 1 - enter);
      const rise = arc(u, 0.6);
      shift
        .lerpVectors(from, to, u)
        .sub(here)
        .setY(MathUtils.lerp(leg.low, leg.high, u) + rise - low);
      // One Hermite swing from the stationary site to the free paw.
      // Match velocity over the actual last sampling interval. A local
      // crossfade here causes a second backswing just before touchdown.
      const f = MathUtils.clamp(((departing ? t : 1 - t) - enter) / (1 - enter), 0, 1);
      const delta = to.clone().sub(from);
      const dt = duration * (1 - enter);
      const h = Math.min(0.14, s.times[1] / dt);
      const tangent = flat(departing ? leg.after : leg.before)
        .multiplyScalar(dt)
        .addScaledVector(delta, -h * (3 - 2 * h))
        .multiplyScalar((departing ? 1 : -1) / (1 - h) ** 2)
        .clampLength(0, 2.25 * s.span);
      shift.addScaledVector(tangent, -f * f * (1 - f));
    } else if (s.exchange && leg.low > 0.0005 && leg.high > 0.0005)
      shift.y = Math.max(0, MathUtils.lerp(leg.low, leg.high, ease(t, 0, 1)) - low);
    // Free paws can be moving fastest at the cut. Carry their measured
    // velocity into the bridge and fade into the pressure transfer.
    if (s.exchange && (start === undefined || end === undefined)) {
      const incoming = t > 0.5;
      if ((incoming ? end : start) === undefined) {
        const velocity = incoming ? leg.after : leg.before;
        const seconds = (incoming ? 1 - t : t) * duration;
        const window = Math.min(0.16, 0.44 * duration, (0.62 * s.span) / Math.max(0.001, velocity.length()));
        if (seconds < window) {
          const anchor = incoming ? to : from;
          const clearance = incoming ? leg.high : leg.low;
          const extrapolate = anchor.clone().addScaledVector(velocity, incoming ? -seconds : seconds);
          // A descending continuation approaches the ground asymptotically.
          // Clipping its tangent at zero creates spurious sliding contacts.
          const height =
            extrapolate.y < 0
              ? (clearance * clearance) / (clearance - extrapolate.y)
              : clearance + extrapolate.y;
          extrapolate.setY(Math.max(0.0006, height)).sub(here.clone().setY(low));
          if (start === undefined && end === undefined) shift.lerp(extrapolate, 1 - ease(seconds, 0, window));
          else shift.y = MathUtils.lerp(shift.y, extrapolate.y, 1 - ease(seconds, 0, window));
        }
      }
    }
    shift.y = Math.max(shift.y, -low);
    offsets[pad] = shift;
    // Transfer between the two planted anchors. Suppress load on a
    // swinging foot through the middle of the step.
    const weight = locked ? 0 : u;
    if (start !== undefined) {
      const value = (1 - weight) ** 4 * (s.shared && !locked && s.restStart ? 1 - ease(t, 0, 0.17) : 1);
      pressure.addScaledVector(from, value);
      load += value;
    }
    if (end !== undefined) {
      const value = weight ** 4 * (s.shared && !locked && s.restEnd ? ease(t, 0.83, 1) : 1);
      pressure.addScaledVector(to, value);
      load += value;
    }
  }
  const move = new Vector3();
  if (load && s.exchange && legs.some((l) => !l.locked && (l.start !== undefined || l.end !== undefined))) {
    const body = masses ? new Vector3().fromArray(massCenter({ ...s, masses }, i)) : joints[0].p;
    move.copy(pressure).divideScalar(load).sub(body).setY(0);
    move
      .clampLength(0, Math.min(0.04 * s.span, 0.1 * duration * duration))
      .multiplyScalar(s.shared ? ease(t, 0, 0.35) * (1 - ease(t, 0.65, 1)) : 16 * t * t * (1 - t) * (1 - t));
    if (s.through) move.projectOnPlane(s.through);
  }
  return { pose, offsets, move };
}

// All samples use the same correction strength. Never insert an isolated
// fallback frame when an ankle would have to stretch through full reach.
export function plantTransition(from, aligned, bridge, masses) {
  if (bridge.count < 3) return;
  const a = boundary(from, true),
    b = boundary(aligned, false);
  const legs = a.pads.map((j, k) => legPlan(a, b, j, k));
  const exchange = a.sites.size && b.sites.size;
  const alternating = exchange && legs.filter((l) => l.locked).length < legs.length / 2;
  // Land an incoming swing before releasing the opposing stance. When
  // both feet move, the trailing support goes first. Paws move in pairs.
  const direction = flat(b.root).sub(flat(a.root)).normalize();
  const priority = legs.reduce(
    (value, l) =>
      value +
      (l.first ? 1 : -1) *
        ((Number(l.end !== undefined) - Number(l.start !== undefined)) * 4 * a.span +
          l.to.clone().sub(l.from).dot(direction) -
          0.5 * l.from.clone().sub(a.root).dot(direction)),
    0,
  );
  if (priority < 0) for (const leg of legs) leg.first = !leg.first;
  const s = {
    ...bridge,
    rig: from.rig,
    track: { positions: bridge.positions },
    span: a.span,
    exchange,
    alternating,
    shared: legs.some((l) => l.locked),
    through: a.speed.dot(b.speed) > 0.02 * a.span * a.span ? direction : null,
    restStart: a.speed.length() < 0.02 * a.span,
    restEnd: b.speed.length() < 0.02 * a.span,
    otherSupport:
      legs.some((l) => l.locked) ||
      (legs.some((l) => l.start !== undefined && l.end === undefined) &&
        legs.some((l) => l.start === undefined && l.end !== undefined)),
    stride: bridge.positions.length / bridge.count,
  };
  const plans = Array.from({ length: s.count - 2 }, (_, i) => plan(s, i + 1, legs, masses));
  const trial = bridge.positions.slice();
  for (const [weight, gain] of [
    [1, 1],
    [0, 1],
    [0, 0.75],
    [0, 0.5],
    [0, 0.25],
    [0, 0],
  ]) {
    const rows = [];
    const crouch = new Float64Array(s.count);
    for (const [n, { pose, offsets, move }] of plans.entries()) {
      const edited = {
        joints: pose.joints.map((j) => ({ ...j, p: j.p.clone().addScaledVector(move, weight) })),
      };
      const targets = offsets.map((v, pad) => {
        const low = Math.min(pose.joints[pad].p.y, pose.joints[pad + 1].p.y);
        return v
          .clone()
          .multiplyScalar(gain)
          .setY(Math.max(-low, v.y * gain));
      });
      rows.push({ pose, edited, targets });
      // Leave a small bend instead of running into the singular straight
      // leg, where a tiny change in reach causes a large knee swing.
      const time = s.times[n + 1],
        duration = s.times.at(-1);
      const window = Math.min(0.12, time, duration - time);
      const slack = s.exchange ? 0.025 * ease(window, 0, 0.09) : 0;
      let drop = 0;
      for (const { pad } of legs) {
        const ankle = pose.joints[pose.joints[pad].parent],
          bend = pose.joints[ankle.parent],
          hip = pose.joints[bend.parent];
        const reach = ankle.p.distanceTo(bend.p) + bend.p.distanceTo(hip.p);
        const v = edited.joints[bend.parent].p.clone().sub(ankle.p).sub(targets[pad]);
        const disk = (reach * (1 - slack)) ** 2 - v.x * v.x - v.z * v.z;
        if (disk > 0) drop = Math.max(drop, v.y - Math.sqrt(disk));
      }
      // Ease neighboring poses into and out of a needed crouch. Both
      // source endpoints remain exact even for a very short transition.
      if (drop > 0)
        for (let i = 1; i < s.count - 1; i++)
          crouch[i] = Math.max(crouch[i], drop * (1 - ease(Math.abs(s.times[i] - time), 0, window)));
    }
    let ok = true;
    for (const [n, { pose, edited, targets }] of rows.entries()) {
      const drop = Math.min(0.095 * s.span, crouch[n + 1]);
      if (drop > 0) for (const j of edited.joints) j.p.y -= drop;
      if (!fitClipSupports(pose, edited, targets) || edited.joints.some((j) => j.p.y < -1e-6)) {
        ok = false;
        break;
      }
      for (const [j, joint] of edited.joints.entries()) joint.p.toArray(trial, (n + 1) * s.stride + 3 * j);
    }
    if (ok) {
      bridge.positions.set(trial.subarray(s.stride, -s.stride), s.stride);
      return;
    }
  }
}
