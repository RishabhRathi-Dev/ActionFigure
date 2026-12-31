import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { maxRecordingSamples } from './recording-limits.js';

const up = new Vector3(0, 1, 0);
const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

function describe({ rig: { joints, prop }, roles }) {
  const labels = joints.map((j, i) => roles?.[i] ?? j.name);
  const id = new Map(labels.map((label, i) => [label, i]));
  const pads = joints.flatMap((j, i) => (j.foot ? [i] : []));
  if (
    ![2, 4].includes(pads.length) ||
    !['Left hip', 'Right hip', 'Spine', 'Chest'].every((name) => id.has(name)) ||
    joints.some(
      ({ p, parent }, i) =>
        !finite(p) || (i ? !joints[parent] || parent >= i || p.equals(joints[parent].p) : parent !== -1),
    )
  )
    throw new Error('Cannot identify the support frame of this rig.');
  const rest = joints.map(({ p, parent }, i) => (i ? p.clone().sub(joints[parent].p) : p.clone()));
  // The crocodile crouches close to the ground. Its stride still depends
  // on the reach of the two long leg links.
  const span = pads.reduce((sum, i) => sum + rest[i - 1].length() + rest[i - 2].length(), 0) / pads.length;
  if (prop) {
    if (!joints[prop.joint] || !finite(prop.axis) || !prop.axis.lengthSq())
      throw new Error('Invalid prop socket or direction.');
    rest.push(prop.axis.clone().normalize());
  }
  const trunk = rest[id.get('Spine')].length() + rest[id.get('Chest')].length();
  return { joints, prop, labels, id, pads, rest, span, trunk, stride: rest.length * 3 };
}

function correspondence(a, b) {
  const driver = b.labels.map((label) => (label === 'Custom' ? undefined : a.id.get(label)));
  // An extra neck segment can share a swing without doubling the turn.
  // These are absolute changes of direction from each link's own rest.
  for (const [name, alias] of [
    ['Neck base', 'Neck'],
    ['Face', 'Snout'],
    ['Snout', 'Face'],
  ]) {
    if (b.id.has(name)) driver[b.id.get(name)] ??= a.id.get(alias);
  }
  const pads = b.pads.map((pad) => {
    const same = driver[pad];
    if (same !== undefined) return same;
    // Diagonal gait. A biped's opposite hind leg drives each new foreleg.
    // Exchange thigh and shin swings because elbows fold the other way.
    const other = a.id.get(b.labels[pad] === 'Left paw' ? 'Right foot' : 'Left foot');
    driver[pad - 2] = other - 1;
    driver[pad - 1] = other - 2;
    driver[pad] = other;
    driver[pad + 1] = other + 1;
    return other;
  });
  // Free branches are scoped to their mapped attachment. Match named
  // siblings first, then renamed copies in layout order when unambiguous.
  const children = (body, parent) =>
    body.joints.flatMap((j, i) => (j.parent === parent && body.labels[i] === 'Custom' ? [i] : []));
  b.joints.forEach((_, i) => {
    if (driver[i] === undefined) return;
    const target = children(b, i);
    if (!target.length) return;
    const available = children(a, driver[i]);
    const unknown = [];
    for (const j of target) {
      const index = available.findIndex((k) => a.joints[k].name === b.joints[j].name);
      if (index >= 0) driver[j] = available.splice(index, 1)[0];
      else unknown.push(j);
    }
    if (unknown.length === available.length) unknown.forEach((j, k) => (driver[j] = available[k]));
  });
  // No observed swing on an extra branch. Carry its rest vector rigidly
  // with the closest ancestor that has a corresponding source link.
  for (let i = 1; i < driver.length; i++) driver[i] ??= driver[b.joints[i].parent];
  if (b.prop) driver.push(a.prop ? a.joints.length : driver[b.prop.joint]);
  return { driver, pads };
}

// Positions alone do not specify a link's twist. Recover a body frame
// from the hips and spine, then keep the parent's twist and apply only
// the swing needed to reach each observed direction. Work in world axes
// so that a whole-body turn rotates even a differently shaped character.
function motion(a) {
  const left = a.id.get('Left hip'),
    right = a.id.get('Right hip'),
    spine = a.id.get('Spine');
  const side = new Vector3(),
    x = new Vector3(),
    y = new Vector3(),
    basis = new Matrix4();
  function frame(axis, out) {
    y.crossVectors(side, axis);
    if (y.lengthSq() < 1e-12) return;
    y.normalize();
    x.crossVectors(y, side);
    out.setFromRotationMatrix(basis.makeBasis(x, y, side));
  }
  const initial = new Quaternion();
  side.subVectors(a.rest[right], a.rest[left]).normalize();
  const heading = Math.atan2(side.x, side.z);
  frame(a.rest[spine], initial);
  initial.invert();
  const facing = new Quaternion();
  const points = a.rest.map(() => new Vector3());
  const turns = a.rest.map(() => new Quaternion());
  const unit = a.rest.map((p) => p.clone().normalize());
  const direction = new Vector3(),
    predicted = new Vector3(),
    body = new Quaternion(),
    swing = new Quaternion(),
    carry = new Quaternion();
  function read(bank, offset, hasPrevious = true) {
    let singular = false;
    for (let i = 0; i < points.length; ++i) {
      if (!finite(points[i].fromArray(bank, offset + 3 * i))) throw new Error('Invalid motion position.');
    }
    side.subVectors(points[right], points[left]).normalize();
    if (side.x ** 2 + side.z ** 2 > 1e-12) facing.setFromAxisAngle(up, Math.atan2(side.x, side.z) - heading);
    frame(direction.subVectors(points[spine], points[0]), body);
    turns[0].multiplyQuaternions(body, initial);
    for (let i = 1; i < points.length; ++i) {
      const parent = a.joints[i]?.parent ?? a.prop.joint;
      direction.copy(points[i]);
      if (i < a.joints.length) direction.sub(points[parent]);
      if (!direction.lengthSq()) throw new Error('A source link has no direction.');
      predicted.copy(unit[i]).applyQuaternion(turns[parent]);
      direction.normalize();
      const opposite = -predicted.dot(direction);
      swing.setFromUnitVectors(predicted, direction).multiply(turns[parent]);
      // Near a half turn the swing axis is ambiguous. An arbitrary axis
      // would flip a target link whose rest direction differs from this one.
      // Carry the previous frame's twist into the singularity. Both turns
      // send the source rest vector to the same observed direction.
      if (opposite >= 0.9999) singular = true;
      if (hasPrevious && opposite > 0.96) {
        predicted.copy(unit[i]).applyQuaternion(turns[i]);
        carry.setFromUnitVectors(predicted, direction).multiply(turns[i]);
        swing.slerp(carry, MathUtils.smoothstep(opposite, 0.96, 0.9999));
      }
      turns[i].copy(swing);
    }
    return singular;
  }
  return { read, points, facing, turns };
}

// A paw may stay flat while the elbow straightens under load. Applying
// both rotations directly to a relaxed arm can bend it backwards. Follow
// the mean swing, transfer the change of flexion about the arm's own hinge
// and keep the hand with the forearm instead of rolling it onto the ground.
function freeArms(a, b, driver, { points, turns }) {
  const links = turns.slice();
  const arms = [];
  if (a.pads.length === 4 && b.pads.length === 2) {
    for (const side of ['Left', 'Right']) {
      const elbow = b.id.get(side + ' elbow'),
        wrist = b.id.get(side + ' wrist');
      if (wrist === undefined) continue;
      const e = driver[elbow],
        w = driver[wrist];
      const axis = new Vector3().crossVectors(b.rest[elbow], b.rest[wrist]).normalize();
      const from = a.rest[e].angleTo(a.rest[w]),
        to = b.rest[elbow].angleTo(b.rest[wrist]);
      // A single gain across the neutral pose keeps angular velocity
      // continuous and reserves a few degrees on either side of lockout.
      const margin = MathUtils.degToRad(5);
      const gain = Math.max(0, Math.min(1, (to - margin) / from, (Math.PI - to - margin) / (Math.PI - from)));
      const upper = new Vector3(),
        lower = new Vector3(),
        swing = new Quaternion();
      links[e] = new Quaternion();
      links[w] = new Quaternion();
      arms.push(() => {
        upper.subVectors(points[e], points[a.joints[e].parent]);
        lower.subVectors(points[w], points[e]);
        const half = 0.5 * gain * (upper.angleTo(lower) - from);
        swing.slerpQuaternions(turns[e], turns[w], 0.5);
        links[e].setFromAxisAngle(axis, -half).premultiply(swing);
        links[w].setFromAxisAngle(axis, half).premultiply(swing);
      });
    }
  }
  return { links, arms };
}

// Both rigs are neutral stances. Only the baked source bank contains
// motion. Leave contacts to the subsequent support fit on the new body.
export function transferPose(source, target) {
  const a = describe(source),
    b = describe(target);
  const { count, track } = source;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > maxRecordingSamples ||
    track?.positions?.length !== count * a.stride
  )
    throw new Error('Incomplete motion for retargeting.');
  const { driver, pads } = correspondence(a, b);
  const frame = motion(a);
  const { links, arms } = freeArms(a, b, driver, frame);
  const scale = b.span / a.span;
  const positions = new Float32Array(count * b.stride);
  const points = b.rest.map(() => new Vector3());
  // The same lean on a long horizontal trunk can drive the shoulders
  // through the stage. Scale small pitch changes by the available hip
  // height per unit of trunk length. Use the vertical component of the
  // forward axis so this correction stays smooth through full rotations.
  const pitch = Math.min(1, (b.rest[0].y * a.trunk) / (a.rest[0].y * b.trunk)) - 1;
  const tilt = new Quaternion(),
    axis = new Vector3();
  const torso = b.rest.map(() => true);
  for (const pad of b.pads) torso.fill(false, pad - 2, pad + 2);
  // On a long body the pelvis is behind the neutral stage origin. Carry
  // that offset around the turn, keeping world travel and elevation scaled.
  const correction = b.rest[0].clone().addScaledVector(a.rest[0], -scale);
  // A trim may start on a held half turn. Resolve that first twist
  // backwards from the first row with an observable swing axis.
  let first = 0;
  while (frame.read(track.positions, first * a.stride, false) && first < count - 1) first++;
  for (let i = first - 1; i >= 0; --i) frame.read(track.positions, i * a.stride);
  for (let step = 0; step < count; step++) {
    if (step) frame.read(track.positions, step * a.stride);
    for (const fit of arms) fit();
    if (pitch) {
      const rise = axis.set(1, 0, 0).applyQuaternion(links[0]).y;
      tilt.setFromAxisAngle(axis.set(0, 0, 1).applyQuaternion(links[0]), pitch * rise);
    }
    points[0].copy(correction).applyQuaternion(frame.facing).addScaledVector(frame.points[0], scale);
    for (let i = 0; i < points.length; ++i) {
      const p = points[i];
      if (i) {
        p.copy(b.rest[i]).applyQuaternion(links[driver[i]]);
        if (pitch && torso[i]) p.applyQuaternion(tilt);
        if (i < b.joints.length) p.add(points[b.joints[i].parent]);
        else p.normalize();
      }
      p.toArray(positions, step * b.stride + 3 * i);
    }
  }
  return { positions, scale, pads };
}
