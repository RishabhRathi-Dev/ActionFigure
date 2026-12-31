import { checkRecording, checkedLanding } from './glb.js';
import { recordingStem } from './tracked-preview.js';
import { maxRecordingSamples } from './recording-limits.js';

// AFVM v1. A length-prefixed UTF-8 header, aligned to four bytes, then the
// uniform samples as little-endian float32. Each row has one world point per
// joint and an optional unit prop axis. A second block holds the comparison.
// No video, media URLs, decoder state or externally supplied hierarchy.
const magic = 0x4d564641;
const maxHeader = 256 * 1024;
const maxBytes = 8 + maxHeader + maxRecordingSamples * 81 * 3 * 4 * 2;
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const align = (n) => Math.ceil(n / 4) * 4;

function requireValid(ok) {
  if (!ok) throw new Error('Invalid or incomplete video motion file.');
}

function block(values) {
  if (littleEndian) return values;
  const result = new DataView(new ArrayBuffer(values.byteLength));
  for (let i = 0; i < values.length; i++) result.setFloat32(4 * i, values[i], true);
  return result;
}

export function saveVideoMotion(sequence, name) {
  requireValid(sequence?.sourceMotion === true);
  checkRecording(sequence);
  const { take, count, rig, track, before } = sequence;
  const landing = checkedLanding(sequence.landing, count);
  requireValid(rig.duration >= 0.2 && !take.keys.length);
  const size = count * (rig.joints.length + Number(!!rig.prop)) * 3;
  const valid = (v) => v instanceof Float32Array && v.length === size;
  requireValid(valid(track.positions) && (before === undefined || valid(before)));
  const dt = rig.duration / (count - 1);
  requireValid(sequence.times?.every((t, i) => t === (i === count - 1 ? rig.duration : i * dt)));
  validatePoses(track.positions, rig, count);
  if (before) validatePoses(before, rig, count);
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      name: recordingStem(take.species, name),
      take,
      count,
      seconds: rig.duration,
      corrected: !!before,
      mode: sequence.mode ?? 'body',
      loop: sequence.loop ?? false,
      landing,
    }),
  );
  requireValid(header.length <= maxHeader);
  const prefix = new Uint8Array(8 + align(header.length));
  const view = new DataView(prefix.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(4, header.length, true);
  prefix.set(header, 8);
  const parts = [prefix, block(track.positions)];
  if (before) parts.push(block(before));
  return new Blob(parts, { type: 'application/octet-stream' });
}

function readPoses(buffer, rig, count) {
  const values = new Float32Array(buffer);
  if (!littleEndian) {
    const view = new DataView(buffer);
    for (let i = 0; i < values.length; i++) values[i] = view.getFloat32(i * 4, true);
  }
  validatePoses(values, rig, count);
  return values;
}

function validatePoses(values, rig, count) {
  const links = rig.joints.map(({ parent, p }, i) => (i ? p.distanceTo(rig.joints[parent].p) : 0));
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const base = cursor;
    for (let j = 0; j < links.length; j++) {
      const x = values[cursor++],
        y = values[cursor++],
        z = values[cursor++];
      requireValid(Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1000);
      if (!j) continue;
      const a = base + 3 * rig.joints[j].parent;
      const length = Math.hypot(x - values[a], y - values[a + 1], z - values[a + 2]);
      requireValid(Math.abs(length - links[j]) < 0.0002 && length > 0);
    }
    if (rig.prop) {
      const norm = Math.hypot(values[cursor++], values[cursor++], values[cursor++]);
      requireValid(Math.abs(norm - 1) < 1e-5);
    }
  }
}

export async function openVideoMotion(core, file) {
  // Read and validate the bounded header before allocating either pose bank.
  requireValid(file.size >= 8 && file.size <= maxBytes);
  const prefix = new DataView(await file.slice(0, 8).arrayBuffer());
  const length = prefix.getUint32(4, true);
  requireValid(prefix.getUint32(0, true) === magic && length > 0 && length <= maxHeader);
  const start = 8 + align(length);
  requireValid(start < file.size);
  const header = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(await file.slice(8, 8 + length).arrayBuffer()),
  );
  requireValid(header?.version === 1 && typeof header.corrected === 'boolean');
  const { count, seconds, corrected, mode = 'body', loop = false } = header;
  requireValid(['body', 'upper', 'side', 'front'].includes(mode) && typeof loop === 'boolean');
  const take = core.load(header.take);
  requireValid(
    !take.keys.length && take.speed === 1 && !take.travel && Number.isFinite(seconds) && seconds >= 0.2,
  );
  const rig = core.stance(take.physics?.load);
  rig.duration = seconds;
  rig.travel = 0;
  for (const joint of rig.joints) joint.planted = false;
  requireValid(Number.isInteger(count) && count >= 2 && count <= maxRecordingSamples);
  const landing = checkedLanding(header.landing, count);
  const size = count * (rig.joints.length + Number(!!rig.prop)) * 3 * 4;
  requireValid(file.size === start + size * (corrected ? 2 : 1));
  const dt = seconds / (count - 1);
  const times = Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  checkRecording({ take, rig, count, times });
  const read = async (offset) => readPoses(await file.slice(offset, offset + size).arrayBuffer(), rig, count);
  const positions = await read(start);
  const before = corrected ? await read(start + size) : undefined;
  const template = take.design && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  const level = landing ? ' · Estimated landing level +' + Math.round(landing.height * 1000) + ' mm' : '';
  const quality = {
    message:
      'Saved video motion' +
      level +
      (corrected ? ' · Physics corrected · Show original to compare.' : ' · Physics correction off.'),
    warning: false,
  };
  return {
    name: recordingStem(take.species, header.name),
    sequence: {
      mode,
      loop,
      sourceMotion: true,
      tracked: true,
      take,
      rig,
      count,
      times,
      roles,
      track: { positions },
      ...(landing && { landing }),
      before,
      quality,
    },
  };
}
