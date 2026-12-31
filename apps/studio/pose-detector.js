async function unpack(encoded) {
  const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// One outstanding frame at a time keeps decoder and inference memory bounded.
export async function openDetector(signal) {
  const [script, wasm, model] = await Promise.all(
    document.getElementById('poseAssets').textContent.trim().split('.').map(unpack),
  );
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const stop = () => worker.terminate();
  signal.addEventListener('abort', stop, { once: true });
  function request(data, transfer) {
    return new Promise((resolve, reject) => {
      const fail = () => finish(null, 'Pose detection timed out. Try tracking a bone instead.');
      const timer = setTimeout(fail, 30000);
      const cancel = () => finish(null, 'Import cancelled.');
      function finish(value, error) {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (error) reject(new Error(error));
        else resolve(value);
      }
      signal.addEventListener('abort', cancel, { once: true });
      worker.onmessage = (e) => finish(e.data, e.data.error);
      worker.onerror = worker.onmessageerror = () =>
        finish(null, 'Pose detection unavailable. Try tracking a bone instead.');
      try {
        worker.postMessage(data, transfer);
      } catch (error) {
        data.frame?.close();
        finish(null, error.message);
      }
    });
  }
  try {
    await request({ wasm, model }, [wasm.buffer, model.buffer]);
    return async (canvas, ms, still = false) => {
      const frame = await createImageBitmap(canvas);
      if (signal.aborted) {
        frame.close();
        signal.throwIfAborted();
      }
      return request({ frame, ms, still }, [frame]);
    };
  } catch (error) {
    stop();
    throw error;
  }
}
