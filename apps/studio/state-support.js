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
  const speed = flat(trackedPose(clip, next).joints[0].p.sub(root)).divideScalar(dt);
  return { joints, root, pads, sites, side: side.setY(0), span, speed };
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
  const carry = b.speed
    .applyAxisAngle(up, angle)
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
  let delta = carry,
    best = Infinity;
  for (const offset of offsets) {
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
      u = locked ? t : short ? (leg.first ? ease(t, 0, 0.48) : ease(t, 0.52, 1)) : ease(t, 0.07, 0.93);
      const rise = locked ? 0 : arc(u, short ? 0.35 : 0.9);
      shift
        .lerpVectors(from, to, u)
        .sub(here)
        .setY(rise - low);
    } else if (start !== undefined || end !== undefined) {
      const departing = start !== undefined;
      const enter = s.alternating ? 0.52 : 0.12;
      u = departing ? ease(t, enter, 1) : ease(t, 0, 1 - enter);
      const rise = arc(u, 0.6);
      shift
        .lerpVectors(from, to, u)
        .sub(here)
        .setY(MathUtils.lerp(leg.low, leg.high, u) + rise - low);
    } else if (s.exchange && leg.low > 0.0005 && leg.high > 0.0005)
      shift.y = Math.max(0, MathUtils.lerp(leg.low, leg.high, ease(t, 0, 1)) - low);
    shift.y = Math.max(shift.y, -low);
    offsets[pad] = shift;
    // Transfer between the two planted anchors. Suppress load on a
    // swinging foot through the middle of the step.
    const weight = locked ? 0 : u;
    if (start !== undefined) {
      pressure.addScaledVector(from, (1 - weight) ** 4);
      load += (1 - weight) ** 4;
    }
    if (end !== undefined) {
      pressure.addScaledVector(to, weight ** 4);
      load += weight ** 4;
    }
  }
  const move = new Vector3();
  if (load && s.exchange && legs.some((l) => !l.locked && (l.start !== undefined || l.end !== undefined))) {
    const body = masses ? new Vector3().fromArray(massCenter({ ...s, masses }, i)) : joints[0].p;
    move.copy(pressure).divideScalar(load).sub(body).setY(0);
    move
      .clampLength(0, Math.min(0.04 * s.span, 0.1 * duration * duration))
      .multiplyScalar(16 * t * t * (1 - t) * (1 - t));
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
          l.to.clone().sub(l.from).dot(direction)),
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
    let ok = true;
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
      // A planted leg may need a slight crouch to stay within reach.
      let drop = 0;
      for (const { pad } of legs) {
        const ankle = pose.joints[pose.joints[pad].parent],
          bend = pose.joints[ankle.parent],
          hip = pose.joints[bend.parent];
        const reach = ankle.p.distanceTo(bend.p) + bend.p.distanceTo(hip.p);
        const v = edited.joints[bend.parent].p.clone().sub(ankle.p).sub(targets[pad]);
        const disk = reach * reach - v.x * v.x - v.z * v.z;
        if (disk > 0) drop = Math.max(drop, v.y - Math.sqrt(disk));
      }
      if (drop > 0 && drop <= 0.05 * s.span) for (const j of edited.joints) j.p.y -= drop;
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
