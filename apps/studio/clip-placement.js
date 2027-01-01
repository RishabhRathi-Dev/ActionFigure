import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { PoseFitError } from './core.js';
import { fitClipSupports } from './clip-support.js';
import { compileMomentum } from './clip-momentum.js';
import { trackedPose } from './tracked-preview.js';
import { contactSlopes, flightHeight, flightSegments } from './jump-phases.js';
import { pathBlend, pathMomentum } from './path-window.js';

export function clipFloor({ landing }, p) {
  return landing && (p.x - landing.edge) * landing.direction >= 0 ? landing.height : 0;
}

// Use the same actual sample clock and eased boundaries as FK. Zero-valued
// keys keep a return to the original performance local to the edited range.
function curve(keys, { time, spans, windows, flights, travel }, slopes) {
  const points = keys.map((k) => ({
    step: k.step,
    falloff: k.falloff,
    pathCenter: k.pathCenter,
    t: time(k.step),
    placed: !!k.offset,
    p: new Vector3().fromArray(k.offset ?? [0, 0, 0]),
    yaw: k.yaw,
    heading: k.heading,
    rotationOnly: k.offset ? undefined : k.step,
    active:
      k.offset &&
      (k.yaw ||
        k.heading !== undefined ||
        k.degrees.some(Boolean) ||
        k.offset.some(Boolean) ||
        flights.get(k.step)?.sampled),
  }));
  const path = pathMomentum(points);
  const adjust = compileMomentum(points, windows, path);
  points.unshift({ t: points[0].t - 0.25, p: new Vector3() });
  points.push({ t: points.at(-1).t + 0.25, p: new Vector3() });
  for (let i = 1; i < points.length - 1; i++)
    if (points[i].active) spans.push([points[i - 1].t, points[i + 1].t]);
  return (step) => {
    const t = time(step);
    if (t <= points[0].t || t >= points.at(-1).t) return;
    // A route begins at the current stance. Its first guard may contain
    // a nonzero FK offset, but may not pull earlier poses into the route.
    if (points[1].heading !== undefined && t < points[1].t) return;
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].t > t) hi = mid;
      else lo = mid;
    }
    const a = points[lo],
      b = points[hi];
    if (!a.active && (!b.active || t === a.t)) return;
    const u = pathBlend(a, b, t);
    const edge = flights.get(a.step);
    const width = b.t - a.t;
    const elapsed = (t - a.t) / width;
    const offset = a.p.clone().lerp(b.p, edge?.world ? elapsed : u);
    let yaw = a.yaw ?? 0;
    if (yaw || b.yaw) {
      const turn = (b.yaw ?? 0) - yaw;
      yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * u;
    }
    let heading = a.heading;
    if (t !== a.t && (a.heading !== undefined || b.heading !== undefined)) {
      const turn = (b.heading ?? 0) - (a.heading ?? 0);
      const angle = (a.heading ?? 0) + Math.atan2(Math.sin(turn), Math.cos(turn)) * u;
      heading = Math.atan2(Math.sin(angle), Math.cos(angle));
    }
    if (!edge?.world) adjust?.(a, b, t, offset, step);
    let drop = 0;
    if (edge) {
      offset.y = flightHeight(edge, a.p.y, b.p.y, elapsed);
      if (edge.world) drop = travel(offset, a.step, edge, step, elapsed);
    } else if (slopes && a.placed && b.placed) {
      const up = a.p.y < 0 && b.p.y > a.p.y && slopes.get(b.step) > 0;
      const down = b.p.y < 0 && a.p.y > b.p.y && slopes.get(a.step) < 0;
      if (up || down) {
        const delta = b.p.y - a.p.y;
        const speed = Math.abs(slopes.get(up ? b.step : a.step));
        const tangent = Math.min(3 * Math.abs(delta), speed * width);
        offset.y = a.p.y + delta * u - tangent * elapsed * (1 - elapsed) * (up ? elapsed : 1 - elapsed);
      }
    }
    return {
      offset,
      yaw,
      heading,
      drop,
      sampled: edge?.sampled,
      guard: a.rotationOnly ?? b.rotationOnly,
      fade: a.rotationOnly !== undefined ? u : 1 - u,
    };
  };
}

function rotation(degrees) {
  const q = new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX'));
  return q.set(q.x, q.z, -q.y, q.w);
}

const up = new Vector3(0, 1, 0);

// Rotate the target around the ankle, then compensate the heel offset.
// This places the heel exactly while the two-bone fit measures the
// recorded leg lengths before moving its ankle goal.
function turnFoot(joints, frame, pad, offset, yaw, facing) {
  const q = new Quaternion();
  if (yaw) {
    const ankle = joints[joints[pad].parent].p;
    const heel = joints[pad].p;
    const before = heel.clone();
    q.setFromAxisAngle(up, yaw);
    for (const i of [pad, pad + 1]) joints[i].p.sub(ankle).applyQuaternion(q).add(ankle);
    offset.add(before.sub(heel));
  }
  // The support solver propagates a shortest swing to extra branches.
  // Supply the sole's twist as well, even when the heel link is vertical.
  // A planned turn has already rotated these branches with the body.
  if (yaw === facing) return;
  q.setFromAxisAngle(up, yaw - facing);
  const pivot = frame.joints[joints[pad].parent].p;
  const branch = new Set([pad]);
  for (let i = pad; i < frame.joints.length; ++i) {
    if (i !== pad && !branch.has(frame.joints[i].parent)) continue;
    branch.add(i);
    frame.joints[i].p.sub(pivot).applyQuaternion(q).add(pivot);
  }
  if (frame.prop && branch.has(frame.prop.joint)) frame.prop.axis.applyQuaternion(q);
}

// A rotation-only pelvis key moves the feet with the body. Fade that
// authored turn out of each support target as placement takes over. Rotate
// the whole leg around each ancestor pivot, from hip to root, to keep the
// recorded lengths and world travel intact even on a turning clip.
function fadeStance(joints, pad, groups, rotations, { guard, fade }) {
  const mount = pad - 3;
  const identity = new Quaternion();
  for (let i = mount; i >= 0; i = joints[i].parent) {
    if (!groups[i].length) continue;
    const q = rotation(rotations.angles(i, guard)).slerp(identity, fade);
    const pivot = joints[Math.max(0, joints[i].parent)].p;
    for (let j = mount; j <= pad + 1; ++j) joints[j].p.sub(pivot).applyQuaternion(q).add(pivot);
  }
}

// Each foot stops between steps. The trunk should carry its angular
// momentum through these holds, particularly on a long four-legged rig.
// Average only the body's motion, on the authored sample clock. Shrink
// the window at route boundaries so the first and last poses stay exact.
function smoothRoute(sample, time, groups, pins = []) {
  const radius = 0.24;
  let first = Infinity,
    last = -1,
    settled = -1;
  for (const channel of groups) {
    // A route often ends with a single static hold lasting thousands
    // of frames. Skip filtering once its last moving sample has passed.
    for (const [i, key] of channel.entries()) {
      if (key.heading === undefined) continue;
      first = Math.min(first, key.step);
      last = Math.max(last, key.step);
      const prior = channel[i - 1];
      if (
        !prior ||
        key.heading !== prior.heading ||
        key.offset[0] !== prior.offset[0] ||
        key.offset[2] !== prior.offset[2]
      )
        settled = Math.max(settled, key.step);
    }
  }
  if (last <= first) return sample;
  const stops = [first, ...pins.filter((i) => i > first && i < last), last].sort((a, b) => a - b);
  const end = time(settled) + radius;
  const cache = new Map();
  function at(i) {
    if (!cache.has(i)) {
      if (cache.size >= 1024) cache.clear();
      cache.set(i, sample(i));
    }
    return cache.get(i);
  }
  return (i) => {
    if (i <= first || i >= last) return sample(i);
    const t = time(i);
    if (t >= end) return sample(i);
    let a = 0,
      b = stops.length - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (stops[mid] <= i) a = mid;
      else b = mid;
    }
    if (stops[a] === i) return sample(i);
    const width = Math.min(radius, t - time(stops[a]), time(stops[b]) - t);
    const offset = new Vector3();
    let total = 0,
      sine = 0,
      cosine = 0;
    function add(j, u) {
      const point = at(j);
      const weight = (1 - u * u) ** 3 * (time(j + 1) - time(j - 1));
      offset.addScaledVector(point.offset, weight);
      sine += Math.sin(point.heading) * weight;
      cosine += Math.cos(point.heading) * weight;
      total += weight;
    }
    add(i, 0);
    for (const direction of [-1, 1]) {
      for (let j = i + direction; j > stops[a] && j < stops[b]; j += direction) {
        const u = (time(j) - t) / width;
        if (Math.abs(u) >= 1) break;
        add(j, u);
      }
    }
    return { offset: offset.divideScalar(total), heading: Math.atan2(sine, cosine) };
  };
}

export function compilePlacement(sequence, groups, rotations, time, windows) {
  const { rig, count, track } = sequence;
  const spans = [];
  const flights = flightSegments(groups, rig.joints);
  const stride = track.positions.length / count;
  // Offsets ride on top of the recorded gait. Replace its pelvis sway and
  // bob with a horizontal chord and a vertical parabola in world space.
  // Apply the same correction to every pad so the bend and tuck survive.
  // Defer downward travel until the actual IK and prop clearance is known.
  function travel(offset, start, edge, step, u) {
    if (step === start || step === edge.end) return 0;
    const raw = track.positions;
    const arc = edge.rising ? u * (2 - u) : u * u;
    const delta = (axis, t) =>
      MathUtils.lerp(raw[start * stride + axis], raw[edge.end * stride + axis], t) -
      raw[step * stride + axis];
    const dy = delta(1, arc);
    offset.x += delta(0, u);
    offset.y += edge.sampled ? dy : Math.max(0, dy);
    offset.z += delta(2, u);
    return edge.sampled ? 0 : Math.max(0, -dy);
  }
  const context = { time, spans, windows, flights, travel };
  // On a lowered simulation the original legs can reach the ground
  // early. Flex each knee enough to keep the pad and toe clear while
  // leaving the pelvis on the new trajectory.
  const sampled = [...flights.values()].some((edge) => edge.sampled);
  const floor = (p) => clipFloor(sequence, p);
  function placement(keys, joint) {
    if (!keys.some((k) => k.offset)) return null;
    const at = curve(keys, context, joint === 0 && contactSlopes(flights, time));
    if (!sampled || !joint) return at;
    return (step) => {
      const key = at(step);
      if (key?.offset.y < 0 && key.sampled) {
        const v = key.offset;
        for (const index of [joint, joint + 1]) {
          const p = new Vector3().fromArray(track.positions, step * stride + 3 * index);
          p.x += v.x;
          p.z += v.z;
          const gap = Math.max(0, p.y - floor(p));
          v.y = Math.max(v.y, Math.min(0.005, gap / 2) - gap);
        }
      }
      return key;
    };
  }
  // A route is relative to the recorded heels, including the swinging
  // foot. Keep manual footprint turns independent of body facing.
  const planned = groups.some((g) => g.some((k) => k.footstep));
  const strides = [];
  if (planned) {
    for (const [i, joint] of rig.joints.entries()) {
      if (!joint.foot) continue;
      const points = groups[i].map((k) => ({ ...k, offset: k.footstep ? k.offset : [0, 0, 0] }));
      const channel = points.some((k) => k.footstep)
        ? curve(points, { time, spans: [], flights: new Map() })
        : null;
      strides.push({ joint: i, channel });
    }
  }
  function stance(step) {
    const offset = new Vector3();
    let sine = 0,
      cosine = 0;
    for (const { channel } of strides) {
      const point = channel?.(step);
      if (point) offset.add(point.offset);
      const angle = point?.heading ?? 0;
      sine += Math.sin(angle);
      cosine += Math.cos(angle);
    }
    offset.setY(0).divideScalar(strides.length);
    // Average on the circle: adjacent footprints can straddle +/-pi.
    // Exactly opposite directions have no unique mean.
    const heading = Math.hypot(sine, cosine) < 1e-9 ? 0 : Math.atan2(sine, cosine);
    if (heading) {
      // The root can sit well behind the stance centre on a quadruped.
      // Turn around the original heel centroid while retaining any
      // recorded sway relative to that centre and the entire vertical arc.
      const row = step * stride;
      const relative = new Vector3().fromArray(track.positions, row);
      for (const { joint } of strides) {
        relative.x -= track.positions[row + 3 * joint] / strides.length;
        relative.z -= track.positions[row + 3 * joint + 2] / strides.length;
      }
      offset.add(relative.clone().applyAxisAngle(up, heading).sub(relative).setY(0));
    }
    return { offset, heading };
  }
  const route =
    sequence.selfAnimated && planned ? smoothRoute(stance, time, groups, sequence.pinSteps) : stance;
  const progress = (step) => route(step).offset;
  // User pelvis placements are absolute offsets from the unedited take.
  // Interpolate their residual in the moving stance frame so a key
  // remains exact and releasing it resumes the planned route.
  const curves = groups.map((keys, i) => {
    if (!planned || i !== 0) return placement(keys, i);
    const residual = keys.map((k) =>
      k.offset ? { ...k, offset: new Vector3().fromArray(k.offset).sub(progress(k.step)).toArray() } : k,
    );
    const root = placement(residual, 0);
    return (step) => {
      const point = root?.(step);
      const { offset, heading } = route(step);
      if (point) {
        point.offset.add(offset);
        point.heading = heading;
        return point;
      }
      if (heading || offset.lengthSq()) return { offset, heading };
    };
  });
  const hasFreeRoot = groups[0].some((k) => !k.offset);
  const released = new Set();
  const pads = [];
  for (const [i, j] of rig.joints.entries())
    if (j.foot && groups.slice(i - 2, i + 1).some((g) => g.some((k) => !k.offset))) released.add(i);
    else if (j.foot) pads.push(i);
  // A travelling jump can leave the pelvis and every pad translated by
  // the same amount to the end of a long recording. On flat ground this
  // rigid hold cannot change reach or clearance. Stop validation only
  // after the last rotation has also returned to the source pose.
  function holdStart() {
    if (planned || sequence.landing?.height || released.size) return Infinity;
    const shift = groups[0].at(-1)?.offset;
    if (!shift || shift[1] !== 0 || flights.has(groups[0].at(-2)?.step)) return Infinity;
    let start = 0;
    for (const joint of [0, ...pads]) {
      const keys = groups[joint];
      if (keys.length < 2 || keys.at(-1).step !== count - 1) return Infinity;
      for (const key of keys.slice(-2))
        if (key.yaw || !key.offset || key.offset.some((v, i) => v !== shift[i])) return Infinity;
      start = Math.max(start, time(keys.at(-2).step));
    }
    for (const keys of groups) {
      for (let i = keys.length - 1; i >= 0; --i) {
        if (!keys[i].degrees.some(Boolean)) continue;
        start = Math.max(start, keys[i + 1] ? time(keys[i + 1].step) : time(keys[i].step) + 0.25);
        break;
      }
    }
    return start;
  }
  function pose(step, strict = false) {
    const frame = rotations.pose(step);
    const root = curves[0]?.(step);
    const facing = root?.heading ?? 0;
    const offsets = [root?.offset];
    let turns;
    for (const pad of pads) {
      const key = curves[pad]?.(step);
      offsets[pad] = key?.offset;
      if (key?.yaw || facing) (turns ??= []).push([pad, key?.yaw ?? 0]);
    }
    if (!offsets.some(Boolean)) return frame;
    // A foot arc can extend beyond a closer pelvis key. In that overlap
    // only the pad is offset, so keep the incoming FK stance as its base.
    const followRoot = !root && hasFreeRoot;
    const base = followRoot ? rotations.pose(step) : trackedPose(sequence, step);
    if (!followRoot)
      for (const pad of pads) {
        // A toe correction pivots about the fitted sole independently of the
        // pelvis, as it does in the authored gait solver.
        const toe = pad + 1;
        if (groups[toe]?.length) {
          const q = rotation(rotations.angles(toe, step));
          const pivot = base.joints[pad].p;
          base.joints[toe].p.sub(pivot).applyQuaternion(q).add(pivot);
        }
        if (root?.guard !== undefined && root.fade < 1) fadeStance(base.joints, pad, groups, rotations, root);
      }
    if (facing) {
      const turn = new Quaternion().setFromAxisAngle(up, facing);
      const pivot = frame.joints[0].p;
      for (let j = 1; j < frame.joints.length; ++j)
        frame.joints[j].p.sub(pivot).applyQuaternion(turn).add(pivot);
      if (frame.prop) frame.prop.axis.applyQuaternion(turn);
    }
    if (turns) for (const [pad, yaw] of turns) turnFoot(base.joints, frame, pad, offsets[pad], yaw, facing);
    if (offsets[0]) for (const joint of frame.joints) joint.p.add(offsets[0]);
    if (!fitClipSupports(base, frame, offsets, floor, released)) {
      // Imported or retimed keys can request an impossible stretch. Never
      // publish stretched links or silently bake a different pose.
      if (strict) throw new PoseFitError();
      return trackedPose(sequence, step);
    }
    if (root?.drop) {
      let { drop } = root;
      for (const { p } of frame.joints) drop = Math.min(drop, p.y - floor(p));
      const { prop } = frame;
      if (prop) {
        const tip = frame.joints[prop.joint].p.clone().addScaledVector(prop.axis, prop.length);
        drop = Math.min(drop, tip.y - floor(tip));
      }
      if (drop > 0) for (const { p } of frame.joints) p.y -= drop;
    }
    if (strict) {
      // Guard turns can tilt a support. Measure clearance against the
      // recorded floor error, never against the already turned target.
      const start = step * 3 * (rig.joints.length + Number(!!rig.prop));
      if (
        frame.joints.some((j, i) => j.p.y < Math.min(floor(j.p), track.positions[start + 3 * i + 1]) - 1e-5)
      )
        throw new PoseFitError(true);
    }
    return frame;
  }
  return {
    angles: rotations.angles,
    progress: planned ? progress : undefined,
    route: planned ? route : undefined,
    heading: (i, step) => curves[i]?.(step)?.heading,
    yaw: (i, step) => curves[i]?.(step)?.yaw ?? 0,
    offset(i, step) {
      const key = curves[i]?.(step);
      if (!key) return [0, 0, 0];
      // An edit must start at the visible, floor-limited world position.
      if (key.drop) key.offset.y = pose(step).joints[i].p.y - track.positions[step * stride + 3 * i + 1];
      return key.offset.toArray();
    },
    flightSpans: [...flights].filter(([, edge]) => edge.world).map(([start, edge]) => [start, edge.end]),
    validate() {
      // Visit the union of affected intervals once, including on irregular
      // solver clocks. Skip long untouched stretches by binary search.
      const hold = holdStart();
      let i = 0;
      for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
        if (start > hold) break;
        let hi = count;
        while (i < hi) {
          const mid = (i + hi) >>> 1;
          if (time(mid) < start) i = mid + 1;
          else hi = mid;
        }
        const last = Math.min(hold, end);
        while (i < count && time(i) <= last) pose(i++, true);
      }
    },
    pose,
    bake() {
      const positions = track.positions.slice();
      let cursor = 0;
      for (let step = 0; step < count; ++step) {
        const frame = pose(step, true);
        for (const { p } of frame.joints) {
          p.toArray(positions, cursor);
          cursor += 3;
        }
        if (frame.prop) {
          frame.prop.axis.toArray(positions, cursor);
          cursor += 3;
        }
      }
      const { editorKeys, ...source } = sequence;
      return { ...source, track: { ...track, positions } };
    },
  };
}
