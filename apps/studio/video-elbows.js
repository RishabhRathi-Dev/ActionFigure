import { MathUtils, Vector3 } from 'three';
import { landmark } from './retarget.js';

const cross = (u, v) => u.x * v.y - u.y * v.x;
const error = (reference, link) => Math.atan2(cross(reference, link), reference.dot(link));
const derivative = (link, tangent) => cross(link, tangent) / (link.x ** 2 + link.y ** 2);
const clamp = MathUtils.clamp;

// Resolve roles after retargeting. An elbow swivel on the source
// would move a custom wrist if the arm proportions differed. Branches
// or sockets attached to an elbow must not be left behind.
export function elbowChains(rig, roles, grip) {
  const chains = [];
  const names = roles ?? rig.joints.map((b) => b.name);
  for (const [side, prefix] of ['Left', 'Right'].entries()) {
    if (side && rig.prop && grip === 'forearm') continue;
    const shoulder = names.indexOf(prefix + ' shoulder');
    const elbow = names.indexOf(prefix + ' elbow');
    const wrist = names.indexOf(prefix + ' wrist');
    if (
      Math.min(shoulder, elbow, wrist) < 0 ||
      rig.joints[elbow].parent !== shoulder ||
      rig.joints[wrist].parent !== elbow ||
      rig.prop?.joint === elbow ||
      // Quadruped forepaws already use an independent contact solve.
      rig.joints.some((b) => b.foot && b.parent === wrist) ||
      rig.joints.some((b, j) => b.parent === elbow && j !== wrist)
    )
      continue;
    chains.push({ side, shoulder, elbow, wrist });
  }
  return chains;
}

// The two link lengths and the measured wrist leave one degree of
// freedom. Rotate just the elbow around the shoulder-to-wrist line.
// Minimize visible angular error without moving a hand or prop.
export function refineElbows({ frames, aspect, positions, stride, start, end, rate, chains }) {
  const root = new Vector3(),
    axis = new Vector3(),
    upper = new Vector3(),
    lower = new Vector3();
  const a = new Vector3(),
    b = new Vector3(),
    du = new Vector3(),
    dv = new Vector3();
  const neighbor = new Vector3(),
    endpoint = new Vector3();
  const turns = new Float32Array(end - start);

  for (const { side, shoulder, elbow, wrist } of chains) {
    const offset = (i) => i * stride + 3 * elbow;
    function load(i) {
      const at = offset(i);
      root.fromArray(positions, i * stride + 3 * shoulder);
      upper.fromArray(positions, at).sub(root);
      lower
        .fromArray(positions, i * stride + 3 * wrist)
        .sub(root)
        .sub(upper);
      axis.addVectors(upper, lower).normalize();
    }
    function proposal(i) {
      const f = frames[i];
      if (!f?.image || f.poseEdited) return 0;
      const points = [11, 13, 15, 23].map((j) => landmark(f.image, j + side));
      if (
        !points.every(
          (p) => p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && Number.isFinite(p.visibility ?? 1),
        )
      )
        return 0;
      const trust = Math.min(...points.map((p) => p.visibility ?? 1));
      if (trust <= 0.55) return 0;
      const [s, e, w, h] = points;
      const torso = Math.hypot((s.x - h.x) * aspect, s.y - h.y);
      if (torso < 0.04) return 0;
      a.set((e.x - s.x) * aspect, s.y - e.y, 0);
      b.set((w.x - e.x) * aspect, e.y - w.y, 0);
      const weight =
        MathUtils.smoothstep(trust, 0.55, 0.9) *
        MathUtils.smoothstep(Math.min(a.length(), b.length()) / torso, 0.13, 0.4);
      if (!weight) return 0;
      a.normalize();
      b.normalize();
      load(i);
      const length = upper.length();
      upper.normalize();
      lower.normalize();
      // Reject foreshortened or contradictory observations before
      // differentiating atan2 along the rotation circle.
      const alignment =
        MathUtils.smoothstep(a.dot(upper), 0.1, 0.45) * MathUtils.smoothstep(b.dot(lower), 0.1, 0.45);
      if (!alignment) return 0;
      du.crossVectors(axis, upper);
      dv.crossVectors(axis, lower);
      const u = error(a, upper),
        v = error(b, lower);
      const j = derivative(upper, du),
        k = derivative(lower, dv);
      const delta = -(u * j + 0.85 * v * k) / (j * j + 0.85 * k * k + 0.04);
      if (u * j * delta > 0 || v * k * delta > 0) return 0;
      // Share the remaining angular travel between both ends of
      // each interval. Rotating by t around the wrist axis moves a
      // unit link along an arc of at most t times its tangent length.
      let cap = Math.min(0.4, 0.05 / Math.max(1e-8, length * du.length()));
      function allowance(j, parent, link, speed) {
        neighbor.fromArray(positions, j).sub(endpoint.fromArray(positions, parent));
        const budget = 20 / rate - link.angleTo(neighbor);
        return (0.5 * budget) / Math.max(1e-8, speed);
      }
      for (const adjacent of [i - 1, i + 1])
        if (adjacent >= start && adjacent < end) {
          const j = offset(adjacent);
          cap = Math.min(
            cap,
            allowance(j, adjacent * stride + 3 * shoulder, upper, du.length()),
            allowance(adjacent * stride + 3 * wrist, j, lower, dv.length()),
          );
        }
      if (!(cap > 0)) return 0;
      let turn = weight * alignment * clamp(delta, -cap, cap);
      // Verify the nonlinear projection, including near-straight arms.
      // Later smoothing only shortens this step.
      for (let attempt = 0; attempt < 4; attempt++, turn *= 0.5) {
        du.copy(upper).applyAxisAngle(axis, turn);
        dv.copy(lower).applyAxisAngle(axis, turn);
        if (
          root.y + length * du.y >= 0 &&
          Math.abs(error(a, du)) <= Math.abs(u) &&
          Math.abs(error(b, dv)) <= Math.abs(v)
        )
          return turn;
      }
      return 0;
    }
    for (let i = start; i < end; i++) turns[i - start] = proposal(i);
    // Suppress isolated corrections. Slew toward zero on both sides
    // of a dropout, manual edit or reversal, without crossing a cut.
    const maxStep = 4 / Math.max(8, rate);
    const limit = (x, near) =>
      Math.sign(x) * Math.min(Math.abs(x), maxStep + Math.max(0, Math.sign(x) * near));
    for (let i = 1; i < turns.length; i++) turns[i] = limit(turns[i], turns[i - 1]);
    for (let i = turns.length - 2; i >= 0; i--) turns[i] = limit(turns[i], turns[i + 1]);
    for (let i = start; i < end; i++) {
      const turn = turns[i - start];
      if (!turn) continue;
      load(i);
      upper.applyAxisAngle(axis, turn).add(root);
      if (upper.y >= 0) upper.toArray(positions, offset(i));
    }
  }
}
