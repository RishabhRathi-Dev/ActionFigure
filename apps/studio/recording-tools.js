import { Core, plantedJoint } from './core.js';
import { compileClipKeys } from './clip-keys.js';
import { clipModel, withAutoPhysics } from './clip-tools.js';
import { editableRecording } from './clip-source.js';
import { beginClipAutoPose } from './custom-motion.js';
import { beginMassEdit } from './mass-edit.js';
import { createMotionGuides } from './motion-guides.js';
import { playbackPose } from './playback-pose.js';
import { createBoneSelection, modifiesSelection } from './bone-selection.js';
import { editBoneKeys } from './bone-keys.js';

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
  const guides = createMotionGuides(
    get,
    (i) => {
      // A fractional drag can cancel back to the same sample. The player
      // normally skips identical seeks, leaving a transient solve visible.
      const same = preview?.step === i;
      seek(i);
      if (same) invalidate();
    },
    invalidate,
    idFor,
  );
  const selection = createBoneSelection();
  let core, view, preview, drag;
  guides.contacts.bind(() => {
    if (!preview || drag) return;
    pause();
    const original = preview;
    const source = editableRecording(preview.source);
    const { follow, step, evaluator } = preview;
    return {
      bytes,
      clip: { ...preview, source },
      dx: follow ? evaluator.pose(step).joints[0].p.x : 0,
      apply(keys, step, live) {
        if (preview !== original) return;
        apply({ source, step, follow, keys, live, selection: selection.indices });
      },
    };
  }, warn);
  guides.spacing.physics(() => {
    if (!preview || get('autoPhysics').getAttribute('aria-pressed') !== 'true') return;
    const { settings } = withAutoPhysics(clipModel(preview.source), true);
    return { bytes, clip: preview, settings, redraw: invalidate };
  });
  guides.spacing.bind((timing, step, joint, live) => {
    if (!preview || drag) return;
    try {
      apply({
        source: preview.source,
        step,
        follow: preview.follow,
        timing,
        live,
        joint,
        selection: selection.indices,
      });
    } catch (error) {
      warn(error.message);
    } finally {
      if (live) invalidate();
    }
  });
  guides.secondary.bind((secondary, joint) => {
    if (!preview || drag) return;
    pause();
    const { source, step, follow } = preview;
    try {
      apply({ source, step, follow, secondary, joint, selection: selection.indices });
    } catch (error) {
      warn(error.message);
    }
  });
  get('autoPhysics').onclick = () => {
    if (!preview || drag) return;
    pause();
    const { source, step, follow } = preview;
    try {
      apply({
        source,
        step,
        follow,
        autoPhysics: !source.resolved?.autoPhysics,
        selection: selection.indices,
      });
    } catch (error) {
      warn(error.message);
    }
  };
  // A graph can show a retargeted rig while Edit clip opens the original.
  // Never interpret the current indices on a different skeleton.
  function sameRig(source) {
    const before = preview?.source.rig.joints;
    return (
      before &&
      before.length === source.rig.joints.length &&
      source.rig.joints.every((b, i) => b.name === before[i].name && b.parent === before[i].parent)
    );
  }
  function open(viewport, source, poseAt, authored) {
    guides.endPath();
    if (drag) guides.dragging(null);
    drag = null;
    core ??= new Core(bytes);
    core.load(source.take);
    if (!sameRig(source)) {
      selection.reset();
      guides.toolbar.clear();
    }
    view = viewport;
    preview = {
      source,
      authored,
      joint: selection.active,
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
    const clip =
      drag?.draft?.step === step ? drag.draft : guides.contacts.display(guides.spacing.display(preview));
    const pose = playbackPose(clip.source, clip.evaluator.pose, step, seconds);
    const dx = follow
      ? (guides.contacts.shift() ?? guides.spacing.shift() ?? drag?.pathEdit?.dx ?? pose.joints[0].p.x)
      : 0;
    guides.selection(
      view,
      selection.indices,
      pose.joints,
      () => {
        selection.reset(preview.joint);
        invalidate();
      },
      (grow) => {
        if (drag || !selection.step(preview.source.rig.joints, grow)) return;
        preview.joint = selection.active;
        pause();
        invalidate();
      },
    );
    guides.showClip(core, clip, pose, dx, invalidate);
    view.pose(pose, step / (clip.source.count - 1), false, clip.joint, dx, null);
    if (
      !drag &&
      get('contacts').getAttribute('aria-pressed') !== 'true' &&
      !guides.canMoveMass() &&
      guides.toolbar.editPaths.hidden &&
      (guides.toolbar.timePaths.hidden || guides.toolbar.timePaths.getAttribute('aria-pressed') !== 'true')
    )
      get('viewfoot').firstElementChild.textContent = guides.secondary.active()
        ? 'Choose a bone  ·  Mint bends with momentum  ·  Grey stays rigid'
        : guides.autoGroup().length > 1
          ? 'Drag a selected ring to move the group in Studio'
          : 'Drag a ring to edit in Studio  ·  Drag a path to scrub';
  }
  function reset() {
    selection.reset();
    preview = drag = view = null;
    guides.clear();
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!preview || drag || !e.isPrimary || e.button !== 0 || e.altKey) return;
      const handle = guides.handle(e.offsetX, e.offsetY);
      const target = guides.editTarget(e, handle);
      if (target) {
        drag = guides.beginPath(view, e, target);
        pause();
        if (!target.mass)
          preview.joint = selection.has(target.joint)
            ? selection.promote(target.joint)
            : selection.reset(target.joint);
        // The recording player refreshes on its next animation frame.
        // Even a short flick must solve at the picked sample.
        preview.step = target.step;
        seek(target.step);
        return;
      }
      const joint = handle ?? view.pick(e.clientX, e.clientY);
      const hit = joint === undefined && guides.pick(e.offsetX, e.offsetY);
      if (joint === undefined && !hit) return;
      e.stopImmediatePropagation();
      pause();
      if (hit) {
        canvas.setPointerCapture(e.pointerId);
        drag = { id: e.pointerId, path: hit.path };
        seek(hit.step);
        return;
      }
      const auto = guides.auto(joint);
      const modifiers = guides.toolbar.modifiers(e);
      const joints = preview.source.rig.joints;
      const pinned = !auto && plantedJoint({ keys: preview.keys }, joints, joint);
      const groupDrag =
        !modifiesSelection(modifiers) &&
        !pinned &&
        (auto || handle === undefined) &&
        selection.size > 1 &&
        selection.has(joint);
      preview.joint = groupDrag ? selection.promote(joint) : selection.pick(joints, joint, modifiers);
      invalidate();
      if (modifiesSelection(modifiers) || pinned) return;
      canvas.setPointerCapture(e.pointerId);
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
      drag = { id: e.pointerId, step, joint, auto, reach, move, groupDrag, x: e.clientX, y: e.clientY };
    },
    true,
  );
  canvas.addEventListener('pointermove', function movePointer(e) {
    if (!preview) return;
    if (!drag) {
      const ring = guides.handle(e.offsetX, e.offsetY);
      if (guides.hoverPath(guides.editTarget(e, ring))) return;
      canvas.style.cursor =
        ring !== undefined ? 'move' : guides.pick(e.offsetX, e.offsetY) ? 'ew-resize' : 'grab';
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
        if (drag.pathEdit)
          drag.pathEdit.resize = () => {
            drag.solve = null;
            movePointer(e);
          };
        drag.solve ??= drag.mass
          ? beginMassEdit(core, clip, drag.pathEdit)
          : beginClipAutoPose(core, clip, joint, selection.indices, drag.pathEdit);
        const solution = drag.solve(move);
        keys = solution.take.keys;
        guides.dragging(solution.guide);
      } else if (reach) {
        const bend = clip.source.rig.joints[joint].parent;
        keys = clip.keys.filter((k) => k.step !== step || (k.joint !== joint && k.joint !== bend));
        keys.push({ joint: bend, step, degrees: move.bend }, { joint, step, degrees: move.degrees });
      } else {
        keys = editBoneKeys(
          {
            keys: clip.keys,
            step,
            selection,
            constrained: (i) => plantedJoint(clip, clip.source.rig.joints, i),
            angles: (i) => clip.evaluator.angles(i, step),
            offset: () => clip.evaluator.offset(0, step),
          },
          { degrees: move },
        );
        if (!keys) return;
      }
      drag.draft =
        keys === clip.keys ? null : { ...clip, keys, evaluator: compileClipKeys(clip.source, keys) };
      invalidate();
    } catch (error) {
      if (drag.mass && drag.draft) {
        drag.draft = null;
        guides.dragging(null);
        invalidate();
      }
      warn(error.message);
    }
  });
  canvas.addEventListener('pointercancel', () => {
    guides.endPath();
    drag = null;
    guides.dragging(null);
    invalidate();
  });
  canvas.addEventListener('lostpointercapture', (e) => {
    if (drag?.id !== e.pointerId) return;
    const draft = !drag.pathEdit?.cancelled && drag.draft;
    if (drag.pathEdit) guides.endPath();
    if (drag.groupDrag && !draft) selection.reset(drag.joint);
    drag = null;
    guides.dragging(null);
    invalidate();
    if (!draft || draft.step !== preview.step || draft.keys === preview.keys) return;
    try {
      // A centre-of-mass edit does not need a prior bone selection.
      apply({ ...draft, joint: draft.joint < 0 ? 0 : draft.joint, selection: selection.indices });
    } catch (error) {
      warn(error.message);
    }
  });
  return {
    open,
    show,
    reset,
    draw: guides.draw,
    secondary: guides.secondary,
    selection: (source) => (!source || sameRig(source) ? selection.indices : []),
    dismiss: guides.toolbar.dismiss,
  };
}
