import { Core, RecordingError } from './core.js';
import { videoMotion } from './video-motion.js';

self.onmessage = ({ data }) => {
  try {
    const core = new Core(data.bytes);
    if (Object.hasOwn(data, 'frames')) {
      const recording = videoMotion(core, data.take, data.frames, data.options);
      const buffers = [recording.track.positions.buffer, recording.times.buffer];
      if (recording.before) buffers.push(recording.before.buffer);
      self.postMessage({ recording }, buffers);
      return;
    }
    if (Object.hasOwn(data, 'track')) {
      const recording = core.solveRecording(data.take, data.track, (progress) =>
        self.postMessage({ progress }),
      );
      self.postMessage({ recording }, [recording.samples.buffer, recording.times.buffer]);
      return;
    }
    const trial = core.simulate(data.take, data.options);
    self.postMessage({ trial });
  } catch (error) {
    // Structured cloning an Error does not preserve its custom fields.
    const failure = { error: error?.message || 'Physics trial failed.' };
    if (error instanceof RecordingError && error.retryable) failure.retryable = true;
    self.postMessage(failure);
  }
};
