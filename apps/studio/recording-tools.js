import { Core, plantedJoint } from './core.js';
import { compileClipKeys } from './clip-keys.js';
import { editableRecording } from './clip-source.js';
import { beginClipAutoPose } from './custom-motion.js';
import { createMotionGuides } from './motion-guides.js';
import { playbackPose } from './playback-pose.js';

// A preview stays a read-only source. Preview one gesture on a detached
// evaluator, then enter Studio with the original keys as its first Undo.
export function createRecordingTools({
  el,
  bytes,
  seek,
  pause,
  invalidate,
  apply,
  warn,
  prefix = 'recording',
  canvas = el('recordingCanvas'),
}) {
  const idFor = (id) => prefix + id[0].toUpperCase() + id.slice(1);
  const get = (id) => (id === 'view' ? canvas : el(idFor(id)));
  const guides = createMotionGuides(get, seek, invalidate, idFor);
  let core, view, preview, drag;
  guides.secondary.bind((secondary, joint) => {
    if (!preview || drag) return;
    pause();
    const { source, step, follow } = preview;
    try {
      apply({ source, step, follow, secondary, joint });
    } catch (error) {
      warn(error.message);
    }
  });
  get('autoPhysics').onclick = () => {
    if (!preview || drag) return;
    pause();
    const { source, step, follow } = preview;
    try {
      apply({ source, step, follow, autoPhysics: !source.resolved?.autoPhysics });
    } catch (error) {
      warn(error.message);
    }
  };
  function open(viewport, source, poseAt, authored) {
    if (drag) guides.dragging(null);
    drag = null;
    core ??= new Core(bytes);
    core.load(source.take);
    view = viewport;
    preview = {
      source,
      authored,
      joint: -1,
      step: 0,
      follow: false,
      keys: source.editorKeys ?? [],
      // Solver diagnostics have their own layout. Guides recompute mass
      // using the loaded point weights just as in the main viewport.
      evaluator: { pose: (i) => ({ ...poseAt(i), stats: undefined }) },
    };
  }
  function show(step, follow, seconds) {
    preview.step = step;
    preview.follow = follow;
    const clip = drag?.draft?.step === step ? drag.draft : preview;
    const pose = playbackPose(clip.source, clip.evaluator.pose, step, seconds);
    const dx = follow ? pose.joints[0].p.x : 0;
    guides.showClip(core, clip, pose, dx, invalidate);
    view.pose(pose, step / (clip.source.count - 1), false, clip.joint, dx, null);
    if (!drag)
      get('viewfoot').firstElementChild.textContent = guides.secondary.active()
        ? 'Choose a bone  ·  Mint bends with momentum  ·  Grey stays rigid'
        : 'Drag a ring to edit in Studio  ·  Drag a path to scrub';
  }
  function reset() {
    preview = drag = view = null;
    guides.clear();
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!preview || drag || !e.isPrimary || e.button !== 0 || e.altKey) return;
      const handle = guides.handle(e.offsetX, e.offsetY);
      const joint = handle ?? view.pick(e.clientX, e.clientY);
      const hit = joint === undefined && guides.pick(e.offsetX, e.offsetY);
      if (joint === undefined && !hit) return;
      e.stopImmediatePropagation();
      pause();
      canvas.setPointerCapture(e.pointerId);
      if (hit) {
        drag = { id: e.pointerId, path: hit.path };
        seek(hit.step);
        return;
      }
      const auto = guides.auto(joint);
      preview.joint = joint;
      invalidate();
      if (!auto && plantedJoint({ keys: preview.keys }, preview.source.rig.joints, joint)) return;
      const { step, follow } = preview;
      const pose = preview.evaluator.pose(step);
      if (follow) {
        const x = pose.joints[0].p.x;
        for (const j of pose.joints) j.p.x -= x;
      }
      const fk = preview.keys.length && compileClipKeys(preview.source, preview.keys);
      const reach = handle !== undefined;
      const move = view.drag(
        joint,
        e,
        pose,
        (i) => (fk ? fk.angles(i, step) : [0, 0, 0]),
        auto ? 'auto' : reach,
      );
      drag = { id: e.pointerId, step, joint, auto, reach, move, x: e.clientX, y: e.clientY };
    },
    true,
  );
  canvas.addEventListener('pointermove', (e) => {
    if (!preview) return;
    if (!drag) {
      canvas.style.cursor =
        guides.handle(e.offsetX, e.offsetY) !== undefined
          ? 'move'
          : guides.pick(e.offsetX, e.offsetY)
            ? 'ew-resize'
            : 'grab';
      return;
    }
    if (e.pointerId !== drag.id) return;
    if (drag.path) {
      const hit = guides.pick(e.offsetX, e.offsetY, drag.path);
      if (hit) seek(hit.step);
      return;
    }
    const { step, joint, auto, reach } = drag;
    if (preview.step !== step || (!drag.draft && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4))
      return;
    try {
      if (!drag.clip) {
        const source = editableRecording(preview.source);
        const evaluator = compileClipKeys(source, preview.keys);
        // The incoming bank may also include a stored physics pass.
        // Start at the ring the artist picked, retaining the raw channels.
        if (source.resolved) evaluator.pose = preview.evaluator.pose;
        drag.clip = { ...preview, source, evaluator };
      }
      const clip = drag.clip,
        move = drag.move(e.clientX, e.clientY);
      let keys;
      if (auto) {
        drag.solve ??= beginClipAutoPose(core, clip, joint);
        const solution = drag.solve(move);
        keys = solution.take.keys;
        guides.dragging(solution.guide);
      } else {
        const bend = reach ? clip.source.rig.joints[joint].parent : -1;
        keys = clip.keys.filter((k) => k.step !== step || (k.joint !== joint && k.joint !== bend));
        const key = { joint, step, degrees: reach ? move.degrees : move };
        if (joint === 0 && clip.keys.some((k) => k.joint === 0 && k.offset))
          key.offset = clip.evaluator.offset(0, step);
        if (reach) keys.push({ joint: bend, step, degrees: move.bend });
        keys.push(key);
      }
      drag.draft = { ...clip, keys, evaluator: compileClipKeys(clip.source, keys) };
      invalidate();
    } catch (error) {
      warn(error.message);
    }
  });
  canvas.addEventListener('pointercancel', () => {
    drag = null;
    guides.dragging(null);
    invalidate();
  });
  canvas.addEventListener('lostpointercapture', (e) => {
    if (drag?.id !== e.pointerId) return;
    const draft = drag.draft;
    drag = null;
    guides.dragging(null);
    invalidate();
    if (!draft || draft.step !== preview.step || draft.keys === preview.keys) return;
    try {
      apply(draft);
    } catch (error) {
      warn(error.message);
    }
  });
  return { open, show, reset, draw: guides.draw, secondary: guides.secondary };
}
