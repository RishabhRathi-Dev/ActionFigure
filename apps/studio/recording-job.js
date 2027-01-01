export function createStudioWorker() {
  const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function runWorker(request, signal, onProgress) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = createStudioWorker();
    const abort = () => finish(signal.reason);
    let timer;
    function refreshTimeout() {
      clearTimeout(timer);
      timer = setTimeout(
        () => finish(new Error('The solver stopped responding. Try a shorter section.')),
        240000,
      );
    }
    refreshTimeout();
    function finish(error, value) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    worker.onerror = worker.onmessageerror = () => finish(new Error('Recording simulation unavailable.'));
    worker.onmessage = ({ data }) => {
      if (Number.isFinite(data?.progress)) {
        refreshTimeout();
        onProgress?.(data.progress);
        return;
      }
      if (data?.recording) return finish(null, data.recording);
      if (typeof data?.error !== 'string') return finish(new Error('Recording simulation unavailable.'));
      const error = new Error(data.error);
      if (data.retryable === true) error.retryable = true;
      finish(error);
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      worker.postMessage(request);
    } catch (error) {
      finish(error);
    }
  });
}
