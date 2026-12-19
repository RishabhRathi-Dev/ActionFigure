import { Euler, Plane, Quaternion, Raycaster, Vector2, Vector3, MathUtils } from 'three';

// Map displacements back to the core's X-forward, Y-left, Z-up frame.
const model = (v) => new Vector3(v.x, -v.z, v.y);
const rotation = (d) => new Quaternion().setFromEuler(new Euler(...d.map(MathUtils.degToRad), 'ZYX'));

// Keep a fixed camera plane and the initial branch for the entire gesture.
// Using incremental Euler deltas would make the result depend on event rate.
export function beginDrag(camera, rect, pose, dx, joint, start, angles) {
  const node = pose.joints[joint];
  const parent = node.parent;
  const offset = new Vector3(dx, 0, 0);
  const original = angles(joint);
  if (parent < 0) {
    return (x, y) => [
      original[0],
      MathUtils.clamp(original[1] + (y - start.y) * 0.5, -180, 180),
      MathUtils.clamp(original[2] - (x - start.x) * 0.5, -180, 180),
    ];
  }

  const chain = new Quaternion();
  for (let i = parent; i >= 0; i = pose.joints[i].parent) {
    chain.premultiply(rotation(angles(i)));
  }
  const inverse = chain.clone().invert();
  const base = rotation(original);
  const plane = new Plane().setFromNormalAndCoplanarPoint(
    camera.getWorldDirection(new Vector3()),
    node.p.clone().add(offset),
  );
  const ray = new Raycaster();
  const project = (x, y) => {
    ray.setFromCamera(
      new Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
      camera,
    );
    return ray.ray.intersectPlane(plane, new Vector3());
  };
  const origin = project(start.x, start.y);
  const initial = model(node.p.clone().sub(pose.joints[parent].p));
  const direction = initial.clone().normalize();
  return (x, y) => {
    const p = project(x, y);
    if (!p || !origin) return original;
    const goal = initial.clone().add(model(p.sub(origin)));
    if (goal.lengthSq() < 1e-10) return original;
    const delta = new Quaternion().setFromUnitVectors(direction, goal.normalize());
    const local = inverse.clone().multiply(delta).multiply(chain).multiply(base).normalize();
    const { x: a, y: b, z: c } = new Euler().setFromQuaternion(local, 'ZYX');
    // ZYX has two regular representations. A canonical pitch below 90
    // degrees can introduce two unwanted half-turns in adjacent key spans.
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
  };
}
