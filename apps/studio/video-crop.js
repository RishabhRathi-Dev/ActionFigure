import { Quaternion, Vector3 } from 'three';
import { landmark } from './retarget.js';

// A brief upside-down detection in a long dropout must not become the
// endpoint for interpolation of the entire gap. Keep sustained inversions
// and those connected to continuous movement.
export function isolatedInversions(frames, start, end, rate) {
  const rows = new Uint8Array(end - start);
  function orientation(i) {
    const w = frames[i]?.world;
    const a = landmark(w, 11),
      b = landmark(w, 12),
      c = landmark(w, 23),
      d = landmark(w, 24);
    if (!a || !b || !c || !d) return 0;
    const rise = 0.5 * (c.y + d.y - a.y - b.y);
    return rise > 0.08 ? 1 : rise < -0.08 ? -1 : 0;
  }
  const missing = (i) => !frames[i]?.world || !frames[i]?.image;
  let final = end - 1;
  while (final >= start && missing(final)) final--;
  function departed(left, first) {
    if (left < start || first > final || first - left - 1 < 0.1 * rate || final - first + 1 > 0.4 * rate)
      return false;
    const image = frames[left].image;
    const hip = (landmark(image, 23)?.x + landmark(image, 24)?.x) / 2;
    if (!(hip < 0.12 || hip > 0.88) || orientation(left) !== 1) return false;
    // Ignore only a brief, disconnected tail after leaving the frame.
    // A reappearing upright torso, a clear foot or an edit wins.
    for (let t = first; t <= final; t++) {
      const f = frames[t];
      if (f?.poseEdited || Number.isFinite(f?.weaponAngle)) return false;
      if (missing(t)) continue;
      const h = (landmark(f.image, 23)?.y + landmark(f.image, 24)?.y) / 2;
      const s = (landmark(f.image, 11)?.y + landmark(f.image, 12)?.y) / 2;
      if (
        !Number.isFinite(h - s) ||
        h - s > 0.06 ||
        [27, 28].some((j) => landmark(f.image, j)?.visibility > 0.55)
      )
        return false;
    }
    return true;
  }
  for (let i = start; i < end; ) {
    if (!missing(i)) {
      i++;
      continue;
    }
    const left = i - 1;
    while (i < end && missing(i)) i++;
    if (departed(left, i)) {
      rows.fill(1, i - start);
      break;
    }
    if (i === end || left < start || i - left - 1 < 0.5 * rate || orientation(left) !== 1) continue;
    const first = i;
    while (i < end && !missing(i) && orientation(i) === -1) i++;
    if (first === i || i - first > 0.16 * rate || i >= end || !missing(i)) continue;
    const last = i;
    while (i < end && missing(i)) i++;
    if (i < end && orientation(i) === 1) {
      for (let t = first; t < last; t++) if (!frames[t].poseEdited) rows[t - start] = 1;
    }
  }
  return rows;
}

// All axes here belong to the source performer, before retargeting.
// When a sustained bottom crop makes both legs unreliable and the
// estimated feet rise to the pelvis, ease into an upright stance in
// the observed hip heading. Leave clear crouches and kicks alone.
export function recoverCroppedStance({ frames, positions, start, end, stride, rate, bones }) {
  const at = (i, j) => i * stride + 3 * j;
  const link = (j) => bones[j].p.clone().sub(bones[bones[j].parent].p);
  const length = [4, 5, 13, 14].map((j) => link(j).length());
  const rest = [4, 5, 7, 13, 14, 16].map((j) => [j, link(j).normalize()]);
  const axis = link(3).setY(0).normalize();
  const forward = new Vector3(),
    target = new Vector3(),
    value = new Vector3(),
    rotation = new Quaternion(),
    blend = new Quaternion(),
    swing = new Quaternion();
  function cropped(i) {
    const f = frames[i];
    if (!f?.image || f.poseEdited) return false;
    const points = [23, 24, 27, 28].map((j) => landmark(f.image, j));
    const visible = (p) => p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 1) > 0.7;
    return (
      points[0]?.y > 0.65 &&
      points[1]?.y > 0.65 &&
      !visible(points[2]) &&
      !visible(points[3]) &&
      positions[at(i, 1) + 1] > 0.35
    );
  }
  const low = new Float32Array(end - start);
  const span = length[0] + length[1];
  let count = 0;
  for (let i = start; i < end; ) {
    if (!cropped(i)) {
      i++;
      continue;
    }
    const first = i;
    let implausible = false;
    while (i < end && cropped(i)) {
      const left = length[0] * positions[at(i, 4) + 1] + length[1] * positions[at(i, 5) + 1];
      const right = length[2] * positions[at(i, 13) + 1] + length[3] * positions[at(i, 14) + 1];
      const reach = -Math.min(left, right) / span;
      if (reach < 0.2) implausible = true;
      low[i - start] = Math.min(1, Math.max(0, (0.62 - reach) / 0.44));
      i++;
    }
    if (!implausible || i - first < 0.25 * rate) continue;
    const margin = Math.max(1, Math.ceil(0.35 * rate));
    for (let t = first; t < i; t++) {
      // A cropped interval can be long. Only brace the portion near an
      // implausibly collapsed leg and taper the estimate at its edges.
      let strength = 0;
      for (let k = Math.max(first, t - margin); k <= Math.min(i - 1, t + margin); k++)
        strength = Math.max(strength, low[k - start] * Math.cos(((k - t) * Math.PI) / (2 * margin)) ** 2);
      const fade =
        strength *
        Math.min(1, first === start ? 1 : (t - first + 1) / margin, i === end ? 1 : (i - t) / margin);
      if (fade < 0.001) continue;
      forward.fromArray(positions, at(t, 3)).setY(0);
      if (forward.lengthSq() < 1e-8) continue;
      forward.normalize();
      rotation.setFromUnitVectors(axis, forward);
      for (const [j, direction] of rest) {
        const k = at(t, j);
        value.fromArray(positions, k).normalize();
        target.copy(direction).applyQuaternion(rotation);
        blend.identity().slerp(swing.setFromUnitVectors(value, target), fade);
        value.applyQuaternion(blend).toArray(positions, k);
      }
      count++;
    }
  }
  return count;
}
