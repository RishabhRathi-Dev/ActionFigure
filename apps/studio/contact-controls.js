import { footContacts } from './foot-contact-edit.js';
import { contactPreview } from './contact-preview.js';
import { createFootprint } from './footprint-controls.js';

function node(parent, tag, name) {
  const child = document.createElement(tag);
  child.className = name;
  parent.append(child);
  return child;
}
const icon = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Projected pins choose a foot without replacing the bone selection.
// One shared rail edits the nearest planted interval for that foot.
export function createContactControls(tools, idFor, seek, redraw) {
  const overlay = document.createElement('div');
  overlay.className = 'footControls';
  overlay.hidden = true;
  tools.after(overlay);
  const bar = node(overlay, 'div', 'contactBar');
  bar.id = idFor('contactBar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Foot contact timing');
  const title = node(bar, 'div', 'contactInfo');
  const name = node(title, 'strong', 'contactFoot');
  const status = node(title, 'span', 'contactState');
  const range = node(title, 'span', 'contactRange');
  const rail = node(bar, 'div', 'contactRail');
  const fill = node(rail, 'div', 'contactHold');
  const cursor = node(rail, 'div', 'contactPlayhead');
  const controls = {};
  const footprint = createFootprint(overlay, controls, icon);
  const pins = new Map();
  const ruler = idFor('view') === 'view' && document.getElementById('scrub');
  function highlight(edit) {
    if (!ruler) return;
    const lane = document.querySelector('#tracks [data-foot="' + current.joint + '"]');
    if (!lane) return;
    if (!edit || edit.step === drag.origin) {
      delete lane.dataset.adjust;
      return;
    }
    const first = Number(ruler.dataset.clipStart ?? 0);
    const span = Number(ruler.dataset.clipSpan ?? bounds.count - 1);
    const shift = drag.edge === 'plant' ? 0 : 1;
    const at = (i) => clamp((i + shift - first) / span, 0, 1);
    const start = at(drag.origin),
      end = at(edit.step);
    lane.dataset.adjust = start < end === (drag.edge === 'plant') ? 'release' : 'plant';
    lane.style.setProperty('--start', 100 * Math.min(start, end) + '%');
    lane.style.setProperty('--span', 100 * Math.abs(end - start) + '%');
  }
  let open, warn, bank, intervals, chosen, current, bounds, step, offset, drag, selected, sample;
  function bind(start, notify) {
    open = start;
    warn = notify;
  }
  function nearest(joint) {
    let best,
      distance = Infinity;
    for (const part of intervals) {
      if (joint !== undefined && part.joint !== joint) continue;
      const gap = Math.min(Math.abs(step - part.first), Math.abs(step - part.last));
      const score = gap + (step >= part.first && step <= part.last ? 0 : 0.5);
      if (score < distance) {
        best = part;
        distance = score;
      }
    }
    return best;
  }
  function displayInterval() {
    current = nearest(chosen) ?? nearest();
    for (const [joint, pin] of pins) {
      pin.disabled = !nearest(joint);
      pin.setAttribute('aria-pressed', joint === current?.joint);
    }
    if (!current) {
      name.textContent = 'No foot contact';
      status.textContent = 'Seek to a planted pose';
      range.textContent = '';
      rail.hidden = true;
      return;
    }
    rail.hidden = false;
    const { joint, first, last } = current;
    const pad = clamp(Math.round((last - first) * 0.5), 12, 50);
    bounds = {
      start: Math.max(0, first - pad),
      end: Math.min(bounds.count - 1, last + pad),
      count: bounds.count,
      left: bounds.left,
      right: bounds.right,
    };
    Object.assign(bar.dataset, { joint, start: bounds.start, end: bounds.end });
    name.textContent = bank[0].joints[joint].name;
    for (const edge of ['plant', 'lift']) controls[edge].disabled = !current[edge];
    render();
  }
  function render() {
    const { first, last } = drag?.placement ? current : (drag?.edit ?? current);
    const { start, end } = bounds;
    const percent = (i) => 100 * clamp((i - start) / (end - start), 0, 1) + '%';
    Object.assign(bar.dataset, { first, last });
    fill.style.left = percent(first);
    fill.style.right = percent(end + start - last);
    cursor.style.left = percent(step);
    controls.plant.style.left = percent(first);
    controls.lift.style.left = percent(last);
    for (const [edge, i] of [
      ['plant', first],
      ['lift', last],
    ]) {
      const text = (edge === 'plant' ? 'Plant' : 'Lift') + ' · ' + (i + offset);
      controls[edge].title = text + ' · Drag left or right, or use the arrow keys';
      controls[edge].setAttribute('aria-label', name.textContent + ' · ' + text);
    }
    const state = drag?.session.status() ?? '';
    bar.dataset.physics = state;
    const clippedStart = current.first === bounds.left && bounds.left > 0;
    const clippedEnd = current.last === bounds.right && bounds.right < bounds.count - 1;
    range.textContent =
      '↓ ' + (clippedStart ? '…' : first + offset) + '   ↑ ' + (clippedEnd ? '…' : last + offset);
    if (drag?.placement) {
      const { dx = 0, dz = 0, yaw = 0 } = drag.edit ?? {};
      range.textContent =
        drag.edge === 'turn'
          ? (yaw > 0 ? '↶ ' : '↷ ') + ((Math.abs(yaw) * 180) / Math.PI).toFixed(1) + '°'
          : (Math.hypot(dx, dz) * 100).toFixed(1) + ' cm';
    }
    const msg = { live: 'Live physics', pending: 'Solving…', deferred: 'Solve on release' };
    status.textContent =
      drag?.error ??
      (drag?.edit?.limited ? 'Limit' : msg[state]) ??
      (clippedStart || clippedEnd
        ? 'Seek to edge'
        : !current.plant && !current.lift
          ? 'Fixed edges'
          : 'Plant  →  Lift');
    if (drag && !drag.placement) highlight(drag.edit);
  }
  function rebuild(frames, clock, view) {
    bank = frames;
    const { count, duration, first } = clock;
    sample = (i) => ({
      frame: frames[i - first] ?? view.evaluator.pose(i),
      dx: view ? -view.dx : clock.inPlace ? 0 : (i * clock.travel) / (count - 1),
    });
    const source = view?.source ?? {
      count,
      rig: frames[0],
      times: Float64Array.from({ length: count }, (_, i) => (i * duration) / (count - 1)),
    };
    const pose = (i) => {
      const frame = frames[i - first] ?? view.evaluator.pose(i);
      if (view || !frame.travel) return frame;
      // Draft samples are stored in place, even with travel enabled.
      const dx = (frame.travel * i) / (count - 1);
      return { ...frame, joints: frame.joints.map((j) => ({ ...j, p: j.p.clone().setX(j.p.x + dx) })) };
    };
    // Include the ends of held poses beyond the 181-frame trail cache,
    // but never expand a long recording into a second full pose bank.
    const left = count <= 1201 ? 0 : first;
    const right = count <= 1201 ? count - 1 : first + frames.length - 1;
    intervals = footContacts(source, { pose, first: left, last: right });
    bounds = { count, left, right };
    offset = view ? 1 : 0;
    const joints = frames[0].joints;
    for (const [j, pin] of pins)
      if (!joints[j]?.foot) {
        pin.remove();
        pins.delete(j);
      }
    for (const [j, bone] of joints.entries()) {
      if (!bone.foot) continue;
      if (!pins.has(j)) {
        const pin = node(overlay, 'button', 'footPin');
        pin.dataset.joint = j;
        pin.innerHTML = icon('M4 18h16M12 4v10m-4-4 4 4 4-4');
        pin.onclick = () => {
          if (!drag) {
            chosen = j;
            displayInterval();
            redraw();
          }
        };
        pins.set(j, pin);
      }
      const pin = pins.get(j);
      pin.setAttribute('aria-label', 'Edit contacts · ' + bone.name);
      pin.title = bone.name + ' · Edit footprint and timing';
    }
  }
  function show(enabled, frames, clock, view, focus, at) {
    if (!enabled) {
      if (drag) finish(false, true);
      overlay.hidden = true;
      bank = chosen = selected = sample = undefined;
      footprint.hide();
      return;
    }
    overlay.hidden = false;
    step = at;
    if (drag) return render();
    if (bank !== frames) rebuild(frames, clock, view);
    if (focus !== selected) {
      if (pins.has(focus)) chosen = focus;
      selected = focus;
    }
    displayInterval();
  }
  function draw(pose, dx, project, width, height, camera) {
    if (overlay.hidden) return;
    // The rail sits beside the feet on short landscape displays.
    // Allow room for the full touch target, including its outer edge.
    let covered = () => false;
    if (height <= 216) {
      const canvas = overlay.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      covered = (x, y) =>
        x + canvas.left > box.left - 16 &&
        x + canvas.left < box.right + 16 &&
        y + canvas.top > box.top - 16 &&
        y + canvas.top < box.bottom + 16;
    }
    const sites = [];
    for (const [joint, pin] of pins) {
      const p = project(pose.joints[joint].p, dx);
      pin.hidden = !p;
      if (p) sites.push({ p, pin });
    }
    sites.sort((a, b) => a.p.x - b.p.x);
    const used = [];
    for (const [i, { p, pin }] of sites.entries()) {
      const side = i < sites.length / 2 ? -1 : 1;
      const x = clamp(p.x + side * 32, 16, width - 16);
      let y = clamp(p.y - 24, 16, height - 16);
      if (covered(x, y) && p.y + 27 < height - 16 && !covered(x, p.y + 27)) y = p.y + 27;
      while (y > 40 && used.some((q) => Math.abs(q.x - x) < 31 && Math.abs(q.y - y) < 30)) y -= 31;
      used.push({ x, y });
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
      pin.style.setProperty('--length', Math.hypot(x - p.x, y - p.y) + 'px');
      pin.style.setProperty('--angle', Math.atan2(p.y - y, p.x - x) + 'rad');
    }
    if (!current || (drag && !drag.placement)) return footprint.hide();
    const at = clamp(step, current.first, current.last);
    // While swinging, show the destination in the same camera frame
    // that the editor will use on pickup. Keep timing clicks seek-free.
    const site = at === step ? { frame: pose, dx } : sample(at);
    footprint.draw(
      site.frame,
      current.joint,
      site.dx,
      at !== step,
      project,
      width,
      height,
      camera,
      drag,
      used,
      covered,
    );
  }
  function start(edge, event) {
    if (drag || !current) return;
    const placement = (edge === 'move' || edge === 'turn') && footprint.begin(edge);
    if (!placement && !current[edge]) return;
    const origin = placement
      ? clamp(step, current.first, current.last)
      : edge === 'plant'
        ? current.first
        : current.last;
    try {
      const input = open(origin);
      if (!input) return;
      const session = contactPreview(input, current, edge, redraw, origin);
      chosen = current.joint;
      drag = {
        session,
        origin,
        travel: input.travel,
        dx: input.dx,
        from: step,
        edge,
        placement,
        pointer: event?.pointerId,
        x: event?.clientX,
        y: event?.clientY,
        scale: (bounds.end - bounds.start) / Math.max(1, rail.getBoundingClientRect().width),
      };
      if (event) controls[edge].setPointerCapture(event.pointerId);
      bar.dataset.drag = edge;
      seek(origin);
    } catch (error) {
      finish(false);
      warn(error.message);
    }
  }
  function move(target) {
    if (!drag || drag.target === target) return;
    drag.target = target;
    drag.edit = drag.error = undefined;
    try {
      drag.edit = drag.session.move(target);
    } catch (error) {
      drag.error = 'Limit';
      drag.reason = error.message;
    }
    seek(drag.edit?.step ?? drag.origin);
    render();
  }
  function finish(save, closing = false) {
    if (!drag) return;
    const last = drag;
    highlight(null);
    drag = null;
    delete bar.dataset.drag;
    delete bar.dataset.physics;
    const handle = controls[last.edge];
    if (last.pointer !== undefined && handle.hasPointerCapture(last.pointer))
      handle.releasePointerCapture(last.pointer);
    try {
      last.session.finish(save && !last.error);
      if (closing) return;
      if (!save) seek(last.from);
      if (save && last.error) warn(last.reason);
    } catch (error) {
      warn(error.message);
    }
    redraw();
  }
  for (const edge of ['plant', 'lift']) {
    const button = node(rail, 'button', 'contactEdge');
    controls[edge] = button;
    button.dataset.edge = edge;
    button.innerHTML = icon(
      edge === 'plant' ? 'M4 19h16M12 4v11m-5-5 5 5 5-5' : 'M4 19h16M12 15V4m-5 5 5-5 5 5',
    );
  }
  for (const [edge, button] of Object.entries(controls)) {
    button.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      button.focus({ preventScroll: true });
      start(edge, e);
    };
    button.onpointermove = (e) => {
      if (drag?.pointer !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (drag.placement) {
        move(drag.placement.pointer(dx, dy));
      } else move(drag.origin + Math.round(dx * drag.scale));
    };
    button.onpointerup = (e) => {
      if (drag?.pointer === e.pointerId) finish(true);
    };
    button.onpointercancel = button.onlostpointercapture = (e) => {
      if (drag?.pointer === e.pointerId) finish(false);
    };
    button.onkeydown = (e) => {
      if (
        !['ArrowLeft', 'ArrowRight'].includes(e.key) &&
        !(edge === 'move' && ['ArrowUp', 'ArrowDown'].includes(e.key))
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      start(edge);
      if (!drag) return;
      const amount = e.shiftKey ? 5 : 1;
      move(
        drag.placement
          ? drag.placement.nudge(e.key, amount)
          : drag.origin + (e.key === 'ArrowLeft' ? -1 : 1) * amount,
      );
      finish(true);
    };
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!drag) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === 'Escape') finish(false);
    },
    true,
  );
  return {
    bind,
    show,
    draw,
    active: () => !!drag,
    solving: () => !!drag?.session.status(),
    shift: () => drag?.dx,
    display: (clip) => drag?.session.display(clip) ?? clip,
    trialPose(frame, i) {
      if (drag?.travel === undefined) return frame;
      const preview = drag.session.display({});
      if (!preview.evaluator) return frame;
      const pose = preview.evaluator.pose(i);
      // The draft renderer adds travel itself. In place, the detached
      // copy is already aligned at the grabbed boundary by trialMotion.
      const dx = drag.travel ? (frame.travel * i) / (bounds.count - 1) : 0;
      for (const j of pose.joints) j.p.x -= dx;
      return { ...frame, joints: pose.joints, prop: pose.prop };
    },
    clear() {
      show(false);
    },
  };
}
