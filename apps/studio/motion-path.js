import { Vector3 } from 'three';
import { massCenter } from './video-flight-fit.js';
import { recordingIndex } from './recording.js';

// Use the same compiled point masses and prop midpoint as video correction.
// A legal authored rig can still be outside the solver's mass limits. Do not
// substitute its pelvis for the centre of mass if the body cannot compile.
export function massPath(core, frames, travel) {
  const rig = frames[0];
  let sample;
  if (rig.stats) {
    // Native reports are in world coordinates with Z up. Only joint samples
    // have already had forward travel removed by physicalFrame.
    sample = ({ stats, travel: distance }, phase) =>
      new Vector3(stats.x - (travel ? 0 : distance * phase), stats.z, -stats.y);
  } else {
    let masses;
    try {
      masses = core.mocapMasses();
    } catch {
      return null;
    }
    if (masses.length !== rig.joints.length + Number(!!rig.prop)) return null;
    const positions = new Float64Array(3 * masses.length);
    const input = { rig, positions, stride: positions.length, masses };
    sample = (pose, phase) => {
      pose.joints.forEach(({ p }, j) => p.toArray(positions, 3 * j));
      pose.prop?.axis.toArray(positions, 3 * pose.joints.length);
      const point = new Vector3().fromArray(massCenter(input, 0));
      if (travel) point.x += pose.travel * phase;
      return point;
    };
  }
  return { sample, points: frames.map((frame, i) => sample(frame, i / (frames.length - 1))) };
}

// A trial begins with an unintegrated state. Count only an interior unloaded
// run bounded by measured support on both sides. Ignore brief contact chatter.
export function flightSteps(frames) {
  let start = null,
    best = null;
  for (let i = 1; i < frames.length; i++) {
    if (frames[i].stats.force > 0) {
      if (start !== null && i - start >= 4 && (!best || i - start > best.landing - best.takeoff)) {
        let apex = start + 1;
        for (let j = start + 2; j < i; j++) {
          if (frames[j].stats.z > frames[apex].stats.z) apex = j;
        }
        if (frames[apex].stats.z > Math.max(frames[start].stats.z, frames[i].stats.z))
          best = { takeoff: start, apex, landing: i };
      }
      start = i;
    }
  }
  return best;
}

// The pose strip and onion skins use the same sorted, unique key columns.
// Keep an unwrapped index for forward travel across an authored gait seam.
// Recorded clips and trials stop at their actual endpoints.
export function onionNeighbors({ times, count, duration, cyclic }, current, steps) {
  const last = count - 1;
  let previous, next;
  for (const i of steps) {
    if (i < current) previous = i;
    if (i > current) {
      next = i;
      break;
    }
  }
  if (cyclic && steps.length > 1) {
    previous ??= steps.at(-1) - last;
    next ??= steps[0] + last;
  }
  return [previous, next].map((key, i) => {
    const side = i ? 1 : -1;
    if (!cyclic && (i ? current === last : current === 0)) return null;
    let at = key;
    if (at === undefined) {
      if (times) {
        at = recordingIndex({ times, count }, times[current] + side * 0.2);
        if (at === current) at += side;
      } else {
        const distance = Math.max(1, Math.round((0.2 * last) / duration));
        at = current + side * (cyclic ? Math.min(distance, Math.floor(last / 2)) : distance);
        if (!cyclic) at = Math.max(0, Math.min(last, at));
      }
    }
    return { index: cyclic ? (at + last) % last : at, unwrapped: at, keyed: key !== undefined };
  });
}

// Choose integer samples at evenly spaced times. Testing a fractional
// sample stride with % can leave almost every dot missing on short clips.
export function pathTicks(count, times, first = 0) {
  const last = count - 1;
  const intervals = Math.min(12, Math.ceil(last / 10));
  const ticks = new Set([0, last]);
  for (let i = 1; i < intervals; ++i) {
    if (times) {
      const t = times[first] + ((times[first + last] - times[first]) * i) / intervals;
      ticks.add(recordingIndex({ times, count: times.length }, t) - first);
    } else ticks.add(Math.round((i * last) / intervals));
  }
  return ticks;
}

export function jointPaths(frames, travel, selected, roles, peers = []) {
  const paths = [];
  frames[0].joints.forEach((joint, index) => {
    const peer = selected >= 0 && selected !== index && peers.includes(index);
    if (selected < 0 ? !joint.foot : selected !== index && !peer) return;
    const left = (roles?.[index] ?? joint.name).startsWith('Left');
    paths.push({
      joint: index,
      peer,
      label: joint.name,
      color: selected < 0 ? (left ? 'var(--mint)' : 'var(--gold)') : peer ? 'var(--mint)' : 'var(--violet)',
      points: frames.map((pose, i) => {
        const p = pose.joints[index].p.clone();
        if (travel) p.x += (pose.travel * i) / (frames.length - 1);
        return p;
      }),
    });
  });
  return paths;
}

// Choose the closest displayed sample. Overlapping steps at a foot plant
// should stay close to the playhead instead of always snapping to step zero.
export function pathHit(paths, x, y, step, radius = 7) {
  let best = null;
  let distance = radius * radius;
  for (const path of paths) {
    path.screen.forEach((p, i) => {
      if (!p) return;
      const d = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (d > distance || (best && d === distance && Math.abs(step - i) >= Math.abs(step - best.step)))
        return;
      distance = d;
      best = { path, step: i };
    });
  }
  return best;
}

const projected = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

// Reserve the key locations before fitting time ticks in screen space.
// With a live playhead keep the closest sample in a stationary cluster.
// Cached traces can omit step and leave coincident keys for hit testing.
export function pathHandles(screen, ticks, steps = [], spacing = 14, step) {
  const handles = new Set();
  const live = Number.isFinite(step);
  const priority = (indices) =>
    live ? [...indices].sort((a, b) => Math.abs(step - a) - Math.abs(step - b)) : indices;
  function separated(p, gap) {
    for (const i of handles) {
      const q = screen[i];
      if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 < gap * gap) return false;
    }
    return true;
  }
  for (const i of priority(steps)) {
    const p = screen[i];
    if (projected(p) && (!live || separated(p, 1))) handles.add(i);
  }
  for (const i of priority(ticks)) {
    const p = screen[i];
    if (projected(p) && separated(p, spacing)) handles.add(i);
  }
  return handles;
}

// A plain drag grabs only a visible handle. In whole-path mode, project
// onto each visible segment but always return a real, editable sample.
export function editPathHit(paths, x, y, step, radius = 9, anywhere = false) {
  let best = null,
    score = Infinity,
    keyed = false;
  function consider(path, i, distance, direct) {
    if (!(distance <= radius)) return;
    const key = direct && path.steps?.has(i) === true;
    // Give an actual key a one-pixel advantage over a tick. Do not boost
    // a long line just because it happens to end at a distant key.
    const rank = distance - Number(key);
    if (best && Math.abs(rank - score) < 1e-9) {
      if (key !== keyed ? !key : Math.abs(step - i) >= Math.abs(step - best.step)) return;
    } else if (rank > score) return;
    best = { path, step: i };
    score = rank;
    keyed = key;
  }
  for (const path of paths) {
    if (path.editable !== true) continue;
    const indices = anywhere ? path.screen.keys() : (path.handles ?? []);
    for (const i of indices) {
      const p = path.screen[i];
      if (!projected(p)) continue;
      consider(path, i, Math.hypot(x - p.x, y - p.y), true);
      if (!anywhere || (path.timing && !path.timing.connected(path.first + i))) continue;
      const a = path.screen[i - 1];
      if (!projected(a)) continue;
      const dx = p.x - a.x,
        dy = p.y - a.y;
      const length2 = dx * dx + dy * dy;
      if (!length2) continue;
      const u = ((x - a.x) * dx + (y - a.y) * dy) / length2;
      if (u <= 0 || u >= 1) continue;
      const distance = Math.hypot(x - a.x - u * dx, y - a.y - u * dy);
      if (u <= 0.5) consider(path, i - 1, distance, false);
      if (u >= 0.5) consider(path, i, distance, false);
    }
  }
  return best;
}
