import { Vector3, MathUtils } from 'three';
import { checkRecording, checkedLanding } from './glb.js';

// Same parallel cable, split excitation and shared particle limiter as
// core/model/src/muscle.cpp. A recorded command spans the whole clip once.
// Evaluate the exact lag at an arbitrary time so a seek needs no preroll.
function activation(m, start, end, duration) {
  const on = m.onset * duration;
  const off = m.release * duration;
  const tau = m.activationTime;
  const value = (t) =>
    t <= on
      ? 0
      : m.excitation * -Math.expm1(-(Math.min(t, off) - on) / tau) * Math.exp(-Math.max(0, t - off) / tau);
  const endpoint = value(end);
  const width = Math.max(0, Math.min(off, end) - Math.max(on, start));
  // Integrate tau * da/dt = input - a over this actual sample interval.
  const mean =
    end > start ? (m.excitation * width - tau * (endpoint - value(start))) / (end - start) : endpoint;
  return { endpoint, mean: MathUtils.clamp(mean, 0, 1) };
}

const vectors = (joints) => joints.map(() => new Vector3());

function cable(m, joints) {
  const pivot = joints[m.insertion.joint].parent;
  const sites = [m.origin, m.guide, m.insertion]
    .filter((s) => s.joint > 0)
    .map(({ joint, fraction }) => {
      let ancestor = joint;
      while (ancestor > m.insertion.joint) ancestor = joints[ancestor].parent;
      return {
        child: joint,
        parent: joints[joint].parent,
        fraction,
        onBranch: ancestor === m.insertion.joint,
        p: new Vector3(),
        previous: new Vector3(),
        direction: new Vector3(),
      };
    });
  const d = new Vector3(),
    diff = new Vector3(),
    moment = new Vector3();
  return (position, previous, force, start, end, duration) => {
    const { endpoint, mean } = activation(m, start, end, duration);
    let length = 0,
      rate = 0;
    for (const site of sites) {
      const { child, parent, fraction } = site;
      site.p.lerpVectors(position[parent], position[child], fraction);
      site.previous.lerpVectors(previous[parent], previous[child], fraction);
      site.direction.set(0, 0, 0);
    }
    for (let i = 1; i < sites.length; ++i) {
      const a = sites[i - 1],
        b = sites[i];
      d.subVectors(b.p, a.p);
      const span = d.length();
      length += span;
      // A segment collapsed by a pose has no well-defined direction.
      if (!(span >= 1e-5 && length <= 100))
        return { length: 0, rate: 0, tension: 0, activation: endpoint, work: 0, momentArm: 0 };
      d.multiplyScalar(1 / span);
      // Finite samples give interval work. A chord dotted with the final
      // tangent would appear to stretch a cable during a rigid turn.
      if (end > start) rate += (span - b.previous.distanceTo(a.previous)) / (end - start);
      a.direction.add(d);
      b.direction.sub(d);
    }
    const stretch = length - m.restLength;
    const passive = stretch > 0 ? Math.max(0, m.stiffness * stretch + m.damping * rate) : 0;
    const tension = Math.min(100000, m.capacity * mean + passive);
    moment.set(0, 0, 0);
    for (const { child, parent, fraction, p, direction, onBranch } of sites) {
      // The transpose of each attachment map distributes both end pulls
      // and the reaction at the guide, retaining the cable's virtual work.
      force[parent].addScaledVector(direction, tension * (1 - fraction));
      force[child].addScaledVector(direction, tension * fraction);
      if (onBranch) moment.add(diff.subVectors(p, position[pivot]).cross(direction));
    }
    return { length, rate, tension, activation: endpoint, work: 0, momentArm: moment.length() };
  };
}

function compile(core, sequence, clock) {
  checkRecording(sequence);
  const { rig, times, count, track } = sequence;
  // Cropping a drag preview must not restart or compress a timed pull.
  const duration = clock?.duration ?? rig.duration;
  const offset = clock?.offset ?? 0;
  const { muscles = [], physics } = core.load(sequence.take);
  // A worker message may contain plain coordinates instead of Vector3s.
  // Rebuild the authoritative topology and segment lengths with the take.
  const { joints, prop } = core.stance(physics?.load);
  const points = joints.length + Number(!!prop);
  const stride = points * 3;
  const masses = core.mocapMasses();
  if (
    !times ||
    !(track?.positions instanceof Float32Array) ||
    track.positions.length !== count * stride ||
    rig.joints.length !== joints.length ||
    rig.prop?.joint !== prop?.joint ||
    masses.length !== points ||
    joints.some((j, i) => j.parent !== rig.joints[i]?.parent)
  )
    throw new Error('Motion and muscle rig do not match.');
  const position = vectors(joints),
    previous = vectors(joints),
    force = vectors(joints);
  const routes = muscles.map((m) => cable(m, joints));
  function sample(step) {
    if (!Number.isInteger(step) || step < 0 || step >= count) throw new Error('Invalid muscle sample.');
    const end = offset + times[step],
      start = step ? offset + times[step - 1] : end;
    const dt = end - start;
    for (let j = 0; j < joints.length; ++j) {
      const k = step * stride + 3 * j;
      const point = position[j].fromArray(track.positions, k);
      previous[j].fromArray(track.positions, step ? k - stride : k);
      if (!Number.isFinite(point.lengthSq() + previous[j].lengthSq()))
        throw new Error('Invalid recorded pose.');
      force[j].set(0, 0, 0);
    }
    const readings = routes.map((route) => route(position, previous, force, start, end, duration));
    let scale = 1;
    for (let j = 0; j < joints.length; ++j) {
      const demand = force[j].length();
      if (demand > 20 * masses[j]) scale = Math.min(scale, (20 * masses[j]) / demand);
    }
    for (const r of readings) {
      r.tension *= scale;
      r.work = -r.tension * r.rate * dt;
    }
    return { muscles: readings, muscleScale: scale };
  }
  return { sample, masses, position, force, stride, routes, joints, prop };
}

// Initialization validates the recording once. Each lookup, including an
// out-of-order one, costs O(joints + routes) and returns an owned report.
export function createClipMuscleSamples(core, sequence) {
  return compile(core, sequence).sample;
}

const contact = 0.0005;
function floor(landing, x) {
  return landing && (x - landing.edge) * landing.direction >= 0 ? landing.height : 0;
}

// Leave keys, endpoints and unsupported motion untouched. Ease the changes
// to zero on either side of those samples, measuring distances in seconds.
function envelope({ track, times, count, landing }, stride, keys, joints, source) {
  const weights = new Float32Array(count);
  const pads = joints.flatMap((joint, i) => (joint.foot ? [i, i + 1] : []));
  const pinned = new Uint8Array(count);
  for (const key of keys) {
    if (!Number.isInteger(key?.step) || key.step < 0 || key.step >= count)
      throw new Error('Invalid pinned muscle pose.');
    pinned[key.step] = 1;
  }
  const p = track.positions;
  const original = source.track?.positions;
  if (
    !(original instanceof Float32Array) ||
    original.length !== p.length ||
    source.count !== count ||
    source.times?.length !== count ||
    (source.times !== times && !times.every((t, i) => source.times[i] === t))
  )
    throw new Error('Muscle motion and source do not match.');
  for (let i = 0; i < count; ++i) {
    const supported = (bank) =>
      pads.some((j) => {
        const k = stride * i + 3 * j;
        return Math.abs(bank[k + 1] - floor(landing, bank[k])) <= contact;
      });
    // Protect the launch and touchdown poses as well as the flight.
    if (
      (landing && i > landing.first && i < landing.last) ||
      !supported(p) ||
      (original !== p && !supported(original))
    )
      pinned.fill(1, Math.max(0, i - 1), i + 2);
  }
  let last = 0;
  for (let i = 1; i < count - 1; ++i) {
    if (pinned[i]) last = times[i];
    weights[i] = MathUtils.smoothstep(times[i] - last, 0, 0.1);
  }
  last = times[count - 1];
  for (let i = count - 2; i > 0; --i) {
    if (!weights[i]) last = times[i];
    weights[i] = Math.min(weights[i], MathUtils.smoothstep(last - times[i], 0, 0.1));
  }
  return weights;
}

// Newton projection of all link lengths in the inverse mass metric.
// J is the distance Jacobian. Solve (J M^-1 Jᵀ) lambda = length error.
// Eliminating distal links first only couples the parent and its other
// children, a clique already present in this sparse matrix.
function projector(joints, inverse) {
  const links = joints
    .map((j, i) => i)
    .slice(1)
    .filter((i) => inverse[i] || inverse[joints[i].parent]);
  const neighbors = joints.map(() => []);
  const a = joints.map(() => new Float64Array(joints.length));
  const rhs = new Float64Array(joints.length);
  const axis = vectors(joints);
  for (const i of links) {
    const parent = joints[i].parent;
    if (!inverse[parent]) continue;
    for (const j of links) {
      if (j >= i) break;
      if (j === parent || joints[j].parent === parent) neighbors[i].push(j);
    }
  }
  return (pose, rest) => {
    for (let iteration = 0; iteration < 8; ++iteration) {
      let residual = 0;
      for (const i of links) {
        const parent = joints[i].parent;
        const n = axis[i].subVectors(pose[i], pose[parent]);
        const length = n.length();
        if (!(length > 1e-9)) return false;
        n.multiplyScalar(1 / length);
        rhs[i] = length - rest[i];
        residual = Math.max(residual, Math.abs(rhs[i]));
        // A fully extended chain pinned at both ends loses rank.
        // A link temporarily pinned at both ends by the floor is already
        // satisfied and decoupled. Give it an identity row.
        a[i][i] = (inverse[i] + inverse[parent]) * (1 + 1e-9) || 1;
        for (const j of neighbors[i]) a[i][j] = inverse[parent] * (j === parent ? -1 : 1) * n.dot(axis[j]);
      }
      if (residual < 1e-8) return true;
      for (let index = links.length - 1; index >= 0; --index) {
        const i = links[index];
        if (!(a[i][i] > 0)) return false;
        for (const j of neighbors[i]) {
          const factor = a[i][j] / a[i][i];
          rhs[j] -= factor * rhs[i];
          for (const k of neighbors[i]) {
            if (k > j) break;
            a[j][k] -= factor * a[i][k];
          }
        }
      }
      for (const i of links) {
        const parent = joints[i].parent;
        for (const j of neighbors[i]) rhs[i] -= a[i][j] * rhs[j];
        rhs[i] /= a[i][i];
        pose[i].addScaledVector(axis[i], -rhs[i] * inverse[i]);
        pose[parent].addScaledVector(axis[i], rhs[i] * inverse[parent]);
      }
    }
    // The caller still checks every residual at float32 storage precision.
    return true;
  };
}

// Constrained, quasi-static displacement about the performance.
// A 25 rad/s restoring spring, k = m * omega²,
// converts cable force into a bounded offset. The recorded root, feet,
// toes and prop bearing are boundary conditions of this local solve.
export function applyClipMuscles(
  core,
  sequence,
  keys = [],
  { influence = 1, source = sequence, clock } = {},
) {
  if (!(Number.isFinite(influence) && influence >= 0 && influence <= 1))
    throw new Error('Invalid muscle influence.');
  const { sample, masses, position, force, stride, routes, joints, prop } = compile(core, sequence, clock);
  const { track, count } = sequence;
  const landing = checkedLanding(sequence.landing, count);
  const result = { sequence, maxCorrection: 0, affected: 0 };
  if (!influence || !routes.length) return result;
  const weights = envelope(sequence, stride, keys, joints, source);
  const next = vectors(joints),
    delta = new Vector3();
  const rest = new Float64Array(joints.length);
  const mobile = joints.map((j, i) => {
    if (!i || j.foot || joints[j.parent].foot) return 0;
    // The held load translates with the grip. Its axis does not rotate.
    return 1 / (masses[i] + (prop?.joint === i ? masses[joints.length] : 0));
  });
  const inverse = Float64Array.from(mobile);
  const project = projector(joints, inverse);
  const reference = joints.map(({ p, parent }, i) => (i ? p.distanceTo(joints[parent].p) : 0));
  const axis = new Vector3();
  function tip(p) {
    return p.y + axis.y * prop.length - floor(landing, p.x + axis.x * prop.length);
  }
  function fit(gain, retries) {
    for (let i = 0; i < joints.length; ++i) {
      const p = position[i];
      next[i].copy(p).addScaledVector(force[i], gain * inverse[i]);
      if (i) rest[i] = p.distanceTo(position[joints[i].parent]);
    }
    if (!project(next, rest)) return 0;
    // Guard the positions *as stored*. Unreachable edits stay unchanged.
    let peak = 0,
      work = 0,
      pinned = false;
    for (let i = 0; i < joints.length; ++i) {
      const q = next[i],
        p = position[i];
      q.set(Math.fround(q.x), Math.fround(q.y), Math.fround(q.z));
      const change = delta.subVectors(q, p).length();
      peak = Math.max(peak, change);
      work += force[i].dot(delta);
      if (!(change <= 0.032) || Math.max(Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)) > 1000) return 0;
      if (i) {
        const length = q.distanceTo(next[joints[i].parent]);
        if (!length || Math.abs(length - rest[i]) > 1e-5 || Math.abs(length - reference[i]) >= 0.0002)
          return 0;
      }
      if (
        q.y - floor(landing, q.x) < Math.min(0, p.y - floor(landing, p.x)) - 1e-7 ||
        (i === prop?.joint && tip(q) < Math.min(0, tip(p)) - 1e-7)
      ) {
        // A grazing tail or low weapon should not switch off the other
        // muscles. Pin only the conflicting points and re-solve this row.
        inverse[i] = 0;
        pinned = true;
      }
    }
    if (pinned) return retries > 0 ? fit(gain, retries - 1) : 0;
    return work > 0 ? peak : 0;
  }
  let positions;
  for (let i = 1; i < count - 1; ++i) {
    if (!weights[i]) continue;
    const report = sample(i);
    if (!report.muscles.some((r) => r.tension > 0)) continue;
    const k = i * stride;
    if (prop) axis.fromArray(track.positions, k + stride - 3);
    const gain = (influence * weights[i] * report.muscleScale) / (25 * 25);
    inverse.set(mobile);
    const change = fit(gain, 3);
    if (!change) continue;
    positions ??= track.positions.slice();
    for (let j = 0; j < joints.length; ++j) next[j].toArray(positions, k + 3 * j);
    result.affected++;
    result.maxCorrection = Math.max(change, result.maxCorrection);
  }
  if (positions) result.sequence = { ...sequence, track: { ...track, positions } };
  return result;
}
