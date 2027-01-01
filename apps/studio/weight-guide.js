import { pressureArm, project } from './pose-balance.js';
import { recordingInterval } from './recording-limits.js';

// Estimate world velocity and acceleration over a short time window on
// either side of the playhead. The fit is exact for a quadratic trajectory
// on irregular clocks. Never estimate an impulse across a playback cut.
export function massMotion(points, step, clock) {
  const { count, duration, times, poseTimes, cyclic, first = 0, travel = 0, inPlace = false } = clock;
  const continuous = recordingInterval(clock);
  const period = count - 1;
  const center = points[step];
  if (!center || !(duration > 0) || period < 1) return;
  const at = (i) => (times ? times[first + i] : (i * duration) / period);
  function slope(direction) {
    let i = step;
    for (let n = 0; n < 12; n++) {
      const next = i + direction;
      if (!cyclic && !points[next]) break;
      const dt = direction * (at(next) - at(i));
      if (
        !continuous(dt) ||
        (poseTimes && !continuous(direction * (poseTimes[first + next] - poseTimes[first + i])))
      )
        break;
      if (n && Math.abs(at(next) - at(step)) > 0.05 + dt / 2) break;
      i = next;
    }
    if (i === step) return;
    const time = at(i) - at(step);
    const cycle = cyclic ? Math.floor(i / period) : 0;
    const delta = points[i - cycle * period].clone().sub(center);
    if (!inPlace) delta.x += cycle * travel;
    const speed = delta.multiplyScalar(1 / time);
    if (inPlace) speed.x += travel / duration;
    return { speed, dt: Math.abs(time) };
  }
  const a = slope(-1),
    b = slope(1);
  if (!a || !b) return a || b ? { velocity: (a ?? b).speed } : undefined;
  const span = a.dt + b.dt;
  return {
    velocity: a.speed.clone().lerp(b.speed, a.dt / span),
    acceleration: b.speed.sub(a.speed).multiplyScalar(2 / span),
  };
}

// Position of the ground reaction implied by the horizontal acceleration.
// This is a pressure estimate, not a force measurement. Keep the calculation
// in support coordinates, cancelling any Follow or root travel offset.
export function pressureGuide(center, acceleration, region, shift, gravity, stats) {
  if (!acceleration || !(gravity > 0) || !region.length) return;
  const level = region[0].y;
  if (region.some((p) => Math.abs(p.y - level) > 0.001) || center.y <= level) return;
  // At impact the vertical load need not equal body weight. Prefer the
  // simulated reaction when available. Suppress the estimate near lift-off,
  // where dividing by a tiny reaction amplifies even minor tracking noise.
  const load = stats ? stats.force / stats.mass : gravity + acceleration.y;
  if (!(load > gravity * 0.1) || !Number.isFinite(load)) return;
  const arm = pressureArm(center.y - level, load);
  const target = center.clone().addScaledVector(acceleration, -arm).setY(level);
  target.x -= shift;
  const nearest = project(region, target);
  const gap = nearest.distanceTo(target);
  nearest.x += shift;
  target.x += shift;
  return { target, nearest, gap };
}
