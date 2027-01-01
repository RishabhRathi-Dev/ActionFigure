import { MathUtils, Vector3 } from 'three';
import { compileClipKeys, validClipOffset } from './clip-keys.js';
import { clipFloor } from './clip-placement.js';
import { PoseFitError } from './core.js';
import { contactGap, contactTime, footContacts } from './foot-contact-edit.js';
import { footprintPins } from './foot-placement-edit.js';
import { falloffWeight } from './path-falloff.js';

const up = new Vector3(0, 1, 0);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mid = (points) => points.reduce((a, b) => a.add(b), new Vector3()).divideScalar(points.length);
const routeKey = (k) => k.footstep && k.heading !== undefined;

// Inspect just the correction keys. Every routed swing includes its lift
// and touchdown guards, even on takes with hours of stationary footage.
function channels({ source, keys = source.editorKeys ?? [] }) {
  const { track, count, rig } = source;
  const stride = track.positions.length / count;
  const raw = (j, i) => new Vector3().fromArray(track.positions, stride * i + j * 3);
  const pads = rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  const routed = keys.filter(routeKey).sort((a, b) => a.step - b.step);
  const points = new Map(),
    events = [];
  for (const joint of pads) {
    let prior, ground, from;
    for (const key of routed) {
      if (key.joint !== joint) continue;
      const { step } = key;
      const base = raw(joint, step);
      const heel = base.clone().add(new Vector3().fromArray(key.offset));
      const toe = raw(joint + 1, step)
        .sub(base)
        .applyAxisAngle(up, key.yaw ?? 0)
        .add(heel);
      const down = Math.min(heel.y, toe.y) - clipFloor(source, heel) <= 0.0005;
      points.set(key, heel);
      if (!prior || (ground && !down)) from = prior?.step ?? step;
      if (prior && !ground && down) events.push({ joint, from, step, key, heel });
      prior = key;
      ground = down;
    }
  }
  events.sort((a, b) => a.step - b.step || a.joint - b.joint);
  return { source, keys, pads, routed, raw, points, events };
}

// Old saves contain foot targets but no stroke. Undo the rotated stance
// width on a neutral rig; on captured motion sample the actual heel center.
function legacy(data) {
  const { source, routed, pads, points, events, raw } = data;
  if (!events.length) return;
  const step = routed[0].step;
  const guards = pads.map((j) => routed.find((k) => k.joint === j && k.step === step));
  if (guards.some((k) => !k)) return;
  const origin = mid(guards.map((k) => points.get(k)));
  const rest = mid(pads.map((j) => raw(j, step)));
  const path = [origin];
  const curve = !source.selfAnimated && compileClipKeys(source, data.keys);
  for (const event of events) {
    let center;
    if (curve) {
      const frame = curve.pose(event.step);
      center = mid(pads.map((j) => frame.joints[j].p));
    } else {
      const side = raw(event.joint, step).sub(rest).applyAxisAngle(up, event.key.heading);
      center = event.heel.clone().sub(side);
    }
    center.y = origin.y;
    if (path.at(-1).distanceTo(center) > 0.0005) path.push(center);
  }
  if (path.length < 2) return;
  const anchor = guards.find((k) => k.joint === events[0].joint);
  const compact =
    path.length > 129
      ? Array.from({ length: 129 }, (_, i) => path[Math.round((i * (path.length - 1)) / 128)])
      : path;
  return { ...anchor, route: { points: compact.map((p) => [p.x, p.z]), stride: 1, end: events.at(-1).step } };
}

function polyline(points, floor) {
  // Very short and reconstructed lines may only have two points. Split
  // straight segments without changing the shape or rounding the bends.
  const path = [];
  const samples = Math.max(1, Math.ceil(16 / (points.length - 1)));
  let previous;
  for (const [x, z] of points) {
    const p = new Vector3(x, floor, z);
    if (previous) {
      if (previous.distanceToSquared(p) < 1e-16) continue;
      for (let j = 1; j < samples; j++) path.push(previous.clone().lerp(p, j / samples));
    }
    path.push(p);
    previous = p;
  }
  const t = [0];
  for (let i = 1; i < path.length; i++) t.push(t[i - 1] + path[i].distanceTo(path[i - 1]));
  const length = t.at(-1);
  if (length < 1e-5) return;
  return { path, length, t: t.map((d) => d / length) };
}

function nearest(line, point, start, expected) {
  let best = Infinity,
    at = start;
  for (let i = 1; i < line.path.length; i++) {
    if (line.t[i] < start) continue;
    const a = line.path[i - 1],
      b = line.path[i];
    const axis = b.clone().sub(a);
    const u = MathUtils.clamp(point.clone().sub(a).dot(axis) / axis.lengthSq(), 0, 1);
    const t = MathUtils.lerp(line.t[i - 1], line.t[i], u);
    const error = a.clone().lerp(b, u).distanceToSquared(point) + (line.length * 0.01 * (t - expected)) ** 2;
    if (error < best) {
      at = Math.max(start, t);
      best = error;
    }
  }
  return at;
}

function describe(data) {
  const { source, routed, pads, events, raw } = data;
  const anchors = routed.filter((k) => k.route);
  // A v10 recording may already have a newly drawn continuation.
  // Retain the earlier path and treat its shared endpoint as fixed.
  const first = anchors[0]?.step ?? Infinity;
  if (routed[0]?.step < first) {
    const old = legacy({ ...data, events: events.filter((e) => e.step <= first) });
    if (old) anchors.unshift(old);
  }
  const routes = [];
  for (const [index, anchor] of anchors.entries()) {
    const {
      joint,
      step,
      route: { points, stride, end },
    } = anchor;
    const floor = clipFloor(source, { x: points[0][0] });
    const line = polyline(points, floor);
    const touches = events.filter((e) => e.step > step && e.step <= end);
    if (!line || !touches.length) continue;
    const connected = !!anchors[index + 1] || events.at(-1).step > end;
    const rest = mid(pads.map((j) => raw(j, step)));
    let prior = 0;
    const count = Math.max(1, touches.length - pads.length + 1);
    const time = (i) => contactTime(source, i);
    const landings = touches.map((event, n) => {
      const side = raw(event.joint, step).sub(rest).applyAxisAngle(up, event.key.heading);
      const center = event.heel.clone().sub(side).setY(floor);
      const progress = source.selfAnimated
        ? n + 1 >= count
          ? 1
          : nearest(line, center, prior, (n + 1) / count)
        : (time(event.step) - time(step)) / (time(end) - time(step));
      prior = progress;
      return { ...event, t: progress };
    });
    const { joints } = source.rig;
    const leg =
      joints[joint - 1].p.distanceTo(joints[joint - 2].p) +
      joints[joint - 2].p.distanceTo(joints[joint - 3].p);
    const divisions = MathUtils.clamp(Math.round(line.length / (leg * 0.4)), 2, 9);
    const handles = [];
    for (let i = 1; i <= divisions; i++) {
      const endpoint = i === divisions;
      if (endpoint && connected) continue;
      const goal = i / divisions;
      const eligible = landings.filter((l) => l.t > 0 && (endpoint ? l.t === 1 : l.t < 1 - 1e-6));
      if (!eligible.length) continue;
      const closest = endpoint
        ? eligible.at(-1)
        : eligible.reduce((a, b) => (Math.abs(b.t - goal) < Math.abs(a.t - goal) ? b : a));
      const knot = line.t.reduce(
        (j, t, k) => (Math.abs(t - closest.t) < Math.abs(line.t[j] - closest.t) ? k : j),
        0,
      );
      if (!knot || (!endpoint && knot === line.path.length - 1) || handles.at(-1)?.knot === knot) continue;
      handles.push({
        index: handles.length,
        point: line.path[knot],
        endpoint,
        t: line.t[knot],
        knot,
        step: closest.step,
      });
    }
    if (handles.length)
      routes.push({
        joint,
        step,
        end,
        origin: line.path[0],
        path: line.path,
        handles,
        stride,
        line,
        landings,
        leg,
        connected,
      });
  }
  return routes;
}

export function listFootstepRoutes(clip) {
  return describe(channels(clip)).map(({ joint, step, end, origin, path, handles, stride }) => ({
    joint,
    step,
    end,
    origin,
    path,
    handles,
    stride,
  }));
}

function sample(line, t) {
  const i = line.t.findIndex((v) => v >= t);
  if (i <= 0) return line.path[i < 0 ? line.path.length - 1 : 0].clone();
  const a = (t - line.t[i - 1]) / (line.t[i] - line.t[i - 1]);
  return line.path[i - 1].clone().lerp(line.path[i], a);
}

// A compact brush in the original path's arc length. Both position
// and first derivative return smoothly to the untouched curve.
function bend(route, handle, dx, dz, radius) {
  const { line, leg, landings, connected } = route;
  const width = radius * Math.max(0.2, (0.68 * leg) / line.length);
  const delta = (t) => {
    if (t === handle.t) return new Vector3(dx, 0, dz);
    const edge = t < handle.t ? handle.t : 1 - handle.t;
    // Once the brush fills a short stroke, vary the interior profile
    // continuously so the radius still changes the surrounding steps.
    const u = Math.abs(t - handle.t) / Math.min(edge, width);
    const w = falloffWeight(u ** Math.sqrt(radius));
    return new Vector3(dx * w, 0, dz * w);
  };
  const path = line.path.map((p, i) => p.clone().add(delta(line.t[i])));
  for (let i = 1; i < path.length; ++i) {
    const old = line.path[i].clone().sub(line.path[i - 1]);
    const edge = path[i].clone().sub(path[i - 1]);
    if (edge.dot(old) < 0.1 * old.lengthSq() || edge.lengthSq() > 12 * old.lengthSq()) return;
  }
  const transforms = new Map();
  for (const landing of landings) {
    const { t } = landing;
    if (t === 1 && connected) continue;
    const center = sample(line, t);
    const d = delta(t);
    const h = Math.min(0.1, width * 0.35);
    const lo = Math.max(0, t - h),
      hi = Math.min(1, t + h);
    const a = sample(line, hi).sub(sample(line, lo));
    const b = a.clone().add(delta(hi)).sub(delta(lo));
    const yaw = t === 1 && !handle.endpoint ? 0 : Math.atan2(a.z * b.x - a.x * b.z, a.dot(b));
    if (Math.abs(yaw) > 0.84) return;
    transforms.set(landing, {
      yaw,
      shift(p) {
        if (!yaw) return d.clone();
        return p.clone().sub(center).applyAxisAngle(up, yaw).add(center).sub(p).add(d);
      },
    });
  }
  // On a capture, the last pair of heels can land far apart in time.
  // Keep their mean on the path end while the earlier plant moves.
  if (route.terminal) {
    const residual = delta(1).multiplyScalar(route.terminal.length);
    for (const { event, heel } of route.terminal) if (event) residual.sub(transforms.get(event).shift(heel));
    const closing = landings.filter((l) => l.step === landings.at(-1).step);
    residual.divideScalar(closing.length);
    for (const event of closing) {
      const transform = transforms.get(event);
      const shift = transform.shift;
      transform.shift = (p) => shift(p).add(residual);
    }
  }
  return { path, transforms };
}

// Keep the existing timing, vertical motion, authored foot turns and
// swing detail. Apply a single rigid displacement to every support, then
// blend the two endpoint displacements only while the foot is airborne.
function rowsFor(data, route) {
  const { source, pads, routed, points } = data;
  const time = (i) => contactTime(source, i);
  const rows = new Map();
  for (const joint of pads) {
    const events = route.landings.filter((e) => e.joint === joint);
    const channel = routed.filter((k) => k.joint === joint);
    const byStep = new Map(channel.map((k) => [k.step, points.get(k)]));
    let n = 0;
    for (const key of channel) {
      if (key.step <= route.step || (route.connected && key.step >= route.end)) continue;
      while (n < events.length && events[n].step <= key.step) n++;
      const a = events[n - 1],
        b = events[n];
      if (b && key.step > b.from) {
        const elapsed = (time(key.step) - time(b.from)) / (time(b.step) - time(b.from));
        rows.set(key, { a, b, w: 1 - falloffWeight(elapsed), p: byStep.get(b.from), q: b.heel });
      } else if (a) rows.set(key, { a, p: points.get(key) });
    }
  }
  return rows;
}

function poseLandings(route, curve) {
  return route.landings.map(({ joint, step, last }) => {
    const pose = curve.pose(step);
    const pivot = pose.joints[joint].p.clone().lerp(pose.joints[joint + 1].p, 0.5);
    return { joint, first: step, step, last, pivot, yaw: curve.yaw(joint, step) };
  });
}

export function beginFootstepReshape(clip, joint, step) {
  const data = channels(clip);
  const { source, keys, pads } = data;
  const routes = describe(data);
  const route =
    routes.find((r) => r.step === step && r.joint === joint) ??
    routes.find((r) => r.step <= step && step <= r.end);
  if (!route) throw new Error('Choose a drawn route to reshape.');
  const { handles, path, end, stride, connected } = route;
  const guard = connected ? end : source.count - 1;
  for (const j of pads) {
    if ([...footprintPins(source, keys, j)].some((i) => route.step < i && i <= guard))
      throw new Error('This route contains a protected pose.');
  }
  for (let i = route.step + 1; i <= guard; i++)
    if (contactGap(source, i)) throw new Error('This route crosses a recording cut.');
  const authored = clip.authored ?? compileClipKeys(source, keys);
  const holds = source.selfAnimated ? [] : footContacts(source, { pose: authored.pose, first: route.step });
  if (!source.selfAnimated && !connected) {
    const final = authored.pose(guard).joints;
    route.terminal = pads.map((j) => ({
      event: route.landings.findLast((e) => e.joint === j),
      heel: final[j].p,
    }));
  }
  for (const event of route.landings) {
    const next = data.events.find((e) => e.joint === event.joint && e.step > event.step);
    const actual = holds.find((h) => h.joint === event.joint && h.first === event.step);
    event.last = actual?.last ?? next?.from ?? source.count - 1;
  }
  const rows = rowsFor(data, route);
  const first = Math.min(...route.landings.map((e) => e.from));
  // Include the body solver's lead-in and settling windows. Beyond
  // these a neutral hold repeats the same pose regardless of clip length.
  const clock = (i) => source.poseTimes?.[i] ?? contactTime(source, i);
  let checkFirst = first,
    checkLast = source.selfAnimated ? end : guard;
  if (source.selfAnimated) {
    while (checkFirst > route.step && clock(first) - clock(checkFirst) < 0.24) --checkFirst;
    while (checkLast < source.count - 1 && clock(checkLast) - clock(end) < 0.24) ++checkLast;
  }
  const landings = poseLandings(route, authored);
  const original = { keys, path, handles, first, last: end, landings };
  function proposal(handle, dx, dz, radius) {
    const shape = bend(route, handle, dx, dz, radius);
    if (!shape) return;
    const { transforms, path } = shape;
    const changed = [];
    for (const key of keys) {
      if (key.step === route.step && key.joint === route.joint) {
        changed.push({ ...key, route: { points: path.map((p) => [p.x, p.z]), stride, end } });
        continue;
      }
      const row = rows.get(key);
      if (!row) {
        changed.push(key);
        continue;
      }
      const { a, b, p, q, w } = row;
      const prev = transforms.get(a),
        next = transforms.get(b);
      const v = prev?.shift(p) ?? new Vector3();
      let turn = prev?.yaw ?? 0;
      if (b) {
        v.lerp(next?.shift(q) ?? new Vector3(), w);
        turn = MathUtils.lerp(turn, next?.yaw ?? 0, w);
      }
      if (!turn && !v.x && !v.z) {
        changed.push(key);
        continue;
      }
      const offset = [key.offset[0] + v.x, key.offset[1], key.offset[2] + v.z];
      if (!validClipOffset(offset, true)) return;
      changed.push({ ...key, offset, heading: angle(key.heading + turn), yaw: angle((key.yaw ?? 0) + turn) });
    }
    const curve = compileClipKeys(source, changed);
    try {
      for (let i = checkFirst; i <= checkLast; i++) {
        const pose = curve.pose(i, true);
        if (source.landing)
          for (const j of pads)
            for (const site of [j, j + 1])
              if (clipFloor(source, pose.joints[site].p) !== route.origin.y) return;
      }
    } catch (error) {
      if (error instanceof PoseFitError) return;
      throw error;
    }
    return {
      keys: changed,
      path,
      handles: handles.map((h) => ({ ...h, point: path[h.knot] })),
      first,
      last: end,
      landings: poseLandings(route, curve),
    };
  }
  return {
    ...original,
    origin: route.origin,
    step: route.step,
    end,
    stride,
    adjust(index, { dx = 0, dz = 0, radius = 1 } = {}) {
      const handle = handles[index];
      if (!Number.isInteger(index) || !handle || ![dx, dz, radius].every(Number.isFinite))
        throw new Error('Invalid route adjustment.');
      radius = MathUtils.clamp(radius, 0.5, 2);
      let gain = 0,
        high = Math.min(1, route.leg / Math.hypot(dx, dz)),
        result = original;
      if (dx || dz)
        for (let n = 0; n < 10; n++) {
          const trial = n ? (gain + high) / 2 : high;
          const next = proposal(handle, dx * trial, dz * trial, radius);
          if (next) {
            result = next;
            gain = trial;
            if (!n) break;
          } else high = trial;
        }
      const limited = !!(dx || dz) && gain < 1;
      return {
        ...result,
        step: handle.step,
        dx: dx * gain,
        dz: dz * gain,
        limited,
        reason: limited ? 'Route limited by reach or turn.' : '',
      };
    },
  };
}
