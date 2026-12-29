import { MathUtils, Quaternion, Vector3 } from 'three';
import { maxRecordingJumps, maxRecordingSamples, maxRecordingSeconds } from './recording-limits.js';

// Work in canvas pixels. A single pair gives an angle in one view and
// an approximate pixel scale, but no depth or independent body motion.
function measure(frames, start, end, height, aspect, smoothing) {
  const n = end - start;
  const x = new Float64Array(n),
    y = new Float64Array(n),
    angle = new Float64Array(n),
    lengths = [];
  const visible = (p) =>
    Number.isFinite(p?.x) &&
    p.x >= 0 &&
    p.x < height * aspect &&
    Number.isFinite(p.y) &&
    p.y >= 0 &&
    p.y < height &&
    Number.isFinite(p.confidence ?? 1) &&
    (p.confidence ?? 1) >= 0.2;
  let last = -1,
    weak = 0;
  for (let i = 0; i < n; ++i) {
    const pair = frames[start + i]?.pair;
    if (!Array.isArray(pair) || pair.length !== 2 || !visible(pair[0]) || !visible(pair[1])) continue;
    const [a, b] = pair;
    const dx = b.x - a.x,
      dy = a.y - b.y;
    const size = Math.hypot(dx, dy);
    if (!(size > 0.002 * height)) continue;
    lengths.push(size);
    if (Math.min(a.confidence ?? 1, b.confidence ?? 1) < 0.55) ++weak;
    x[i] = a.x;
    y[i] = -a.y;
    const theta = Math.atan2(dy, dx);
    // Unwrap before filtering or filling gaps, including at the ±π seam.
    const delta = last < 0 ? 0 : theta - angle[last];
    angle[i] = last < 0 ? theta : angle[last] + Math.atan2(Math.sin(delta), Math.cos(delta));
    if (last + 1 < i) {
      for (const channel of [x, y, angle]) {
        if (last < 0) channel.fill(channel[i], 0, i);
        else
          for (let j = last + 1; j < i; ++j)
            channel[j] = MathUtils.lerp(channel[last], channel[i], (j - last) / (i - last));
      }
    }
    last = i;
  }
  if (lengths.length < Math.max(2, 0.45 * n))
    throw new Error('Too few distinct marker pairs. Check the marks or trim this take.');
  for (const channel of [x, y, angle]) {
    channel.fill(channel[last], last + 1);
    if (!smoothing) continue;
    let previous = channel[0];
    for (let j = 1; j + 1 < n; ++j) {
      const current = channel[j];
      channel[j] += 0.25 * smoothing * (previous + channel[j + 1] - 2 * current);
      previous = current;
    }
  }
  lengths.sort((a, b) => a - b);
  const valid = lengths.length;
  const pixels = 0.5 * (lengths[(valid - 1) >> 1] + lengths[valid >> 1]);
  return { x, y, angle, valid, weak, pixels };
}

// Only explicit marks create flight. A hand moving up is not evidence
// that an unobserved foot left the ground. Bound each arc to its shot.
function markedFlight(y, scale, start, dt, marks) {
  const flight = new Float64Array(y.length);
  const radius = Math.ceil(Math.sqrt(1.2 / 4.905) / dt);
  for (let i = 1; i < y.length - 1; ++i) {
    const mark = marks.get(start + i);
    if (!mark) continue;
    const time = mark.apex - start * dt;
    const a = Math.max(0, i - radius),
      b = Math.min(y.length - 1, i + radius);
    const available = Math.min(time - a * dt, b * dt - time);
    const ground = MathUtils.lerp(y[a], y[b], (time / dt - a) / (b - a));
    const height = Math.min(
      4.905 * available ** 2,
      MathUtils.clamp((y[i] - ground) * scale, 0.04, 0.8) * MathUtils.clamp(mark.lift ?? 1, 0.5, 1.5),
    );
    for (let j = a + 1; j < b; ++j) flight[j] = Math.max(flight[j], height - 4.905 * (j * dt - time) ** 2);
  }
  return flight;
}

// All points are in Studio world space (Y up). The front view's screen
// right points along -Z. Rotate one complete branch about its parent.
export function markerMotion(
  rig,
  frames,
  {
    mode,
    joint,
    markerHeight,
    aspect,
    seconds,
    edges = [0, frames?.length],
    smoothing = 0.35,
    relative = true,
    partialTravel = false,
    jumps = [],
    grip = 'rig',
  } = {},
) {
  const shaft = grip === 'marker';
  const bones = rig?.joints,
    prop = rig?.prop;
  if (
    !Array.isArray(bones) ||
    !Array.isArray(frames) ||
    frames.length < 2 ||
    frames.length > maxRecordingSamples ||
    !['side', 'front'].includes(mode) ||
    !['rig', 'marker'].includes(grip) ||
    (shaft ? !prop : !(Number.isInteger(joint) && joint > 0 && joint < bones.length)) ||
    !(Number.isFinite(markerHeight) && markerHeight > 0) ||
    !(Number.isFinite(aspect) && aspect >= 0.05 && aspect <= 20) ||
    !(Number.isFinite(seconds) && seconds >= 0.2 && seconds <= maxRecordingSeconds) ||
    !(Number.isFinite(smoothing) && smoothing >= 0 && smoothing <= 1) ||
    typeof relative !== 'boolean' ||
    typeof partialTravel !== 'boolean' ||
    !Array.isArray(edges) ||
    edges[0] !== 0 ||
    edges.at(-1) !== frames.length ||
    !edges.every((e, i) => Number.isInteger(e) && (!i || e - edges[i - 1] >= 2)) ||
    !Array.isArray(jumps) ||
    jumps.length > maxRecordingJumps ||
    !jumps.every((m) => Number.isFinite(m?.apex) && Number.isFinite(m.lift ?? 1))
  )
    throw new Error('Invalid video marker settings. Select a bone or an attached prop.');

  const count = frames.length,
    dt = seconds / (count - 1);
  const times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  const marks = new Map(jumps.map((m) => [Math.round(m.apex / dt), m]));
  const stride = 3 * (bones.length + Number(!!prop));
  const positions = new Float32Array(stride * count);
  const right = mode === 'side' ? new Vector3(1, 0, 0) : new Vector3(0, 0, -1);
  const normal = mode === 'side' ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const pivot = bones[shaft ? prop.joint : bones[joint].parent].p;
  const rest = shaft ? right.clone() : bones[joint].p.clone().sub(pivot);
  const size = shaft ? prop.length : rest.length();
  const branch = new Uint8Array(bones.length);
  if (!shaft)
    for (let j = joint; j < bones.length; ++j) branch[j] = j === joint || branch[bones[j].parent] ? 1 : 0;
  const supports = bones.some((bone, j) => branch[j] && (bone.foot || bones[bone.parent]?.foot));
  const ground = Math.min(...bones.map((bone) => bone.p.y));
  const depthSign = rest.dot(normal) < 0 ? -1 : 1;

  // Relative motion keeps the original out-of-plane component. An
  // edge-on bone has no screen heading, so use the observed plane.
  const projected = rest.clone().projectOnPlane(normal);
  const edgeOn = projected.length() < 1e-5 * rest.length();
  const fromRest = !shaft && relative && !edgeOn;
  const align = new Quaternion();
  if (!fromRest) align.setFromUnitVectors(rest.normalize(), edgeOn ? right : projected.normalize());
  const restAngle = edgeOn ? 0 : Math.atan2(projected.y, projected.dot(right));
  const rotation = new Quaternion(),
    deflection = new Quaternion(),
    direction = new Vector3(),
    bent = new Vector3(),
    point = new Vector3(),
    axis = new Vector3();
  let valid = 0,
    weak = 0,
    fitted = 0;
  for (let shot = 1; shot < edges.length; ++shot) {
    const start = edges[shot - 1],
      end = edges[shot];
    const measured = measure(frames, start, end, markerHeight, aspect, smoothing);
    const scale = size / measured.pixels;
    const flight = markedFlight(measured.y, scale, start, dt, marks);
    valid += measured.valid;
    weak += measured.weak;
    for (let i = 0; i < end - start; ++i) {
      const base = (start + i) * stride;
      // The marked origin may be a moving wrist rather than the root.
      const travel = partialTravel ? (measured.x[i] - measured.x[0]) * scale : 0;
      const angle = measured.angle[i] - (fromRest ? measured.angle[0] : restAngle);
      rotation.setFromAxisAngle(normal, angle).multiply(align);
      // A long jaw or hand may otherwise lift the entire stance off the
      // floor. Preserve its observed screen angle and spend the missing
      // length in the unobserved depth direction on a consistent side.
      if (!shaft && !supports) {
        const clearance = pivot.y - ground + flight[i];
        direction.copy(rest).normalize().applyQuaternion(rotation);
        if (direction.y * size < -clearance) {
          bent
            .copy(direction)
            .projectOnPlane(normal)
            .multiplyScalar(-clearance / (direction.y * size));
          bent.addScaledVector(normal, depthSign * Math.sqrt(Math.max(0, 1 - bent.lengthSq())));
          rotation.premultiply(deflection.setFromUnitVectors(direction, bent));
          ++fitted;
        }
      }
      let low = Infinity;
      for (let j = 0; j < bones.length; ++j) {
        point.copy(bones[j].p);
        if (branch[j]) point.sub(pivot).applyQuaternion(rotation).add(pivot);
        point.addScaledVector(right, travel).toArray(positions, base + 3 * j);
        low = Math.min(low, point.y);
      }
      const lift = shaft || supports ? flight[i] - low : Math.max(flight[i] - ground, -low);
      for (let j = 0; j < bones.length; ++j) positions[base + 3 * j + 1] += lift;
      if (prop) {
        axis.copy(shaft ? right : prop.axis);
        if (shaft || branch[prop.joint]) axis.applyQuaternion(rotation);
        axis.normalize().toArray(positions, base + stride - 3);
      }
    }
  }
  if (!positions.every((v) => Math.abs(v) <= 1000))
    throw new Error('Marker travel is out of range. Check the marker spacing.');
  const notes = [
    shaft ? 'Grip and tip markers' : 'One marked bone',
    partialTravel
      ? 'Planar motion · travel estimated from the first marker'
      : 'Planar motion · no root travel',
  ];
  if (edgeOn && relative) notes.push('Edge-on bone uses the measured angle');
  if (fitted) notes.push(fitted + ' samples use estimated depth for floor clearance');
  if (valid < count) notes.push(count - valid + ' missing pairs filled');
  if (weak) notes.push(weak + ' weak matches');
  const quality = { message: notes.join(' · '), warning: valid < count || weak > 0 || (edgeOn && relative) };
  return { positions, quality, times, recovered: 0, weaponFrames: shaft ? valid : 0 };
}
