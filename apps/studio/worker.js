import { Core } from './core.js';

self.onmessage = ({ data }) => {
  try {
    const core = new Core(data.bytes);
    if (data.track) {
      const recording = core.solveRecording(data.take, data.track);
      self.postMessage({ recording }, [recording.samples.buffer]);
      return;
    }
    const trial = core.simulate(data.take, data.options);
    self.postMessage({ trial });
  } catch (error) {
    self.postMessage({ error: error.message || 'Physics trial failed.' });
  }
};
