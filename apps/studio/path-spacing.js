import { massTimeScrub, projectPathTime, pathTiming, timingInterval } from './path-timing.js';
import { pathAnchors } from './path-retime.js';
import { timingPhysics } from './timing-physics.js';
import { steps } from './core.js';

// Timing edits use a single, finite playback clock, even for a looping
// walk. The terminal sample is shared by every subsequent repetition.
export function timingClock(clock, source, lock) {
  const { count, duration } = clock;
  const times =
    clock.times ??
    Float64Array.from({ length: count }, (_, i) =>
      i === count - 1 ? duration : i * (duration / (count - 1)),
    );
  const stops = new Set(pathAnchors({ times, pinSteps: source?.pinSteps }));
  if (!source && lock)
    for (let i = 0; i < count; i++) if (i % steps >= lock.start && i % steps <= lock.end) stops.add(i);
  const plan = (step, { falloff: radius }, target = step) =>
    pathTiming({ step, target, radius, times, stops });
  const connected = (i) => timingInterval(times[i] - times[i - 1]);
  return { times, original: source?.poseTimes, window: plan, stops, connected };
}

// A chevron shows which way a dot will travel. Colour intervals by their
// playback speed relative to the original capture, including earlier edits.
export function spacingTrace(group) {
  function line(name) {
    const path = document.createElementNS(group.namespaceURI, 'path');
    path.setAttribute('class', name);
    group.append(path);
    return path;
  }
  const fast = line('spacingFast'),
    slow = line('spacingSlow'),
    arrows = line('spacingArrows');
  return ({ screen, first, timing }, warp) => {
    const { times, original } = timing;
    let quicker = '',
      slower = '',
      direction = '',
      distance = 32;
    for (let i = 1; i < screen.length; ++i) {
      const a = screen[i - 1],
        b = screen[i];
      const j = first + i;
      if (!a || !b || !timing.connected(j)) continue;
      if (warp || original) {
        const base = original ?? times;
        const dt = warp ? warp.time(j) - warp.time(j - 1) : times[j] - times[j - 1];
        const rate = (base[j] - base[j - 1]) / dt;
        if (Math.abs(rate - 1) > 0.04) {
          const segment = 'M' + a.x + ',' + a.y + 'L' + b.x + ',' + b.y;
          if (rate > 1) quicker += segment;
          else slower += segment;
        }
      }
      const dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      distance += length;
      if (distance < 76 || length < 1) continue;
      const x = dx / length,
        y = dy / length;
      direction +=
        'M' +
        (b.x - 5 * x - 3 * y) +
        ',' +
        (b.y - 5 * y + 3 * x) +
        'L' +
        b.x +
        ',' +
        b.y +
        'L' +
        (b.x - 5 * x + 3 * y) +
        ',' +
        (b.y - 5 * y - 3 * x);
      distance = 0;
    }
    fast.setAttribute('d', quicker);
    slow.setAttribute('d', slower);
    arrows.setAttribute('d', direction);
  };
}

function interpolate(values, frame) {
  const a = Math.floor(frame),
    b = Math.ceil(frame);
  return values[a] + (values[b] - values[a]) * (frame - a);
}

// Keep the captured projection stable. Follow, a moving 181-sample cache
// and self-crossing trajectories must not change what the cursor picks.
export function createPathSpacing(layer, canvas, brush, seek, mark, hide, status) {
  const dots = document.createElementNS(layer.namespaceURI, 'path');
  dots.setAttribute('class', 'spacingDots');
  const arc = document.createElementNS(layer.namespaceURI, 'path');
  arc.setAttribute('class', 'spacingMove');
  layer.append(arc, dots);
  let pick, commit, drag, physics;
  const fixed = (span, target) => !span.before || !span.after || target.path.timing.stops.has(target.step);
  function projection({ path, step }, { before, after }) {
    return { step, first: path.first, before, after, mass: path.mass, times: path.timing.times };
  }
  function hover(target) {
    const { path, step, i } = target;
    const span = brush.preview(target);
    const time = path.timing.times[step];
    const delta = Math.round(1000 * (time - (path.timing.original?.[step] ?? time)));
    const locked = fixed(span, target);
    const scrub = path.mass && massTimeScrub(path.screen, projection(target, span));
    mark(
      path.screen[i],
      path.label + ' · ' + time.toFixed(3) + ' s',
      locked
        ? 'Fixed time · Pick another dot'
        : scrub
          ? 'Drag left or right to retime'
          : delta
            ? Math.abs(delta) + ' ms ' + (delta < 0 ? 'earlier' : 'later') + ' · Drag to adjust'
            : 'Slide along path to retime',
      undefined,
      path.mass,
    );
    canvas.style.cursor = locked ? 'not-allowed' : scrub ? 'ew-resize' : 'grab';
  }
  function paint() {
    const { target, screen, warp, limited, display } = drag;
    const { path, step, i } = target;
    const { times } = path.timing;
    const point = (frame, points = screen, first = path.first) => {
      const index = frame - first;
      const lo = Math.floor(index);
      const a = points[lo],
        b = points[Math.ceil(index)];
      if (!a || !b) return;
      return { x: a.x + (b.x - a.x) * (index - lo), y: a.y + (b.y - a.y) * (index - lo) };
    };
    const position = point(warp.target);
    if (!position) return;
    // Physics can move the mass trail under a captured pointer. Keep the
    // picked projection fixed, but draw the spacing on the solved path.
    display.spacingTrace({ ...display, timing: path.timing }, warp);
    brush.draw([display], { falloff: warp });
    let d = '';
    // Equal time intervals remain readable even when the range is much
    // shorter than the spacing of the normal path handles.
    const count = Math.min(12, warp.last - warp.first);
    const start = times[warp.first];
    const interval = (times[warp.last] - start) / count;
    let row = warp.first;
    for (let n = 0; n <= count; ++n) {
      const time = start + n * interval;
      while (row + 1 < warp.last && times[row + 1] < time) ++row;
      const frame = n === count ? warp.last : row + (time - times[row]) / (times[row + 1] - times[row]);
      const p = point(warp.source(frame), display.screen, display.first);
      if (p) d += 'M' + p.x + ',' + p.y + 'h0';
    }
    dots.setAttribute('d', d);
    const sign = Math.sign(warp.target - step);
    d = 'M' + screen[i].x + ',' + screen[i].y;
    let pen = 'L';
    for (let k = step; sign * (warp.target - k) > 0; k += sign) {
      const p = screen[k - path.first];
      if (p) d += pen + p.x + ',' + p.y;
      pen = p ? 'L' : 'M';
    }
    arc.setAttribute('d', d + pen + position.x + ',' + position.y);
    const t = times[step],
      picked = interpolate(times, warp.target);
    const incoming = (picked - times[warp.first]) / (t - times[warp.first]);
    const outgoing = (times[warp.last] - picked) / (times[warp.last] - t);
    const delta = Math.round(Math.abs(picked - t) * 1000);
    mark(
      position,
      path.label +
        ' · ' +
        (delta
          ? delta + ' ms ' + (sign > 0 ? 'earlier' : 'later')
          : drag.scrub
            ? 'Drag left or right'
            : 'Original timing'),
      'In ' + incoming.toFixed(2) + '×  ·  Out ' + outgoing.toFixed(2) + '×' + (limited ? '  ·  Limit' : ''),
      undefined,
      path.mass,
    );
  }
  function preview() {
    const { target, screen, x, y, edit, span } = drag;
    const { step, path, i } = target;
    const hit = projectPathTime(screen, screen[i].x + x, screen[i].y + y, {
      ...projection(target, span),
      previous: drag.warp?.target ?? step,
    });
    const frame = hit && (hit.scrub ? Math.abs(x) : Math.hypot(x, y)) >= 3 ? hit.frame : step;
    const warp = path.window(step, edit, frame);
    drag.warp = warp;
    drag.limited = Math.abs(warp.target - frame) > 0.1;
    drag.scrub = hit?.scrub;
    if (Math.abs(warp.target - step) > 1e-4) {
      if (!drag.live && physics) {
        const inputs = physics();
        if (inputs) drag.live = timingPhysics({ ...inputs, status });
      }
      drag.live?.request(warp);
    } else if (drag.live) {
      drag.live.finish();
      drag.live = null;
      drag.sample = undefined;
    }
    const sample = Math.round(warp.target);
    if (sample !== drag.sample) {
      drag.sample = sample;
      seek(sample);
    }
    paint();
  }
  function finish(save) {
    if (!drag) return;
    const { target, warp, id, sample, display } = drag;
    const live = drag.live?.finish(warp);
    drag = null;
    display.spacingTrace(display);
    layer.classList.remove('timingDrag', 'massTimingDrag');
    dots.removeAttribute('d');
    arc.removeAttribute('d');
    brush.end();
    hide();
    canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (save && warp && Math.abs(warp.target - target.step) > 1e-4) {
      commit(warp, sample, target.joint, live);
    } else seek(target.step);
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (drag || !commit || !e.isPrimary || e.button !== 0) return;
      const target = pick(e);
      if (!target?.path.timing) return;
      e.stopImmediatePropagation();
      const span = brush.preview(target);
      if (fixed(span, target)) {
        seek(target.step);
        hover(target);
        return;
      }
      const edit = brush.begin(target, 0);
      drag = {
        id: e.pointerId,
        target,
        display: target.path,
        edit,
        span,
        screen: target.path.screen,
        sample: target.step,
        startX: e.clientX,
        startY: e.clientY,
        x: 0,
        y: 0,
        dx: target.path.shift,
      };
      edit.resize = (range) => {
        drag.span = range;
        preview();
      };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      layer.classList.add('timingDrag');
      layer.classList.toggle('massTimingDrag', !!target.mass);
      seek(target.step);
      preview();
    },
    true,
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (drag?.id !== e.pointerId) return;
      e.stopImmediatePropagation();
      drag.x = e.clientX - drag.startX;
      drag.y = e.clientY - drag.startY;
      preview();
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(
      type,
      (e) => {
        if (drag?.id !== e.pointerId) return;
        e.stopImmediatePropagation();
        finish(type === 'pointerup');
      },
      true,
    );
  window.addEventListener(
    'keydown',
    (e) => {
      if (!drag) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(false);
      } else if (
        e.key.length === 1 ||
        e.key.startsWith('Arrow') ||
        ['Delete', 'Home', 'End'].includes(e.key)
      ) {
        // Keep the clock and the pose bank stable for this pointer capture.
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  return {
    pick(fn) {
      pick = fn;
    },
    bind(fn) {
      commit = fn;
    },
    physics(fn) {
      physics = fn;
    },
    display(clip) {
      return drag?.live?.display(clip) ?? clip;
    },
    project(weight) {
      if (!drag?.target.mass || !drag.warp || !weight?.timing) return;
      drag.display = weight;
      paint();
    },
    hover,
    active: () => !!drag,
    shift: () => drag?.dx,
    cancel: () => finish(false),
  };
}
