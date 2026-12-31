import { checkRecording, checkedLanding } from './glb.js';
import { validateClipKeys } from './clip-keys.js';
import { recordingStem } from './tracked-preview.js';
import { maxRecordingSamples } from './recording-limits.js';

// AFVM. A length-prefixed UTF-8 header, aligned to four bytes, then the
// samples as little-endian float32. Each row has one world point per joint
// and an optional unit prop axis. A second pose block holds the comparison.
// Version 2 stores sparse editor keys in the header and/or exact simulation
// times as count little-endian float64 values just before the first pose.
// Both pose banks stay untouched. Older readers reject clips with new data.
// No video, media URLs, decoder state or externally supplied hierarchy.
const magic = 0x4d564641;
const maxHeader = 256 * 1024;
const maxBytes = 8 + maxHeader + maxRecordingSamples * (81 * 3 * 4 * 2 + 8);
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const align = (n) => Math.ceil(n / 4) * 4;

function requireValid(ok) {
  if (!ok) throw new Error('Invalid or incomplete video motion file.');
}

function block(values) {
  if (littleEndian) return values;
  const result = new DataView(new ArrayBuffer(values.byteLength));
  for (let i = 0; i < values.length; i++) {
    if (values instanceof Float64Array) result.setFloat64(8 * i, values[i], true);
    else result.setFloat32(4 * i, values[i], true);
  }
  return result;
}

function readBlock(buffer, Type) {
  const values = new Type(buffer);
  if (!littleEndian) {
    const view = new DataView(buffer);
    for (let i = 0; i < values.length; i++)
      values[i] = Type === Float64Array ? view.getFloat64(i * 8, true) : view.getFloat32(i * 4, true);
  }
  return values;
}

export function saveVideoMotion(sequence, name) {
  requireValid(sequence?.sourceMotion === true);
  checkRecording(sequence);
  const { take, count, rig, track, before, editorKeys: keys = [], times, variableTime = false } = sequence;
  const editorKeys = validateClipKeys(keys, rig.joints.length, count);
  const landing = checkedLanding(sequence.landing, count);
  requireValid(rig.duration >= 0.2 && !take.keys.length);
  const size = count * (rig.joints.length + Number(!!rig.prop)) * 3;
  const valid = (v) => v instanceof Float32Array && v.length === size;
  requireValid(valid(track.positions) && (before === undefined || valid(before)));
  requireValid(typeof variableTime === 'boolean');
  if (variableTime) requireValid(times instanceof Float64Array && times[count - 1] === rig.duration);
  else {
    const dt = rig.duration / (count - 1);
    requireValid(times?.every((t, i) => t === (i === count - 1 ? rig.duration : i * dt)));
  }
  validatePoses(track.positions, rig, count);
  if (before) validatePoses(before, rig, count);
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: editorKeys.length || variableTime ? 2 : 1,
      name: recordingStem(take.species, name),
      take,
      count,
      seconds: rig.duration,
      corrected: !!before,
      mode: sequence.mode ?? 'body',
      loop: sequence.loop ?? false,
      landing,
      ...(editorKeys.length && { editorKeys }),
      ...(variableTime && { variableTime }),
    }),
  );
  requireValid(header.length <= maxHeader);
  const prefix = new Uint8Array(8 + align(header.length));
  const view = new DataView(prefix.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(4, header.length, true);
  prefix.set(header, 8);
  const parts = [prefix];
  if (variableTime) parts.push(block(times));
  parts.push(block(track.positions));
  if (before) parts.push(block(before));
  return new Blob(parts, { type: 'application/octet-stream' });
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
  requireValid((header?.version === 1 || header?.version === 2) && typeof header.corrected === 'boolean');
  const { count, seconds, corrected, mode = 'body', loop = false, variableTime = false } = header;
  requireValid(['body', 'upper', 'side', 'front'].includes(mode) && typeof loop === 'boolean');
  requireValid(header.variableTime === undefined || variableTime === true);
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
  const editorKeys =
    header.editorKeys === undefined ? [] : validateClipKeys(header.editorKeys, rig.joints.length, count);
  requireValid(header.editorKeys === undefined || editorKeys.length > 0);
  requireValid((header.version === 2) === (editorKeys.length > 0 || variableTime));
  const size = count * (rig.joints.length + Number(!!rig.prop)) * 3 * 4;
  const firstPose = start + (variableTime ? 8 * count : 0);
  requireValid(file.size === firstPose + size * (corrected ? 2 : 1));
  const dt = seconds / (count - 1);
  const times = variableTime
    ? readBlock(await file.slice(start, firstPose).arrayBuffer(), Float64Array)
    : Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  requireValid(times[count - 1] === seconds);
  checkRecording({ take, rig, count, times });
  const read = async (offset) => {
    const values = readBlock(await file.slice(offset, offset + size).arrayBuffer(), Float32Array);
    validatePoses(values, rig, count);
    return values;
  };
  const positions = await read(firstPose);
  const before = corrected ? await read(firstPose + size) : undefined;
  const template = take.design && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  const details = ['Saved video motion'];
  if (editorKeys.length)
    details.push(editorKeys.length + ' editor key' + (editorKeys.length === 1 ? '' : 's'));
  if (landing) details.push('Estimated landing level +' + Math.round(landing.height * 1000) + ' mm');
  if (corrected) details.push('Physics corrected', 'Show original to compare.');
  else details.push(variableTime ? 'Simulation timing preserved.' : 'Physics correction off.');
  const quality = { message: details.join(' · '), warning: false };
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
      ...(variableTime && { variableTime }),
      roles,
      track: { positions },
      ...(editorKeys.length && { editorKeys }),
      ...(landing && { landing }),
      before,
      quality,
    },
  };
}
