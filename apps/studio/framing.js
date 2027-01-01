import { Vector3, MathUtils } from 'three';

const modes = {
  video: [0, 0, 1],
  videoFront: [1, 0, 0],
  orbit: [0.94, 0.3, 1],
  side: [0, 0.06, 1],
  front: [1, 0.09, 0],
  top: [0, 1, 0.001],
};

// For head-on and overhead views the longest dimension can run along
// the lens axis. Account for the nearest corner, not just the center plane.
export function frameCamera(size, aspect, mode, fieldOfView, direction) {
  const dir = (direction?.clone() ?? new Vector3(...modes[mode])).normalize();
  const vertical = Math.tan(MathUtils.degToRad(fieldOfView / 2));
  const width = Math.max(0.2, size.x + size.z * dir.x * 0.7);
  let distance = Math.max(0.2, size.y + size.z * dir.y * 0.36, width / aspect) * 2.16 + 0.12 * size.z;
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize();
  const up = new Vector3().crossVectors(dir, right);
  if (direction || mode === 'videoFront' || mode === 'front' || mode === 'top') distance = 0.2;
  // Each corner imposes four linear inequalities on the camera distance.
  // A corner's own depth matters, especially in wide oblique views.
  const margin = !direction && (mode === 'orbit' || mode === 'side') ? 1.05 : 1.18;
  for (let i = 0; i < 8; ++i) {
    const p = new Vector3(
      (i & 1 ? 0.5 : -0.5) * size.x,
      (i & 2 ? 0.5 : -0.5) * size.y,
      (i & 4 ? 0.5 : -0.5) * size.z,
    );
    const plane = Math.max(Math.abs(p.dot(up)), Math.abs(p.dot(right)) / aspect);
    distance = Math.max(distance, p.dot(dir) + (margin * plane) / vertical);
  }
  return { dir, distance };
}
