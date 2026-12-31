import { isolatedInversions, recoverCroppedStance } from './video-crop.js';
import { recoverRearReach, aimRearReach } from './video-reach.js';
import { detectJumps } from './recording.js';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { landmark } from './retarget.js';
import {
  jumpSample,
  jumpSupportSamples,
  maxRecordingJumps,
  maxRecordingSamples,
  maxRecordingSeconds,
} from './recording-limits.js';
import { possibleSubjectChange, shotCuts } from './video-cuts.js';
import { stabilizeContacts } from './video-contacts.js';
import { fresh } from './core.js';
import { markerMotion } from './video-marker.js';
import { elbowChains, refineElbows } from './video-elbows.js';
import { repairBodyCrossings } from './video-sides.js';
import { easeSwingDepth, fitAimDepth, liftProjection } from './video-aim.js';
import { cameraTravel } from './video-travel.js';
import { recoverProfileWalk } from './video-profile.js';
import { upperFrames } from './video-upper.js';
import { transferPerformance } from './video-transfer.js';
import { fitAirTuck } from './video-air-tuck.js';
import { settleFlightAngle } from './video-air-spin.js';
import { supportExchange } from './video-transfer-flight.js';
import { fitExchange } from './video-exchange-fit.js';
import { fitStanceHeight } from './video-stance-height.js';
import { fitQuadSupport, fitStance } from './video-stance-fit.js';
import { fitSupport } from './video-support-fit.js';
import { fitDepth } from './video-depth-fit.js';
import { inversion, inversionWindows, unwind } from './video-inversion.js';
import { fixedStanceScale } from './video-balance-scale.js';
import { landingRise, fitLandingLevel } from './video-landing-level.js';
import { fitInvertedFlight } from './video-inverted-flight.js';
import { fitSlowFlight } from './video-slow-flight.js';
import { fitFlight } from './video-flight-fit.js';
import { settleSpin } from './video-momentum.js';
import { correctVideoShot } from './video-correction.js';
import { recoverOcclusion, fallbackLimb, repairCrossings, repairArmCrossings } from './video-occlusion.js';
import { applyWeaponTrack, softenWeaponMarks } from './video-weapon.js';

// Camera coordinates in Three: +X right, +Y up, +Z towards the camera.
// These indices describe the stock human only. Never guess the topology
// of an edited rig from its display names.
const landmarks = [
  [8, 11, 0.6],
  [9, 13, 0.5],
  [10, 15, 1],
  [17, 12, 0.6],
  [18, 14, 0.5],
  [19, 16, 1],
  [3, 23, 0.25],
  [4, 25, 0.5],
  [5, 27, 1],
  [12, 24, 0.25],
  [13, 26, 0.5],
  [14, 28, 1],
];
const segments = [
  [1, [23, 24], [11, 12]],
  [3, [24], [23]],
  [8, [12], [11]],
  [4, [23], [25]],
  [5, [25], [27]],
  [13, [24], [26]],
  [14, [26], [28]],
  [9, [11], [13]],
  [10, [13], [15]],
  [18, [12], [14]],
  [19, [14], [16]],
  [21, [11, 12], [7, 8]],
  [23, [7, 8], [0]],
  [7, [29], [31]],
  [16, [30], [32]],
  [11, [15], [17, 19]],
  [20, [16], [18, 20]],
];
const axes = [1, 3, 4, 5, 8, 9, 10, 13, 14, 18, 19];
const shared = { 2: 1, 12: 3, 17: 8 };
// A transverse observation spans both sides of the skeleton. The
// measured chest-to-ear direction similarly spans both neck links.
const otherHalf = { 1: 2, 3: 12, 8: 17, 21: 22 };
const sign = (j) => (j === 12 || j === 17 ? -1 : 1);
const unit = (v) => (v && v.lengthSq() > 1e-10 ? v.normalize() : null);
const clamp = MathUtils.clamp;
const vec = () => new Vector3();
const mean = (a, b) => (a && b ? a.clone().lerp(b, 0.5) : null);
const delta = (a, b) => (a && b ? b.clone().sub(a) : null);
function read(points, key, aspect) {
  const p = landmark(points, key);
  if (
    !p ||
    p.visibility === 0 ||
    ![p.x, p.y, p.z, p.visibility ?? 1].every(Number.isFinite) ||
    Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) > 10
  )
    return null;
  return new Vector3(p.x * aspect, -p.y, -p.z);
}
function visibility(frame, key) {
  const p = landmark(frame.image, key);
  if (!p || !Number.isFinite(p.x + p.y + (p.visibility ?? 1))) return 0;
  const inside = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  return clamp(p.visibility ?? 1, 0, 1) * (inside ? 1 : 0.15);
}
function centre(points, ids) {
  return ids.length === 1 ? points[ids[0]] : mean(points[ids[0]], points[ids[1]]);
}
const keys = [
  0, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
];

function observations(frame, aspect) {
  const image = [],
    world = [];
  for (const k of keys) {
    image[k] = read(frame.image, k, aspect);
    world[k] = read(frame.world, k, 1);
  }
  return { image, world, hip: mean(image[23], image[24]) };
}

// One measured spine direction and two rigid transverse axes. Sharing the
// axes prevents the shoulders or hips folding together during a turn.
function forward(p, d, length, bones) {
  p[0].set(0, 0, 0);
  for (let j = 1; j < bones.length; j++)
    p[j].copy(p[bones[j].parent]).addScaledVector(d[shared[j] ?? j], sign(j) * length[j]);
}

// Pitch is bounded on the unit sphere. Simply normalizing a vector
// after clipping its Y component can point a foreshortened toe straight
// into the floor. The hip line supplies heading through end-on views.
function orientFoot(axis, hips, pitch) {
  const y = clamp(pitch, -0.35, 0.45);
  if (Math.hypot(axis.x, axis.z) < 1e-4) axis.set(-hips.z, 0, hips.x);
  axis.y = 0;
  if (!unit(axis)) axis.set(0, 0, 1);
  axis.multiplyScalar(Math.sqrt(1 - y * y)).setY(y);
}

function measure(frame, aspect, length, dir) {
  if (!frame?.image || !frame.world) return null;
  const { image, world, hip } = observations(frame, aspect);
  if (!hip || !image[11] || !image[12]) return null;
  const chest = mean(image[11], image[12]);
  const height = chest.clone().sub(hip).setZ(0).length();
  if (height < 0.025) return null;
  const scale = height / (length[1] + length[2]);
  for (const [joint, from, to] of segments) {
    const v = unit(delta(centre(world, from), centre(world, to)));
    const screen = delta(centre(image, from), centre(image, to));
    if (v && screen) {
      // Image coordinates retain the measured strike direction even
      // when the depth estimator foreshortens the forearm.
      const dist = (length[joint] + (length[otherHalf[joint]] ?? 0)) * scale;
      const weight = 0.62;
      const size = clamp(Math.hypot(screen.x, screen.y) / dist, 0.05, 1);
      screen.z = 0;
      if (unit(screen)) {
        const projection = 0.55 * Math.hypot(v.x, v.y) + 0.45 * size;
        v.x = MathUtils.lerp(v.x, screen.x * projection, weight);
        v.y = MathUtils.lerp(v.y, screen.y * projection, weight);
      }
    }
    if (!unit(v)) {
      if (joint === 1 || joint === 3 || joint === 8) return null;
      if (joint === 21) dir[joint].copy(dir[1]);
      else if (joint === 23 || joint === 7 || joint === 16) {
        if (!unit(dir[joint].crossVectors(joint === 23 ? dir[8] : dir[3], dir[1]))) dir[joint].set(0, 0, 1);
      } else if (joint === 11 || joint === 20) dir[joint].copy(dir[joint - 1]);
      else if (!fallbackLimb(dir, joint, screen)) return null;
    } else dir[joint].copy(v);
  }
  for (const j of [6, 15]) {
    dir[j].set(0, -1, 0);
    // MediaPipe heel → toe has a downward pitch even on a flat sole.
    orientFoot(dir[j + 1], dir[3], dir[j + 1].y + 0.22);
  }
  dir[22].copy(dir[21]);
  return { hip, image, height };
}

function targets(frame, image, hip) {
  const points = [];
  for (const [joint, k, weight] of landmarks) {
    const confidence = visibility(frame, k);
    if (!image[k] || confidence < 0.2) continue;
    points.push({ joint, v: image[k].clone().sub(hip).setZ(0), weight: weight * confidence });
  }
  return points;
}

// Weighted weak-perspective fit with a penalty on moving away from the
// inferred 3D directions. Projection onto unit vectors after every update
// enforces bone lengths. Compute the gradients along the actual parent path.
function fit(p, dir, length, bones, points, scale) {
  const prior = dir.map((v) => v.clone()),
    gradient = dir.map(vec);
  const gain = new Float64Array(dir.length);
  const penalty = new Float64Array(dir.length).fill(0.039);
  penalty[1] = 0.16;
  for (const t of points) {
    // A clearly visible wrist is a stronger constraint on a strike than
    // inferred forearm depth. Keep the 3D prior through poor observations.
    if (t.joint === 10 || t.joint === 19)
      penalty[t.joint - 1] = penalty[t.joint] = MathUtils.lerp(
        0.039,
        0.006,
        MathUtils.smoothstep(t.weight, 0.45, 0.9),
      );
    t.v.divideScalar(scale);
    t.path = [];
    for (let j = t.joint; j > 0; j = bones[j].parent) {
      const axis = shared[j] ?? j;
      const prev = t.path.find((x) => x.axis === axis);
      if (prev) prev.arm += length[j] * sign(j);
      else t.path.push({ axis, arm: length[j] * sign(j) });
    }
    for (const { axis, arm } of t.path) gain[axis] += t.weight * arm * arm;
  }
  const error = vec();
  for (let k = 0; k < 15; k++) {
    forward(p, dir, length, bones);
    for (const j of axes) gradient[j].set(0, 0, 0);
    for (const { joint, v, weight, path } of points) {
      error.subVectors(v, p[joint]).setZ(0);
      for (const { axis, arm } of path) gradient[axis].addScaledVector(error, weight * arm);
    }
    for (const j of axes) {
      const priorWeight = penalty[j];
      gradient[j].addScaledVector(error.subVectors(prior[j], dir[j]), priorWeight);
      dir[j].addScaledVector(gradient[j], 0.36 / (priorWeight + gain[j]));
      if (!unit(dir[j])) dir[j].copy(prior[j]);
    }
  }
}

// Interpolate missing frames only inside this shot. Apply a centred filter
// in seconds, never shift event timing with a causal lag.
function fill(values, stride, start, end, valid) {
  let last = -1;
  for (let i = start; i <= end; i++) {
    if (i !== end && !valid[i]) continue;
    if (i === end && last < 0)
      throw new Error('No usable full-body pose in this shot. Trim the range or track a clearer view.');
    const a = last < 0 ? i : last,
      b = i === end ? a : i;
    for (let t = last < 0 ? start : last + 1; t < i; t++) {
      const f = a === b ? 0 : (t - a) / (b - a);
      for (let j = 0; j < stride; j++)
        values[t * stride + j] = MathUtils.lerp(values[a * stride + j], values[b * stride + j], f);
    }
    last = i;
  }
}
function average(series, stride, offset, i, start, end, sigma) {
  if (sigma < 0.2) return series[i * stride + offset];
  const radius = Math.ceil(2.5 * sigma);
  let sum = 0,
    w = 0;
  for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
    const weight = Math.exp(-0.5 * ((j - i) / sigma) ** 2);
    sum += series[j * stride + offset] * weight;
    w += weight;
  }
  return sum / w;
}

function readAxis(data, stride, i, j, axis, hips, start, end, sigma) {
  const offset = 3 * j;
  for (let k = 0; k < 3; k++) axis.setComponent(k, average(data, stride, offset + k, i, start, end, sigma));
  // Opposing toe directions can cancel in XZ. Preserve the measured
  // pitch before normalization, then smooth the heading around Y only.
  if (j === 7 || j === 16) return orientFoot(axis, hips, axis.y);
  // Exactly opposite directions can cancel at the middle of a gap.
  if (!unit(axis) && !unit(axis.fromArray(data, i * stride + offset)))
    axis.fromArray(data, (i > start ? i - 1 : i + 1) * stride + offset).normalize();
}
// Reject isolated direction reversals only when the two neighbouring
// samples agree. A sustained reversal during a swing must remain intact.
function rejectSpikes(data, stride, start, end, valid) {
  const a = vec(),
    b = vec(),
    c = vec();
  for (let i = start + 1; i + 1 < end; i++) {
    if (!valid[i - 1] || !valid[i] || !valid[i + 1]) continue;
    for (const [joint] of segments) {
      const offset = i * stride + joint * 3;
      a.fromArray(data, offset - stride);
      b.fromArray(data, offset);
      c.fromArray(data, offset + stride);
      if (a.dot(c) > 0.9 && a.dot(b) < -0.25 && b.dot(c) < -0.25) a.add(c).normalize().toArray(data, offset);
    }
  }
}

// A video detector can carry the preceding subject across the first
// frame of a hard cut, then lose the track before acquiring the new pose.
function staleStart(frames, start, end, aspect) {
  if (end - start < 5 || !frames[start]?.image || frames[start + 1]?.image) return false;
  const a = observations(frames[start], aspect).hip;
  const b = frames[start + 2]?.image && observations(frames[start + 2], aspect).hip;
  const c = frames[start + 3]?.image && observations(frames[start + 3], aspect).hip;
  if (!a || !b || !c) return false;
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  return d(a, b) > Math.max(0.12, 6 * d(b, c));
}

// A depth sign change can send the wrist through the body in one
// sample despite negligible screen motion. Spread large angular jumps
// over neighbouring samples on the unit sphere. Alternating order
// avoids a causal delay and never changes a segment's length.
function softenTurns(data, stride, start, end, rate, channels, tracked = false) {
  const a = vec(),
    b = vec(),
    q = new Quaternion(),
    identity = new Quaternion();
  for (const [j, speed, toe] of channels) {
    const limit = speed / rate;
    if (limit >= Math.PI) continue;
    const threshold = Math.cos(limit);
    const passes = toe ? 8 : tracked ? 13 : 4;
    for (let pass = 0; pass < passes; pass++) {
      let changed = false;
      for (let k = 1; k < end - start; k++) {
        const i = pass % 2 ? end - k : start + k;
        const offset = i * stride + j * 3;
        a.fromArray(data, offset - stride);
        b.fromArray(data, offset);
        if (toe) {
          // A 3D shortest arc between opposite toes can run through
          // vertical. Projecting it back onto the sole flips the foot.
          const yaw = Math.atan2(a.z * b.x - a.x * b.z, a.x * b.x + a.z * b.z);
          if (Math.abs(yaw) <= limit) continue;
          const half = 0.25 * (yaw - Math.sign(yaw) * limit);
          q.set(0, Math.sin(half), 0, Math.cos(half));
          a.applyQuaternion(q).toArray(data, offset - stride);
          b.applyQuaternion(q.invert()).toArray(data, offset);
          changed = true;
          continue;
        }
        const dot = a.dot(b);
        if (dot >= threshold) continue;
        const turn = Math.acos(clamp(dot, -1, 1));
        // Alternating corrections can leave a small residual on the
        // preceding edge. Finish free weapon runs in time order while
        // keeping each already-limited direction fixed.
        if (tracked && pass === passes - 1) {
          q.setFromUnitVectors(a.normalize(), b.normalize()).slerp(identity, 1 - limit / turn);
          a.applyQuaternion(q).toArray(data, offset);
          continue;
        }
        q.setFromUnitVectors(a.normalize(), b.normalize()).slerp(identity, 0.5 + (0.5 * limit) / turn);
        a.applyQuaternion(q).toArray(data, offset - stride);
        b.applyQuaternion(q.invert()).toArray(data, offset);
        changed = true;
      }
      if (!changed) break;
    }
  }
}
const turnLimits = segments.map(([j]) => [
  j,
  [1, 3, 8].includes(j) ? 10 : [4, 5, 13, 14].includes(j) ? 14 : [7, 16].includes(j) ? 16 : 20,
  j === 7 || j === 16,
]);

function weaponDirection(frame, dir, p, grip, reach) {
  if (grip === 'forearm') return dir[19];
  const between = delta(p[20], p[11]);
  if (grip === 'both') return unit(between) ?? dir[19];
  // A closed fist grips the handle across the palm, from the little
  // finger towards the thumb. Remove the component along the fingers.
  const aim = dir[19].clone();
  if (frame?.world && Math.min(visibility(frame, 18), visibility(frame, 22)) >= 0.4) {
    const across = delta(read(frame.world, 18, 1), read(frame.world, 22, 1));
    if (across) {
      across.addScaledVector(dir[20], -across.dot(dir[20]));
      if (across.length() > 0.008) aim.copy(across).normalize();
    }
  }
  if (grip === 'adaptive') {
    const d = between.length();
    const weight = MathUtils.smoothstep(d, 0.04, 0.12) * (1 - MathUtils.smoothstep(d, reach * 0.68, reach));
    aim.lerp(between.normalize(), weight);
  }
  return unit(aim) ?? dir[19];
}
function qualityReport(count, missed, cropped, hands, errors, shots) {
  const typical = errors.length ? errors.sort((a, b) => a - b)[Math.floor(errors.length / 2)] : Infinity;
  const warning = missed > 0 || cropped > 0 || hands > 0 || typical > 0.2 || shots > 1;
  const parts = ['Video motion · estimated depth'];
  if (shots > 1) parts.push('Split at cuts before exporting');
  if (Number.isFinite(typical))
    parts.push('Median wrist offset ' + Math.round(typical * 100) + '% of torso length');
  if (hands) parts.push('Hand uncertain ' + Math.ceil((100 * hands) / count) + '%');
  if (cropped) parts.push('Feet uncertain ' + Math.ceil((100 * cropped) / count) + '%');
  if (missed) parts.push(missed + ' missing poses filled');
  return { message: parts.join(' · '), warning, missed, cropped, hands, typical };
}

// All rigs use the same measured performer. Resolve occlusions, grip and
// flight on that skeleton, then solve contacts on the actual destination.
export function videoMotion(core, source, frames, options = {}) {
  const {
    aspect,
    seconds,
    smoothing = 0.35,
    jumps,
    grip = 'rig',
    depth = true,
    physics = true,
    mode = 'body',
    joint,
    markerHeight,
    relative = false,
    loop = false,
    partialTravel = false,
    profileWalk = true,
    camera = 'auto',
    easeTurns = true,
    forelegs = 'steps',
  } = options;
  const marker = mode === 'side' || mode === 'front';
  if (
    !['body', 'upper', 'side', 'front'].includes(mode) ||
    typeof relative !== 'boolean' ||
    typeof loop !== 'boolean' ||
    typeof partialTravel !== 'boolean' ||
    typeof profileWalk !== 'boolean' ||
    typeof easeTurns !== 'boolean' ||
    !['auto', 'fixed', 'follow'].includes(camera) ||
    !Array.isArray(frames) ||
    frames.length < 2 ||
    frames.length > maxRecordingSamples ||
    !Number.isFinite(aspect) ||
    aspect < 0.05 ||
    aspect > 20 ||
    !Number.isFinite(seconds) ||
    seconds < 0.2 ||
    seconds > maxRecordingSeconds ||
    (jumps !== undefined &&
      (!Array.isArray(jumps) ||
        jumps.length > maxRecordingJumps ||
        !jumps.every((mark) => Number.isFinite(mark?.apex) && Number.isFinite(mark.lift ?? 1)))) ||
    !(Number.isFinite(smoothing) && smoothing >= 0 && smoothing <= 1) ||
    typeof physics !== 'boolean' ||
    typeof depth !== 'boolean' ||
    !['steps', 'arms'].includes(forelegs) ||
    !(
      marker ? ['rig', 'marker'] : ['rig', 'track', 'track-reverse', 'hand', 'adaptive', 'both', 'forearm']
    ).includes(grip)
  )
    throw new Error('Invalid video motion settings.');
  const edges = [0, ...shotCuts(frames), frames.length];
  const count = frames.length,
    dt = seconds / (count - 1),
    rate = Math.min(30, 1 / dt);
  const settings = {
    core,
    source,
    aspect,
    seconds,
    smoothing,
    jumps,
    grip,
    depth,
    physics,
    mode,
    joint,
    markerHeight,
    relative,
    loop,
    partialTravel,
    profileWalk,
    camera,
    easeTurns,
    forelegs,
    marker,
    edges,
    count,
    dt,
    rate,
  };
  if (mode === 'body' && physics && jumps === undefined && !loop && 1 / dt <= 36) {
    const turns = [];
    let shot = 1;
    for (const { start, end } of inversionWindows(frames, aspect, rate)) {
      while (edges[shot] <= start) ++shot;
      if (edges[shot] < end) continue;
      const turn = inversion(frames, aspect, start, end, rate);
      if (turn) turns.push({ ...turn, shot });
    }
    if (turns.length) {
      // Solve the limbs in a co-rotating frame. Restore the complete
      // rotation about the loaded mass centre only after the target
      // rig has its own lengths, contacts, accessories and masses.
      const local = frames.slice();
      for (const turn of turns) unwind(local, aspect, turn);
      if (turns.length === 1 && edges.length === 2 && camera !== 'follow') {
        const turn = turns[0];
        turn.height = landingRise(frames, aspect, rate, turn.first, turn.last);
      }
      const raw = resolveShotBank({ ...settings, physics: false }, frames);
      const balanced = resolveShotBank(
        { ...settings, observations: frames },
        local,
        turns,
        raw.track.positions,
      );
      if (balanced) return balanced;
      // A large rig can have insufficient time to clear the ground.
      // A failed fit must never publish a partially unrolled take.
      const fallback = resolveShotBank(settings, frames);
      fallback.quality.warning = true;
      fallback.quality.message += ' · Review rotation and floor clearance';
      return fallback;
    }
  }
  return resolveShotBank(settings, frames);
}

function resolveShotBank(settings, frames, turns = [], originalBank) {
  const {
    core,
    source,
    aspect,
    seconds,
    smoothing,
    jumps,
    grip,
    depth,
    physics,
    mode,
    joint,
    markerHeight,
    relative,
    loop,
    partialTravel,
    profileWalk,
    camera,
    easeTurns,
    forelegs,
    marker,
    edges,
    count,
    dt,
    rate,
  } = settings;
  const take = core.load({ ...source, keys: [], travel: false, speed: 1 });
  const rig = core.stance(take.physics?.load);
  const direct = marker || (take.species === 0 && !take.design);
  if (mode === 'upper') frames = upperFrames(frames, aspect);
  let performer = rig;
  if (!direct) {
    // The reference is independent of the destination's muscle attachments,
    // edits and driver count. Restore the destination before any solve.
    try {
      core.load({ ...fresh(), acting: !!rig.prop });
      performer = core.stance();
    } finally {
      core.load(take);
    }
  }
  const original = frames;
  if (mode === 'body')
    frames = repairBodyCrossings(frames, edges, rate, aspect, !!rig.prop && grip.startsWith('track'));
  const relabelled = frames !== original;
  if (!marker) frames = repairArmCrossings(frames, edges, rate, aspect);
  if (mode === 'body') frames = repairCrossings(frames, edges, rate, aspect);
  const measured = marker
    ? markerMotion(rig, frames, {
        mode,
        joint,
        markerHeight,
        aspect,
        seconds,
        edges,
        smoothing,
        relative,
        jumps,
        grip,
        partialTravel,
      })
    : performerMotion(performer, frames, {
        upper: mode === 'upper',
        profileWalk: mode === 'body' && profileWalk,
        loop,
        partialTravel,
        aspect,
        seconds,
        smoothing,
        jumps,
        grip,
        depth,
        edges,
      });
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const template = (!direct || take.design) && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  const positions = direct
    ? measured.positions
    : transferPerformance({
        rig,
        take,
        performer,
        template,
        measured: measured.positions,
        frames: mode === 'body' ? frames : undefined,
        aspect,
        edges,
        grip,
        forelegs,
        smoothing: easeTurns ? smoothing : 0,
        fixedBase: mode === 'upper' && !partialTravel,
        rate,
      });
  const chains = marker ? [] : elbowChains(rig, roles, grip);
  if (chains.length)
    for (let shot = 1; shot < edges.length; shot++)
      refineElbows({
        frames,
        aspect,
        positions,
        stride,
        start: edges[shot - 1],
        end: edges[shot],
        rate,
        chains,
      });
  // A nearly antiparallel link can change the inferred socket twist
  // abruptly. Smooth only inferred rig grips, never a marked direction.
  if (!direct && rig.prop && grip === 'rig' && smoothing > 0)
    for (let shot = 1; shot < edges.length; shot++)
      softenTurns(positions, stride, edges[shot - 1], edges[shot], rate, [[rig.joints.length, 16]]);
  rig.duration = seconds;
  rig.travel = 0;
  for (const joint of rig.joints) joint.planted = false;
  const { quality, times, recovered, weaponFrames } = measured;
  if (relabelled) {
    quality.message += ' · Check estimated left/right labels';
    quality.warning = true;
  }
  if (!direct) quality.message = quality.message.replace('Median wrist offset', 'Source wrist offset');
  const travel = [];
  if (mode === 'body' && (camera === 'follow' || (!loop && camera === 'auto'))) {
    for (let shot = 1; shot < edges.length; shot++) {
      const start = edges[shot - 1],
        end = edges[shot];
      travel[shot] = cameraTravel({ frames, start, end, stride, positions, rig, rate: 1 / dt }, camera);
    }
    if (travel.some((v) => v?.limited)) {
      quality.warning = true;
      quality.message += ' · Trim the shot for safe camera travel';
    }
    if (travel.some((v) => v?.steps)) {
      quality.message += ' · Camera travel estimated';
    }
  }
  const working = physics ? positions.slice() : undefined;
  const before = originalBank ?? working;
  let nextTurn = 0,
    landing;
  const correction = {
    ticks: 0,
    normalImpulse: 0,
    maxCorrection: 0,
    plants: 0,
    supportSamples: 0,
    depthPairs: 0,
    flights: 0,
    slowFlights: 0,
    inversions: 0,
    extended: 0,
    spins: 0,
  };
  if (physics) {
    const masses = core.mocapMasses();
    let review;
    const onDepthSlip = (index, distance) => {
      if (!review || distance > review.distance) review = { index, distance };
    };
    let fallbacks = 0;
    for (let shot = 1; shot < edges.length; ++shot) {
      const start = edges[shot - 1],
        end = edges[shot];
      const input = {
        frames,
        aspect,
        positions,
        stride,
        start,
        end,
        rate,
        rig,
        mode,
        grip,
        travel: travel[shot],
        marker: marker && grip !== 'marker' ? joint : undefined,
        markerHeight,
        landmarks: take.species >= 2 && forelegs === 'steps' ? [27, 28, 28, 27] : undefined,
      };
      const { adjusted, plants, result, fallback, pivotFallback } = correctVideoShot(
        core,
        input,
        working,
        dt,
      );
      if (fallback || pivotFallback) ++fallbacks;
      // Work on one complete native solution at a time. The UI can
      // still overlay the untouched capture from the separate before bank.
      const friction = take.physics?.friction ?? 0.8;
      let reviewDepth;
      const fit = {
        ...input,
        deferDepthReview(rank) {
          reviewDepth = rank;
        },
        rate: 1 / dt,
        forelegs,
        loop,
        depth,
        masses,
        friction,
        strength: 1,
        onDepthSlip,
      };
      const support = fitSupport({ ...fit, strength: Math.min(1, friction / 0.8) });
      correction.depthPairs += fitDepth(fit, support);
      const flight = fitFlight({
        ...fit,
        onFlight(first, last) {
          if (mode === 'body' && settleSpin(fit, first, last)) correction.spins++;
        },
      });
      correction.supportSamples += support.corrected;
      correction.flights += flight.corrected;
      if (jumps === undefined) correction.slowFlights += fitSlowFlight(fit);
      if (
        !turns.length &&
        jumps === undefined &&
        !loop &&
        mode === 'body' &&
        camera !== 'follow' &&
        !travel[shot] &&
        !flight.corrected &&
        !measured.stationary?.has(start)
      ) {
        const exchange = supportExchange(fit);
        if (exchange && fitExchange(fit, exchange)) correction.flights++;
      }
      if (
        !turns.length &&
        jumps === undefined &&
        camera !== 'follow' &&
        !travel[shot] &&
        measured.stationary?.has(start)
      ) {
        correction.supportSamples += fitStance(fit);
        correction.supportSamples += fitStanceHeight(fit);
      }
      if (!turns.length && jumps === undefined && camera !== 'follow' && !flight.corrected) {
        correction.supportSamples += fitQuadSupport(
          fit,
          measured.stationary?.has(start) ? undefined : support,
        );
      }
      while (turns[nextTurn]?.shot === shot) {
        const i = nextTurn++;
        const turn = turns[i];
        const previous = turns[i - 1],
          next = turns[i + 1];
        const low = previous?.shot === shot ? Math.floor((previous.last + turn.first) / 2) + 1 : start;
        const high = next?.shot === shot ? Math.floor((turn.last + next.first) / 2) + 1 : end;
        const arc = fitInvertedFlight({ ...fit, start: low, end: high }, turn);
        if (!arc) return;
        const measuredFit = { ...fit, frames: settings.observations };
        const balanced = settleFlightAngle(fit, arc);
        if (fitAirTuck(measuredFit, arc) || balanced) correction.spins++;
        if (turn.height && arc.first === turn.first && arc.last === turn.last)
          landing = fitLandingLevel(measuredFit, arc, turn.height);
        if (arc.first !== turn.first || arc.last !== turn.last) correction.extended++;
        correction.inversions++;
      }
      reviewDepth?.();
      correction.plants += plants;
      correction.ticks += result.ticks;
      correction.normalImpulse += result.normalImpulse;
      correction.maxCorrection = Math.max(correction.maxCorrection, result.maxCorrection);
      // The native metric starts after turn fitting. Also measure the
      // final joints against the original saved before this correction.
      if (mode === 'body' || flight.corrected) {
        for (let row = start * stride; row < end * stride; row += stride)
          for (let j = row; j < row + rig.joints.length * 3; j += 3) {
            const distance = Math.hypot(
              positions[j] - before[j],
              positions[j + 1] - before[j + 1],
              positions[j + 2] - before[j + 2],
            );
            correction.maxCorrection = Math.max(correction.maxCorrection, distance);
          }
      }
      if (adjusted || ((mode === 'body' || flight.corrected) && rig.prop)) {
        // Include the depth adjustment in the prop-centre error report.
        const offset = 3 * rig.prop.joint;
        const half = rig.prop.length / 2;
        const delta = (row, k) =>
          positions[row + offset + k] -
          before[row + offset + k] +
          half * (positions[row + stride - 3 + k] - before[row + stride - 3 + k]);
        for (let row = start * stride; row < end * stride; row += stride)
          correction.maxCorrection = Math.max(
            correction.maxCorrection,
            Math.hypot(delta(row, 0), delta(row, 1), delta(row, 2)),
          );
      }
    }
    quality.message += ' · Physics corrected';
    if (correction.supportSamples || correction.depthPairs) quality.message += ' · Contacts refined';
    if (correction.flights || correction.spins) quality.message += ' · Flight balanced';
    if (correction.slowFlights) quality.message += ' · Estimated slow-motion flight';
    if (correction.inversions) quality.message += ' · Aerial rotation';
    if (landing) {
      quality.warning = true;
      quality.message += ' · Estimated landing level +' + Math.round(landing.height * 1000) + ' mm';
    }
    if (correction.extended) {
      quality.warning = true;
      quality.message += ' · Extended flight for rig clearance';
    }
    if (review) {
      quality.warning = true;
      quality.message += ' · Check foot depth at ' + times[review.index].toFixed(2) + ' s';
    }
    if (fallbacks)
      quality.message += ' · Standard paw fit on ' + fallbacks + (fallbacks === 1 ? ' shot' : ' shots');
  }
  if (rig.prop && grip !== 'marker')
    quality.message += grip.startsWith('track')
      ? ' · Weapon tracked ' + Math.round((100 * weaponFrames) / count) + '%, rest estimated'
      : ' · Weapon tracking off';
  if (!positions.every(Number.isFinite)) throw new Error('Invalid video poses. Check tracking and trim.');
  return {
    roles,
    landing,
    mode,
    loop,
    sourceMotion: true,
    tracked: true,
    take,
    rig,
    count,
    times,
    track: { positions },
    quality,
    before,
    correction: physics ? correction : undefined,
    recovered,
    weaponFrames,
  };
}

function performerMotion(
  rig,
  frames,
  { aspect, seconds, smoothing, jumps, grip, depth, edges, upper, partialTravel, profileWalk, loop },
) {
  const bones = rig.joints;
  if (bones.length !== 24 || bones[20].name !== 'Right hand' || bones[23].name !== 'Face')
    throw new Error('Video motion requires the human skeleton.');
  const nominalDuration = rig.duration;
  const count = frames.length,
    dt = seconds / (count - 1),
    rate = Math.min(30, 1 / dt);
  const length = bones.map((b, i) => (i ? b.p.distanceTo(bones[b.parent].p) : 0));
  const p = bones.map(vec),
    dir = bones.map(vec);
  const stride = (bones.length + Number(!!rig.prop)) * 3;
  const positions = new Float32Array(count * stride),
    axisData = new Float32Array(count * stride);
  const valid = new Uint8Array(count),
    centres = new Float64Array(3 * count);
  const times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  const stationary = new Set();
  const anchors = new Float64Array(3 * count);
  const marks =
    jumps ?? (upper ? [] : detectJumps(frames, seconds, nominalDuration, { includeFlight: true }));
  const bySample = new Map();
  for (const mark of marks) {
    if (mark.apex > 0 && mark.apex < seconds) bySample.set(jumpSample(mark.apex, dt), mark);
  }
  const flight = new Float32Array(count);
  let inferredStance = 0;
  let missed = 0,
    cropped = 0,
    hands = 0;
  const errors = [];
  const assisted = { count: 0, left: 0, right: 0 };
  let recovered = 0,
    aimed = 0,
    weaponFrames = 0;
  const tracking = grip.startsWith('track');
  const sigma = rate * smoothing * 0.105;
  for (let shot = 1; shot < edges.length; shot++) {
    const start = edges[shot - 1],
      end = edges[shot];
    const scales = [];
    const rejected = isolatedInversions(frames, start, end, rate);
    const stale = staleStart(frames, start, end, aspect);
    for (let i = start; i < end; i++) {
      const frame = frames[i];
      const seen = rejected[i - start] || (stale && i === start) ? null : measure(frame, aspect, length, dir);
      if (!seen) {
        missed++;
        continue;
      }
      const { hip, image, height } = seen;
      const measurements = targets(frame, image, hip);
      forward(p, dir, length, bones);
      let num = 0,
        den = 0;
      for (const { joint, v, weight } of measurements) {
        const a = p[joint];
        num += weight * (v.x * a.x + v.y * a.y);
        den += weight * (a.x * a.x + a.y * a.y);
      }
      const s = num / den;
      if (!(Number.isFinite(s) && s > 0.04 && s < 6)) {
        missed++;
        continue;
      }
      valid[i] = 1;
      centres[3 * i] = hip.x - aspect / 2;
      centres[3 * i + 1] = hip.y + 0.5;
      centres[3 * i + 2] = s;
      scales.push(s);
      if (Math.min(visibility(frame, 27), visibility(frame, 28)) < 0.55) cropped++;
      if (Math.min(visibility(frame, 15), visibility(frame, 16)) < 0.55) hands++;
      for (let j = 1; j < dir.length; j++) dir[j].toArray(axisData, i * stride + j * 3);
    }
    if (scales.length < Math.max(2, 0.45 * (end - start)))
      throw new Error('Too many missing poses. Choose a shorter range with one visible person.');
    fill(centres, 3, start, end, valid);
    const fixed =
      depth && !upper && !loop && !bySample.size && fixedStanceScale(frames, aspect, start, end, rate);
    if (fixed) stationary.add(start);
    const reference = scales.sort((a, b) => a - b)[Math.floor(scales.length / 2)];
    for (let i = start; i < end; i++) {
      // A broad scale window prevents wrist turns or a single false
      // shoulder from becoming a sudden camera movement.
      const raw = average(centres, 3, 2, i, start, end, rate * 0.19);
      const scale = depth && !fixed ? clamp(raw, reference * 0.68, reference * 1.48) : reference;
      anchors[3 * i] = average(centres, 3, 0, i, start, end, Math.max(sigma, rate * 0.04)) / scale;
      anchors[3 * i + 1] = average(centres, 3, 1, i, start, end, Math.max(sigma, rate * 0.04)) / scale;
      anchors[3 * i + 2] = scale;
      if (!valid[i]) continue;
      const { hip, image } = observations(frames[i], aspect);
      for (let j = 1; j < dir.length; j++) dir[j].fromArray(axisData, i * stride + j * 3);
      fit(p, dir, length, bones, targets(frames[i], image, hip), scale);
      for (const j of axes) dir[j].toArray(axisData, i * stride + j * 3);
    }
    if (rate >= 20 && smoothing > 0) rejectSpikes(axisData, stride, start, end, valid);
    fill(axisData, stride, start, end, valid);
    recovered += recoverOcclusion({ frames, axisData, stride, start, end, rate, valid, length });
    const reaches = recoverRearReach({ valid, frames, aspect, rate, axisData, stride, start, end, length });
    for (const arc of reaches) recovered += arc.b - arc.a - 1;
    if (profileWalk)
      recoverProfileWalk(
        {
          frames,
          axisData,
          stride,
          start,
          end,
          rate,
          valid,
          aspect,
          jumps: bySample,
          sigma,
          loop,
          grip: rig.prop ? grip : 'rig',
        },
        assisted,
      );
    // Reuse the output buffer for smoothed axes until forward kinematics.
    for (let i = start; i < end; i++) {
      for (let j = 1; j < dir.length; j++) {
        if (shared[j]) continue;
        readAxis(axisData, stride, i, j, dir[j], dir[3], start, end, sigma);
        dir[j].toArray(positions, i * stride + 3 * j);
      }
    }
    if (!upper)
      inferredStance += recoverCroppedStance({ frames, positions, start, end, stride, rate, bones });
    if (smoothing > 0) {
      softenTurns(positions, stride, start, end, rate, turnLimits);
      for (const first of new Set(reaches.map((r) => r.first)))
        softenTurns(
          positions,
          stride,
          start,
          end,
          rate,
          turnLimits.filter(([j]) => j >= first && j <= first + 2),
          true,
        );
    }

    const base = upper && !partialTravel ? positions.slice(start * stride, (start + 1) * stride) : null;
    for (let i = start; i < end; i++) {
      for (let j = 1; j < dir.length; j++) dir[j].fromArray(positions, i * stride + 3 * j);
      // Cropped footage provides no foot paths. Hold the initial base
      // unless the artist explicitly opts into estimated translation.
      if (base) for (const j of [3, 4, 5, 6, 7, 13, 14, 15, 16]) dir[j].fromArray(base, 3 * j);
      dir[22].copy(dir[21]);
      forward(p, dir, length, bones);
      const scale = anchors[3 * i + 2];
      const origin = vec().set(
        anchors[3 * i] - anchors[3 * start],
        0,
        1.1 * (1 / anchors[3 * start + 2] - 1 / scale),
      );
      if (upper && !partialTravel) origin.set(0, 0, 0);
      // The estimated camera range is relative to the first frame. Keep
      // both feet above the floor and allow visible clearance in flight.
      origin.y = -Math.min(0, p[3].y, p[12].y, p[6].y, p[7].y, p[15].y, p[16].y);
      if (valid[i]) {
        const { hip, image } = observations(frames[i], aspect);
        const torso = mean(image[11], image[12]).sub(hip).setZ(0).length();
        for (const [k, j] of [
          [15, 10],
          [16, 19],
        ]) {
          if (!image[k] || visibility(frames[i], k) < 0.55) continue;
          const a = image[k].clone().sub(hip);
          errors.push(Math.hypot(a.x - p[j].x * scale, a.y - p[j].y * scale) / torso);
        }
      }
      for (const [j, point] of p.entries()) point.add(origin).toArray(positions, i * stride + j * 3);
      if (rig.prop) {
        weaponDirection(frames[i], dir, p, tracking ? 'adaptive' : grip, rig.prop.length).toArray(
          positions,
          i * stride + 72,
        );
      }
    }
    if (rig.prop && tracking)
      weaponFrames += applyWeaponTrack({
        frames,
        positions,
        stride,
        start,
        end,
        rate,
        aspect,
        reverse: grip === 'track-reverse',
      });
    if (rig.prop && tracking && reaches.length)
      aimRearReach({
        frames,
        reaches,
        positions,
        stride,
        start,
        end,
        rate,
        reverse: grip === 'track-reverse',
      });
    if (rig.prop && smoothing > 0 && (grip === 'rig' || grip === 'hand' || grip === 'adaptive' || tracking)) {
      let from = start;
      // A fast tracked reversal can need more sweeps for the angular
      // correction to propagate to its neighbours. Only smooth free keys.
      // A manual correction must not be averaged away by the automatic filter.
      for (let i = start; i < end; i++)
        if (tracking && Number.isFinite(frames[i]?.weaponAngle)) {
          softenTurns(positions, stride, from, i, rate, [[24, 16]], true);
          from = i + 1;
        }
      softenTurns(positions, stride, from, end, rate, [[24, 16]], tracking);
      if (tracking) {
        const fit = { frames, positions, stride, start, end, rate, reverse: grip === 'track-reverse' };
        easeSwingDepth(fit, smoothing);
        liftProjection(fit, smoothing);
        aimed += fitAimDepth(fit);
        softenWeaponMarks(fit);
      }
    }
    // Follow measured crouch and tuck. Recover the centre of the arc from
    // vertical pelvis displacement between the two surrounding supports.
    for (let index = start; index < end; index++) {
      const mark = bySample.get(index);
      if (!mark) continue;
      const { apex, lift = 1 } = mark;
      const range = jumpSupportSamples(rate);
      const a = Math.max(start, index - range),
        b = Math.min(end - 1, index + range);
      if (a >= index || b <= index) continue;
      const middle = anchors[3 * index + 1];
      const floor = MathUtils.lerp(
        anchors[3 * a + 1],
        anchors[3 * b + 1],
        (apex - times[a]) / (times[b] - times[a]),
      );
      const available = Math.min(apex - times[a], times[b] - apex);
      // A deep preparatory squat does not imply a longer flight. For
      // detected events, bound the rise by the observed time above the
      // detector's 0.14 torso clearance, allowing one sample of timing error.
      const limit = jumps
        ? 1.2
        : 4.905 * ((mark.clearanceSeconds + dt) / 2) ** 2 + 0.14 * (length[1] + length[2]);
      const height = Math.min(
        limit,
        4.905 * available ** 2,
        clamp(middle - floor, 0.04, 0.8) * (jumps ? clamp(lift, 0.5, 1.5) : 1),
      );
      const half = Math.sqrt((2 * height) / 9.81);
      const off = Math.max(a, Math.floor((apex - half) / dt));
      const land = Math.min(b, Math.ceil((apex + half) / dt));
      for (let i = off + 1; i < land; i++) {
        const rise = height - 0.5 * 9.81 * (times[i] - apex) ** 2;
        if (rise <= 0 || Math.abs(times[i] - apex) > half) continue;
        const ground = MathUtils.lerp(
          positions[off * stride + 1],
          positions[land * stride + 1],
          (i - off) / (land - off),
        );
        flight[i] = Math.max(flight[i], rise + ground - positions[i * stride + 1]);
      }
    }
    for (let i = start; i < end; i++)
      if (flight[i] > 0) {
        for (let j = 0; j < bones.length; j++) positions[i * stride + 3 * j + 1] += flight[i];
      }
    const contactInput = { frames, aspect, positions, stride, start, end, rate, length };
    stabilizeContacts(contactInput);
  }
  if (!positions.every(Number.isFinite)) throw new Error('Invalid video poses. Check tracking and trim.');
  const quality = qualityReport(count, missed, upper ? 0 : cropped, hands, errors, edges.length - 1);
  if (inferredStance) {
    quality.warning = true;
    quality.message += ' · Estimated stance on ' + inferredStance + ' cropped samples';
  }
  if (missed) {
    const change = frames.findIndex((frame, i) => !frame?.image && possibleSubjectChange(frames, i));
    if (change >= 0) quality.message += ' · Check performer at ' + times[change].toFixed(2) + ' s';
  }
  if (aimed) {
    quality.warning = true;
    quality.message += ' · Check estimated depth on ' + aimed + ' fast weapon marks';
  }
  if (assisted.count) {
    quality.message += ' · Side-view walk';
    if (assisted.left) quality.message += ' · Left arm estimated on ' + assisted.left + ' samples';
    if (assisted.right) quality.message += ' · Right arm estimated on ' + assisted.right + ' samples';
  }
  if (upper)
    quality.message += partialTravel
      ? ' · Upper body · Legs estimated · Travel may slide'
      : ' · Upper body · Legs estimated from opening stance';
  return { positions, quality, times, recovered, weaponFrames, stationary };
}
