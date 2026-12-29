import { Quaternion, Vector3 } from 'three';
import { landmark } from './retarget.js';
import { isShotBoundary } from './video-cuts.js';

// A stationary camera and two reliable feet are required. A high step,
// crouch, isolated outlier or take cut during flight is not a complete jump.
export function detectJumps(frames, seconds, nominalDuration, { includeFlight = false } = {}) {
  if (
    !Array.isArray(frames) ||
    frames.length < 6 ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(nominalDuration) ||
    seconds <= 0 ||
    nominalDuration <= 0
  )
    return [];
  const dt = seconds / (frames.length - 1);
  const rows = frames.map((frame, i) => {
    const points = [11, 12, 23, 24, 27, 28].map((j) => landmark(frame?.image, j));
    // A tucked knee can briefly hide one ankle at the apex. Accept a
    // marginal detection only with a clear opposite ankle, both in view.
    if (!points.every((p) => p && Number.isFinite(p.y))) return null;
    if (!points.slice(0, 4).every((p) => (p.visibility ?? 1) >= 0.55)) return null;
    const feet = points.slice(4);
    const inView = feet.every((p) => p.y >= 0 && p.y <= 1 && (p.x ?? 0) >= 0 && (p.x ?? 0) <= 1);
    const minimum = inView && feet.some((p) => (p.visibility ?? 1) >= 0.75) ? 0.5 : 0.55;
    if (!feet.every((p) => (p.visibility ?? 1) >= minimum)) return null;
    const x = ((points[2].x ?? 0) + (points[3].x ?? 0)) / 2;
    const hip = (points[2].y + points[3].y) / 2;
    const shoulder = (points[0].y + points[1].y) / 2;
    const torso = hip - shoulder;
    if (!Number.isFinite(x) || !Number.isFinite(torso) || torso <= 0.035) return null;
    return { x, hip, shoulder, torso, left: points[4].y, right: points[5].y, cut: isShotBoundary(frames, i) };
  });
  // Both ankles and the torso must rise from the same ground pose. Check
  // raw image displacement and displacement after removing a centred zoom.
  // The second best frame on either side rejects isolated landmark glitches.
  const radius = Math.min(26, Math.ceil(0.75 / dt));
  function clearance(i, step) {
    const air = rows[i];
    let prior = air,
      best = 0,
      second = 0;
    for (let k = 1; k <= radius; ++k) {
      const at = i + step * k;
      const ground = rows[at];
      if (!ground || (step < 0 ? prior : ground).cut) break;
      // Never borrow ground across a cut, missing person or change of scale.
      const size = Math.max(prior.torso, ground.torso);
      if (
        size > 1.35 * Math.min(prior.torso, ground.torso) ||
        Math.abs(ground.hip - prior.hip) > 0.65 * size ||
        Math.abs(ground.x - prior.x) > 0.6 * size
      )
        break;
      prior = ground;
      const rise = (key) =>
        Math.min(
          (ground[key] - air[key]) / Math.max(air.torso, ground.torso),
          (ground[key] - 0.5) / ground.torso - (air[key] - 0.5) / air.torso,
        );
      const score = Math.min(
        rise('left') / 0.14,
        rise('right') / 0.14,
        rise('hip') / 0.1,
        rise('shoulder') / 0.08,
      );
      second = Math.max(second, Math.min(best, score));
      best = Math.max(best, score);
    }
    return second;
  }
  const high = rows.map((row, i) => {
    const before = row ? clearance(i, -1) : 0;
    return before > 1 ? Math.min(before, clearance(i, 1)) : 0;
  });
  const candidates = [];
  // Flight spans 2 v/g of the 7.74 v/g vertical jump reference. The
  // planner also reserves the entire crouch and recovery on each side.
  const flightFraction = 2 / 7.74;
  for (let i = 1; i < rows.length - 1; ) {
    if (!(high[i] > 1)) {
      ++i;
      continue;
    }
    const first = i;
    let score = 0;
    while (high[i] > 1) score = Math.max(score, high[i++]);
    const time = (i - first) * dt;
    // Brief, low-clearance fluctuations are common in alternating steps.
    if (i - first < 2 || time < 0.12 || time > 0.9 || (time < 0.2 && score < 2)) continue;
    const apex = ((first + i - 1) * dt) / 2;
    const estimate = (time / (nominalDuration * flightFraction)) ** 2;
    const lift = Math.round(100 * Math.min(1.5, Math.max(0.5, estimate))) / 100;
    const half = (nominalDuration * Math.sqrt(lift)) / 2;
    if (Math.min(apex, seconds - apex) < half * flightFraction + 1 / 60) continue;
    const event = includeFlight ? { apex, lift, clearanceSeconds: time } : { apex, lift };
    candidates.push({ event, start: apex - half, end: apex + half, score });
  }
  // Weighted interval scheduling keeps the strongest compatible set.
  // Manual marks bypass detection and remain subject to solver validation.
  candidates.sort((a, b) => a.end - b.end);
  const best = [{ score: 0 }];
  for (const candidate of candidates) {
    let lo = 0,
      hi = best.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (candidates[mid].end <= candidate.start) lo = mid + 1;
      else hi = mid;
    }
    const prior = best[lo];
    const score = prior.score + candidate.score;
    best.push(score > best.at(-1).score ? { score, prior, event: candidate.event } : best.at(-1));
  }
  const events = [];
  for (let node = best.at(-1); node.event; node = node.prior) events.push(node.event);
  return events.reverse();
}

// Forward kinematics preview for the measured pose before the worker
// refits supports. Conversion to Three.js uses (x,z,-y).
export function rawPose({ base, track }, index) {
  const parents = [];
  const joints = base.joints.map((j, i) => {
    const q = j.parent < 0 ? new Quaternion() : parents[j.parent].clone();
    const k = track.joints.indexOf(i);
    if (k >= 0) {
      const n = (index * track.joints.length + k) * 4;
      const r = track.rotations;
      q.multiply(new Quaternion(r[n], r[n + 2], -r[n + 1], r[n + 3]));
    }
    parents.push(q);
    return { ...j, p: j.p.clone() };
  });
  for (const [i, j] of joints.entries())
    if (j.parent >= 0) j.p.sub(base.joints[j.parent].p).applyQuaternion(parents[i]).add(joints[j.parent].p);
  const prop = base.prop && {
    ...base.prop,
    axis: base.prop.axis.clone().applyQuaternion(parents[base.prop.joint]).normalize(),
  };
  return { ...base, joints, prop };
}

// Playback holds the last time at or before the playhead. Scrubbing
// and jump selection choose the closest sample on the actual timeline.
export function recordingIndex({ times, count, rig }, seconds, nearest = true) {
  if (!times) {
    const frame = (seconds * (count - 1)) / rig.duration;
    return Math.min(count - 1, Math.max(0, nearest ? Math.ceil(frame - 0.5) : Math.floor(frame)));
  }
  let low = 0,
    high = count;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (times[mid] <= seconds) low = mid;
    else high = mid;
  }
  return nearest && high < count && times[high] - seconds < seconds - times[low] ? high : low;
}

export function recordingPose(sequence, index, target = false) {
  const { rig, count, width, samples } = sequence;
  if (!Number.isInteger(index) || index < 0 || index >= count)
    throw new Error('Recording frame out of range.');
  const start = index * width;
  const point = (j) => new Vector3().fromArray(samples, start + 8 + 7 * j + (target ? 3 : 0));
  const joints = rig.joints.map((j, i) => ({
    ...j,
    p: point(i),
    planted: j.foot && !!samples[start + 14 + i * 7],
  }));
  const prop = rig.prop && {
    ...rig.prop,
    axis: point(joints.length).sub(joints[rig.prop.joint].p).normalize(),
  };
  const stats = {
    force: samples[start + 3],
    contacts: samples[start + 4],
    error: samples[start + 5],
    slip: samples[start + 6],
  };
  return { ...rig, joints, prop, stats };
}

export const trackingLimit = 0.05;
export const slipLimit = 0.1;

export function assess(sequence, jumps) {
  const {
    samples,
    width,
    count,
    rig,
    peaks: [error, slip],
  } = sequence;
  const force = (i) => samples[i * width + 3];
  const supported = (i) => force(i) > 0 && samples[i * width + 4] > 0;
  const time = (i) => sequence.times?.[i] ?? (i * rig.duration) / (count - 1);
  // A full solver count includes contacts between displayed frames.
  const fullRate =
    Number.isInteger(sequence.supportedLandings) &&
    sequence.supportedLandings >= 0 &&
    sequence.supportedLandings <= jumps.length;
  let landed = fullRate ? sequence.supportedLandings : 0;
  if (!fullRate) {
    for (const [i, { apex }] of jumps.entries()) {
      const a = recordingIndex(sequence, apex);
      const lower = jumps[i - 1]?.apex ?? -1,
        upper = jumps[i + 1]?.apex ?? rig.duration;
      if (force(a) !== 0) continue;
      let left = a,
        right = a;
      // Never search outside the interval between neighbouring apices.
      // A failed landing cannot borrow support from another jump.
      while (left > 0 && time(left) > lower && !supported(left)) --left;
      while (right < count - 1 && time(right) <= upper && !supported(right)) ++right;
      if (supported(left) && supported(right) && time(left) > lower && time(right) <= upper) ++landed;
    }
  }
  const endSupported = supported(count - 1);
  const warning = error > trackingLimit || slip > slipLimit || landed !== jumps.length || !endSupported;
  const { trackingPeak, slipTime } = sequence;
  const where =
    error > trackingLimit && trackingPeak
      ? ' (' +
        (rig.joints[trackingPeak.point]?.name ?? 'prop') +
        ' at ' +
        trackingPeak.seconds.toFixed(2) +
        ' s)'
      : '';
  const when = slip > slipLimit && Number.isFinite(slipTime) ? ' at ' + slipTime.toFixed(2) + ' s' : '';
  const advice =
    landed !== jumps.length || !endSupported
      ? ' Check jump marks and foot contacts.'
      : ' Inspect fast movements or cuts. Try more smoothing or lower influence.';
  return {
    warning,
    endSupported,
    landed,
    message:
      (jumps.length ? landed + ' / ' + jumps.length + ' supported landings · ' : '') +
      (error * 1000).toFixed(1) +
      ' mm peak error' +
      where +
      ' · ' +
      (slip * 1000).toFixed(1) +
      ' mm/s slip' +
      when +
      (warning ? '.' + advice : ''),
  };
}
