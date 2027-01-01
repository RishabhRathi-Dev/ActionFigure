import { icon } from './icons.js';
import { poseSteps, retimePoses } from './pose-timing.js';
import { createBreakdown } from './breakdown-controls.js';

const symbols = {
  blend: 'M3 4v16M21 4v16M12 6l6 6-6 6-6-6zM3 12h3m12 0h3',
  range: 'M3 5v14M21 5v14M3 12h18M8 9l-3 3 3 3m8-6 3 3-3 3',
  stamp: 'M8 8H3v13h13v-5M8 3h13v13H8zM11 9h7m-3-3 3 3-3 3',
  preview: 'M4 5h13l3 3-3 3M20 19H7l-3-3 3-3M10 9l5 3-5 3z',
  fold: 'M5 9l7 7 7-7',
};
const glyph = (name) =>
  symbols[name]
    ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + symbols[name] + '"/></svg>'
    : icon(name);

// Project the real skeleton, including any custom branches and prop. Use
// one viewing angle and a shared ground line to make silhouettes comparable.
function sketch(frame, roles, height) {
  const { joints, prop } = frame;
  const site = (p) => [p.x - 0.58 * p.z, p.y - 0.08 * p.z];
  const points = joints.map((j) => site(j.p));
  if (prop) points.push(site(joints[prop.joint].p.clone().addScaledVector(prop.axis, prop.length)));
  const x = points.map((p) => p[0]);
  const y = points.map((p) => p[1]);
  const center = (Math.max(...x) + Math.min(...x)) / 2;
  const low = Math.min(0, ...y);
  const scale = Math.min(
    37 / (Math.max(height, ...y) - low || 1),
    45 / (Math.max(...x) - Math.min(...x) || 1),
  );
  const at = points.map(
    ([u, v]) => (27 + (u - center) * scale).toFixed(1) + ' ' + (44 - (v - low) * scale).toFixed(1),
  );
  const paths = ['', '', '', ''];
  for (const [i, j] of joints.entries()) {
    const name = roles?.[i] ?? j.name;
    const side = name.startsWith('Left') ? 0 : name.startsWith('Right') ? 2 : 1;
    if (j.parent >= 0) paths[side] += 'M' + at[j.parent] + 'L' + at[i];
    if (j.foot) paths[side] += 'M' + at[i] + 'h1';
  }
  if (prop) paths[3] = 'M' + at[prop.joint] + 'L' + at.at(-1);
  const head = joints.findIndex((j, i) => (roles?.[i] ?? j.name) === 'Head');
  return (
    '<svg class="poseSketch" aria-hidden="true" viewBox="0 0 54 50">' +
    '<path d="M6 46h42" stroke="#ffffff26"/>' +
    paths.map((d, i) => (d ? '<path class="limb' + i + '" d="' + d + '"/>' : '')).join('') +
    (head < 0 ? '' : '<path class="sketchHead" d="M' + at[head] + 'h0"/>') +
    '</svg>'
  );
}

export function createPoseStrip(el, { seek, pause, preview, commit, notify, redraw }) {
  const strip = document.createElement('div');
  strip.id = 'poseStrip';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Pose timing');
  const button = (id, title, name, label = '') =>
    '<button id="' +
    id +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '">' +
    glyph(name) +
    (label ? '<span>' + label + '</span>' : '') +
    '</button>';
  strip.innerHTML =
    '<div id="poseNav">' +
    button('poseStripToggle', 'Show or hide pose thumbnails', 'fold', 'Poses') +
    button('previousPose', 'Previous pose ([)', 'prev') +
    button('keySelection', 'Key selected bones (K)', 'key', 'Key') +
    button('nextPose', 'Next pose (])', 'next') +
    '</div>' +
    '<div id="poseFilm"><div id="poseCards"></div></div>' +
    '<span id="poseTip"></span>' +
    '<div id="poseActions">' +
    button('blendPoses', 'Blend rotations between two keyed poses (B)', 'blend', 'Blend') +
    button('selectPoses', 'Choose first and last pose, or Shift-click to select a range', 'range', 'Range') +
    button('stampPoses', 'Copy selected poses to the playhead', 'stamp', 'Stamp') +
    button('previewPoses', 'Repeat selected poses', 'preview', 'Preview') +
    '</div>' +
    '<output id="poseDrop" hidden></output>';
  el('transport').before(strip);
  const film = el('poseFilm'),
    list = el('poseCards'),
    scrub = el('scrub'),
    tip = el('poseTip');
  const toggle = el('poseStripToggle'),
    key = el('keySelection'),
    range = el('selectPoses');
  const stamp = el('stampPoses'),
    repeat = el('previewPoses'),
    drop = el('poseDrop');
  const band = document.createElement('div');
  band.id = 'poseBand';
  const pins = document.createElement('div');
  pins.id = 'posePins';
  scrub.prepend(band, pins);
  let source,
    drag,
    anchor,
    armed = false,
    playing = false,
    loopRange;
  let steps = [],
    picked = [],
    height = 1,
    size = 0;
  const nodes = new Map();
  const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
  const label = (i) => i + (source.times ? 1 : 0);
  const blend = createBreakdown(el, {
    source: () => source,
    sketch: (i) => sketch(source.pose(i), source.roles, height),
    seek,
    pause,
    commit,
    notify,
    redraw,
  });
  const editable = () => source && !source.readOnly && source.keys.length > 0;
  const extent = () => ({
    first: Number(scrub.dataset.clipStart) || 0,
    span: Number(scrub.dataset.clipSpan) || source.intervals,
  });
  function jumpRange() {
    const j = source.jump;
    if (!j || picked.length > 1) return;
    const start = j.crouch ?? j.takeoff;
    const end = j.recover ?? j.absorb ?? j.landing;
    if (start <= source.step && source.step <= end) return [start, end];
  }
  function highlightRange() {
    const group = loopRange ?? picked;
    const { first, span } = extent();
    const left = Math.max(0, (group[0] - first) / span);
    const right = Math.min(1, (group.at(-1) - first) / span);
    band.hidden = group.length < 2 || left >= right;
    if (!band.hidden) {
      band.style.left = left * 100 + '%';
      band.style.width = (right - left) * 100 + '%';
    }
  }
  function previewLabel() {
    const jump = jumpRange();
    const text = playing ? 'Stop' : jump ? 'Loop jump' : 'Preview';
    const title = playing
      ? 'Stop preview'
      : jump
        ? 'Repeat this jump'
        : picked.length > 1
          ? 'Repeat selected poses'
          : 'Repeat all poses';
    if (repeat.lastChild.textContent !== text) repeat.lastChild.textContent = text;
    if (repeat.title !== title) {
      repeat.title = title;
      repeat.setAttribute('aria-label', title);
    }
    repeat.setAttribute('aria-pressed', playing);
  }
  function highlight() {
    highlightRange();
    const next = steps.findIndex((i) => i > source.step);
    const before = steps[next - 1];
    for (const [i, node] of nodes) {
      const selected = picked.includes(i);
      node.setAttribute('aria-pressed', selected);
      node.setAttribute('aria-current', source.step === i);
      node.classList.toggle('start', picked.length > 1 && i === picked[0]);
      node.classList.toggle('end', picked.length > 1 && i === picked.at(-1));
      if (i === before && source.step !== i)
        node.style.setProperty('--exposure', (100 * (source.step - i)) / (steps[next] - i) + '%');
      else node.style.removeProperty('--exposure');
    }
    range.disabled = !editable() || steps.length < 2;
    range.setAttribute('aria-pressed', armed);
    stamp.disabled = !picked.length || source.step === picked[0];
    repeat.disabled = !playing && steps.length < 2;
    previewLabel();
    const message = armed
      ? anchor === undefined
        ? 'Pick the first pose'
        : 'Pick the last pose'
      : picked.length > 1
        ? picked.length + ' poses · ' + (picked.at(-1) - picked[0]) + ' frames'
        : picked.length
          ? 'Drag to move · , and . to nudge'
          : editable()
            ? 'Drag to move · Shift-click for range'
            : source.blank
              ? 'Drag a ring to start posing'
              : 'Click a frame to inspect';
    if (tip.textContent !== message) tip.textContent = message;
  }

  // Only draw visible thumbnails. A long capture still costs a handful of
  // samples when scrolling, editing or changing the active rig.
  function render() {
    if (!source || !expanded() || strip.classList.contains('blending')) return;
    size = parseFloat(getComputedStyle(film).getPropertyValue('--card-size'));
    list.style.width = steps.length * size + 'px';
    const start = Math.max(0, Math.floor(film.scrollLeft / size) - 2);
    const end = Math.min(steps.length, start + Math.ceil(film.clientWidth / size) + 5);
    for (const [i, node] of nodes) {
      if (i < steps[start] || i > steps[end - 1]) {
        node.remove();
        nodes.delete(i);
      }
    }
    for (let n = start; n < end; n++) {
      const i = steps[n];
      if (nodes.has(i)) continue;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'poseCard';
      card.dataset.step = i;
      card.style.left = n * size + 'px';
      const count = source.keys.filter((k) => k.step === i).length;
      const info = count ? ' · ' + count + (count === 1 ? ' key' : ' keys') : ' · Preview';
      card.title =
        'Frame ' +
        label(i) +
        info +
        (count ? ' · Drag to move · Ctrl-drag to copy · Shift-click for range · , and . to nudge' : '');
      card.setAttribute('aria-label', 'Frame ' + label(i) + info);
      card.innerHTML =
        sketch(source.pose(i), source.roles, height) +
        '<span class="poseNumber">' +
        label(i) +
        '</span>' +
        (count ? '<i class="poseCount">' + count + '</i>' : '') +
        '<span class="poseGrip" title="Drag to stretch the selected timing"></span>';
      nodes.set(i, card);
      list.append(card);
    }
    highlight();
  }
  function centerStep(i) {
    if (!expanded() || !size || drag) return;
    const index = steps.indexOf(i);
    if (index < 0) return;
    const x = index * size;
    if (x < film.scrollLeft || x + size > film.scrollLeft + film.clientWidth) {
      film.scrollLeft = x - (film.clientWidth - size) / 2;
      render();
    }
  }
  function collapse(value) {
    toggle.setAttribute('aria-expanded', !value);
    strip.classList.toggle('folded', value);
    film.hidden = value;
    if (!value && source) {
      render();
      centerStep(source.step);
    }
  }
  const compact = matchMedia('(max-height: 549px)');
  const autoFold = () => collapse(compact.matches);
  autoFold();
  compact.addEventListener('change', autoFold);
  toggle.onclick = () => {
    compact.removeEventListener('change', autoFold);
    collapse(expanded());
  };
  film.onscroll = render;
  new ResizeObserver(() => {
    if (!source || !expanded()) return;
    if (size !== parseFloat(getComputedStyle(film).getPropertyValue('--card-size'))) {
      list.replaceChildren();
      nodes.clear();
    }
    render();
    centerStep(source.step);
  }).observe(film);
  film.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY || film.scrollWidth <= film.clientWidth) return;
      e.preventDefault();
      film.scrollLeft += e.deltaMode ? Math.sign(e.deltaY) * size : e.deltaY;
    },
    { passive: false },
  );

  function choose(i, extend) {
    if (editable()) {
      if (extend && anchor !== undefined) {
        picked = steps.filter((s) => s >= Math.min(i, anchor) && s <= Math.max(i, anchor));
        armed = false;
      } else {
        picked = [i];
        anchor = i;
      }
    }
    seek(i);
    centerStep(i);
    highlight();
  }
  function navigate(direction) {
    if (!steps.length) return;
    const ordered = direction > 0 ? steps : [...steps].reverse();
    const i = ordered.find((i) => (i - source.step) * direction > 0) ?? ordered[0];
    seek(i);
    centerStep(i);
  }
  el('previousPose').onclick = () => navigate(-1);
  el('nextPose').onclick = () => navigate(1);
  key.onclick = () => el('addKey').click();
  range.onclick = () => {
    if (!expanded()) collapse(false);
    armed = !armed;
    if (armed && steps.includes(source.step)) {
      anchor = source.step;
      picked = [anchor];
    } else if (armed) {
      anchor = undefined;
      picked = [];
    }
    highlight();
  };
  repeat.onclick = () => {
    if (playing) return pause();
    const chosen = jumpRange() ?? (picked.length > 1 ? picked : steps);
    loopRange = [chosen[0], chosen.at(-1)];
    preview(chosen[0], chosen.at(-1));
  };
  function show(data) {
    const switched = source?.owner !== data.owner;
    const redraw = switched || data.revision !== source.revision || data.readOnly !== source.readOnly;
    const moved = source?.step !== data.step;
    source = data;
    if (redraw && playing) pause();
    key.disabled = source.readOnly || el('addKey').disabled;
    if (redraw) {
      if (switched || data.readOnly || picked.some((i) => !data.keys.some((k) => k.step === i))) {
        anchor = undefined;
        armed = false;
        picked = [];
      }
      if (switched) film.scrollLeft = 0;
      steps = poseSteps(data.keys);
      const keyed = !!steps.length;
      if (!keyed && !data.blank) {
        const intervals = Math.min(8, data.last);
        steps = Array.from({ length: intervals + 1 }, (_, i) => Math.round((i * data.last) / intervals));
      }
      strip.classList.toggle('noKeys', !keyed);
      strip.classList.toggle('empty', !steps.length);
      toggle.lastChild.textContent = keyed || data.blank ? 'Poses' : 'Frames';
      list.replaceChildren();
      nodes.clear();
      const joints = data.pose(0).joints;
      height = Math.max(...joints.map((j) => j.p.y + j.radius));
      render();
    }
    blend.show(data, steps.length);
    if (!redraw && !moved) return;
    el('previousPose').disabled = el('nextPose').disabled = !steps.length;
    centerStep(data.step);
    highlight();
  }
  function previewing(active) {
    playing = active;
    if (!active) loopRange = undefined;
    previewLabel();
    highlightRange();
  }

  // Whole-pose drags are independent of the active bone selection. The
  // main ruler shows the exact destinations at its current zoom level.
  function plan(input) {
    const result = retimePoses(input);
    if (source.protectedAt && [...input.steps, ...result.steps].some(source.protectedAt))
      throw new Error('Protected pose. Unlock it in Review before retiming.');
    return result;
  }
  function apply(input) {
    if (input.keys !== source.keys) return;
    try {
      const result = plan(input);
      if (!result.changed || !commit(result.keys)) return;
      picked = result.steps;
      anchor = input.target;
      armed = false;
      seek(anchor);
      highlight();
    } catch (error) {
      notify(error.message);
    }
  }
  function snapshot(group, origin, copy, stretch) {
    const { keys, times, last, capacity } = source;
    return { keys, times, last, capacity, steps: group, anchor: origin, target: origin, copy, stretch };
  }
  stamp.onclick = () => {
    pause();
    apply({ ...snapshot(picked, picked[0], true, false), target: source.step });
  };
  film.onpointerdown = (e) => {
    const card = e.target.closest('.poseCard');
    if (!card || !e.isPrimary || e.button || drag) return;
    const i = Number(card.dataset.step);
    if (armed || e.shiftKey || !editable()) return;
    // Swiping the film scrolls it. Touch the numbered end of a card
    // to move a pose, or use its edge grip to stretch the range.
    if (e.pointerType === 'touch' && e.target === card) return;
    const stretch = e.target.classList.contains('poseGrip');
    const group = picked.includes(i) ? picked : [i];
    pause();
    film.setPointerCapture(e.pointerId);
    drag = {
      ...snapshot(group, i, !stretch && (e.ctrlKey || e.metaKey), stretch),
      id: e.pointerId,
      x: e.clientX,
      ...extent(),
      width: scrub.getBoundingClientRect().width,
    };
  };
  function motion(e) {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.started && Math.abs(dx) < 4) return;
    drag.started = true;
    const target = drag.anchor + Math.round((dx * drag.span) / drag.width);
    if (drag.target === target && !drop.hidden) return;
    drag.target = target;
    drop.hidden = false;
    strip.classList.add('retiming');
    pins.replaceChildren();
    const x = e.clientX - strip.getBoundingClientRect().left;
    drop.style.left = Math.max(100, Math.min(strip.clientWidth - 100, x)) + 'px';
    try {
      const result = plan(drag);
      drop.classList.remove('invalid');
      const verb = drag.stretch ? 'Stretch' : drag.copy ? 'Copy' : 'Move';
      const at = result.steps.map(label);
      drop.textContent = verb + ' · ' + (at.length === 1 ? at[0] : at[0] + ' – ' + at.at(-1));
      for (const i of result.steps) {
        const u = (i - drag.first) / drag.span;
        if (u < 0 || u > 1) continue;
        const pin = document.createElement('b');
        pin.style.left = 100 * u + '%';
        pins.append(pin);
      }
    } catch (error) {
      drop.classList.add('invalid');
      drop.textContent = error.message;
    }
  }
  film.onpointermove = motion;
  function cancel() {
    drag = undefined;
    pins.replaceChildren();
    drop.hidden = true;
    strip.classList.remove('retiming');
  }
  film.onpointerup = (e) => {
    if (e.pointerId !== drag?.id) return;
    motion(e);
    const action = drag;
    cancel();
    if (action.started) apply(action);
    else choose(action.anchor, false);
  };
  film.onlostpointercapture = film.onpointercancel = cancel;
  film.onclick = (e) => {
    const card = e.target.closest('.poseCard');
    if (card) choose(Number(card.dataset.step), e.shiftKey || armed);
  };
  function shortcut(e) {
    if (blend.shortcut(e)) return true;
    if (!source || e.target.closest('input,select,textarea,[contenteditable]')) return false;
    if (e.key === 'Escape' && (drag || armed || picked.length)) {
      cancel();
      picked = [];
      anchor = undefined;
      armed = false;
      highlight();
    } else if (drag || e.ctrlKey || e.metaKey || e.altKey) return false;
    else if (picked.length && [',', '.'].includes(e.key)) {
      pause();
      const i = picked.includes(source.step) ? source.step : picked[0];
      apply({ ...snapshot(picked, i, false, false), target: i + (e.key === ',' ? -1 : 1) });
    } else if (['[', ']'].includes(e.key)) {
      navigate(e.key === ']' ? 1 : -1);
    } else return false;
    e.preventDefault();
    return true;
  }
  return { show, previewing, shortcut, highlightRange, previewAt: blend.previewAt };
}
