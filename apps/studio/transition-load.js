import { MathUtils } from 'three';
import { fitClipSupports } from './clip-support.js';
import { trackedPose } from './tracked-preview.js';

// When a new state starts by sinking onto planted feet, start taking
// that load during the approach. Measure the upcoming compression in
// seconds and metres, independent of the name or origin of either clip.
export function anticipateLoad(source, sections, locked) {
  const {
    times,
    rig,
    track: { positions },
    count,
  } = source;
  const stride = positions.length / count;
  const pads = rig.joints.flatMap((b, j) => (b.foot ? [3 * j + 1] : []));
  const grounded = (i) =>
    pads.some((k) => Math.abs(Math.min(positions[i * stride + k], positions[i * stride + k + 3])) < 0.0005);
  const height = (i) => positions[i * stride + 1];
  for (const [n, edge] of sections.entries()) {
    const next = sections[n + 1];
    if (!edge.edge || !next) continue;
    const seam = edge.end;
    if (locked.has(seam) || !grounded(seam)) continue;
    const length = height(seam);
    const lead = Math.min(0.23, 0.8 * (times[seam] - times[edge.start]));
    if (length <= 0 || lead < 0.06) continue;
    let bottom = seam;
    for (let i = seam + 1; i <= next.end; i++) {
      if (
        times[i] - times[seam] > 0.34 ||
        times[i] - times[i - 1] > 0.1 ||
        !grounded(i) ||
        height(i) > height(bottom) + 0.004 * length
      )
        break;
      if (height(i) < height(bottom)) bottom = i;
      if (locked.has(i)) break;
    }
    const duration = times[bottom] - times[seam],
      depth = height(seam) - height(bottom);
    if (duration < 0.08 || depth < 0.045 * length) continue;
    // Start with a soft bend, still descending through the join. Fade
    // it out as the actual crouch reaches its low point. The ends have
    // zero velocity and acceleration, including at nearby keyed poses.
    const amount = Math.min(0.24 * depth, 0.055 * length, 1.6 * lead ** 2, 1.6 * duration ** 2);
    const rows = [];
    for (let i = edge.start + 1; i < bottom; i++) {
      const t = times[i] - times[seam];
      if (t <= -lead) continue;
      const drop =
        amount *
        MathUtils.smootherstep(t, -lead, Math.min(0.08, duration * 0.38)) *
        (1 - MathUtils.smootherstep(t, 0, duration));
      rows.push({ i, pose: trackedPose(source, i), drop });
    }
    // Use one gain for the entire window. Dropping one unsupported
    // sample would reintroduce the pop this pass is intended to remove.
    for (const gain of [1, 0.5, 0.25]) {
      const fits = [];
      for (const { pose, drop } of rows) {
        const edited = {
          joints: pose.joints.map((b) => ({ ...b, p: b.p.clone().setY(b.p.y - drop * gain) })),
        };
        if (
          !fitClipSupports(pose, edited) ||
          edited.joints.some((b, j) => b.p.y < Math.min(0, pose.joints[j].p.y) - 1e-6)
        )
          break;
        if (pose.prop) {
          const { joint, length, axis } = pose.prop;
          if (edited.joints[joint].p.y + length * axis.y < 0) break;
        }
        fits.push(edited);
      }
      if (fits.length !== rows.length) continue;
      for (const [k, { joints }] of fits.entries())
        for (const [j, { p }] of joints.entries()) p.toArray(positions, rows[k].i * stride + j * 3);
      break;
    }
  }
}
