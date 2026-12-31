import { steps } from './core.js';

export const stepAt = (phase) => Math.min(steps - 1, Math.floor(phase * steps + 1e-7));

export function startPhase(phase, looping) {
  return !looping && stepAt(phase) === steps - 1 ? 0 : phase;
}

export function advancePhase(phase, elapsed, duration, looping) {
  const next = phase + Math.min(0.1, Math.max(0, elapsed)) / duration;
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

export function initializeTimeline(seek, finalStep = () => steps - 1) {
  const scrub = el('scrub');
  const set = (e) => {
    const rect = scrub.getBoundingClientRect();
    const last = finalStep();
    // An authored loop wraps after step 119. Trial endpoints are inclusive.
    const span = Number(scrub.dataset.clipSteps) || Math.max(last, steps);
    seek(Math.max(0, Math.min(last, Math.round(((e.clientX - rect.left) * span) / rect.width))));
  };
  scrub.onpointerdown = (e) => {
    scrub.setPointerCapture(e.pointerId);
    set(e);
  };
  scrub.onpointermove = (e) => {
    if (scrub.hasPointerCapture(e.pointerId)) set(e);
  };
}

export function drawTracks(frames, keys, selected, roles) {
  const intervals = frames.length - 1;
  drawTicks(intervals);
  const tracks = el('tracks');
  tracks.replaceChildren();
  function lane(name, color) {
    const row = document.createElement('div');
    row.className = 'lane';
    row.style.setProperty('--lane', color);
    const label = document.createElement('span');
    label.append(document.createElement('b'), name);
    const bar = document.createElement('div');
    row.append(label, bar);
    tracks.append(row);
    return bar;
  }
  frames[0].joints.forEach((joint, j) => {
    if (!joint.foot) return;
    const role = roles?.[j] ?? joint.name;
    const bar = lane(joint.name, role.startsWith('Left') ? 'var(--mint)' : 'var(--gold)');
    let start = -1;
    for (let i = 0; i <= intervals; ++i) {
      const contact = i < intervals && frames[i].joints[j].planted;
      if (contact && start === -1) start = i;
      if (!contact && start !== -1) {
        const strip = document.createElement('div');
        strip.className = 'strip';
        strip.style.left = percent(start, intervals);
        strip.style.width = percent(i - start, intervals);
        bar.append(strip);
        start = -1;
      }
    }
  });
  const channel = lane('Pose keys', 'var(--violet)');
  for (const key of keys) {
    const mark = document.createElement('i');
    mark.className = 'diamond';
    mark.style.left = percent(key.step, steps);
    if (selected >= 0 && selected !== key.joint) mark.style.opacity = '.35';
    channel.append(mark);
  }
}

export function showTime(phase, seconds, step = stepAt(phase)) {
  el('cursor').style.left = 100 * phase + '%';
  el('scrub').setAttribute('aria-valuenow', step);
  el('step').textContent = String(step).padStart(3, '0');
  el('time').textContent = (phase * seconds).toFixed(2) + ' s / ' + seconds.toFixed(2) + ' s';
}
