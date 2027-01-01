import { breakdownStep, poseBreakdown } from './pose-breakdown.js';

// A breakdown is a temporary pose over the real playhead. Previewing it
// never writes to the take, the clip solver, the undo stack or the export.
export function createBreakdown(el, { source, sketch, seek, pause, redraw, commit, notify }) {
  const strip = el('poseStrip');
  const open = el('blendPoses');
  const panel = document.createElement('div');
  panel.id = 'breakdown';
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'In-between pose');
  panel.innerHTML = `
    <div class="blendTitle"><strong>Blend poses</strong><span id="blendCount"></span></div>
    <button id="blendFrom" class="blendSide"></button>
    <div class="blendMix">
      <div><label for="blendAmount" id="blendFrame"></label><output for="blendAmount" id="blendPercent"></output></div>
      <input type="range" min="0" max="100" id="blendAmount" aria-label="Blend toward next pose">
    </div>
    <button id="blendTo" class="blendSide"></button>
    <button id="blendScope" aria-pressed="false" title="Blend only the selected bones">
      <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3H3v4m0 6v4h4m6 0h4v-4m0-6V3h-4"/><circle cx="10" cy="10" r="3"/></svg><span></span>
    </button>
    <button id="blendCancel" aria-label="Cancel blend" title="Cancel (Esc)">×</button>
    <button id="blendApply" aria-label="Key in-between pose" title="Key this pose (Enter)">✓ <span>Key pose</span></button>`;
  strip.append(panel);
  const scope = el('blendScope'),
    slider = el('blendAmount'),
    apply = el('blendApply');
  let session;
  const frameNumber = (i) => i + Number(!!source().times);

  function clear() {
    session = null;
    panel.hidden = true;
    strip.classList.remove('blending');
  }
  function cancel(restore) {
    const { origin } = session;
    clear();
    if (restore) seek(origin);
    else redraw();
  }
  function preview() {
    const { data, plan } = session;
    const amount = slider.valueAsNumber;
    el('blendPercent').textContent = amount + '%';
    slider.setAttribute('aria-valuetext', amount + '% toward frame ' + frameNumber(plan.next));
    try {
      const keys = plan.blend(amount / 100);
      session.frame = data.evaluate(keys);
      session.keys = keys;
      apply.disabled = false;
    } catch (error) {
      session.frame = session.keys = null;
      apply.disabled = true;
      notify(error.message);
    }
    redraw();
  }
  function use(plan, selected) {
    session.plan = plan;
    scope.setAttribute('aria-pressed', selected);
    scope.lastElementChild.textContent = selected ? 'Selected' : 'All bones';
    scope.title = selected ? 'Blend all shared rotations' : 'Blend only the selected bones';
    el('blendCount').textContent = plan.count + (plan.count === 1 ? ' rotation' : ' rotations');
    preview();
  }
  const makePlan = (data, step, selected) =>
    poseBreakdown({
      ...data,
      step,
      selected: selected ? data.selection : undefined,
    });

  function start() {
    if (open.disabled || session) return;
    pause();
    const data = source();
    const origin = data.step;
    const step = breakdownStep(data);
    if (step === undefined) return notify('Leave an empty frame between the two poses.');
    const plan = makePlan(data, step, false);
    if (plan.reason) return notify(plan.reason);
    seek(step);
    session = { data: source(), origin };
    for (const [side, index] of [
      [el('blendFrom'), plan.previous],
      [el('blendTo'), plan.next],
    ]) {
      const label = frameNumber(index);
      side.innerHTML = sketch(index) + '<span>' + label + '</span>';
      side.title = 'Use the rotations from frame ' + label;
      side.setAttribute('aria-label', side.title);
    }
    el('blendFrame').textContent = 'Frame ' + frameNumber(step);
    scope.disabled = !session.data.selection.length;
    slider.value = Math.round(100 * plan.fraction);
    panel.hidden = false;
    strip.classList.add('blending');
    use(plan, false);
    slider.focus({ preventScroll: true });
  }
  open.onclick = start;
  slider.oninput = preview;
  for (const [id, amount] of [
    ['blendFrom', 0],
    ['blendTo', 100],
  ]) {
    el(id).onclick = () => {
      slider.value = amount;
      preview();
    };
  }
  scope.onclick = () => {
    const selected = scope.getAttribute('aria-pressed') !== 'true';
    const plan = makePlan(session.data, session.data.step, selected);
    if (plan.reason) return notify(plan.reason);
    use(plan, selected);
  };
  el('blendCancel').onclick = () => cancel(true);
  apply.onclick = () => {
    const { keys, data } = session;
    if (!keys || data.keys !== source().keys) return cancel(false);
    clear();
    try {
      if (commit(keys)) return;
    } catch (error) {
      notify(error.message);
    }
    redraw();
  };
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (session && !panel.contains(event.target)) cancel(false);
    },
    true,
  );
  function shortcut(e) {
    if (!session) {
      if (
        e.key.toLowerCase() !== 'b' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        open.disabled ||
        e.target.closest('input,select,textarea,[contenteditable]')
      )
        return false;
      if (!e.repeat) start();
    } else if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) cancel(true);
    else if (e.key === 'Enter' && e.target === slider) apply.click();
    else if (
      panel.contains(e.target) &&
      (['Enter', ' ', 'Tab', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key) ||
        e.key.startsWith('Arrow'))
    )
      return true;
    else {
      if (e.ctrlKey || e.metaKey || [' ', 'k', 'K', 'Delete', '[', ']'].includes(e.key)) cancel(false);
      return false;
    }
    e.preventDefault();
    return true;
  }
  function show(data, count) {
    open.disabled = data.readOnly || !data.keys.length || count < 2;
    if (
      session &&
      (session.data.revision !== data.revision || session.data.step !== data.step || data.readOnly)
    )
      clear();
  }
  return {
    show,
    shortcut,
    previewAt(revision, step) {
      if (session && session.data.revision === revision && session.data.step === step) return session;
    },
  };
}
