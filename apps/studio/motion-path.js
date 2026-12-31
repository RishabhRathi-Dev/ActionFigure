import { Vector3 } from 'three';
import { massCenter } from './video-flight-fit.js';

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

export function jointPaths(frames, travel, selected, roles) {
  const paths = [];
  frames[0].joints.forEach((joint, index) => {
    if (selected < 0 ? !joint.foot : selected !== index) return;
    const left = (roles?.[index] ?? joint.name).startsWith('Left');
    paths.push({
      label: joint.name,
      color: selected < 0 ? (left ? 'var(--mint)' : 'var(--gold)') : 'var(--violet)',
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
