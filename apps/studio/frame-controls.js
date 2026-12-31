import { maxRecordingSamples } from './recording-limits.js';
import { copyPoseKeys, pastePoseKeys } from './pose-clipboard.js';
import { mirrorPoseKeys } from './pose-mirror.js';

// The procedural counter is zero-based. Sampled motions include the last
// frame and display it as frame N of N, just like the recording player.
export function bindFrameControls(el, { pause, seek, range, resize, context, notify }) {
  const field = el('frameValue');
  const entry = el('frameEntry');
  const current = el('step');
  const total = el('intervalCount');
  let editingLength, clipboard;
  function edit(length) {
    pause();
    editingLength = length;
    const { first, last } = range();
    entry.firstChild.textContent = length ? 'Frames' : 'Go to';
    field.min = length ? 2 : first;
    field.max = length ? maxRecordingSamples : last;
    field.value = Number((length ? total : current).textContent);
    entry.hidden = false;
    field.focus();
    field.select();
  }
  function finish(cancel) {
    if (entry.hidden) return;
    entry.hidden = true;
    if (cancel) return;
    if (!Number.isInteger(field.valueAsNumber) || !field.validity.valid)
      return notify('Enter a whole number from ' + field.min + ' to ' + field.max + '.');
    if (editingLength) {
      if (field.valueAsNumber !== Number(total.textContent)) resize(field.valueAsNumber);
    } else seek(field.valueAsNumber - range().first);
  }
  current.onclick = () => edit(false);
  total.onclick = () => edit(true);
  field.onblur = () => finish(false);
  field.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      finish(e.key === 'Escape');
      el('scrub').focus({ preventScroll: true });
    }
  };
  el('extendFrames').onclick = () => {
    const count = Number(total.textContent);
    if (count >= maxRecordingSamples) return notify('This timeline already has 108,001 frames.');
    resize(Math.min(maxRecordingSamples, count + 600));
  };

  function transfer(action) {
    pause();
    try {
      const { keys, step, selected, joints, roles, bones, capacity, commit } = context();
      let changed, verb;
      if (action === 'copyKeys' || action === 'copyPose') {
        clipboard = copyPoseKeys(keys, step, selected, joints, action === 'copyPose');
        el('pasteKeys').disabled = el('pasteMirrored').disabled = false;
        changed = clipboard.keys;
        verb = 'Copied';
      } else {
        const inPlace = action === 'mirrorPose';
        const snapshot = inPlace ? copyPoseKeys(keys, step, selected, joints, true) : clipboard;
        if (!snapshot) throw new Error('Copy pose keys before pasting.');
        changed = snapshot.keys;
        let base = keys;
        if (inPlace || action === 'pasteMirrored') {
          changed = mirrorPoseKeys(changed, joints, roles, bones);
          if (!changed.length) throw new Error('No matching bones to mirror.');
          if (inPlace) {
            // A single left-side key moves to the right. Preserve unmatched
            // branches and never delete a key from a different frame.
            const moved = new Set(mirrorPoseKeys(changed, joints, roles, bones).map((k) => k.joint));
            base = keys.filter((k) => k.step !== step || !moved.has(k.joint));
          }
        }
        const next = pastePoseKeys({ ...snapshot, keys: changed }, base, step, joints, capacity);
        if (!commit(next)) return;
        verb = inPlace ? 'Mirrored' : 'Pasted';
      }
      const n = changed.length;
      notify(verb + ' ' + n + (n === 1 ? ' key' : ' keys') + ' · Frame ' + current.textContent);
    } catch (error) {
      notify(error.message);
    }
  }
  for (const action of ['copyKeys', 'copyPose', 'pasteKeys', 'mirrorPose', 'pasteMirrored'])
    el(action).onclick = () => transfer(action);
  return (e) => {
    if (e.target.closest('input,select,textarea,[contenteditable]')) return false;
    const key = e.key.toLowerCase();
    let action;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'c' && window.getSelection().isCollapsed) action = e.shiftKey ? 'copyPose' : 'copyKeys';
      if (key === 'v') action = e.shiftKey ? 'pasteMirrored' : 'pasteKeys';
    } else if (e.shiftKey && key === 'm') action = 'mirrorPose';
    if (!action) return false;
    e.preventDefault();
    if (!e.repeat) transfer(action);
    return true;
  };
}
