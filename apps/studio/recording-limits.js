// Resource budgets mirror the recording validator in the shared solver.
export const maxRecordingSeconds = 86400;
export const maxRecordingSamples = 108001;
export const maxRecordingJumps = 4096;

// Samples on either side of the apex used for the maximum 1.2 m rise.
export const jumpSupportSamples = (rate) => Math.ceil(rate * Math.sqrt((2 * 1.2) / 9.81));

// Subtracting an absolute video offset can move a half-sample tie by
// a fraction of a nanoframe. Keep the original later-sample convention.
export const jumpSample = (apex, dt) => Math.round(apex / dt + 1e-9);
