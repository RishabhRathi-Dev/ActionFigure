import { Euler, Plane, Quaternion, Raycaster, Vector2, Vector3, MathUtils } from 'three';

// Map displacements back to the core's X-forward, Y-left, Z-up frame.
const model = (v) => new Vector3(v.x, -v.z, v.y);
const rotation = (d) => new Quaternion().setFromEuler(new Euler(...d.map(MathUtils.degToRad), 'ZYX'));

// ZYX has two regular representations. A canonical pitch below 90
// degrees can introduce two unwanted half-turns in adjacent key spans.
function nearestDegrees(local, original) {
  const { x: a, y: b, z: c } = new Euler().setFromQuaternion(local.normalize(), 'ZYX');
  const canonical = [a, b, c].map(MathUtils.radToDeg);
  const alternate = [canonical[0] + 180, 180 - canonical[1], canonical[2] + 180];
  const wrap = (v, i) => {
    const angle = Math.round((((v + 540) % 360) - 180) * 100) / 100;
    return Math.abs(angle) === 180 && original[i] > 0 ? 180 : angle;
  };
  const cost = (d) => d.reduce((sum, v, i) => sum + (v - original[i]) ** 2, 0);
  const first = canonical.map(wrap),
    second = alternate.map(wrap);
  return cost(first) <= cost(second) ? first : second;
}

// The incoming segments at a wrist or ankle form a two-link chain. Swing
// the original bend plane with the target, then close the triangle within
// reach. Both local rotations are relative to the same starting pose.
function beginReach(pose, joint, chain, angles, tipIndex = joint) {
  const end = pose.joints[joint];
  const bend = pose.joints[end.parent];
  const upper = model(bend.p.clone().sub(pose.joints[bend.parent].p));
  const lower = model(pose.joints[tipIndex].p.clone().sub(bend.p));
  const original = upper.clone().add(lower);
  const a = upper.length(),
    b = lower.length();
  const axis = original.lengthSq() > 1e-12 ? original.clone().normalize() : upper.clone().normalize();
  const pole = upper.clone().addScaledVector(axis, -upper.dot(axis));
  if (pole.lengthSq() < 1e-12) {
    pole.set(Math.abs(axis.x) < 0.9 ? 1 : 0, 0, Math.abs(axis.x) < 0.9 ? 0 : 1);
    pole.addScaledVector(axis, -pole.dot(axis));
  }
  pole.normalize();
  const bendAngles = angles(end.parent),
    endAngles = angles(joint);
  const ancestor = chain.clone().multiply(rotation(bendAngles).invert());
  const tip = chain.clone().multiply(rotation(endAngles));
  upper.normalize();
  lower.normalize();
  return (shift) => {
    const target = original.clone().add(shift);
    const distance = MathUtils.clamp(target.length(), Math.max(1e-6, Math.abs(a - b)), a + b);
    const direction = target.lengthSq() > 1e-12 ? target.normalize() : axis;
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const height = Math.sqrt(Math.max(0, a * a - along * along));
    const turn = new Quaternion().setFromUnitVectors(axis, direction);
    const elbow = pole.clone().applyQuaternion(turn).multiplyScalar(height).addScaledVector(direction, along);
    const forearm = direction.clone().multiplyScalar(distance).sub(elbow);
    const first = new Quaternion().setFromUnitVectors(upper, elbow.normalize()).multiply(chain);
    const last = new Quaternion().setFromUnitVectors(lower, forearm.normalize()).multiply(tip);
    return {
      bend: nearestDegrees(ancestor.clone().invert().multiply(first), bendAngles),
      degrees: nearestDegrees(first.invert().multiply(last), endAngles),
    };
  };
}

// Solve from the adjusted shoulder to the actual grip. The wrist-to-hand
// link follows the forearm rigidly, preserving the artist's wrist angle.
export function reachHand(pose, hand, angles, goal, wrist = pose.joints[hand].parent) {
  const chain = new Quaternion();
  for (let i = pose.joints[wrist].parent; i >= 0; i = pose.joints[i].parent)
    chain.premultiply(rotation(angles(i)));
  const solve = beginReach(pose, wrist, chain, angles, hand);
  return solve(model(goal.clone().sub(pose.joints[hand].p)));
}

// A trail may be grabbed many frames away from the displayed joint.
// Anchor the plane at that sample before the playhead or Follow moves.
export function beginTranslation(camera, rect, point, start, vertical) {
  const normal = camera.getWorldDirection(new Vector3());
  const upright = vertical && Math.abs(normal.y) < 0.8;
  if (upright) normal.setY(0).normalize();
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal, point);
  const ray = new Raycaster();
  const project = (x, y) => {
    ray.setFromCamera(
      new Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
      camera,
    );
    return ray.ray.intersectPlane(plane, new Vector3());
  };
  const origin = project(start.x, start.y);
  return (x, y) => {
    const p = project(x, y);
    const move = p && origin ? p.sub(origin) : new Vector3();
    // Keep a straight lift free of drift along the camera depth axis.
    if (upright && Math.abs(x - start.x) < 1) move.set(0, move.y, 0);
    return move;
  };
}

// Keep a fixed camera plane and the initial branch for the entire gesture.
// Using incremental Euler deltas would make the result depend on event rate.
export function beginDrag(camera, rect, pose, dx, joint, start, angles, reach = false) {
  const node = pose.joints[joint];
  const parent = node.parent;
  const offset = new Vector3(dx, 0, 0);
  const original = angles(joint);
  if (parent < 0 && reach !== 'auto') {
    return (x, y) => [
      original[0],
      MathUtils.clamp(original[1] + (y - start.y) * 0.5, -180, 180),
      MathUtils.clamp(original[2] - (x - start.x) * 0.5, -180, 180),
    ];
  }

  const move = beginTranslation(
    camera,
    rect,
    node.p.clone().add(offset),
    start,
    reach === 'auto' && (!joint || node.foot),
  );
  if (reach === 'auto') return move;
  const chain = new Quaternion();
  for (let i = parent; i >= 0; i = pose.joints[i].parent) {
    chain.premultiply(rotation(angles(i)));
  }
  const inverse = chain.clone().invert();
  const base = rotation(original);
  if (reach) {
    const solve = beginReach(pose, joint, chain, angles);
    return (x, y) => solve(model(move(x, y)));
  }
  const initial = model(node.p.clone().sub(pose.joints[parent].p));
  const direction = initial.clone().normalize();
  return (x, y) => {
    const goal = initial.clone().add(model(move(x, y)));
    if (goal.lengthSq() < 1e-10) return original;
    const delta = new Quaternion().setFromUnitVectors(direction, goal.normalize());
    const local = inverse.clone().multiply(delta).multiply(chain).multiply(base).normalize();
    return nearestDegrees(local, original);
  };
}
