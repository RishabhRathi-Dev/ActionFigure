import { steps } from './core.js';

export const stepAt = (phase) => Math.min(steps - 1, Math.floor(phase * steps + 1e-7));

export function startPhase(phase, looping) {
  return !looping && stepAt(phase) === steps - 1 ? 0 : phase;
}

export function advancePhase(phase, elapsed, duration, looping, rate = 1) {
  const next = phase + (Math.min(0.1, Math.max(0, elapsed)) * rate) / duration;
  if (next >= 1 && !looping) return { phase: (steps - 1) / steps, ended: true, wrapped: false };
  return { phase: next % 1, ended: false, wrapped: next >= 1 };
}

const el = (id) => document.getElementById(id);
const percent = (i, span) => (100 * i) / span + '%';

function drawTicks(intervals) {
  const ticks = el('ticks');
  if (ticks.dataset.span === String(intervals)) return;
  ticks.dataset.span = intervals;
  ticks.replaceChildren();
  el('intervalCount').textContent = intervals;
  const cycles = intervals / steps;
  el('timelineLabel').textContent = cycles > 1 ? cycles + ' cycles' : 'Cycle';
  // Keep at most twelve labeled divisions, including every walk boundary.
  const spacing = steps / Math.floor(12 / cycles);
  for (let i = 0; i <= intervals; i += spacing) {
    const tick = document.createElement('span');
    tick.textContent = i;
    tick.style.left = percent(i, intervals);
    if (cycles > 1 && i % steps === 0) tick.className = 'boundary';
    ticks.append(tick);
  }
}

export function initializeTimeline(seek, finalStep = () => steps - 1, edits) {
  const scrub = el('scrub');
  const set = (e) => {
    const rect = scrub.getBoundingClientRect();
    const last = finalStep();
    // An authored loop wraps after step 119. Trial endpoints are inclusive.
    const first = Number(scrub.dataset.clipStart) || 0;
    const span = Number(scrub.dataset.clipSpan) || Math.max(last, steps);
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(Math.min(last, first + Math.round(fraction * span)));
  };
  scrub.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    scrub.setPointerCapture(e.pointerId);
    set(e);
  };
  scrub.onpointermove = (e) => {
    if (scrub.hasPointerCapture(e.pointerId)) set(e);
  };
  scrub.onkeydown = (e) => {
    if (e.key !== 'End') return;
    e.preventDefault();
    seek(finalStep());
  };
  const tracks = el('tracks');
  function select(mark) {
    const joint = Number(mark.dataset.joint);
    const step = Number(mark.dataset.step);
    const take = edits.select(joint, step);
    if (take) return { take, joint, step, target: step };
  }
  // A selection rebuilds the individual marks. The stable track container
  // owns the pointer until release. Commit a single history item on drop.
  let drag;
  tracks.onpointerdown = (e) => {
    const mark = e.target.closest('.diamond');
    if (!e.isPrimary || e.button !== 0 || !mark) return;
    e.preventDefault();
    const key = select(mark);
    if (!key) return;
    tracks.setPointerCapture(e.pointerId);
    const shadow = document.createElement('span');
    shadow.id = 'keyDrop';
    shadow.hidden = true;
    scrub.append(shadow);
    drag = { ...key, shadow, x: e.clientX, id: e.pointerId, copy: e.ctrlKey || e.metaKey, all: e.shiftKey };
  };
  tracks.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const delta = e.clientX - drag.x;
    const shift = Math.round((steps * delta) / scrub.getBoundingClientRect().width);
    const target = Math.min(steps - 1, Math.max(0, drag.step + shift));
    if (target === drag.target) return;
    drag.target = target;
    drag.shadow.hidden = target === drag.step;
    drag.shadow.style.left = percent(target, steps);
    drag.shadow.textContent = (drag.copy ? 'Copy' : 'Move') + (drag.all ? ' all · ' : ' · ') + target;
    seek(target);
  };
  tracks.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    edits.retime(drag);
  };
  tracks.onlostpointercapture = (e) => {
    if (drag?.id !== e.pointerId) return;
    drag.shadow.remove();
    drag = null;
  };
  // Native button activation, including Enter and assistive technology.
  tracks.onclick = (e) => {
    const mark = e.target.closest('.diamond');
    if (mark && !e.detail) select(mark);
    const contact = e.target.closest('.contactLabel');
    if (contact) {
      const current = Number(scrub.getAttribute('aria-valuenow'));
      const starts = [...contact.nextElementSibling.children].map((bar) => +bar.dataset.start);
      if (starts.length) seek(starts.find((i) => i > current) ?? starts[0]);
    }
  };
}

export function drawSupportTracks(tracks, frames, roles, mass, sampleIndex = (i) => i) {
  const intervals = frames.length - 1;
  function lane(name, color, interactive = false) {
    const row = document.createElement('div');
    row.className = 'lane';
    row.style.setProperty('--lane', color);
    const label = document.createElement(interactive ? 'button' : 'span');
    if (interactive) {
      label.className = 'contactLabel';
      label.title = 'Next contact · ' + name;
    }
    const text = document.createElement('span');
    text.textContent = name;
    label.append(document.createElement('b'), text);
    const bar = document.createElement('div');
    row.append(label, bar);
    tracks.append(row);
    return bar;
  }
  function plot(name, color, title, id, y, min = Math.min(...y)) {
    const bar = lane(name, color);
    bar.title = title;
    const span = Math.max(0.001, Math.max(...y) - min);
    const curve = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    curve.id = id;
    curve.setAttribute('viewBox', '0 0 ' + intervals + ' 16');
    curve.setAttribute('preserveAspectRatio', 'none');
    const line = document.createElementNS(curve.namespaceURI, 'path');
    line.setAttribute(
      'd',
      'M' + y.map((v, i) => i + ',' + (14 - (12 * (v - min)) / span).toFixed(2)).join('L'),
    );
    curve.append(line);
    bar.append(curve);
  }
  if (mass)
    plot(
      'COM height',
      'var(--weight)',
      'Centre of mass · lowest to highest position in this take',
      'massCurve',
      mass.map((v) => v.y),
    );
  frames[0].joints.forEach((joint, j) => {
    if (!joint.foot) return;
    const role = roles?.[j] ?? joint.name;
    const bar = lane(joint.name, role.startsWith('Left') ? 'var(--mint)' : 'var(--gold)', true);
    bar.dataset.foot = j;
    let start = -1;
    for (let i = 0; i <= intervals; ++i) {
      const contact = i < intervals && frames[i].joints[j].planted;
      if (contact && start === -1) start = i;
      if (!contact && start !== -1) {
        const strip = document.createElement('div');
        strip.dataset.start = sampleIndex(start);
        strip.className = 'strip';
        strip.style.left = percent(start, intervals);
        strip.style.width = percent(i - start, intervals);
        bar.append(strip);
        start = -1;
      }
    }
    bar.previousElementSibling.disabled = !bar.childElementCount;
  });
  // Use the same row as pose keys in the editable copy. The viewport
  // then stays the same size during a drag out of a solved trial.
  if (frames[0].stats)
    plot(
      'Floor load',
      'var(--violet)',
      'Ground reaction · zero to peak load',
      'loadCurve',
      frames.map((f) => f.stats.force),
      0,
    );
  return lane;
}

export function drawTracks(frames, keys, selected, roles, mass, selection) {
  drawTicks(frames.length - 1);
  const tracks = el('tracks');
  tracks.replaceChildren();
  const lane = drawSupportTracks(tracks, frames, roles, mass);
  if (frames[0].stats) return;
  const channel = lane('Pose keys', 'var(--violet)');
  const counts = new Map();
  for (const { step } of keys) counts.set(step, (counts.get(step) ?? 0) + 1);
  for (const key of keys) {
    const mark = document.createElement('button');
    mark.className = 'diamond';
    mark.dataset.step = key.step;
    mark.dataset.joint = key.joint;
    const name = frames[0].joints[key.joint].name + ' · step ' + key.step;
    mark.setAttribute('aria-label', 'Select key · ' + name);
    const count = counts.get(key.step);
    if (count > 1) mark.classList.add('stack');
    mark.title =
      name +
      ' · Drag to move · Ctrl-drag to copy' +
      (count > 1 ? ' · Shift-drag all ' + count + ' keys' : '');
    mark.style.left = percent(key.step, steps);
    if (selected === key.joint) mark.classList.add('selected');
    else if (selection?.has(key.joint)) mark.classList.add('member');
    else if (selected >= 0) mark.style.opacity = '.45';
    channel.append(mark);
  }
}

export function showTime(phase, seconds, step = stepAt(phase), cursor = phase) {
  el('cursor').style.left = 100 * cursor + '%';
  el('scrub').setAttribute('aria-valuenow', step);
  el('step').textContent = String(step).padStart(3, '0');
  el('time').textContent = (phase * seconds).toFixed(2) + ' s / ' + seconds.toFixed(2) + ' s';
}
