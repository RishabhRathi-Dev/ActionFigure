import { Quaternion, Vector3 } from 'three';

const zero = new Vector3();
const ground = () => 0;
const tolerance = 1e-6; // metres
const finite = (p) => Number.isFinite(p?.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

// Compare clearance at both world positions. A capture may already be a
// little below its estimated floor, or one foot may be on a higher step.
function clearsFloor(source, target, floorAt) {
  const start = floorAt(source);
  const end = floorAt(target);
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    target.y - end >= Math.min(0, source.y - start) - tolerance
  );
}

// Carry the FK bend plane to the new ankle direction by the shortest
// swing. A straight leg has no reliable bend plane. Use the toe heading
// in that case, reversed for front paws whose elbows fold backwards.
function bendPole(upper, axis, aim, heading, front) {
  const pole = upper.clone().projectOnPlane(axis);
  if (pole.lengthSq() < 1e-8 * upper.lengthSq()) {
    pole.copy(heading).projectOnPlane(axis);
    if (front) pole.negate();
  }
  if (axis.dot(aim) > -0.999999) pole.applyQuaternion(new Quaternion().setFromUnitVectors(axis, aim));
  pole.projectOnPlane(aim);
  if (pole.lengthSq() < 1e-16) {
    if (Math.abs(aim.x) < 0.9) pole.set(1, 0, 0);
    else pole.set(0, 0, 1);
    pole.projectOnPlane(aim);
    if (front) pole.negate();
  }
  return pole.normalize();
}

function fitLeg(source, edited, pad, shift, front, floorAt, fitted) {
  const toe = pad + 1;
  const ankle = source[pad].parent;
  const bend = source[ankle]?.parent;
  const mount = source[bend]?.parent;
  if (!source[mount] || source[toe]?.parent !== pad || !finite(shift)) return false;
  const root = edited[mount].p;
  const a = source[mount].p.distanceTo(source[bend].p);
  const b = source[bend].p.distanceTo(source[ankle].p);
  const goal = source[ankle].p.clone().add(shift);
  const aim = goal.clone().sub(root);
  const d = aim.length();
  const near = Math.abs(a - b);
  const far = a + b;
  if (!(a > 0 && b > 0 && d >= near - tolerance && d <= far + tolerance)) return false;
  // At full extension a rounding error can put the requested ankle just
  // beyond the two reach spheres. Move the entire foot by that error.
  const axis = edited[ankle].p.clone().sub(root).normalize();
  const upper = edited[bend].p.clone().sub(root);
  const span = Math.max(near, Math.min(far, d));
  if (d > 0) aim.divideScalar(d);
  else aim.copy(upper).normalize();
  if (span !== d) goal.addScaledVector(aim, span - d);
  const delta = span === d ? shift : goal.clone().sub(source[ankle].p);
  fitted[ankle] = goal;
  fitted[pad] = source[pad].p.clone().add(delta);
  fitted[toe] = source[toe].p.clone().add(delta);

  if (
    goal.equals(edited[ankle].p) &&
    Math.abs(upper.length() - a) < 1e-12 &&
    Math.abs(edited[bend].p.distanceTo(goal) - b) < 1e-12
  ) {
    // Exact passthrough avoids introducing noise at unedited samples.
    fitted[bend] = edited[bend].p.clone();
  } else if (span === 0) {
    fitted[bend] = root.clone().add(upper.setLength(a));
  } else {
    const heading = edited[toe].p.clone().sub(edited[pad].p);
    const pole = bendPole(upper, axis, aim, heading, front);
    const along = 0.5 * (span + ((a - b) * far) / span);
    const radius = Math.sqrt(Math.max(0, (a - along) * (a + along)));
    fitted[bend] = root.clone().addScaledVector(aim, along).addScaledVector(pole, radius);
  }
  if (
    Math.abs(root.distanceTo(fitted[bend]) - a) > tolerance ||
    Math.abs(goal.distanceTo(fitted[bend]) - b) > tolerance ||
    !clearsFloor(source[mount].p, root, floorAt)
  )
    return false;
  for (const i of [bend, ankle, pad, toe])
    if (!finite(fitted[i]) || !clearsFloor(source[i].p, fitted[i], floorAt)) return false;
  return true;
}

// Positions are absolute Three.js points, including recorded travel.
// Stage every leg first. A failed reach must leave the entire FK pose intact.
export function fitClipSupports(
  sourcePose,
  editedPose,
  offsets = [],
  floorAt = ground,
  released = new Set(),
) {
  const source = sourcePose?.joints;
  const edited = editedPose?.joints;
  if (!source?.length || source.length !== edited?.length) return false;
  const pads = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i]?.parent !== edited[i]?.parent || !finite(source[i]?.p) || !finite(edited[i]?.p))
      return false;
    if (source[i].foot) pads.push(i);
  }
  const fitted = [];
  for (const [slot, pad] of pads.entries()) {
    if (released.has(pad)) continue;
    const front = pads.length === 4 && slot % 2 === 1;
    if (!fitLeg(source, edited, pad, offsets[pad] ?? zero, front, floorAt, fitted)) return false;
  }

  // Extra branches inherit the change to the limb they are attached to,
  // including its rotation. Other FK channels and the prop stay untouched.
  const turns = [];
  for (let i = 0; i < edited.length; i++) {
    const parent = edited[i].parent;
    if (fitted[i] || !fitted[parent]) continue;
    if (!turns[parent]) {
      const base = edited[parent].parent;
      const from = edited[parent].p.clone().sub(edited[base].p).normalize();
      const to = fitted[parent]
        .clone()
        .sub(fitted[base] ?? edited[base].p)
        .normalize();
      turns[parent] = new Quaternion().setFromUnitVectors(from, to);
    }
    turns[i] = turns[parent];
    fitted[i] = edited[i].p.clone().sub(edited[parent].p).applyQuaternion(turns[i]).add(fitted[parent]);
  }
  if (source === edited) {
    if (sourcePose === editedPose) return fitted.every((p, i) => p.equals(source[i].p));
    editedPose.joints = edited.slice();
  }
  for (let i = 0; i < fitted.length; i++) {
    if (!fitted[i]) continue;
    if (source[i] === edited[i]) editedPose.joints[i] = { ...edited[i], p: fitted[i] };
    else if (source[i].p === edited[i].p) edited[i].p = fitted[i];
    else edited[i].p.copy(fitted[i]);
  }
  return true;
}
