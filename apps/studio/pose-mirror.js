const opposite = { left: 'right', right: 'left', l: 'r', r: 'l' };

// Keep side markers separate from ordinary letters in names such as Tail.
// Accept e.g. Left wing, wing.R, L_fin and LeftWing on custom branches.
function describe(joint, role, bone) {
  const custom = role === 'Custom' || joint.source === -1 || bone?.source === -1;
  const name = custom ? joint.name : (role ?? joint.name);
  if (typeof name !== 'string' || !name) return;
  const label = name
    .replace(/^([Ll]eft|[Rr]ight)(?=[A-Z])/, '$1 ')
    .replace(/([a-z0-9])(Left|Right)$/, '$1 $2')
    .toLowerCase();
  let markers = 0;
  const mate = label.replace(/(^|[ ._:-])(left|right|l|r)(?=$|[ ._:-])/g, (_, space, side) => {
    markers++;
    return space + opposite[side];
  });
  return { label, custom, mate: markers === 1 ? mate : undefined, center: !markers && !custom };
}

// Designer names its reflected copies "Mirror N". N is allocated by name
// availability and says nothing about the source bone. Compare rest offsets
// in model coordinates, never animated positions from the displayed pose.
function reflected(a, b) {
  return (
    a?.length === 3 &&
    b?.length === 3 &&
    a[1] * b[1] < 0 &&
    Math.hypot(a[0] - b[0], a[1] + b[1], a[2] - b[2]) < 1e-7
  );
}

function counterparts(joints, roles, bones) {
  const pairs = [];
  const children = new Map();
  const labels = joints.map((joint, i) => {
    const parent = joint?.parent;
    if (!Number.isInteger(parent) || parent < -1 || parent >= i) return;
    const entry = describe(joint, roles?.[i], bones?.[i]);
    if (!entry) return;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(i);
    return entry;
  });
  const named = (i, j) =>
    labels[i].custom === labels[j].custom &&
    (labels[i].center ? i === j : labels[i].mate === labels[j].label && labels[j].mate === labels[i].label);
  const copy = (i, j) =>
    i !== j &&
    labels[i].custom &&
    labels[j].custom &&
    [i, j].some((k) => /^mirror \d+$/.test(labels[k].label)) &&
    reflected(bones[i]?.offset, bones[j]?.offset);

  // Parents precede children. Match both directions together so a missing
  // limb or ambiguous sibling never turns a sparse edit into a collision.
  function match(left, right, accept) {
    const candidates = (i, group) =>
      group.filter((j) => pairs[j] === undefined && !!joints[i].foot === !!joints[j].foot && accept(i, j));
    for (const i of left) {
      if (pairs[i] !== undefined) continue;
      const targets = candidates(i, right);
      if (targets.length !== 1) continue;
      const j = targets[0];
      if (candidates(j, left).length !== 1) continue;
      pairs[i] = j;
      pairs[j] = i;
    }
  }
  for (let parent = -1; parent < joints.length; parent++) {
    const other = parent === -1 ? -1 : pairs[parent];
    if (other === undefined || other < parent) continue;
    const left = children.get(parent),
      right = children.get(other);
    if (!left || !right) continue;
    match(left, right, named);
    if (bones) match(left, right, copy);
  }
  return pairs;
}

const flip = (value) => (value === 0 ? 0 : -value);

// Model rotation axes are axial vectors. Reflecting model Y changes the
// sign of X and Z rotations, preserving ZYX order and the signed key path.
// Stored offsets are ordinary vectors in the viewport's Y-up space.
export function mirrorPoseKeys(keys, joints, roles, bones) {
  const pairs = counterparts(joints, roles, bones);
  const mirrored = [];
  for (const { joint, step, degrees, offset, flight, falloff } of keys) {
    if (!Number.isInteger(joint)) continue;
    const target = pairs[joint];
    if (target === undefined) continue;
    const [x, y, z] = degrees;
    const key = { joint: target, step, degrees: [flip(x), y, flip(z)] };
    if (offset) key.offset = [offset[0], offset[1], flip(offset[2])];
    if (flight) key.flight = true;
    if (falloff) key.falloff = falloff;
    mirrored.push(key);
  }
  return mirrored;
}
