import { icon } from './icons.js';

// Same swing profile as placeLeg in motion.cpp, in normalized stride and
// clearance units. This edits the walk before keys or physical correction.
function stepArc(stride, lift) {
  const points = [];
  for (let i = 0; i <= 40; ++i) {
    const s = i / 40;
    const x = 20 + 165 * stride * s ** 3 * (10 + s * (-15 + 6 * s));
    const y = 86 - 45 * lift * Math.sin(Math.PI * s) ** 2;
    points.push(x.toFixed(2) + ',' + y.toFixed(2));
  }
  return 'M' + points.join('L');
}

function createStepEditor(el, take, commit) {
  const pad = el('gaitPad');
  const length = el('gaitLength');
  const height = el('gaitHeight');
  const stride = el('stride');
  const lift = el('lift');
  el('gaitReference').setAttribute('d', stepArc(1, 1));
  // Keep the native sliders for fine adjustments, keyboard input and
  // screen readers. All paths use the same take, undo and protection rules.
  el('stepControls').append(stride.closest('label'), lift.closest('label'));
  let gesture;
  pad.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary || stride.disabled || lift.disabled) return;
    pad.setPointerCapture(e.pointerId);
    const box = pad.getBoundingClientRect();
    gesture = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      scale: 240 / box.width,
      horizontal: !height.contains(e.target),
      vertical: !length.contains(e.target),
      start: take(),
      current: take(),
      grouped: false,
    };
  };
  const limit = (field, n) => Math.max(+field.min, Math.min(+field.max, Math.round(n * 100) / 100));
  pad.onpointermove = (e) => {
    const g = gesture;
    if (g?.id !== e.pointerId || g.current !== take() || stride.disabled || lift.disabled) return;
    const next = { ...g.current };
    if (g.horizontal) next.stride = limit(stride, g.start.stride + ((e.clientX - g.x) * g.scale) / 165);
    if (g.vertical) next.lift = limit(lift, g.start.lift - ((e.clientY - g.y) * g.scale) / 45);
    if (next.stride === g.current.stride && next.lift === g.current.lift) return;
    if (commit(next, g.grouped)) {
      g.current = take();
      g.grouped = true;
    }
  };
  pad.onlostpointercapture = (e) => {
    if (e.pointerId === gesture?.id) gesture = null;
  };
  return (t) => {
    const dx = 165 * t.stride;
    const top = 86 - 45 * t.lift;
    el('gaitArc').setAttribute('d', stepArc(t.stride, t.lift));
    el('gaitGuide').setAttribute('d', 'M' + (20 + dx / 2) + ' ' + top + 'V86');
    length.setAttribute('transform', 'translate(' + (20 + dx) + ' 86)');
    height.setAttribute('transform', 'translate(' + (20 + dx / 2) + ' ' + top + ')');
  };
}

export function createWorkspace(el, { take, commit, seek }) {
  const step = createStepEditor(el, take, commit);
  const panel = el('dataPanel');
  const tab = el('dataTab');
  function data(open) {
    panel.hidden = !open;
    tab.setAttribute('aria-expanded', open);
    el('inspector').scrollTop = 0;
  }
  tab.onclick = () => data(panel.hidden);
  // Returning to the current editor should not restart a simulation or
  // change the selected pull, even for the toggle-style Muscles button.
  const tabs = el('inspectorHead').querySelector('.tabs');
  tabs.addEventListener(
    'click',
    (e) => {
      if (!panel.hidden && e.target.closest('button[aria-pressed="true"]')) {
        e.stopPropagation();
        data(false);
      }
    },
    true,
  );

  const choices = Array.from(el('trialMoves').children);
  choices.forEach((button, i) => {
    button.onclick = () => {
      const select = el('movement');
      if (select.selectedIndex === i) return;
      select.selectedIndex = i;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
  });

  const scrub = el('trialSeek');
  const cursor = el('trialCursor');
  scrub.oninput = () => seek(scrub.valueAsNumber);
  let species;
  return {
    closeData: () => data(false),
    refresh(t, frames, trial) {
      step(t);
      if (species !== t.species) {
        species = t.species;
        const name = el('trialProp').textContent;
        el('loadName').textContent = name;
        el('act').querySelector('svg')?.remove();
        el('act').insertAdjacentHTML('afterbegin', icon(name.toLowerCase()));
      }
      choices.forEach((button, i) => button.setAttribute('aria-pressed', i === (t.physics?.movement ?? 0)));
      // Keep the plot's space while the trial is invalidated. Removing
      // the plot would shift the physics sliders during a drag.
      scrub.disabled = !trial;
      el('trialPeak').disabled = !trial;
      if (!trial) return;
      const force = frames.map((f) => f.stats.force);
      const peak = Math.max(...force);
      const last = frames.length - 1;
      scrub.max = last;
      // The solver's between-sample peak stays in Data. The graph and
      // shortcut use the same discrete samples as the visible animation.
      el('trialPeak').disabled = !(peak > 0);
      el('trialPeak').onclick = () => seek(force.indexOf(peak));
      const path = force.map((f, i) => (240 * i) / last + ',' + (58 - (54 * f) / (peak || 1)));
      const d = 'M' + path.join('L');
      el('trialForce').setAttribute('d', d);
      el('trialShade').setAttribute('d', d + ' V58 H0 Z');
    },
    show(i) {
      if (scrub.disabled) return;
      const x = (240 * i) / scrub.max;
      cursor.setAttribute('x1', x);
      cursor.setAttribute('x2', x);
      scrub.value = i;
    },
  };
}
