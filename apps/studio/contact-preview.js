import { beginFootContact } from './foot-contact-edit.js';
import { beginFootPlacement } from './foot-placement-edit.js';
import { beginFootstep } from './footstep-plan.js';
import { beginFootstepRoute } from './footstep-route.js';
import { beginFootstepReshape } from './footstep-reshape.js';
import { compileClipKeys } from './clip-keys.js';
import { clipModel, withAutoPhysics } from './clip-tools.js';
import { correctionPreview } from './clip-results.js';
import { createStudioWorker } from './recording-job.js';

// Work from the same authored channels for every pointer event. Display
// the leg immediately, then replace it with the matching whole-body solve.
// At most one request can be in flight. Intermediate targets are coalesced.
export function contactPreview({ bytes, clip, apply }, interval, edge, redraw, at, joint) {
  const { source } = clip;
  const drawing = edge === 'route';
  const reshaping = edge === 'reshape';
  const plan = drawing
    ? beginFootstepRoute(clip, joint, at)
    : reshaping
      ? beginFootstepReshape(clip, interval.joint, interval.step)
      : edge === 'add' || edge === 'remove'
        ? beginFootstep(clip, joint, at, edge, interval)
        : null;
  const placing = edge === 'move' || edge === 'turn';
  const adjust =
    plan?.adjust ??
    (placing ? beginFootPlacement(clip, interval, at) : beginFootContact(clip, interval, edge));
  const { settings } = withAutoPhysics(clip.model ?? clipModel(source), true);
  const origin =
    drawing || reshaping ? at : (plan?.step ?? (edge === 'plant' ? interval.first : interval.last));
  let worker, running, latest, failed;
  function close() {
    worker?.terminate();
    worker = running = undefined;
  }
  function fail() {
    close();
    failed = true;
    redraw();
  }
  function send() {
    if (failed || running || !latest) return;
    try {
      const message = { keys: latest.keys, step: latest.step };
      if (!worker) {
        worker = createStudioWorker();
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = receive;
        const { resolved, editorKeys, before, ...input } = source;
        message.bytes = bytes;
        message.clip = { source: input, settings };
      }
      running = latest;
      worker.postMessage(message);
    } catch {
      fail();
    }
  }
  function receive({ data }) {
    if (!running) return;
    const request = running;
    running = undefined;
    if (request !== latest) return send();
    if (!data.recording) return fail();
    const { first, positions } = data.recording;
    const resolved = { ...settings, first, positions };
    latest.correction = correctionPreview(source, latest.authored, resolved);
    if (first === undefined) latest.result = data.recording;
    redraw();
  }
  return {
    plan,
    // At a hard reach limit the planner returns the original keys. The
    // preview still needs the existing planted poses to draw its soles.
    landingPose: (step) => (latest?.authored ?? clip.authored ?? clip.evaluator).pose(step),
    move(target) {
      latest = undefined;
      if (!plan && (placing ? !(target.dx || target.dz || target.yaw) : target === origin)) return;
      if (reshaping && !(target.dx || target.dz)) return;
      const edit = drawing
        ? adjust(target.points, { stride: target.stride })
        : reshaping
          ? adjust(target.index, target)
          : adjust(target);
      if (
        (drawing && !edit.landings.length) ||
        edit.keys === (clip.keys ?? source.editorKeys) ||
        (!plan && (placing ? !(edit.dx || edit.dz || edit.yaw) : edit.step === origin))
      )
        return reshaping ? { ...edit, step: at } : edit;
      const authored = compileClipKeys(source, edit.keys);
      latest = { ...edit, authored };
      send();
      return edit;
    },
    status: () => (!latest ? '' : failed ? 'deferred' : latest.correction ? 'live' : 'pending'),
    display(base) {
      if (!latest) return base;
      return {
        ...base,
        keys: latest.keys,
        authored: latest.authored,
        resolved: undefined,
        evaluator: latest.authored,
        ...latest.correction,
      };
    },
    finish(save) {
      close();
      if (!save || !latest) return;
      const { step, keys, result, correction } = latest;
      apply(keys, step, { settings, result, preview: correction?.resolved, contact: true, route: drawing });
    },
  };
}
