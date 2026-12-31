import { rigs } from './core.js';
import { compileClipKeys } from './clip-keys.js';
import { editableRecording, clipBounds } from './clip-source.js';
import { createClipTimeline } from './clip-timeline.js';
import { trackedPose } from './tracked-preview.js';
import { saveVideoMotion } from './video-file.js';
import { bakeTracked } from './glb.js';
import { recordingIndex } from './recording.js';
import { showTime } from './timeline.js';

// One parked clip, independent of the procedural draft. The immutable
// recording is shared with the player. Undo stores only small key arrays.
export function createClipEditor({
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
}) {
  const controls = el('clipControls').content;
  el('viewport').before(controls.querySelector('#clipPanel'));
  el('performance').after(controls.querySelector('#clipResume'));
  el('pose').prepend(controls.querySelector('#clipHint'));
  const timeline = createClipTimeline(el, { select: (k) => select(k.joint, k.step), move, seek });
  let clip, prior, drag;
  const dirty = () => !!clip && clip.keys !== clip.saved;
  const active = () => !!prior;
  el('scrub').addEventListener('keydown', (e) => {
    if (!active() || e.key !== 'End') return;
    e.preventDefault();
    seek(clip.source.count - 1);
  });
  const here = (k) => k.step === clip.step && k.joint === clip.joint;
  function show() {
    const { source, evaluator, step, joint, keys, follow } = clip;
    const frame = evaluator.pose(step);
    const dx = follow ? frame.joints[0].p.x : 0;
    if (follow) for (const j of frame.joints) j.p.x -= dx;
    const reference = el('clipCompare').checked
      ? source
      : el('clipBefore').checked && source.before
        ? { ...source, track: { positions: source.before } }
        : null;
    view.compare(reference ? { pose: trackedPose(reference, step), x: -dx } : null);
    const phase = step / (source.count - 1);
    view.pose(frame, phase, false, joint, dx, null);
    showTime(phase, source.rig.duration, step);
    // Match the preview counter while keeping stored indices zero-based.
    el('step').textContent = String(step + 1).padStart(3, '0');
    el('scrub').setAttribute('aria-valuetext', 'Sample ' + (step + 1) + ' of ' + source.count);
    if (source.variableTime)
      el('time').textContent =
        source.times[step].toFixed(2) + ' s / ' + source.rig.duration.toFixed(2) + ' s';
    const angles = evaluator.angles(joint, step);
    rotation.forEach((set, axis) => set(angles[axis]));
    const exists = keys.some(here);
    el('addKey').disabled = exists;
    el('addKey').lastChild.textContent = exists ? 'Keyed' : 'Add key';
    el('removeKey').disabled = !exists;
  }
  function seek(step) {
    playback(false);
    clip.step = Math.min(clip.source.count - 1, Math.max(0, step));
    clip.time = clip.source.times[clip.step];
    show();
  }
  function update() {
    const { source, joint, keys } = clip;
    const { joints } = source.rig;
    el('joint').value = joint;
    const parent = joints[joint].parent;
    el('pivot').textContent =
      parent < 0
        ? 'Rotate the body about its recorded root.'
        : 'Pivot at ' + joints[parent].name + ' · Followers rotate with the bone.';
    el('undo').disabled = !clip.undo.length;
    el('redo').disabled = !clip.redo.length;
    el('draft').textContent = dirty() ? 'Unsaved edits' : '';
    el('clipCount').textContent = keys.length + (keys.length === 1 ? ' correction key' : ' correction keys');
    el('clipNext').disabled = el('clipPrev').disabled = !keys.length;
    timeline.draw(keys, joints, joint);
    show();
  }
  function select(joint, step = clip.step) {
    clip.joint = joint;
    seek(step);
    update();
  }
  function commit(keys, grouped = false) {
    try {
      const evaluator = compileClipKeys(clip.source, keys);
      if (!grouped) {
        clip.undo.push(clip.keys);
        if (clip.undo.length > 64) clip.undo.shift();
      }
      clip.redo.length = 0;
      clip.keys = keys;
      clip.evaluator = evaluator;
      update();
      return true;
    } catch (error) {
      notify(error.message);
      show();
      return false;
    }
  }
  function history(back) {
    const from = back ? clip.undo : clip.redo;
    if (!from.length) return;
    playback(false);
    (back ? clip.redo : clip.undo).push(clip.keys);
    clip.keys = from.pop();
    clip.evaluator = compileClipKeys(clip.source, clip.keys);
    update();
  }
  function key(change, grouped) {
    playback(false);
    const { joint, step } = clip;
    const degrees = change?.degrees ?? clip.evaluator.angles(joint, step);
    if (change?.axis !== undefined) degrees[change.axis] = change.angle;
    return commit([...clip.keys.filter((k) => !here(k)), { joint, step, degrees }], grouped);
  }
  function move({ key, step, copy, all }) {
    if (!clip.keys.includes(key)) return;
    const picked = clip.keys.filter((k) => k.step === key.step && (all || k === key));
    const keep = copy ? clip.keys : clip.keys.filter((k) => !picked.includes(k));
    if (!commit([...keep, ...picked.map((k) => ({ ...k, step }))])) seek(key.step);
  }
  function jump(direction) {
    const sorted = clip.keys.slice().sort((a, b) => direction * (a.step - b.step));
    const k = sorted.find((k) => direction * (k.step - clip.step) > 0) ?? sorted[0];
    if (k) select(k.joint, k.step);
  }
  function fit() {
    const { source, evaluator, step, keys, follow } = clip;
    view.bounds(clipBounds(source, evaluator.pose, step, keys, follow), false);
    view.fit(el('camera').value);
  }
  function rebuild() {
    const { rig, roles, take } = clip.source;
    view.rebuild(rig, take.species === 0, thin(), roles);
    show();
  }
  function resume() {
    if (active() || !clip) return;
    playback(false);
    enter();
    const { source, name } = clip;
    const { rig, take, count, landing } = source;
    prior = {
      poseHidden: el('pose').hidden,
      poseTab: el('poseTab').getAttribute('aria-pressed'),
      loop: el('loop').getAttribute('aria-pressed'),
      camera: el('camera').value,
      disabled: el('export').disabled,
      axes: rotation.map((_, i) => el('axis' + i).disabled),
    };
    document.body.setAttribute('data-clip', '');
    el('pose').hidden = false;
    el('poseTab').setAttribute('aria-pressed', 'true');
    el('loop').setAttribute('aria-pressed', clip.loop);
    el('export').disabled = false;
    el('takeName').textContent = name + ' / Recorded motion';
    el('clipName').textContent = name;
    const [species, prop] = rigs[take.species];
    el('clipSummary').textContent =
      (take.design?.name || species) +
      (rig.prop ? ' · ' + prop : '') +
      ' · ' +
      count +
      ' samples · ' +
      rig.duration.toFixed(2) +
      ' s';
    el('clipBeforeRow').hidden = !source.before;
    el('clipSource').hidden = !clip.fromCapture || !capture.canResume(clip.fromCapture);
    el('clipBefore').checked = el('clipCompare').checked = false;
    el('clipFollow').checked = clip.follow;
    el('joint').replaceChildren(...rig.joints.map((j, i) => new Option(j.name, i)));
    rotation.forEach((_, i) => (el('axis' + i).disabled = false));
    const video = new Option('Video view', source.mode === 'front' ? 'videoFront' : 'video');
    video.id = 'clipCamera';
    el('camera').add(video);
    el('camera').value = video.value;
    timeline.open(count - 1);
    rebuild();
    if (landing) {
      const stride = 3 * (rig.joints.length + Number(!!rig.prop));
      const { positions } = source.track;
      let reach = 0;
      for (let k = 0; k < positions.length; k += stride)
        for (let j = k; j < k + 3 * rig.joints.length; j += 3)
          if (positions[j + 1] <= landing.height + 0.05)
            reach = Math.max(reach, landing.direction * (positions[j] - landing.edge));
      view.landing(landing, reach);
    }
    fit();
    update();
    el('inspector').scrollTop = 0;
    queueMicrotask(() => {
      if (active()) el('scrub').focus({ preventScroll: true });
    });
  }
  function exit() {
    if (!active()) return;
    playback(false);
    drag = null;
    timeline.close();
    view.landing(null);
    view.compare(null);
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
    prior = null;
    leave();
  }
  function open(sequence, name, step, follow) {
    if (active()) return false;
    const source = editableRecording(sequence);
    const keys = source.editorKeys ?? [];
    const evaluator = compileClipKeys(source, keys);
    // Resolve the incoming pose before parking either editor.
    evaluator.pose(step);
    if (
      dirty() &&
      !confirm('Replace unsaved edits to “' + clip.name + '”? Cancel to keep the current motion.')
    )
      return false;
    const fromCapture = capture.suspend();
    clip = {
      source,
      name,
      evaluator,
      keys,
      saved: keys,
      undo: [],
      redo: [],
      fromCapture,
      joint: 1,
      step,
      time: source.times[step],
      loop: !!source.loop,
      follow,
    };
    resume();
    return true;
  }
  function downloadClip(exportGLB) {
    playback(false);
    try {
      if (exportGLB) {
        const bytes = bakeTracked(clip.evaluator.bake());
        download(clip.name + '-Motion.glb', new Blob([bytes], { type: 'model/gltf-binary' }));
        notify('Exported ' + clip.source.count + ' recorded samples.');
      } else {
        const file = saveVideoMotion({ ...clip.source, editorKeys: clip.keys }, clip.name);
        download(clip.name + '.afvideo', file);
        clip.saved = clip.keys;
        el('draft').textContent = '';
        notify('Saved motion and editable keys.');
      }
    } catch (error) {
      notify(error.message);
    }
  }
  el('clipExit').onclick = exit;
  el('clipResume').onclick = resume;
  el('clipSource').onclick = () => {
    exit();
    el('videoCapture').click();
  };
  el('clipPrev').onclick = () => jump(-1);
  el('clipNext').onclick = () => jump(1);
  el('clipCompare').onchange = () => {
    el('clipBefore').checked = false;
    show();
  };
  el('clipBefore').onchange = () => {
    el('clipCompare').checked = false;
    show();
  };
  el('clipFollow').onchange = () => {
    clip.follow = el('clipFollow').checked;
    fit();
    show();
  };
  return {
    open,
    exit,
    active,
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
    advance(seconds) {
      const { source, loop } = clip;
      clip.time += Math.max(0, seconds);
      if (clip.time >= source.rig.duration) {
        if (loop) clip.time %= source.rig.duration;
        else {
          seek(source.count - 1);
          return;
        }
      }
      const step = recordingIndex(source, clip.time, false);
      if (step === clip.step) return;
      clip.step = step;
      show();
    },
    pointerDown(e) {
      if (e.button !== 0 || !e.isPrimary || e.altKey || drag) return;
      const index = view.pick(e.clientX, e.clientY);
      if (index === undefined) return;
      e.stopImmediatePropagation();
      select(index);
      e.currentTarget.setPointerCapture(e.pointerId);
      const pose = clip.evaluator.pose(clip.step);
      if (clip.follow) {
        const dx = pose.joints[0].p.x;
        for (const joint of pose.joints) joint.p.x -= dx;
      }
      const move = view.drag(index, e, pose, (i) => clip.evaluator.angles(i, clip.step));
      drag = { move, id: e.pointerId, x: e.clientX, y: e.clientY, step: clip.step, index, grouped: false };
    },
    pointerMove(e) {
      if (drag?.id !== e.pointerId || drag.index !== clip.joint || drag.step !== clip.step) return;
      if (!drag.grouped && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      if (key({ degrees: drag.move(e.clientX, e.clientY) }, drag.grouped)) drag.grouped = true;
    },
    pointerEnd(e) {
      if (drag?.id === e.pointerId) drag = null;
    },
  };
}
