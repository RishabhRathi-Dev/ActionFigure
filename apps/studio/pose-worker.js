import { PoseLandmarker } from '@mediapipe/tasks-vision';

// Each import owns a fresh temporal tracker. No decoded video frames leave
// the worker and the caller terminates it after the last inference or abort.
let tracker;
async function create({ wasm, model }) {
  const wasmLoaderPath = URL.createObjectURL(new Blob([AF_VISION_LOADER], { type: 'text/javascript' }));
  const wasmBinaryPath = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  try {
    return await PoseLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      {
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      },
    );
  } finally {
    URL.revokeObjectURL(wasmLoaderPath);
    URL.revokeObjectURL(wasmBinaryPath);
  }
}
self.onmessage = async ({ data }) => {
  const { frame, ms } = data;
  try {
    if (!frame) {
      tracker = await create(data);
      self.postMessage({ ready: true });
      return;
    }
    const result = tracker.detectForVideo(frame, ms);
    self.postMessage({ image: result.landmarks[0], world: result.worldLandmarks[0] });
  } catch (error) {
    self.postMessage({ error: String(error.message ?? error).slice(0, 240) });
  } finally {
    frame?.close();
  }
};
