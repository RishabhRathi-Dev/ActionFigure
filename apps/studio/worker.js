import { Core } from './core.js';

self.onmessage = ({ data }) => {
  try {
    const trial = new Core(data.bytes).simulate(data.take, data.options);
    self.postMessage({ trial });
  } catch (error) {
    self.postMessage({ error: error.message || 'Physics trial failed.' });
  }
};
