import { openVideoMotion, saveVideoMotion } from './video-file.js';
import { validateGraph } from './state-graph.js';
import { compileClipKeys } from './clip-keys.js';
import { checkedSecondary } from './secondary-settings.js';
import { motionRig } from './custom-motion.js';

const maxHeader = 256 * 1024,
  maxBytes = 512 * 1024 * 1024;
const magic = 0x47464141; // AAFG, little endian
function check(ok) {
  if (!ok) throw new Error('Invalid or incomplete animation graph.');
}

// Each reusable animation is embedded once as its original AFVM file,
// including the clock, editable keys and any displayed correction.
export function saveGraph(graph) {
  validateGraph(graph);
  const parts = [];
  const clips = graph.clips.map(({ id, name, source }) => {
    const file = saveVideoMotion(source, name);
    parts.push(file);
    return { id, name, size: file.size };
  });
  // A v1 reader must not silently discard an explicit output skeleton.
  const version = graph.secondary ? 3 : graph.target ? 2 : 1;
  const json = new TextEncoder().encode(JSON.stringify({ ...graph, version, clips }));
  check(json.length <= maxHeader);
  const prefix = new DataView(new ArrayBuffer(8));
  prefix.setUint32(0, magic, true);
  prefix.setUint32(4, json.length, true);
  const result = new Blob([prefix, json, ...parts], { type: 'application/octet-stream' });
  if (result.size > maxBytes) throw new Error('Remove unused animations to keep this graph under 512 MiB.');
  return result;
}

export async function openGraph(core, file) {
  check(file?.size >= 8 && file.size <= maxBytes);
  const header = new DataView(await file.slice(0, 8).arrayBuffer());
  const length = header.getUint32(4, true);
  check(header.getUint32(0, true) === magic && length <= maxHeader && file.size >= 8 + length);
  const raw = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(await file.slice(8, 8 + length).arrayBuffer()),
  );
  check(
    raw?.version === (raw?.secondary !== undefined ? 3 : raw?.target !== undefined ? 2 : 1) &&
      Array.isArray(raw.clips) &&
      raw.clips.length <= 64 &&
      Array.isArray(raw.nodes) &&
      Array.isArray(raw.edges),
  );
  // Rebuild custom bones and sockets through the same compiler as Studio.
  // The header never supplies world joints, mappings or mass buffers.
  const target = raw.target === undefined ? undefined : core.load(raw.target);
  const secondary = raw.version === 3 && checkedSecondary(raw.secondary, target && motionRig(core, target));
  const clips = [];
  let cursor = 8 + length;
  for (const { id, name, size } of raw.clips) {
    check(Number.isInteger(size) && size > 8 && cursor + size <= file.size);
    const { sequence } = await openVideoMotion(core, file.slice(cursor, cursor + size));
    compileClipKeys(sequence, sequence.editorKeys ?? []).validate?.();
    clips.push({ id, name, source: sequence });
    cursor += size;
  }
  check(cursor === file.size);
  return validateGraph({
    ...(target && { target }),
    ...(secondary && { secondary }),
    name: raw.name,
    auto: raw.auto,
    start: raw.start,
    clips,
    nodes: raw.nodes.map(({ id, clip, x, y, first, last }) => ({ id, clip, x, y, first, last })),
    edges: raw.edges.map(({ id, from, to, seconds }) => ({ id, from, to, seconds })),
  });
}
