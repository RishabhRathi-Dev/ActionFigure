import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { PoseFitError } from './core.js';
import { fitClipSupports } from './clip-support.js';
import { compileMomentum } from './clip-momentum.js';
import { trackedPose } from './tracked-preview.js';

export function clipFloor({ landing }, p) {
  return landing && (p.x - landing.edge) * landing.direction >= 0 ? landing.height : 0;
}

// A launch or landing is a shared vertical translation of the root and
// every pad. Ordinary foot targets and crouches keep their existing ease.
// Match the cyclic Take evaluator, without crossing a recording boundary.
function flightSegments(groups, joints) {
  const edge = (a, b) => (Math.abs(a) <= 1e-6 && b > 0.001) || (Math.abs(b) <= 1e-6 && a > 0.001);
  const flights = new Set();
  const root = groups[0];
  if (root.length < 2) return flights;
  const pads = joints.flatMap((j, i) => (j.foot ? [groups[i]] : []));
  if (!pads.length || pads.some((track) => track.length < 2)) return flights;
  const lookups = pads.map((track) => new Map(track.map((key, n) => [key.step, n])));
  for (let i = 1; i < root.length; i++) {
    const a = root[i - 1],
      b = root[i];
    if (!a.offset || !b.offset) continue;
    const from = a.offset[1],
      to = b.offset[1];
    if (!edge(from, to)) continue;
    if (
      pads.every((track, n) => {
        const k = lookups[n].get(a.step);
        if (k === undefined || track[k + 1]?.step !== b.step) return false;
        const start = track[k].offset?.[1],
          end = track[k + 1].offset?.[1];
        return edge(start, end) && Math.abs(start - from) <= 1e-6 && Math.abs(end - to) <= 1e-6;
      })
    )
      flights.add(a.step);
  }
  return flights;
}

// Use the same actual sample clock and eased boundaries as FK. Zero-valued
// keys keep a return to the original performance local to the edited range.
function curve(keys, time, spans, windows, flights) {
  const points = keys.map((k) => ({
    step: k.step,
    t: time(k.step),
    placed: !!k.offset,
    p: new Vector3().fromArray(k.offset ?? [0, 0, 0]),
    rotationOnly: k.offset ? undefined : k.step,
    active: k.offset && (k.degrees.some(Boolean) || k.offset.some(Boolean)),
  }));
  const adjust = compileMomentum(points, windows);
  points.unshift({ t: points[0].t - 0.25, p: new Vector3() });
  points.push({ t: points.at(-1).t + 0.25, p: new Vector3() });
  for (let i = 1; i < points.length - 1; i++)
    if (points[i].active) spans.push([points[i - 1].t, points[i + 1].t]);
  return (t) => {
    if (t <= points[0].t || t >= points.at(-1).t) return;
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
    const u = MathUtils.smoothstep(t, a.t, b.t);
    const offset = a.p.clone().lerp(b.p, u);
    adjust?.(a, b, t, offset);
    if (flights.has(a.step)) {
      const elapsed = (t - a.t) / (b.t - a.t);
      const height = b.p.y > a.p.y ? elapsed * (2 - elapsed) : elapsed ** 2;
      offset.y = a.p.y + (b.p.y - a.p.y) * height;
    }
    return {
      offset,
      guard: a.rotationOnly ?? b.rotationOnly,
      fade: a.rotationOnly !== undefined ? u : 1 - u,
    };
  };
}

function rotation(degrees) {
  const q = new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad), 'ZYX'));
  return q.set(q.x, q.z, -q.y, q.w);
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

export function compilePlacement(sequence, groups, rotations, time, windows) {
  const { rig, count, track } = sequence;
  const spans = [];
  const flights = flightSegments(groups, rig.joints);
  const curves = groups.map((keys) =>
    keys.some((k) => k.offset) ? curve(keys, time, spans, windows, flights) : null,
  );
  const hasFreeRoot = groups[0].some((k) => !k.offset);
  const released = new Set();
  const pads = [];
  for (const [i, j] of rig.joints.entries())
    if (j.foot && groups.slice(i - 2, i + 1).some((g) => g.some((k) => !k.offset))) released.add(i);
    else if (j.foot) pads.push(i);
  const floor = (p) => clipFloor(sequence, p);
  function pose(step, strict = false) {
    const frame = rotations.pose(step);
    const t = time(step);
    const root = curves[0]?.(t);
    const offsets = [root?.offset];
    for (const pad of pads) offsets[pad] = curves[pad]?.(t)?.offset;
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
    if (offsets[0]) for (const joint of frame.joints) joint.p.add(offsets[0]);
    if (!fitClipSupports(base, frame, offsets, floor, released)) {
      // Imported or retimed keys can request an impossible stretch. Never
      // publish stretched links or silently bake a different pose.
      if (strict) throw new PoseFitError();
      return trackedPose(sequence, step);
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
    offset: (i, step) => curves[i]?.(time(step))?.offset.toArray() ?? [0, 0, 0],
    validate() {
      // Visit the union of affected intervals once, including on irregular
      // solver clocks. Skip long untouched stretches by binary search.
      let i = 0;
      for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
        let hi = count;
        while (i < hi) {
          const mid = (i + hi) >>> 1;
          if (time(mid) < start) i = mid + 1;
          else hi = mid;
        }
        while (i < count && time(i) <= end) pose(i++, true);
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
