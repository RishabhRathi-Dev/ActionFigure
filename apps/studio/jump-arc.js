// A side profile stays editable even when the camera looks along the jump.
// Both axes expand small distances for precision on a compact display.
const centre = 96,
  floor = 80;
const horizontal = (metres) => Math.sign(metres) * 76 * Math.sqrt(Math.abs(metres) / 2);
const vertical = (metres) => 20 + (48 * metres) / (0.4 + metres);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const metric = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2) + ' m';

// Move only the overlay. Position it relative to the responsive CSS dock,
// so a change in viewport size can always restore the default layout.
function movableProfile(panel, grip) {
  let drag,
    dx = 0,
    dy = 0;
  const stage = panel.parentElement;
  function reset() {
    dx = dy = 0;
    panel.style.translate = '';
  }
  function move(x, y) {
    const bounds = stage.getBoundingClientRect();
    const rect = panel.getBoundingClientRect();
    dx += clamp(x, bounds.left + 3 - rect.left, bounds.right - 3 - rect.right);
    dy += clamp(y, bounds.top + 3 - rect.top, bounds.bottom - 3 - rect.bottom);
    panel.style.translate = dx + 'px ' + dy + 'px';
  }
  new ResizeObserver(reset).observe(stage);
  grip.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX - dx, y: e.clientY - dy };
  };
  grip.onpointermove = grip.onpointerup = (e) => {
    if (drag?.id === e.pointerId) move(e.clientX - drag.x - dx, e.clientY - drag.y - dy);
  };
  grip.onlostpointercapture = () => (drag = null);
  grip.ondblclick = reset;
  grip.onkeydown = (e) => {
    if (e.key === 'Home') reset();
    else if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key))
      move(
        12 * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')),
        12 * ((e.key === 'ArrowDown') - (e.key === 'ArrowUp')),
      );
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
}

export function createJumpArc(moments) {
  const panel = document.createElement('section');
  panel.id = moments.id.replace(/flightSteps$/i, (part) => (part === 'flightSteps' ? 'jumpArc' : 'JumpArc'));
  panel.className = 'jumpArc';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Jump trajectory');
  panel.innerHTML = `
    <div class="jumpMeasures" tabindex="0" role="group" aria-label="Move jump graph" title="Drag or use arrow keys to move graph · Double-click or press Home to reset">
      <span><b aria-hidden="true">↕</b><span class="jumpAxis">Rise</span><span class="jumpHeight"></span></span>
      <span><b aria-hidden="true">↔</b><span class="jumpAxis">Range</span><span class="jumpRange"></span></span>
    </div>
    <svg viewBox="0 0 192 100" aria-label="Side view of jump">
      <defs><clipPath id="${panel.id}LandingZone"><rect y="-30" width="60" height="60"/></clipPath></defs>
      <path class="jumpGrid" d="M8 22H184M8 50H184M20 12V82M58 12V82M96 12V82M134 12V82M172 12V82"/>
      <path class="jumpGround"/>
      <g class="jumpTime">
        <path/>
        <text x="172" y="94" text-anchor="end">time →</text>
      </g>
      <path class="jumpPlumb"/>
      <path class="jumpCurve"/>
      <circle class="jumpStart" r="4"/>
      <g data-handle="apex" tabindex="0" role="slider" aria-label="Jump height" aria-orientation="vertical">
        <title>Drag up or down to change height · Arrow keys move 1 cm, Shift moves 5 cm</title>
        <circle r="19" fill="transparent"/>
        <circle class="jumpKnob" r="8"/>
        <path class="jumpArrows" d="M-3 -1L0 -4L3 -1M-3 1L0 4L3 1"/>
      </g>
      <g data-handle="landing" clip-path="url(#${panel.id}LandingZone)" tabindex="0" role="slider" aria-label="Landing distance" aria-orientation="horizontal">
        <title>Drag left or right to place the landing · Arrow keys move 1 cm, Shift moves 5 cm · Home clears distance</title>
        <circle r="19" fill="transparent"/>
        <circle class="jumpKnob" r="8"/>
        <path class="jumpArrows" d="M-1 -3L-4 0L-1 3M1 -3L4 0L1 3"/>
      </g>
    </svg>`;
  moments.after(panel);
  const get = (selector) => panel.querySelector(selector);
  const graph = get('svg');
  movableProfile(panel, get('.jumpMeasures'));
  const hitZone = get('clipPath rect');
  const apex = get('[data-handle="apex"]'),
    landing = get('[data-handle="landing"]');
  let begin, info, drag;
  function position(handle, x, y, value, minimum) {
    handle.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
    handle.setAttribute('aria-valuemin', minimum);
    handle.setAttribute('aria-valuemax', 2);
    handle.setAttribute('aria-valuenow', value.toFixed(3));
    handle.setAttribute('aria-valuetext', metric(value));
  }
  function show(next) {
    if (!next) {
      panel.hidden = true;
      info = null;
      return;
    }
    const { height, range, startY, endY, fraction = 0.5 } = next;
    if (
      info &&
      height === info.height &&
      range === info.range &&
      startY === info.startY &&
      endY === info.endY &&
      fraction === info.fraction
    )
      return;
    panel.hidden = false;
    info = { height, range, startY, endY, fraction };
    const half = (endY - startY) / 2;
    const rise = Math.max(0, height + half);
    const fall = Math.max(0, height - half);
    const total = Math.max(rise, fall, 0.001);
    const scale = vertical(total) / total;
    const top = floor - vertical(total);
    const start = top + rise * scale,
      end = top + fall * scale;
    const halfWidth = horizontal(clamp(range, -2, 2));
    const first = centre - halfWidth,
      last = centre + halfWidth;
    // Match the two vertical parabolas on the actual clock, even when
    // retiming has moved the apex away from the midpoint of the flight.
    const peakX = first + (last - first) * fraction;
    // A vertical jump collapses into one line in a spatial profile.
    // Keep the height-over-time parabola visible behind the handles.
    const apexTime = 20 + 152 * fraction;
    const clock = get('.jumpTime');
    clock.style.opacity = clamp(1 - Math.abs(range) / 0.12, 0, 1);
    clock
      .querySelector('path')
      .setAttribute(
        'd',
        `M20 ${start} Q${(20 + apexTime) / 2} ${top} ${apexTime} ${top} Q${(apexTime + 172) / 2} ${top} 172 ${end}`,
      );
    get('.jumpCurve').setAttribute(
      'd',
      `M${first} ${start} Q${(first + peakX) / 2} ${top} ${peakX} ${top} Q${(peakX + last) / 2} ${top} ${last} ${end}`,
    );
    get('.jumpGround').setAttribute('d', 'M8 ' + start + 'H184M8 ' + end + 'H184');
    get('.jumpPlumb').setAttribute('d', 'M' + peakX + ' ' + top + 'V' + floor);
    get('.jumpStart').setAttribute('cx', first);
    get('.jumpStart').setAttribute('cy', start);
    get('.jumpHeight').textContent = metric(height);
    get('.jumpRange').textContent = (range >= 0.005 ? '+' : '') + metric(range);
    position(apex, peakX, top, height, 0.01);
    position(landing, last, end, range, -2);
    // The later SVG element wins an overlapping hit. Divide the target
    // at the perpendicular bisector to keep both knobs usable on low hops.
    const dx = last - peakX,
      dy = end - top;
    hitZone.setAttribute('x', -Math.min(30, Math.hypot(dx, dy) / 2));
    hitZone.setAttribute('transform', 'rotate(' + (Math.atan2(dy, dx) * 180) / Math.PI + ')');
  }
  function change(edit, initial, high, value) {
    if (high) edit(clamp(value, 0.01, 2), initial.range);
    else edit(initial.height, clamp(value, -2, 2));
  }
  graph.onpointerdown = (e) => {
    const handle = e.target.closest('[data-handle]');
    if (!handle || !begin || !info || drag || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    graph.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      initial: info,
      high: handle === apex,
      x: e.clientX,
      y: e.clientY,
      scale: 192 / graph.getBoundingClientRect().width,
    };
    handle.classList.add('dragging');
  };
  // Touch events may be coalesced before release. Include the final
  // coordinate, but do not recommit an unchanged mouse position.
  graph.onpointermove = graph.onpointerup = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { initial, high, x, y, scale } = drag;
    const delta = high ? y - e.clientY : e.clientX - x;
    if ((!drag.edit && Math.abs(delta) < 2) || drag.delta === delta) return;
    drag.delta = delta;
    drag.edit ??= begin();
    if (!drag.edit) return;
    // Vertical display scaling flattens at large heights. A constant
    // centimetre per pixel still lets the artist make a fine adjustment.
    const p = (horizontal(initial.range) + delta * scale) / 76;
    const value = high ? initial.height + delta * 0.01 : 2 * p * Math.abs(p);
    change(drag.edit, initial, high, value);
  };
  graph.onlostpointercapture = (e) => {
    if (drag?.id !== e.pointerId) return;
    (drag.high ? apex : landing).classList.remove('dragging');
    drag = null;
  };
  graph.onkeydown = (e) => {
    if (!info || drag || !begin || e.ctrlKey || e.metaKey || e.altKey) return;
    // Opening a copy of a simulation briefly clears the current graph.
    const initial = info;
    const high = e.target === apex;
    const value = high ? initial.height : initial.range;
    const unit = e.shiftKey ? 0.05 : 0.01;
    let next;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + unit;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - unit;
    else if (e.key === 'Home') next = high ? 0.01 : 0;
    else if (e.key === 'End') next = 2;
    else return;
    e.preventDefault();
    e.stopPropagation();
    const edit = begin();
    if (edit) change(edit, initial, high, next);
  };
  return {
    show,
    bind(callback) {
      begin = callback;
    },
  };
}
