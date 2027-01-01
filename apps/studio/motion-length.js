import { checkRecording, checkedLanding } from './glb.js';
import { maxRecordingSamples } from './recording-limits.js';
import { checkPoseTimes } from './path-retime.js';

// AFVM can omit the clock only when reconstructing it from the duration
// would reproduce every timestamp, including the original terminal row.
function uniform(times) {
  const last = times.length - 1;
  const dt = times[last] / last;
  return times.every((t, i) => i === last || t === i * dt);
}

function resizeClock(source, count, clock = source.times) {
  const last = source.count - 1;
  const seconds = clock?.[last] ?? source.rig.duration;
  const dt = seconds / last;
  const original =
    clock ?? Float64Array.from({ length: source.count }, (_, i) => (i === last ? seconds : i * dt));
  const times = new Float64Array(count);
  times.set(original.subarray(0, count));
  if (count > source.count) {
    // Never redistribute the original frames. An irregular recording
    // continues at its last observed interval, without cumulative drift.
    const regular = uniform(original);
    const interval = seconds - original[last - 1];
    for (let i = source.count; i < count; ++i) times[i] = regular ? i * dt : seconds + (i - last) * interval;
  }
  return times;
}

function resizeBank(bank, size, stride) {
  if (size <= bank.length) return bank.slice(0, size);
  const result = new Float32Array(size);
  result.set(bank);
  const hold = bank.subarray(bank.length - stride);
  for (let i = bank.length; i < size; i += stride) result.set(hold, i);
  return result;
}

// Count includes the terminal sample. A resize changes the source, never
// the key indices or the playback rate. Corrections must be solved again.
export function resizeMotion(source, count) {
  if (!Number.isInteger(count) || count < 2 || count > maxRecordingSamples)
    throw new Error('Choose a frame count between 2 and ' + maxRecordingSamples.toLocaleString() + '.');
  if (
    source?.sourceMotion !== true ||
    !source.take ||
    !Array.isArray(source.rig?.joints) ||
    ((source.times !== undefined || source.variableTime) && !(source.times instanceof Float64Array))
  )
    throw new Error('Expected an editable motion and its sample clock.');
  checkRecording(source);
  if (source.times && source.times.at(-1) !== source.rig.duration)
    throw new Error('Invalid motion duration.');
  checkPoseTimes(source);
  const { resolved, ...base } = source;
  const { track, before, pinSteps = [], editorKeys = [], landing } = base;
  const stride = (base.rig.joints.length + Number(!!base.rig.prop)) * 3;
  const validBank = (bank) => bank instanceof Float32Array && bank.length === base.count * stride;
  if (!validBank(track?.positions) || (before !== undefined && !validBank(before)))
    throw new Error('Invalid motion sample data.');
  const retained = (i) => Number.isInteger(i) && i >= 0 && i < Math.min(count, base.count);
  if (!Array.isArray(editorKeys) || editorKeys.some((k) => !retained(k?.step)))
    throw new Error('Move or remove the later pose keys before shortening the motion.');
  if (!Array.isArray(pinSteps) || pinSteps.some((i) => !retained(i)))
    throw new Error('Keep the protected frames when shortening the motion.');
  if (checkedLanding(landing, base.count)?.last >= count)
    throw new Error('Keep the entire landing when shortening the motion.');
  const times = resizeClock(base, count);
  const poseTimes = base.poseTimes && resizeClock(base, count, base.poseTimes);
  const rig = { ...base.rig, duration: times[count - 1] };
  if (rig.duration < 0.2) throw new Error('Keep at least 0.2 seconds of motion.');
  // Check the duration and glTF float32 precision before allocating banks.
  checkRecording({ take: base.take, rig, count, times });
  if (poseTimes) checkPoseTimes({ ...base, count, poseTimes });
  const size = count * stride;
  return {
    ...base,
    count,
    rig,
    times,
    ...(poseTimes && { poseTimes }),
    ...(!uniform(times) && { variableTime: true }),
    track: { ...track, positions: resizeBank(track.positions, size, stride) },
    ...(before && { before: resizeBank(before, size, stride) }),
  };
}

// Excitation windows are stored as fractions, but a resize should leave
// their start and release on the same samples. The editor owns the take.
export function resizeMuscles(take, oldDuration, newDuration) {
  if (![oldDuration, newDuration].every((t) => Number.isFinite(t) && t > 0))
    throw new Error('Invalid muscle timing.');
  if (oldDuration === newDuration || !take.muscles?.length) return take;
  const muscles = take.muscles.map((m) => {
    // Inactive presets have no pulse to cut. Keep the default full window
    // available if the artist enables the muscle later.
    if (m.excitation === 0 && (m.onset ?? 0) === 0 && (m.release ?? 1) === 1) return m;
    const onset = ((m.onset ?? 0) * oldDuration) / newDuration;
    const release = ((m.release ?? 1) * oldDuration) / newDuration;
    if (release > 1 + 1e-12 || !(onset >= 0 && onset < Math.min(1, release)))
      throw new Error('Move or shorten the muscle pulse before trimming the motion.');
    return { ...m, onset, release: Math.min(1, release) };
  });
  return { ...take, muscles };
}
