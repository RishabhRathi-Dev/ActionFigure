// Shared topology rules for indexed keys, attachments and comparison snapshots.
// The C++ compiler validates every parent, required leg chain and physical limit.
export function sameSkeleton(a, b) {
  if (a.species !== b.species || !!a.design !== !!b.design) return false;
  if (!a.design) return true;
  const x = a.design.bones,
    y = b.design.bones;
  return (
    Array.isArray(x) &&
    Array.isArray(y) &&
    x.length === y.length &&
    x.every((v, i) => v?.parent === y[i]?.parent && v?.source === y[i]?.source && v?.name === y[i]?.name)
  );
}

export function template(api, species) {
  const grip = api.rigTemplate(species);
  if (grip < 0) throw new Error('Unable to load this rig template.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const bones = [];
  for (let i = 0; i < 80; ++i) {
    const p = api.templateBone(i);
    if (!p) break;
    const mem = api.memory.buffer;
    const [parent, radius, mass, label, size, count] = new Float64Array(mem, p, 6);
    const name = decoder.decode(new Uint8Array(mem, label, size));
    bones.push({ name, parent, source: i, offset: [0, 0, 0], radius, mass, scale: 1 });
    if (bones.length === count) break;
  }
  return { name: 'New rig', size: 1, grip, bones };
}

export function stageDesign(api, design) {
  const fail = () => {
    throw new Error('Invalid rig. Check bone names, parent links and physical values.');
  };
  if (!design || !Array.isArray(design.bones) || !design.bones.length || design.bones.length > 80) fail();
  const { name, size, grip } = design;
  const encoder = new TextEncoder();
  const label = (text) => {
    if (typeof text !== 'string' || !text.length || text.length > 48 || /[\ud800-\udfff]/u.test(text)) fail();
    const bytes = encoder.encode(text);
    if (bytes.length > 48) throw new Error('Rig and bone names must fit in 48 UTF-8 bytes.');
    const ptr = api.rigLabel();
    new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes);
    return bytes.length;
  };
  const id = (n) => Number.isInteger(n) && n >= -1 && n < 80;
  if (!id(grip) || !Number.isFinite(size) || !api.beginRig(label(name), grip, size)) fail();
  const bones = Array.from(design.bones, (bone) => {
    if (!bone) fail();
    const { name, parent, source, offset, radius, mass, scale } = bone;
    if (
      !id(parent) ||
      !id(source) ||
      !Array.isArray(offset) ||
      offset.length !== 3 ||
      ![...offset, radius, mass, scale].every(Number.isFinite) ||
      !api.appendBone(label(name), parent, source, ...offset, radius, mass, scale)
    )
      fail();
    return { name, parent, source, offset: [...offset], radius, mass, scale };
  });
  return { name, size, grip, bones };
}
