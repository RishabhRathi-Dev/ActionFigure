import { solveEditedClip } from './clip-solve.js';
import { Core, defaults, RecordingError, restoreVectors } from './core.js';
import { composeGraph } from './state-graph.js';
import { videoMotion } from './video-motion.js';

self.onmessage = ({ data }) => {
  try {
    const core = new Core(data.bytes);
    if (data.graph) {
      restoreVectors({ frames: data.graph.clips.map((clip) => clip.source.rig) });
      const recording = composeGraph(core, data.graph);
      const { source } = recording;
      const buffers = [source.track.positions.buffer, source.times.buffer];
      if (data.graph.auto || data.graph.secondary) {
        const settings = {
          ...(data.graph.auto ? { autoPhysics: true } : { secondaryOnly: true }),
          ...(data.graph.secondary && { secondary: data.graph.secondary }),
          strength: 1,
          friction: source.take.physics?.friction ?? defaults.friction,
          influence: 1,
        };
        const solved = solveEditedClip(core, { source, keys: [], settings });
        source.resolved = { ...settings, positions: solved.positions };
        recording.stats = solved.stats;
        buffers.push(solved.positions.buffer);
      }
      self.postMessage({ recording }, buffers);
      return;
    }
    if (data.clip) {
      restoreVectors({ frames: [data.clip.source.rig] });
      const recording = solveEditedClip(core, data.clip);
      self.postMessage({ recording }, [recording.positions.buffer]);
      return;
    }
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
