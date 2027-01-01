// The viewport uses inclusive sample indices. Keys, selections, the
// playhead and all callbacks keep absolute indices even when zoomed.
export function createClipTimeline(el, { select, move, seek, onZoom }) {
  const ticks = el('ticks');
  const tracks = el('tracks');
  const scrub = el('scrub');
  const lane = document.createElement('div');
  lane.className = 'lane';
  lane.innerHTML = '<span><b></b>Pose keys</span><div></div>';
  const bar = lane.lastChild;
  const label = el('timelineLabel');
  const controls = document.createElement('span');
  controls.id = 'timelineZoom';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', 'Timeline zoom');
  controls.hidden = true;
  label.after(controls);
  const minimum = 12;
  let end, first, span, step, drag, redraw;
  const left = (i) => (100 * (i - first)) / span + '%';
  function button(id, title, path, action) {
    const b = document.createElement('button');
    b.id = id;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.setAttribute('aria-controls', 'scrub');
    b.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="' + path + '"/></svg>';
    b.onclick = action;
    controls.append(b);
    return b;
  }
  const out = button('timelineZoomOut', 'Zoom out (−)', 'M4 10h12', () => zoom(span * 2));
  const into = button('timelineZoomIn', 'Zoom in at playhead (+)', 'M4 10h12M10 4v12', () =>
    zoom(Math.ceil(span / 2)),
  );
  const fit = button(
    'timelineFit',
    'Fit entire motion (0)',
    'M2 4v12M18 4v12M5 10h10M8 7l-3 3 3 3M12 7l3 3-3 3',
    () => zoom(end),
  );

  function range(width) {
    span = width;
    first = Math.max(0, Math.min(end - span, step - Math.floor(span / 2)));
    scrub.dataset.clipStart = first;
    scrub.dataset.clipSpan = span;
    out.disabled = fit.disabled = span === end;
    into.disabled = span <= minimum;
    ticks.replaceChildren();
    // A six-part ruler keeps the midpoint labelled and allows alternate
    // labels to hide on phones without dropping the last frame.
    const divisions = Math.min(span, controls.hidden ? 8 : 6);
    ticks.style.setProperty('--timeline-marks', Math.min(span, 60));
    for (let i = 0; i <= divisions; ++i) {
      const tick = document.createElement('span');
      const at = first + Math.round((i * span) / divisions);
      tick.textContent = at + 1;
      tick.style.left = left(at);
      ticks.append(tick);
    }
    el('cursor').style.left = left(step);
    redraw?.();
  }
  function zoom(width) {
    if (controls.hidden || drag) return;
    const next = Math.max(minimum, Math.min(end, width));
    if (next !== span) {
      range(next);
      onZoom();
    }
  }
  // Aggregate fine touchpad events. A short swipe should not skip from
  // the entire motion straight to the closest zoom level.
  let wheel = 0,
    lastWheel = 0;
  scrub.addEventListener(
    'wheel',
    (e) => {
      if (controls.hidden || !e.deltaY || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if (e.timeStamp - lastWheel > 180 || wheel * e.deltaY < 0) wheel = 0;
      lastWheel = e.timeStamp;
      wheel += e.deltaY;
      if (!e.deltaMode && Math.abs(wheel) < 48) return;
      if (wheel < 0) into.click();
      else out.click();
      wheel = 0;
    },
    { passive: false },
  );
  el('timeline').addEventListener('keydown', (e) => {
    if (controls.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') into.click();
    else if (e.key === '-') out.click();
    else if (e.key === '0') fit.click();
    else if (e.key === 'PageUp') seek(Math.max(0, step - span));
    else if (e.key === 'PageDown') seek(Math.min(end, step + span));
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  function open(last) {
    step = wheel = 0;
    end = last;
    redraw = null;
    scrub.dataset.clipSteps = last;
    scrub.setAttribute('aria-valuemax', last);
    delete ticks.dataset.span;
    label.textContent = 'Sample';
    label.hidden = last > 240;
    controls.hidden = !label.hidden;
    scrub.title = controls.hidden
      ? ''
      : 'Drag to seek · Wheel to zoom at playhead · Page Up or Down to move by one visible range';
    el('intervalCount').textContent = last + 1;
    range(last);
    tracks.replaceChildren(lane);
  }
  function follow(index) {
    step = index;
    // Page only at an edge. Rebuilding tracks on every playback frame
    // would also move the target underneath a scrubbing pointer.
    if (step < first || step > first + span) range(span);
    return (step - first) / span;
  }
  function drawKeys(keys, joints, selected, selection) {
    const ordered = keys
      .filter((k) => k.step >= first && k.step <= first + span)
      .sort((a, b) => Number(a.joint === selected) - Number(b.joint === selected));
    bar.replaceChildren(
      ...ordered.map((key) => {
        const button = document.createElement('button');
        button.className = 'clipPoint';
        button.dataset.step = key.step;
        button.dataset.joint = key.joint;
        button.style.left = left(key.step);
        button.setAttribute('aria-pressed', String(selection.has(key.joint)));
        if (selected === key.joint) button.setAttribute('aria-current', 'true');
        button.title = joints[key.joint].name + ' · sample ' + (key.step + 1) + ' · Drag to move';
        button.setAttribute('aria-label', button.title);
        button.onclick = (event) => {
          if (!event.detail) select(key);
        };
        button.onpointerdown = (event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          bar.setPointerCapture(event.pointerId);
          drag = {
            key,
            id: event.pointerId,
            step: key.step,
            start: event.clientX,
            copy: event.ctrlKey || event.metaKey,
            all: event.shiftKey,
          };
          select(key);
        };
        return button;
      }),
    );
  }
  bar.onpointermove = (e) => {
    if (e.pointerId !== drag?.id) return;
    const delta = Math.round(((e.clientX - drag.start) * span) / Math.max(1, bar.clientWidth));
    const target = Math.min(first + span, Math.max(first, drag.key.step + delta));
    if (drag.step !== target) seek(target);
    drag.step = target;
  };
  bar.onpointerup = (e) => {
    if (e.pointerId === drag?.id && drag.step !== drag.key.step) move(drag);
  };
  bar.onlostpointercapture = () => {
    drag = null;
  };
  return {
    open,
    follow,
    draw(keys, joints, selected, selection, overview) {
      redraw = () => {
        drawKeys(keys, joints, selected, selection);
        overview(first, span);
      };
      redraw();
    },
    close() {
      drag = redraw = null;
      label.hidden = false;
      controls.hidden = true;
      ticks.style.removeProperty('--timeline-marks');
      scrub.removeAttribute('title');
      delete scrub.dataset.clipSteps;
      delete scrub.dataset.clipStart;
      delete scrub.dataset.clipSpan;
      scrub.removeAttribute('aria-valuetext');
      bar.replaceChildren();
    },
  };
}
