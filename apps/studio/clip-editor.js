import { plantedJoint, rigs } from './core.js';
import { beginClipAutoPose } from './custom-motion.js';
import { beginMassEdit } from './mass-edit.js';
import {
  clipModel,
  createClipTools,
  withAutoPhysics,
  withSecondary,
  withCorrectionPass,
} from './clip-tools.js';
import { correctionPreview, withCorrection } from './clip-results.js';
import { compileClipKeys, maxClipKeys } from './clip-keys.js';
import { previewTime } from './pose-timing.js';
import { editableRecording, clipBounds, stageLanding } from './clip-source.js';
import { createClipTimeline } from './clip-timeline.js';
import { trackedPose } from './tracked-preview.js';
import { saveVideoMotion } from './video-file.js';
import { bakeTracked } from './glb.js';
import { recordingIndex } from './recording.js';
import { playbackPose } from './playback-pose.js';
import { showTime, drawSupportTracks } from './timeline.js';
import { massPath } from './motion-path.js';
import { contactSource, markClipContacts } from './clip-contacts.js';
import { createBoneSelection, modifiesSelection } from './bone-selection.js';
import { boneKeyState, editBoneKeys } from './bone-keys.js';
import { resizeMotion, resizeMuscles } from './motion-length.js';
import { retimePath } from './path-retime.js';

// Keep clocks in history, not copies of the joint banks. Retain the
// parked tail of a trimmed motion so extending it can recover its timing.
function timeModel(model, source, warp) {
  const next = retimePath(source, warp);
  if (next === source) return model;
  const timing = {};
  for (const name of ['times', 'poseTimes']) {
    const prior = model.timing?.[name];
    if (prior && prior.length > source.count) {
      timing[name] = prior.slice();
      timing[name].set(next[name]);
    } else timing[name] = next[name];
  }
  return { ...model, timing };
}

function timedSource(base, timing) {
  if (!timing) return base;
  function fit(values, original) {
    if (values.length >= base.count) return values.subarray(0, base.count);
    const clock = original.slice();
    clock.set(values);
    return clock;
  }
  const times = fit(timing.times, base.times);
  const poseTimes = fit(timing.poseTimes, base.poseTimes ?? base.times);
  return { ...base, times, poseTimes, variableTime: true, rig: { ...base.rig, duration: times.at(-1) } };
}

// One parked clip, independent of the procedural draft. The immutable
// recording is shared with the player. Undo stores only immutable editing inputs.
export function createClipEditor({
  poseStrip,
  el,
  view,
  rotation,
  capture,
  download,
  notify,
  playback,
  enter,
  leave,
  thin,
  guides,
  motionCore,
  bytes,
  muscles,
}) {
  const controls = el('clipControls').content;
  el('viewport').before(controls.querySelector('#clipPanel'));
  el('performance').after(controls.querySelector('#clipResume'));
  el('pose').prepend(controls.querySelector('#clipHint'));
  const timeline = createClipTimeline(el, {
    onZoom: poseStrip.highlightRange,
    select: (k) => select(k.joint, k.step, undefined, true),
    move,
    seek,
  });
  let clip, prior, drag;
  const tools = createClipTools({
    el,
    bytes,
    get: () => clip,
    motionCore,
    muscles,
    change,
    update,
    show,
    seek,
    notify,
    dragging: () => !!drag || guides.spacing.active() || guides.contacts.active(),
  });
  const dirty = () => !!clip && clip.model !== clip.saved;
  const active = () => !!prior;
  // Generated foot samples are local constraints. Keep their dense
  // channels out of the filmstrip, pose clipboard and pose drags. The
  // strip uses stable array identity to recognize the original gesture.
  const channels = new WeakMap();
  function splitKeys(keys) {
    if (!channels.has(keys)) {
      const contacts = keys.filter((k) => k.contact);
      const poses = contacts.length ? keys.filter((k) => !k.contact) : keys;
      channels.set(keys, { contacts, poses });
    }
    return channels.get(keys);
  }
  guides.spacing.physics(() => {
    if (active() && clip.model.solve && clip.model.settings.autoPhysics)
      return { bytes, clip, settings: clip.model.settings, redraw: show };
  });
  el('scrub').addEventListener('keydown', (e) => {
    if (!active() || e.key !== 'End') return;
    e.preventDefault();
    seek(clip.source.count - 1);
  });
  const here = (k) => !k.contact && k.step === clip.step && clip.selection.has(k.joint);
  const pinned = (joint = clip.joint) => plantedJoint({ keys: clip.keys }, clip.source.rig.joints, joint);
  function show(seconds) {
    const base = clip.preview && tools.busy() ? { ...clip, ...clip.preview } : clip;
    const shown = drag?.draft ?? guides.contacts.display(guides.spacing.display(base));
    const { source, evaluator, step, joint, keys, follow } = shown;
    const preview = poseStrip.previewAt(evaluator, step);
    const frame = preview?.frame ?? playbackPose(source, evaluator.pose, step, seconds);
    // Follow transforms the displayed joints in place. Keep the reusable
    // preview in world space for the next redraw.
    const display =
      preview?.frame && follow
        ? { ...frame, joints: frame.joints.map((j) => ({ ...j, p: j.p.clone() })) }
        : frame;
    // A trail grab can seek far ahead. Keep the camera at its original
    // position until release so the sample stays under the pointer.
    const dx = follow
      ? (guides.contacts.shift() ?? guides.spacing.shift() ?? drag?.pathEdit?.dx ?? frame.joints[0].p.x)
      : 0;
    guides.selection(
      view,
      clip.selection.indices,
      frame.joints,
      () => select(clip.joint),
      (grow) => {
        if (!drag && clip.selection.step(source.rig.joints, grow))
          select(clip.selection.active, clip.step, undefined, true);
      },
    );
    guides.showClip(motionCore(), shown, display, dx, show, !!preview);
    const reference = el('clipCompare').checked
      ? source
      : el('clipBefore').checked && source.before
        ? { ...source, track: { positions: source.before } }
        : null;
    const ghost = playbackPose(
      source,
      (i) => (reference ? trackedPose(reference, i) : tools.ghost(i)),
      step,
      seconds,
    );
    view.compare(ghost ? { pose: ghost, x: -dx } : null);
    const phase = step / (source.count - 1);
    view.pose(display, phase, false, joint, dx, tools.route(display, step));
    showTime(phase, source.rig.duration, step, timeline.follow(step));
    // Match the preview counter while keeping stored indices zero-based.
    el('step').textContent = String(step + 1).padStart(3, '0');
    el('scrub').setAttribute('aria-valuetext', 'Sample ' + (step + 1) + ' of ' + source.count);
    if (source.variableTime)
      el('time').textContent =
        source.times[step].toFixed(2) + ' s / ' + source.rig.duration.toFixed(2) + ' s';
    const angles =
      preview?.keys?.find((k) => k.step === step && k.joint === joint)?.degrees ??
      evaluator.angles(joint, step);
    rotation.forEach((set, axis) => set(angles[axis]));
    const { poses: poseKeys, contacts } = splitKeys(keys);
    const { keyed, canAdd, locked } = boneKeyState(poseKeys, step, clip.selection, pinned);
    rotation.forEach((_, i) => (el('axis' + i).disabled = locked));
    el('addKey').disabled = !canAdd;
    el('addKey').lastChild.textContent = !clip.selection.size
      ? 'Select a bone'
      : !canAdd && keyed
        ? 'Keyed'
        : clip.selection.size > 1
          ? 'Add keys'
          : 'Add key';
    el('removeKey').disabled = !keyed;
    poseStrip.show({
      owner: clip,
      revision: evaluator,
      step,
      last: source.count - 1,
      intervals: source.count - 1,
      times: source.times,
      keys: poseKeys,
      pose: evaluator.pose,
      selection: clip.selection.indices,
      evaluate: (next) => compileClipKeys(source, [...next, ...contacts]).pose(step, true),
      jump: guides.jump(),
      roles: source.roles,
      capacity: maxClipKeys - contacts.length,
      blank: source.selfAnimated,
    });
    el('clipHint').textContent = !clip.selection.size
      ? 'Select a bone on the figure.'
      : joint === 0 && guides.auto(joint)
        ? 'Lift the pelvis to jump. Pull down to crouch. Drag the keys to change timing.'
        : clip.selection.size > 1
          ? guides.autoGroup().length > 1
            ? 'Drag a selected ring to move the group. Auto pose shifts weight and keeps the other feet planted.'
            : 'Use the sliders to rotate the selection. K adds keys. Planted joints keep their pose.'
          : guides.auto(joint)
            ? 'Drag the ring to shift weight. Shift-drag a key to move the whole pose.'
            : locked
              ? 'Use the foot ring to move this leg. Remove foot position keys to rotate it directly.'
              : 'Drag a bone to rotate it or a mint ring to pose the whole body.';
  }
  function seek(step) {
    playback(false);
    clip.step = Math.min(clip.source.count - 1, Math.max(0, step));
    clip.time = clip.source.times[clip.step];
    show();
  }
  function update() {
    const { source, joint } = clip;
    const { poses: keys, contacts } = splitKeys(clip.keys);
    const { joints } = source.rig;
    el('joint').value = clip.selection.active;
    const parent = joints[joint].parent;
    el('pivot').textContent =
      parent < 0
        ? 'Rotate the body about its recorded root.'
        : 'Pivot at ' + joints[parent].name + ' · Followers rotate with the bone.';
    el('undo').disabled = !clip.undo.length;
    el('redo').disabled = !clip.redo.length;
    el('draft').textContent = dirty() ? 'Unsaved edits' : '';
    const protectedCount = source.pinSteps?.length;
    el('clipCount').textContent =
      keys.length +
      (keys.length === 1 ? ' pose key' : ' pose keys') +
      (contacts.length ? ' · Foot contacts edited' : '') +
      (protectedCount ? ' · ' + protectedCount + ' protected' : '');
    el('clipNext').disabled = el('clipPrev').disabled = !keys.length;
    timeline.draw(keys, joints, clip.selection.active, clip.selection, (first, visible) => {
      if (clip.drawn === clip.evaluator && first === clip.drawnFirst && visible === clip.drawnSpan) return;
      // Keep overview cost bounded. At close zoom sample every visible pose.
      const span = Math.min(240, visible);
      const at = (n) => first + Math.round((n * visible) / span);
      const contacts = contactSource(clip);
      const samples = Array.from({ length: span + 1 }, (_, n) => {
        const i = at(n);
        return markClipContacts(contacts, i, clip.evaluator.pose(i));
      });
      const rows = document.createDocumentFragment();
      drawSupportTracks(rows, samples, source.roles, massPath(motionCore(), samples, false)?.points, at);
      const tracks = el('tracks');
      tracks.replaceChildren(rows, tracks.lastElementChild);
      if (clip.drawn !== clip.evaluator) {
        const start = first ? clip.evaluator.pose(0) : samples[0];
        const end =
          first + visible === source.count - 1 ? samples.at(-1) : clip.evaluator.pose(source.count - 1);
        el('distance').textContent = start.joints[0].p.distanceTo(end.joints[0].p).toFixed(2) + ' m';
        el('keyCount').textContent = keys.length;
      }
      clip.drawn = clip.evaluator;
      clip.drawnFirst = first;
      clip.drawnSpan = visible;
    });
    show();
  }
  function select(joint, step = clip.step, event, retain = false) {
    const { selection, source } = clip;
    if (retain && selection.has(joint)) selection.promote(joint);
    else selection.pick(source.rig.joints, joint, event);
    if (selection.size) clip.joint = selection.active;
    seek(step);
    update();
  }
  function change(model, grouped = false, history = false, live) {
    playback(false);
    const count = model.count ?? clip.original.count;
    const resized = count !== clip.source.count;
    const retimed = model.timing !== clip.model.timing;
    let authored, source;
    try {
      if (resized && model.keys.some((k) => k.step >= count))
        throw new Error('Move or remove later pose keys before shortening the motion.');
      // History keeps a count and the editing inputs. Rebuild from the
      // immutable source on Undo instead of retaining a bank per resize.
      source =
        resized || retimed
          ? timedSource(
              count === clip.original.count ? clip.original : resizeMotion(clip.original, count),
              model.timing,
            )
          : clip.source;
      if (resized && !history && model !== clip.initial && source.rig.duration < 0.2)
        throw new Error('Keep at least 0.2 seconds of motion.');
      if (resized && !history && model !== clip.initial)
        model = { ...model, take: resizeMuscles(model.take, clip.source.rig.duration, source.rig.duration) };
      source = { ...source, take: model.take };
      authored = compileClipKeys(source, model.keys);
      authored.validate?.();
      if (source.take !== clip.source.take) motionCore().load(source.take);
    } catch (error) {
      motionCore().load(clip.source.take);
      notify(error.message);
      show();
      return false;
    }
    if (!history) {
      if (!grouped) {
        clip.undo.push(clip.model);
        if (clip.undo.length > 64) clip.undo.shift();
      }
      clip.redo.length = 0;
    }
    tools.cancel();
    // Manual corrections move with their samples. Auto physics depends on
    // the playback clock, so Undo/Redo and an unfinished preview need a
    // new solve. The original recording always has its own exact bank.
    let resolved, stats;
    if (model === clip.initial) {
      resolved = clip.openingCorrection;
      stats = clip.openingStats;
    } else if (live?.result) {
      resolved = { ...model.settings, positions: live.result.positions };
      stats = live.result.stats;
    } else if (retimed && !resized && !model.settings.autoPhysics && model.settings === clip.model.settings) {
      resolved = clip.resolved;
      stats = clip.stats;
    }
    Object.assign(clip, {
      source,
      model,
      authored,
      keys: model.keys,
      resolved,
      stats,
      preview:
        live && !resolved
          ? correctionPreview(source, authored, live.preview ?? (live.contact ? undefined : clip.resolved))
          : undefined,
      evaluator: withCorrection(source, authored, resolved),
    });
    if (resized || retimed) {
      clip.step = Math.min(clip.step, count - 1);
      clip.time = source.times[clip.step];
    }
    if (resized) {
      openTimeline();
      stageLanding(view, { ...source, resolved });
    }
    tools.refresh();
    // Keep projection fixed while drawing. After dropping the path, frame
    // the complete walk so that its end and the next pickup stay visible.
    if (live?.route) {
      fit(true);
      view.fit(el('camera').value, true);
    }
    update();
    return true;
  }
  function commit(keys, grouped = false) {
    return change({ ...clip.model, keys }, grouped);
  }
  function history(back) {
    const from = back ? clip.undo : clip.redo;
    if (!from.length) return;
    const old = clip.model;
    if (change(from.at(-1), false, true)) {
      from.pop();
      (back ? clip.redo : clip.undo).push(old);
      el('undo').disabled = !clip.undo.length;
      el('redo').disabled = !clip.redo.length;
    }
  }
  function key(change, grouped) {
    playback(false);
    if (!clip.selection.size) return false;
    if (!change?.bend) {
      const keys = editBoneKeys(
        {
          keys: clip.keys,
          step: clip.step,
          selection: clip.selection,
          constrained: pinned,
          angles: (i) => clip.evaluator.angles(i, clip.step),
          offset: () => clip.evaluator.offset(0, clip.step),
        },
        change,
      );
      return !!keys && commit(keys, grouped);
    }
    if (pinned()) return false;
    const { joint, step } = clip;
    const bend = clip.source.rig.joints[joint].parent;
    const keys = clip.keys.filter((k) => k.step !== step || (k.joint !== joint && k.joint !== bend));
    keys.push({ joint: bend, step, degrees: change.bend }, { joint, step, degrees: change.degrees });
    return commit(keys, grouped);
  }
  function move({ key, step, copy, all }) {
    if (!clip.keys.includes(key)) return;
    const picked = clip.keys.filter(
      (k) => !k.contact && k.step === key.step && (all || clip.selection.has(k.joint)),
    );
    const keep = copy ? clip.keys : clip.keys.filter((k) => !picked.includes(k));
    if (!commit([...keep, ...picked.map(({ pathCenter, ...k }) => ({ ...k, step }))])) seek(key.step);
  }
  function jump(direction) {
    const sorted = clip.keys.filter((k) => !k.contact).sort((a, b) => direction * (a.step - b.step));
    const k = sorted.find((k) => direction * (k.step - clip.step) > 0) ?? sorted[0];
    if (k) seek(k.step);
  }
  function fit(keepCamera = false) {
    const { source, evaluator, step, keys, follow } = clip;
    view.bounds(clipBounds(source, evaluator.pose, step, keys, follow), false);
    if (!keepCamera) view.fit(el('camera').value);
  }
  function rebuild() {
    const { rig, roles, take } = clip.source;
    view.rebuild(rig, take.species === 0, thin(), roles);
    show();
  }
  function openTimeline() {
    const { count, rig, take } = clip.source;
    const [species, prop] = rigs[take.species];
    el('duration').textContent = rig.duration.toFixed(2) + ' s';
    el('clipSummary').textContent =
      (take.design?.name || species) +
      (rig.prop ? ' · ' + prop : '') +
      ' · ' +
      count +
      ' samples · ' +
      rig.duration.toFixed(2) +
      ' s';
    timeline.open(count - 1);
  }
  function resume(keepCamera = false) {
    if (active() || !clip) return;
    playback(false);
    enter(keepCamera);
    const { source, name } = clip;
    motionCore().load(source.take);
    const { rig, take } = source;
    prior = {
      poseHidden: el('pose').hidden,
      poseTab: el('poseTab').getAttribute('aria-pressed'),
      loop: el('loop').getAttribute('aria-pressed'),
      camera: el('camera').value,
      restoreCamera: keepCamera && view.rememberCamera(),
      disabled: el('export').disabled,
      axes: rotation.map((_, i) => el('axis' + i).disabled),
    };
    document.body.setAttribute('data-clip', '');
    if (!keepCamera) window.scrollTo(0, 0);

    el('loop').setAttribute('aria-pressed', clip.loop);
    el('export').disabled = false;
    const kind = source.selfAnimated ? 'Custom motion' : 'Recorded motion';
    el('clipPanel').querySelector('h2').textContent = kind;
    el('takeName').textContent = name + ' / ' + kind;
    el('clipName').textContent = name;
    el('rigInfo').textContent =
      (rig.joints.filter((j) => j.foot).length === 2 ? 'Biped' : 'Quadruped') +
      ' · ' +
      rig.joints.length +
      ' joints';
    clip.drawn = null;
    el('clipBeforeRow').hidden = !source.before;
    el('clipSource').hidden = !clip.fromCapture || !capture.canResume(clip.fromCapture);
    el('clipBefore').checked = el('clipCompare').checked = false;
    el('clipFollow').checked = clip.follow;
    el('joint').replaceChildren(...rig.joints.map((j, i) => new Option(j.name, i)));
    rotation.forEach((_, i) => (el('axis' + i).disabled = false));
    const video = new Option(
      source.selfAnimated ? 'Profile' : 'Video view',
      source.mode === 'front' ? 'videoFront' : 'video',
    );
    video.id = 'clipCamera';
    el('camera').add(video);
    el('camera').value = keepCamera ? prior.camera : source.selfAnimated ? 'orbit' : video.value;
    openTimeline();
    view.rebuild(rig, take.species === 0, thin(), source.roles);
    tools.enter();
    stageLanding(view, { ...source, resolved: clip.resolved });
    fit(keepCamera);
    update();
    el('inspector').scrollTop = 0;
    queueMicrotask(() => {
      if (active()) el('scrub').focus({ preventScroll: true });
    });
  }
  function exit() {
    if (!active()) return;
    guides.endPath();
    guides.secondary.close();
    guides.toolbar.clear();
    playback(false);
    if (el('dataTab').getAttribute('aria-expanded') === 'true') el('dataTab').click();
    drag = null;
    guides.dragging(null);
    timeline.close();
    view.landing(null);
    view.compare(null);
    const restoreMuscles = tools.leave();
    document.body.removeAttribute('data-clip');
    el('clipCamera').remove();
    el('camera').value = prior.camera;
    el('loop').setAttribute('aria-pressed', prior.loop);
    el('poseTab').setAttribute('aria-pressed', prior.poseTab);
    el('pose').hidden = prior.poseHidden;
    el('export').disabled = prior.disabled;
    prior.axes.forEach((v, i) => (el('axis' + i).disabled = v));
    el('clipResume').hidden = false;
    el('clipResume').textContent = dirty() ? 'Resume motion •' : 'Resume motion';
    el('clipResume').title = clip.name + (dirty() ? ' · Unsaved edits' : '');
    const { restoreCamera } = prior;
    prior = null;
    leave(!!restoreCamera, restoreMuscles);
    if (restoreCamera) restoreCamera();
  }
  function open(sequence, name, step, follow, gesture) {
    if (active()) return false;
    const incoming = editableRecording(sequence);
    const { resolved: openingCorrection, editorKeys, ...original } = incoming;
    const saved = clipModel(incoming);
    const live = gesture?.live;
    const model = gesture?.timing
      ? timeModel(live ? { ...saved, solve: true, settings: live.settings } : saved, original, gesture.timing)
      : gesture?.secondary !== undefined
        ? withSecondary(saved, gesture.secondary)
        : gesture?.autoPhysics !== undefined
          ? withAutoPhysics(saved, gesture.autoPhysics)
          : gesture?.keys
            ? { ...(live ? withAutoPhysics(saved, true) : saved), keys: gesture.keys }
            : saved;
    const source = timedSource(original, model.timing);
    const { keys } = model;
    const authored = compileClipKeys(source, keys);
    authored.validate?.();
    const preserve = model === saved || (gesture?.timing && !model.settings.autoPhysics);
    const resolved = preserve
      ? openingCorrection
      : live?.result && { ...model.settings, positions: live.result.positions };
    const evaluator = withCorrection(source, authored, resolved);
    // Resolve the incoming pose before parking either editor.
    evaluator.pose(step);
    if (
      !gesture?.replace &&
      dirty() &&
      !confirm('Replace unsaved edits to “' + clip.name + '”? Cancel to keep the current motion.')
    )
      return false;
    const fromCapture = capture.suspend();
    const selection = createBoneSelection();
    selection.restore(source.rig.joints, gesture?.selection ?? []);
    if (!selection.size) selection.reset(gesture?.joint ?? 1);
    clip = {
      source,
      original,
      name,
      evaluator,
      authored,
      model,
      resolved,
      openingCorrection,
      openingStats: gesture?.stats,
      stats: preserve ? gesture?.stats : live?.result?.stats,
      preview:
        live && !resolved
          ? correctionPreview(
              source,
              authored,
              live.preview ?? (live.contact ? undefined : openingCorrection),
            )
          : undefined,
      initial: saved,
      keys,
      saved: gesture?.generated ? null : saved,
      undo: model === saved ? [] : [saved],
      redo: [],
      fromCapture,
      joint: selection.active,
      selection,
      step,
      time: source.times[step],
      loop: !!source.loop,
      follow,
    };
    resume(!!gesture?.move || !!gesture?.keepCamera);
    if (live?.route && gesture.keepCamera) view.fit(el('camera').value, true);
    if (gesture?.secondary) guides.secondary.open(gesture.joint);
    // A drag from the main trial viewport is already pointer-captured.
    // Continue on the same canvas and start history at the first edit.
    if (gesture?.move) drag = { ...gesture, index: gesture.joint, evaluator, grouped: false };
    return true;
  }
  function downloadClip(exportGLB) {
    if (tools.busy()) return;
    playback(false);
    try {
      if (exportGLB) {
        const bytes = bakeTracked(clip.evaluator.bake());
        download(clip.name + '-Motion.glb', new Blob([bytes], { type: 'model/gltf-binary' }));
        notify('Exported ' + clip.source.count + ' recorded samples.');
      } else {
        const file = saveVideoMotion(
          { ...clip.source, editorKeys: clip.keys, resolved: clip.resolved },
          clip.name,
        );
        download(clip.name + '.afvideo', file);
        clip.saved = clip.model;
        el('draft').textContent = '';
        notify(
          clip.resolved ? 'Saved original motion, edits and correction.' : 'Saved motion and editable keys.',
        );
      }
    } catch (error) {
      notify(error.message);
    }
  }
  el('clipExit').onclick = exit;
  el('clipResume').onclick = () => resume();
  el('clipSource').onclick = () => {
    exit();
    el('videoCapture').click();
  };
  el('clipPrev').onclick = () => jump(-1);
  el('clipNext').onclick = () => jump(1);
  el('clipFollow').onchange = () => {
    clip.follow = el('clipFollow').checked;
    fit();
    show();
  };
  return {
    open,
    fit,
    resize(count) {
      if (drag) throw new Error('Finish the drag before changing the timeline.');
      if (count === clip.source.count) return true;
      return change({ ...clip.model, count });
    },
    keyContext() {
      if (drag) throw new Error('Finish the drag before copying or pasting keys.');
      const { poses, contacts } = splitKeys(clip.keys);
      return {
        keys: poses,
        capacity: maxClipKeys - contacts.length,
        step: clip.step,
        joints: clip.source.rig.joints,
        roles: clip.source.roles,
        bones: clip.source.take.design?.bones,
        selected: clip.selection.indices,
        commit: (keys, grouped) => commit(contacts.length ? [...keys, ...contacts] : keys, grouped),
      };
    },
    snapshot() {
      if (tools.busy()) throw new Error('Wait for the motion correction to finish.');
      return { name: clip.name, source: { ...clip.source, editorKeys: clip.keys, resolved: clip.resolved } };
    },
    fromGraph(source, name, step, gesture = { generated: true }) {
      if (dirty() && !confirm('Replace unsaved edits to “' + clip.name + '” with “' + name + '”?'))
        return false;
      exit();
      return open(source, name, step, true, { ...gesture, replace: true });
    },
    exit,
    active,
    contactSession() {
      if (tools.busy() || drag) throw new Error('Wait for the current pose to finish.');
      const before = clip.model;
      return {
        bytes,
        clip,
        dx: clip.follow ? clip.evaluator.pose(clip.step).joints[0].p.x : 0,
        apply(keys, step, live) {
          if (!active() || clip.model !== before || clip.step !== step) return;
          change({ ...withAutoPhysics(before, true), keys }, false, false, live);
        },
      };
    },
    retime(warp, live) {
      const next = timeModel(clip.model, clip.source, warp);
      return next !== clip.model && change(next, false, false, live);
    },
    show,
    panel: tools.panel,
    togglePhysics: () => change(withAutoPhysics(clip.model, !clip.model.settings.autoPhysics)),
    secondary: (profile) => change(withSecondary(clip.model, profile)),
    measurements: tools.measurements,
    compare: tools.compare,
    take: () => clip.model.take,
    setMuscles: (take) => change(withCorrectionPass({ ...clip.model, take })),
    dirty,
    select,
    history,
    key,
    seek,
    rebuild,
    downloadClip,
    step: () => clip.step,
    end: () => clip.source.count - 1,
    removeKey() {
      if (clip.keys.some(here)) {
        playback(false);
        commit(clip.keys.filter((k) => !here(k)));
      }
    },
    toggleLoop() {
      clip.loop = !clip.loop;
      el('loop').setAttribute('aria-pressed', clip.loop);
    },
    advance(seconds, section) {
      const { source, loop } = clip;
      if (section) clip.time = previewTime(section, seconds, (i) => source.times[i]);
      else clip.time += Math.max(0, seconds);
      if (!section && clip.time >= source.rig.duration) {
        if (loop) clip.time %= source.rig.duration;
        else {
          seek(source.count - 1);
          return;
        }
      }
      const step = recordingIndex(source, clip.time, false);
      clip.step = step;
      show(clip.time);
    },
    startPlan(start) {
      if (drag || muscles.picking() || !guides.auto(clip.joint)) return false;
      playback(false);
      drag = { ...start, step: clip.step, index: clip.joint, evaluator: clip.evaluator };
      return true;
    },
    pointerDown(e) {
      if (e.button !== 0 || !e.isPrimary || e.altKey || drag) return;
      if (muscles.picking()) {
        e.stopImmediatePropagation();
        const joint = view.pick(e.clientX, e.clientY);
        if (joint !== undefined) muscles.pick(joint);
        return;
      }
      const handle = guides.handle(e.offsetX, e.offsetY);
      const target = guides.editTarget(e, handle);
      if (target) {
        el('notice').hidden = el('hover').hidden = true;
        drag = {
          ...guides.beginPath(view, e, target),
          index: target.joint,
          evaluator: clip.evaluator,
        };
        if (target.mass) seek(target.step);
        else select(target.joint, target.step, undefined, true);
        return;
      }
      const index = handle ?? view.pick(e.clientX, e.clientY);
      if (index === undefined) {
        const hit = guides.pick(e.offsetX, e.offsetY);
        if (!hit) return;
        e.stopImmediatePropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag = { id: e.pointerId, path: hit.path };
        seek(hit.step);
        return;
      }
      e.stopImmediatePropagation();
      el('notice').hidden = el('hover').hidden = true;
      const auto = guides.auto(index);
      const modifiers = guides.toolbar.modifiers(e);
      const groupDrag =
        !modifiesSelection(modifiers) &&
        (auto || (handle === undefined && !pinned(index))) &&
        clip.selection.size > 1 &&
        clip.selection.has(index);
      select(index, clip.step, modifiers, groupDrag);
      if (modifiesSelection(modifiers)) return;
      if (!auto && pinned()) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const pose = clip.evaluator.pose(clip.step);
      if (clip.follow) {
        const dx = pose.joints[0].p.x;
        for (const joint of pose.joints) joint.p.x -= dx;
      }
      const reach = handle !== undefined;
      const move = view.drag(
        index,
        e,
        pose,
        (i) => clip.evaluator.angles(i, clip.step),
        auto ? 'auto' : reach,
      );
      drag = {
        move,
        groupDrag,
        auto,
        reach,
        evaluator: clip.evaluator,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        step: clip.step,
        index,
        grouped: false,
      };
    },
    pointerMove(e) {
      if (!drag) {
        if (muscles.picking()) {
          e.currentTarget.style.cursor = 'crosshair';
          return;
        }
        const index = guides.handle(e.offsetX, e.offsetY);
        if (guides.hoverPath(guides.editTarget(e, index))) return;
        e.currentTarget.style.cursor =
          index !== undefined ? 'move' : guides.pick(e.offsetX, e.offsetY) ? 'ew-resize' : 'grab';
        return;
      }
      if (drag.id !== e.pointerId) return;
      if (drag.path) {
        const hit = guides.pick(e.offsetX, e.offsetY, drag.path);
        if (hit && hit.step !== clip.step) seek(hit.step);
        return;
      }
      if (
        (!drag.mass && drag.index !== clip.joint) ||
        drag.step !== clip.step ||
        drag.evaluator !== clip.evaluator
      )
        return;
      if (
        !drag.draft &&
        !drag.grouped &&
        e.type !== 'keydown' &&
        Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4
      )
        return;
      const move = drag.move(e.clientX, e.clientY);
      if (drag.auto) {
        try {
          if (drag.pathEdit) {
            drag.original ??= { ...clip };
            drag.pathEdit.resize = () => {
              drag.solve = null;
              this.pointerMove(e);
            };
          }
          if (drag.mass) {
            // Rebuild a detached pose from the initial clock and contacts.
            // A mass drag only enters history when the pointer is released.
            drag.solve ??= beginMassEdit(motionCore(), drag.original, drag.pathEdit);
            const { take, guide } = drag.solve(move);
            drag.draft =
              take.keys === clip.keys
                ? null
                : {
                    ...drag.original,
                    keys: take.keys,
                    resolved: undefined,
                    evaluator: compileClipKeys(clip.source, take.keys),
                  };
            guides.dragging(guide);
            show();
            return;
          }
          drag.solve ??= beginClipAutoPose(
            motionCore(),
            drag.original ?? clip,
            drag.index,
            clip.selection.indices,
            drag.pathEdit,
          );
          const { take, guide } = drag.solve(move);
          if (take.keys === clip.keys) return;
          guides.dragging(guide);
          if (commit(take.keys, drag.grouped)) drag.grouped = true;
        } catch (error) {
          if (drag.mass && drag.draft) {
            drag.draft = null;
            guides.dragging(null);
            show();
          }
          notify(error.message);
        }
      } else if (key(drag.reach ? move : { degrees: move }, drag.grouped)) drag.grouped = true;
      drag.evaluator = clip.evaluator;
    },
    pointerEnd(e) {
      if (drag?.id !== e.pointerId) return;
      const keys =
        drag.mass &&
        !drag.pathEdit.cancelled &&
        e.type === 'pointerup' &&
        drag.evaluator === clip.evaluator &&
        drag.step === clip.step &&
        drag.draft?.keys;
      if (drag.pathEdit) guides.endPath();
      else if (drag.groupDrag && !drag.grouped && e.type === 'pointerup') select(drag.index);
      drag = null;
      guides.dragging(null);
      if (keys) commit(keys);
      tools.endDrag();
      show();
    },
  };
}
