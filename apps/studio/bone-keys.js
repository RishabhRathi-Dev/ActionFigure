// Pose edits belong to the selection, while IK and foot placement keep
// their own controller-specific keys. Preserve existing position channels.
export function boneKeyState(keys, step, selection, constrained) {
  const keyed = new Set(keys.filter((k) => k.step === step).map((k) => k.joint));
  const members = selection.indices;
  return {
    keyed: members.some((j) => keyed.has(j)),
    canAdd: members.some((j) => !keyed.has(j) && !constrained(j)),
    locked: !selection.size || constrained(selection.active),
  };
}

export function editBoneKeys({ keys, step, selection, constrained, angles, offset }, change) {
  const active = selection.active;
  if (active < 0 || (change && constrained(active))) return;
  const here = new Map(keys.filter((k) => k.step === step).map((k) => [k.joint, k]));
  const edits = new Map();
  const start = change && angles(active);
  const target = change && (change.degrees ?? start.map((a, i) => (i === change.axis ? change.angle : a)));
  for (const joint of selection.indices) {
    if (constrained(joint) || (!change && here.has(joint))) continue;
    const degrees = [...angles(joint)].map((value, axis) => {
      if (!change) return value;
      if (joint === active) return target[axis];
      const angle = value + (target[axis] - start[axis]);
      return angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle;
    });
    const key = { joint, step, degrees };
    if (joint === 0 && keys.some((k) => k.joint === 0 && k.offset)) key.offset = offset();
    edits.set(joint, key);
  }
  if (!edits.size) return;
  return [...keys.filter((k) => k.step !== step || !edits.has(k.joint)), ...edits.values()];
}
