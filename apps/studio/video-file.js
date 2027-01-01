import { checkRecording, checkedLanding } from './glb.js';
import { compileClipKeys, validateClipKeys } from './clip-keys.js';
import { recordingStem } from './tracked-preview.js';
import { maxRecordingSamples } from './recording-limits.js';
import { checkedSecondary } from './secondary-settings.js';
import { checkPoseTimes } from './path-retime.js';

// AFVM. A length-prefixed UTF-8 header, aligned to four bytes, then the
// samples as little-endian float32. Each row has one world point per joint
// and an optional unit prop axis. A second pose block holds the comparison.
// Version 2 stores sparse editor keys in the header and/or exact simulation
// times as count little-endian float64 values just before the first pose.
// Version 3 appends the editor physics result after all existing banks.
// Version 4 records Auto physics or protected samples on draft copies.
// Version 5 adds editable follow-through settings in the correction.
// Version 6 stores the original interpolation clock immediately after
// the retimed playback clock. Both contain count little-endian float64s.
// Version 7 distinguishes local foot constraints from whole-pose pins.
// Version 8 saves the yaw of a planted foot in radians about world up.
// Version 9 includes steps that drive travel on a self-animated clip.
// Version 10 separates the path heading from the local footprint yaw.
// Version 11 stores the editable centreline on the first key of each stroke.
// Both input banks stay untouched. Older readers reject clips with new data.
// No video, media URLs, decoder state or externally supplied hierarchy.
const magic = 0x4d564641;
const legacyHeader = 256 * 1024;
const maxHeader = 512 * 1024;
const maxBytes = 8 + maxHeader + maxRecordingSamples * (81 * 3 * 4 * 3 + 16);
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

function resolutionSettings(value, source) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value));
  const { strength, friction, influence } = value;
  const bounded = (x, max) => Number.isFinite(x) && x >= 0 && x <= max;
  requireValid(bounded(strength, 1) && bounded(friction, 2) && bounded(influence, 1));
  requireValid(value.autoPhysics === undefined || value.autoPhysics === true);
  const secondary = value.secondary === undefined ? undefined : checkedSecondary(value.secondary, source);
  requireValid(
    value.secondaryOnly === undefined || (value.secondaryOnly === true && secondary && !value.autoPhysics),
  );
  return {
    strength,
    friction,
    influence,
    ...(value.autoPhysics && { autoPhysics: true }),
    ...(secondary && { secondary }),
    ...(value.secondaryOnly && { secondaryOnly: true }),
  };
}
function versionFor(settings, pins, edited, retimed, keys) {
  if (keys.some((k) => k.route)) return 11;
  if (keys.some((k) => k.heading !== undefined)) return 10;
  if (keys.some((k) => k.footstep)) return 9;
  if (keys.some((k) => k.yaw !== undefined)) return 8;
  if (keys.some((k) => k.contact)) return 7;
  if (retimed) return 6;
  return settings?.secondary ? 5 : settings?.autoPhysics || pins ? 4 : settings ? 3 : edited ? 2 : 1;
}

function checkedPins(pins, count) {
  if (pins === undefined) return;
  requireValid(
    Array.isArray(pins) &&
      pins.length > 0 &&
      pins.length <= count &&
      pins.every(
        (step, i) => Number.isInteger(step) && step >= 0 && step < count && (!i || step > pins[i - 1]),
      ),
  );
  return pins;
}

// Check whole authored poses, including inherited rotations and placement
// constraints. A rigid translation or reversed axis can pass link checks.
function validatePinnedSteps(sequence, keys, positions) {
  const authored = compileClipKeys(sequence, keys);
  const stride = 3 * (sequence.rig.joints.length + Number(!!sequence.rig.prop));
  for (const step of new Set([
    0,
    sequence.count - 1,
    ...(sequence.pinSteps ?? []),
    ...keys.filter((key) => !key.contact).map((key) => key.step),
  ])) {
    const { joints, prop } = authored.pose(step, true);
    let cursor = step * stride;
    const check = ({ x, y, z }) => {
      requireValid(
        Math.hypot(x - positions[cursor], y - positions[cursor + 1], z - positions[cursor + 2]) < 0.0002,
      );
      cursor += 3;
    };
    for (const { p } of joints) check(p);
    if (prop) check(prop.axis);
  }
  for (const { contact, joint, step } of keys) {
    if (!contact) continue;
    const { joints } = authored.pose(step, true);
    for (const i of [joint, joint + 1]) {
      const k = step * stride + i * 3;
      const { x, y, z } = joints[i].p;
      requireValid(Math.hypot(x - positions[k], y - positions[k + 1], z - positions[k + 2]) < 0.0002);
    }
  }
}

export function saveVideoMotion(sequence, name) {
  requireValid(sequence?.sourceMotion === true);
  checkRecording(sequence);
  checkPoseTimes(sequence);
  const { take, count, rig, track, before, editorKeys: keys = [], times, variableTime = false } = sequence;
  const editorKeys = validateClipKeys(keys, rig.joints.length, count, rig.joints);
  requireValid(
    sequence.selfAnimated === true || !editorKeys.some((k) => k.footstep && k.heading === undefined),
  );
  const { resolved, poseTimes } = sequence;
  const settings = resolved === undefined ? undefined : resolutionSettings(resolved, sequence);
  const pinSteps = checkedPins(sequence.pinSteps, count);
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
  if (settings) {
    requireValid(valid(resolved.positions));
    validatePoses(resolved.positions, rig, count);
    validatePinnedSteps(
      {
        sourceMotion: true,
        selfAnimated: sequence.selfAnimated,
        rig,
        track,
        count,
        times,
        poseTimes,
        landing,
        pinSteps,
      },
      editorKeys,
      resolved.positions,
    );
  }
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: versionFor(settings, pinSteps, editorKeys.length || variableTime, poseTimes, editorKeys),
      pinSteps,
      name: recordingStem(take.species, name),
      ...(sequence.selfAnimated === true && { selfAnimated: true }),
      take,
      count,
      seconds: rig.duration,
      corrected: !!before,
      mode: sequence.mode ?? 'body',
      loop: sequence.loop ?? false,
      landing,
      ...(editorKeys.length && { editorKeys }),
      ...(variableTime && { variableTime }),
      ...(poseTimes && { poseTimes: true }),
      ...(settings && { resolved: settings }),
    }),
  );
  requireValid(header.length <= (editorKeys.some((k) => k.route) ? maxHeader : legacyHeader));
  const prefix = new Uint8Array(8 + align(header.length));
  const view = new DataView(prefix.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(4, header.length, true);
  prefix.set(header, 8);
  const parts = [prefix];
  if (variableTime) parts.push(block(times));
  if (poseTimes) parts.push(block(poseTimes));
  parts.push(block(track.positions));
  if (before) parts.push(block(before));
  if (settings) parts.push(block(resolved.positions));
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
  // Read and validate the bounded header before allocating any pose bank.
  requireValid(file.size >= 8 && file.size <= maxBytes);
  const prefix = new DataView(await file.slice(0, 8).arrayBuffer());
  const length = prefix.getUint32(4, true);
  requireValid(prefix.getUint32(0, true) === magic && length > 0 && length <= maxHeader);
  const start = 8 + align(length);
  requireValid(start < file.size);
  const header = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(await file.slice(8, 8 + length).arrayBuffer()),
  );
  requireValid(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(header?.version) && typeof header.corrected === 'boolean',
  );
  requireValid(header.version === 11 || length <= legacyHeader);
  const { count, seconds, corrected, mode = 'body', loop = false, variableTime = false } = header;
  requireValid(['body', 'upper', 'side', 'front'].includes(mode) && typeof loop === 'boolean');
  requireValid(header.variableTime === undefined || variableTime === true);
  requireValid(header.poseTimes === undefined || (variableTime && header.poseTimes === true));
  requireValid(header.selfAnimated === undefined || typeof header.selfAnimated === 'boolean');
  const take = core.load(header.take);
  requireValid(
    !take.keys.length && take.speed === 1 && !take.travel && Number.isFinite(seconds) && seconds >= 0.2,
  );
  const rig = core.stance(take.physics?.load);
  const template = take.design && core.rigTemplate(take.species);
  const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
  const settings =
    header.resolved === undefined ? undefined : resolutionSettings(header.resolved, { take, rig, roles });
  if (settings) requireValid(Object.keys(header.resolved).length === Object.keys(settings).length);
  rig.duration = seconds;
  rig.travel = 0;
  for (const joint of rig.joints) joint.planted = false;
  requireValid(Number.isInteger(count) && count >= 2 && count <= maxRecordingSamples);
  const landing = checkedLanding(header.landing, count);
  const editorKeys =
    header.editorKeys === undefined
      ? []
      : validateClipKeys(header.editorKeys, rig.joints.length, count, rig.joints);
  requireValid(header.editorKeys === undefined || editorKeys.length > 0);
  const pinSteps = checkedPins(header.pinSteps, count);
  const version = versionFor(
    settings,
    pinSteps,
    editorKeys.length || variableTime,
    header.poseTimes,
    editorKeys,
  );
  requireValid(header.version === version);
  requireValid(
    header.selfAnimated === true || !editorKeys.some((k) => k.footstep && k.heading === undefined),
  );
  const size = count * (rig.joints.length + Number(!!rig.prop)) * 3 * 4;
  const afterTimes = start + (variableTime ? 8 * count : 0);
  const firstPose = afterTimes + (header.poseTimes ? 8 * count : 0);
  const afterInputs = firstPose + size * (corrected ? 2 : 1);
  requireValid(file.size === afterInputs + (settings ? size : 0));
  const dt = seconds / (count - 1);
  const times = variableTime
    ? readBlock(await file.slice(start, afterTimes).arrayBuffer(), Float64Array)
    : Float64Array.from({ length: count }, (_, i) => (i === count - 1 ? seconds : i * dt));
  requireValid(times[count - 1] === seconds);
  checkRecording({ take, rig, count, times });
  const poseTimes =
    header.poseTimes && readBlock(await file.slice(afterTimes, firstPose).arrayBuffer(), Float64Array);
  checkPoseTimes({ take, rig, count, variableTime, poseTimes });
  const read = async (offset) => {
    const values = readBlock(await file.slice(offset, offset + size).arrayBuffer(), Float32Array);
    validatePoses(values, rig, count);
    return values;
  };
  const positions = await read(firstPose);
  const before = corrected ? await read(firstPose + size) : undefined;
  const resolved = settings && { ...settings, positions: await read(afterInputs) };
  if (resolved)
    validatePinnedSteps(
      {
        sourceMotion: true,
        selfAnimated: header.selfAnimated,
        rig,
        track: { positions },
        count,
        times,
        poseTimes,
        landing,
        pinSteps,
      },
      editorKeys,
      resolved.positions,
    );
  const details = [
    header.selfAnimated
      ? 'Custom motion'
      : resolved || editorKeys.length
        ? 'Saved motion'
        : 'Saved video motion',
  ];
  if (poseTimes) details.push('Motion path timing preserved');
  if (settings?.secondary) details.push('Secondary motion applied');
  if (editorKeys.length)
    details.push(editorKeys.length + ' editor key' + (editorKeys.length === 1 ? '' : 's'));
  if (landing) details.push('Estimated landing level +' + Math.round(landing.height * 1000) + ' mm');
  if ((resolved && !resolved.secondaryOnly) || corrected) {
    details.push(
      resolved?.autoPhysics
        ? 'Auto physics'
        : resolved && !resolved.secondaryOnly
          ? 'Editor physics applied'
          : 'Physics corrected',
    );
    if (corrected) details.push('Show original to compare.');
  } else if (!header.selfAnimated && !resolved && !poseTimes)
    details.push(variableTime ? 'Simulation timing preserved.' : 'Physics correction off.');
  const quality = { message: details.join(' · '), warning: false };
  return {
    name: recordingStem(take.species, header.name),
    sequence: {
      mode,
      loop,
      sourceMotion: true,
      ...(header.selfAnimated === true && { selfAnimated: true }),
      tracked: true,
      take,
      rig,
      count,
      times,
      ...(variableTime && { variableTime }),
      ...(poseTimes && { poseTimes }),
      roles,
      track: { positions },
      ...(editorKeys.length && { editorKeys }),
      ...(pinSteps && { pinSteps }),
      ...(resolved && { resolved }),
      ...(landing && { landing }),
      before,
      quality,
    },
  };
}
