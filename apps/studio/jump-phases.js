// Match Take's vertical interpolation. A single foot edit must not change
// the pelvis curve. Recognize a launch only when *all* pads share the same
// pair of adjacent keys, either riding the pelvis or all tucking above it.
export function flightSegments(groups, joints, cyclic = false) {
  const flights = new Map();
  const root = groups[0];
  if (root.length < 2) return flights;
  const pads = joints.flatMap((j, i) => (j.foot ? [groups[i]] : []));
  if (!pads.length || pads.some((track) => track.length < 2)) return flights;
  const low = (y) => Math.abs(y) <= 1e-6;
  const lookups = pads.map((track) => new Map(track.map((key, n) => [key.step, n])));
  for (let i = 0; i < root.length - Number(!cyclic); ++i) {
    const a = root[i],
      b = root[(i + 1) % root.length];
    const from = a.offset?.[1],
      to = b.offset?.[1];
    // A sampled jump already has a rise in its source. A tagged apex
    // can bring it down as well as up, keeping the measured leg pose.
    const sampled = !cyclic && !!a.flight !== !!b.flight && low(a.flight ? to : from);
    const rising = sampled ? !!b.flight : low(from) && to > 0.001;
    if (!sampled && !rising && !(low(to) && from > 0.001)) continue;
    let riding = true,
      tucked = true;
    for (const [n, track] of pads.entries()) {
      const k = lookups[n].get(a.step);
      const last = track[k + 1] ?? (cyclic ? track[0] : undefined);
      if (k === undefined || last?.step !== b.step) {
        riding = tucked = false;
        break;
      }
      const start = track[k].offset?.[1],
        end = last.offset?.[1];
      const contact = rising ? start : end,
        peak = rising ? end : start;
      if (!low(contact) || !low(contact - (rising ? from : to)) || (!sampled && !(peak > 0.001))) {
        riding = tucked = false;
        break;
      }
      const extra = peak - (rising ? to : from);
      // A tagged recording already supplies the flight. Each foot can
      // change its tuck while the existing root arc remains in effect.
      riding &&= sampled ? Number.isFinite(peak) : low(extra);
      tucked &&= extra > 0.001;
    }
    if (riding || tucked)
      flights.set(a.step, {
        end: b.step,
        delta: to - from,
        tucked,
        rising,
        sampled,
        world: tucked || sampled,
      });
  }
  return flights;
}

// The pelvis travels on a parabola. Ease the additional foot lift to zero
// relative speed and acceleration at takeoff, the apex and touchdown.
export function flightHeight(edge, a, b, t) {
  const rise = b - a;
  const arc = edge.rising ? t * (2 - t) : t * t;
  if (!edge.tucked && !edge.sampled) return a + rise * arc;
  const tuck = t ** 3 * (10 + t * (6 * t - 15));
  return a + edge.delta * arc + (rise - edge.delta) * tuck;
}

// Match the vertical velocity of the adjoining flight at contact. Limit
// the tangent to a monotone cubic when the author moves the crouch key.
export function contactSlopes(flights, time) {
  const slopes = new Map();
  for (const [start, { end, delta, tucked }] of flights) {
    if (!tucked) continue;
    slopes.set(delta > 0 ? start : end, (2 * delta) / (time(end) - time(start)));
  }
  return slopes;
}

// Derive the viewport shortcuts from the editable curves, so moving or
// deleting a key updates the landmarks without storing a second timeline.
export function jumpMoments(keys, joints, cyclic) {
  if (!keys?.length) return [];
  const groups = joints.map(() => []);
  for (const key of keys) groups[key.joint]?.push(key);
  for (const track of groups) track.sort((a, b) => a.step - b.step);
  const edges = flightSegments(groups, joints, cyclic);
  const root = groups[0];
  const at = (n) => root[cyclic ? (n + root.length) % root.length : n];
  const jumps = [];
  for (const [i, key] of root.entries()) {
    const up = edges.get(key.step);
    if (!up?.world || !up.rising) continue;
    const down = edges.get(up.end);
    if (!down?.world || down.rising) continue;
    const jump = {};
    if (at(i - 1)?.offset?.[1] < 0) jump.crouch = at(i - 1).step;
    jump.takeoff = key.step;
    jump.apex = up.end;
    jump.landing = down.end;
    if (at(i + 3)?.offset?.[1] < 0) {
      jump.absorb = at(i + 3).step;
      if (Math.abs(at(i + 4)?.offset?.[1]) <= 1e-6) jump.recover = at(i + 4).step;
    }
    jumps.push(jump);
  }
  return jumps;
}
