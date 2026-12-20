import { Quaternion, Vector3 } from 'three';
import { landmark } from './retarget.js';

// A stationary camera and two reliable feet are required. A high step,
// crouch, isolated outlier or take cut during flight is not a complete jump.
export function detectJumps(frames, seconds, nominalDuration) {
  if (frames.length < 3 || !(seconds > 0 && nominalDuration > 0)) return [];
  const dt = seconds / (frames.length - 1);
  const rows = frames.map(({ image }) => {
    const points = [11, 12, 23, 24, 27, 28].map((j) => landmark(image, j));
    if (!points.every((p) => p && (p.visibility ?? 1) >= 0.55 && Number.isFinite(p.y))) return null;
    const hip = (points[2].y + points[3].y) / 2;
    const torso = hip - (points[0].y + points[1].y) / 2;
    return torso > 0.035 ? { hip, torso, left: points[4].y, right: points[5].y } : null;
  });
  const events = [];
  // The tracker samples at most 30 Hz. Keep neighbourhoods bounded
  // even when callers provide an oversampled sequence.
  const radius = Math.min(26, Math.ceil(0.85 / dt));
  const high = rows.map((row, i) => {
    if (!row) return false;
    const span = rows.slice(Math.max(0, i - radius), i + radius + 1).filter(Boolean);
    const baseline = (key) =>
      span.map((p) => p[key]).sort((a, b) => a - b)[Math.floor(0.8 * (span.length - 1))];
    return (
      baseline('left') - row.left > 0.14 * row.torso &&
      baseline('right') - row.right > 0.14 * row.torso &&
      baseline('hip') - row.hip > 0.1 * row.torso
    );
  });
  for (let i = 1; i < rows.length - 1; ) {
    if (!high[i]) {
      ++i;
      continue;
    }
    const first = i;
    while (high[i]) ++i;
    if (i - first < 2 || !rows[first - 1] || !rows[i] || high[first - 1]) continue;
    const time = (i - first) * dt;
    if (time < 0.12 || time > 0.9) continue;
    const apex = ((first + i - 1) * dt) / 2;
    // Flight spans 2 v/g of the 7.74 v/g vertical jump reference.
    const lift = Math.min(1.5, Math.max(0.5, (time / ((nominalDuration * 2) / 7.74)) ** 2));
    events.push({ apex, lift: Math.round(lift * 100) / 100 });
  }
  return events;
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
  return { ...base, joints };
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
  const warning = error > 0.05 || slip > 0.1 || landed !== jumps.length || !supported(count - 1);
  return {
    warning,
    landed,
    message:
      (jumps.length ? landed + ' / ' + jumps.length + ' supported landings · ' : '') +
      (error * 1000).toFixed(1) +
      ' mm peak error · ' +
      (slip * 1000).toFixed(1) +
      ' mm/s slip' +
      (warning ? '. Check contacts, lower influence or adjust the jump marks.' : ''),
  };
}
