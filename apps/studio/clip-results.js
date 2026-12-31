import { trackedPose } from './tracked-preview.js';

// Keep angle and placement controls relative to the source. Only pose
// display and baking should read the corrected bank.
export function withCorrection(source, authored, resolved) {
  if (!resolved) return authored;
  const { editorKeys, resolved: saved, ...base } = source;
  const result = { ...base, track: { ...source.track, positions: resolved.positions } };
  return { ...authored, pose: (i) => trackedPose(result, i), bake: () => result };
}

// Compare xyz positions only. The optional final vector is a unit axis.
export function peakShift(source, a, b, curve) {
  const size = source.rig.joints.length * 3;
  const stride = size + (source.rig.prop ? 3 : 0);
  let peak = 0,
    step = 0,
    joint = 0;
  for (let row = 0; row < a.length; row += stride) {
    for (let k = row; k < row + size; k += 3) {
      const d = (a[k] - b[k]) ** 2 + (a[k + 1] - b[k + 1]) ** 2 + (a[k + 2] - b[k + 2]) ** 2;
      if (curve) {
        const bin = Math.round(((row / stride) * (curve.length - 1)) / (source.count - 1));
        curve[bin] = Math.max(curve[bin], d);
      }
      if (d > peak) {
        peak = d;
        step = row / stride;
        joint = (k - row) / 3;
      }
    }
  }
  return { step, joint, distance: Math.sqrt(peak) };
}
