// Resource budgets mirror the recording validator in the shared solver.
export const maxRecordingSeconds = 86400;
export const maxRecordingSamples = 108001;
export const maxRecordingJumps = 4096;

// The contact solver needs at least 1 ms. A timing edit must also honour
// the playback cut at 100 ms. Preserve the native 150 ms limit on earlier
// recordings so reopening and re-solving them gives the same result.
export const timingInterval = (dt) => dt >= 0.001 - 1e-10 && dt <= 0.1;
const nativeInterval = (dt) => dt >= 0.001 - 1e-10 && dt <= 0.15 + 1e-10;
export const recordingInterval = (source) => (source.poseTimes ? timingInterval : nativeInterval);

// Samples on either side of the apex used for the maximum 1.2 m rise.
export const jumpSupportSamples = (rate) => Math.ceil(rate * Math.sqrt((2 * 1.2) / 9.81));

// Subtracting an absolute video offset can move a half-sample tie by
// a fraction of a nanoframe. Keep the original later-sample convention.
export const jumpSample = (apex, dt) => Math.round(apex / dt + 1e-9);
