// Snapshot the channel layout, independent of the current pose, contact
// flags and rig size. Joint indices alone can alias a different custom rig.
function layout(joints) {
  return joints.map(({ name, parent, foot }) => ({ name, parent, foot: !!foot }));
}

function cloneKey({ joint, step, degrees, offset, flight, falloff }) {
  const key = { joint, step, degrees: [...degrees] };
  if (offset) key.offset = [...offset];
  if (flight) key.flight = true;
  if (falloff) key.falloff = falloff;
  return key;
}

export function copyPoseKeys(keys, step, selection, joints, whole = false) {
  const frame = keys.filter((key) => key.step === step);
  if (!frame.length) throw new Error('No pose keys at this frame. Choose a keyed frame.');
  let picked = frame;
  if (!whole && selection.length) {
    const channels = new Map(frame.map((key) => [key.joint, key]));
    picked = [...new Set(selection)].map((joint) => channels.get(joint)).filter(Boolean);
    if (!picked.length)
      throw new Error('No keys on the selected bones here. Select keyed bones or copy the whole pose.');
  }
  return { step, layout: layout(joints), keys: picked.map(cloneKey) };
}

export function pastePoseKeys(clipboard, keys, step, joints, capacity) {
  if (!clipboard?.keys?.length) throw new Error('Copy a pose before pasting.');
  if (
    clipboard.layout?.length !== joints.length ||
    clipboard.layout.some(
      ({ name, parent, foot }, i) =>
        name !== joints[i].name || parent !== joints[i].parent || foot !== !!joints[i].foot,
    )
  )
    throw new Error('This pose belongs to a different rig. Copy from a matching skeleton.');

  const incoming = new Map(clipboard.keys.map((key) => [key.joint, { ...cloneKey(key), step }]));
  const result = keys.map((key) => {
    if (key.step !== step || !incoming.has(key.joint)) return key;
    const replacement = incoming.get(key.joint);
    incoming.delete(key.joint);
    return replacement;
  });
  result.push(...incoming.values());
  if (result.length > capacity)
    throw new Error('Pasting would exceed the limit of ' + capacity + ' keys. Remove some keys first.');

  // Match the native solver: an FK knee, ankle or pad key anywhere in the
  // motion releases that leg. Check the final channels after replacements.
  const rotations = new Set(result.filter((key) => !key.offset).map((key) => key.joint));
  for (const { joint, offset } of result)
    if (offset && joint && (rotations.has(joint - 2) || rotations.has(joint - 1) || rotations.has(joint)))
      throw new Error(
        'Foot placement conflicts with leg rotation keys. Remove one of the two before pasting.',
      );
  return result.map((key) => {
    const copy = cloneKey(key);
    // Pasted keys become independent, but untouched return keys still
    // belong to the original path edit.
    if (key.pathCenter !== undefined) copy.pathCenter = key.pathCenter;
    return copy;
  });
}
