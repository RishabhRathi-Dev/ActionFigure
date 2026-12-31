// A bone is the link ending at a joint. Only appendages can flex.
// Use template roles even when the artist renamed an arm or a custom link.
export const defaultSecondary = () => ({ strength: 0.85, damping: 0.5, bones: [] });

export function secondaryBones({ rig, roles, take }) {
  const bones = [];
  const roots = new Map();
  for (const [joint, bone] of rig.joints.entries()) {
    const role = roles?.[joint] ?? bone.name;
    let softness;
    if (/^Tail (?:[1-7]|tip)$/.test(role)) softness = 0.95;
    else if (/^Trunk (?:[1-7]|tip)$/.test(role)) softness = 0.68;
    else if (/^(Left|Right) ear$/.test(role)) softness = 0.72;
    else if (role === 'Custom' && take.design?.bones[joint]?.source === -1) softness = 0.85;
    else if (
      /^(Left|Right) (wrist|hand)$/.test(role) &&
      !rig.joints[joint + 1]?.foot &&
      rig.joints.filter((j) => j.foot).length === 2
    )
      softness = take.species === 0 ? 0.36 : 0;
    else continue;
    const root = roots.get(bone.parent) ?? joint;
    roots.set(joint, root);
    bones.push({ joint, name: bone.name, role, root, softness });
  }
  return bones;
}

export function checkedSecondary(value, source) {
  const fail = () => {
    throw new Error('Invalid secondary motion settings or unsupported bone.');
  };
  const fraction = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
  const { strength, damping, bones } = value ?? {};
  if (
    !fraction(strength) ||
    !fraction(damping) ||
    !Array.isArray(bones) ||
    bones.length > 79 ||
    Object.keys(value).length !== 3
  )
    fail();
  const allowed = source && new Set(secondaryBones(source).map((b) => b.joint));
  const seen = new Set();
  for (const entry of bones) {
    const { joint, softness } = entry ?? {};
    if (
      !Number.isInteger(joint) ||
      joint < 1 ||
      joint >= 80 ||
      !fraction(softness) ||
      seen.has(joint) ||
      (allowed && !allowed.has(joint)) ||
      Object.keys(entry).length !== 2
    )
      fail();
    seen.add(joint);
  }
  return { strength, damping, bones: bones.map(({ joint, softness }) => ({ joint, softness })) };
}

export function secondaryWeights(source, options) {
  const { strength, bones } = checkedSecondary(options, source);
  const weights = new Float64Array(source.rig.joints.length);
  for (const { joint, softness } of secondaryBones(source)) weights[joint] = softness * strength;
  for (const { joint, softness } of bones) weights[joint] = softness * strength;
  return weights;
}

// Dense joint numbers can change after removing a branch or retargeting.
// Preserve overrides by role, and by name for user-defined attachments.
export function remapSecondary(options, from, to) {
  const tag = (b) => (b.role === 'Custom' ? 'Custom/' + b.name : b.role);
  const next = new Map(secondaryBones(to).map((b) => [tag(b), b.joint]));
  const prior = new Map(secondaryBones(from).map((b) => [b.joint, tag(b)]));
  return {
    ...options,
    bones: options.bones.flatMap((b) => {
      const joint = next.get(prior.get(b.joint));
      return joint === undefined ? [] : [{ joint, softness: b.softness }];
    }),
  };
}
