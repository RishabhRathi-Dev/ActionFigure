import { correctionPreview } from './clip-results.js';
import { createStudioWorker } from './recording-job.js';
import { retimePath } from './path-retime.js';
import { contactSource, markClipContacts } from './clip-contacts.js';

// Each gesture reads the same immutable inputs. Keep at most one solve
// running and replace the waiting request on faster pointer/wheel events.
// The displayed result may trail the cursor, but only an exact match can
// become the saved solve. Releasing early runs the normal editor job.
export function timingPhysics({ bytes, clip, settings, redraw, status, createWorker = createStudioWorker }) {
  const { source, keys, evaluator } = clip;
  let worker, running, latest, displayed, failed;

  function close() {
    worker?.terminate();
    worker = running = latest = displayed = undefined;
  }
  function fail() {
    if (!latest) return;
    close();
    failed = true;
    status('deferred', 'Physics on release');
    redraw();
  }
  function send() {
    try {
      const timed = retimePath(source, latest);
      const message = { timing: timed.times, step: Math.round(latest.target) };
      if (!worker) {
        worker = createWorker();
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = receive;
        const { before, resolved, editorKeys, ...input } = source;
        message.bytes = bytes;
        message.clip = { source: input, keys, settings };
      }
      running = { warp: latest, timed };
      worker.postMessage(message);
    } catch {
      fail();
    }
  }
  const direction = (warp) => Math.sign(warp.target - warp.first - warp.before);
  function receive({ data }) {
    if (!running) return;
    const result = data.recording;
    if (!result) return fail();
    const { warp, timed } = running;
    running = undefined;
    if (direction(warp) !== direction(latest)) return send();
    const resolved = { ...settings, positions: result.positions, first: result.first };
    const view = { source: timed, ...correctionPreview(timed, evaluator, resolved) };
    displayed = { warp, result, view };
    if (latest !== warp) send();
    else {
      const step = Math.round(warp.target);
      const pose = markClipContacts(
        contactSource({ ...displayed.view, keys }),
        step,
        displayed.view.evaluator.pose(step),
      );
      const plants = pose.joints.filter((joint) => joint.planted).length;
      status(
        'live',
        'Live physics · ' +
          (plants === 1 ? '1 foot planted' : plants ? plants + ' feet planted' : 'Feet free'),
      );
    }
    redraw();
  }
  return {
    request(warp) {
      if (failed) return;
      if (displayed && direction(displayed.warp) !== direction(warp)) displayed = undefined;
      latest = warp;
      status('pending', 'Updating physics…');
      if (!running) send();
    },
    display(current) {
      return displayed && current.source === source ? { ...current, ...displayed.view } : current;
    },
    finish(warp) {
      const match = clip.source === source && displayed?.warp === warp ? displayed : undefined;
      const local = match?.result.first !== undefined;
      close();
      status();
      return local ? { settings, preview: match.view.resolved } : { settings, result: match?.result };
    },
  };
}
