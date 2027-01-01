import { footContacts } from './foot-contact-edit.js';
import { contactPreview } from './contact-preview.js';
import { createStepMarkers, labelPoint } from './footstep-markers.js';
import { createRouteTool } from './footstep-draw.js';
import { createFootprint, footprintDrag } from './footprint-controls.js';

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
  const row = node(bar, 'div', 'contactActions');
  const rail = node(row, 'div', 'contactRail');
  rail.title = 'Click to set the playhead for a step';
  rail.onclick = (e) => {
    if (drag || e.target.closest('button')) return;
    const box = rail.getBoundingClientRect();
    const fraction = clamp((e.clientX - box.left) / box.width, 0, 1);
    chosen = foot;
    seek(Math.round(bounds.start + fraction * (bounds.end - bounds.start)));
  };
  const fill = node(rail, 'div', 'contactHold');
  const cursor = node(rail, 'div', 'contactPlayhead');
  const controls = {};
  const markers = createStepMarkers(overlay, selectStep, (event, part, plane) => {
    start('move', event, { part, plane });
  });
  const footprint = createFootprint(overlay, controls, icon);
  const pins = new Map();
  const ruler = idFor('view') === 'view' && document.getElementById('scrub');
  const footer = document.getElementById(idFor('viewfoot'));
  // Preview each touchdown on its existing foot lane, keeping the current
  // contact strips visible underneath until the whole gesture is accepted.
  function markLandings(edit) {
    if (!ruler) return;
    const first = Number(ruler.dataset.clipStart ?? 0);
    const span = Number(ruler.dataset.clipSpan ?? bounds.count - 1);
    for (const lane of document.querySelectorAll('#tracks [data-foot]')) {
      const strikes = [];
      for (const landing of edit?.landings ?? []) {
        if (landing.joint !== Number(lane.dataset.foot)) continue;
        const at = (landing.step - first) / span;
        if (at < 0 || at > 1) continue;
        strikes.push(
          'linear-gradient(var(--lane), var(--lane)) ' + at * 100 + '% center / 3px 100% no-repeat',
        );
      }
      lane.style.setProperty('--strikes', strikes.join(','));
    }
  }
  function highlight(edit) {
    if (!ruler) return;
    const lane = document.querySelector('#tracks [data-foot="' + foot + '"]');
    if (!lane) return;
    if (!edit || (!drag.plan && edit.step === drag.origin)) {
      delete lane.dataset.adjust;
      return;
    }
    const first = Number(ruler.dataset.clipStart ?? 0);
    const span = Number(ruler.dataset.clipSpan ?? bounds.count - 1);
    const shift = drag.edge === 'plant' ? 0 : 1;
    const at = (i) => clamp((i + shift - first) / span, 0, 1);
    const interval = drag.edge === 'remove' ? current : edit;
    const start = at(drag.plan ? interval.first : drag.origin),
      end = at(drag.plan ? interval.last : edit.step);
    const release = drag.plan ? drag.edge === 'remove' : start < end === (drag.edge === 'plant');
    lane.dataset.adjust = release ? 'release' : 'plant';
    lane.style.setProperty('--start', 100 * Math.min(start, end) + '%');
    lane.style.setProperty('--span', 100 * Math.abs(end - start) + '%');
  }
  let open,
    warn,
    bank,
    intervals,
    chosen,
    current,
    bounds,
    step,
    offset,
    drag,
    selected,
    sample,
    cameraView,
    foot;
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
  function selectStep(part) {
    if (drag || !part) return;
    chosen = part.joint;
    seek(part.first);
  }
  function displayInterval(picked) {
    if (!pins.has(chosen)) chosen = undefined;
    current = picked ?? nearest(chosen);
    foot = current?.joint ?? chosen ?? pins.keys().next().value;
    markers.choose(intervals, current, step, bounds.left);
    controls.add.disabled = route.toggle.disabled = foot === undefined;
    controls.remove.disabled = !current;
    for (const [joint, pin] of pins) pin.setAttribute('aria-pressed', joint === foot);
    bar.dataset.joint = foot ?? '';
    name.textContent = bank[0].joints[foot]?.name ?? 'No feet';
    if (route.active()) return render();
    rail.hidden = !current;
    if (!current) {
      status.textContent = foot === undefined ? 'No foot contact' : 'No step here';
      range.textContent = '';
      delete bar.dataset.first;
      delete bar.dataset.last;
      bar.dataset.physics = '';
      return;
    }
    for (const edge of ['plant', 'lift']) controls[edge].disabled = !current[edge];
    fitInterval(current);
    render();
  }
  function fitInterval({ first, last }) {
    const pad = clamp(Math.round((last - first) * 0.5), 12, 50);
    bounds = {
      start: Math.max(0, first - pad),
      end: Math.min(bounds.count - 1, last + pad),
      count: bounds.count,
      left: bounds.left,
      right: bounds.right,
    };
    Object.assign(bar.dataset, { start: bounds.start, end: bounds.end });
  }
  function render() {
    if (route.active()) {
      const edit = drag?.edit;
      const count = edit?.landings.length ?? 0;
      const state = drag?.session.status() ?? '';
      bar.dataset.physics = state;
      bar.dataset.steps = count;
      bar.toggleAttribute('data-limited', !!edit?.limited || !!drag?.error);
      name.textContent = count
        ? count + (count === 1 ? ' step' : ' steps')
        : drag?.edge === 'reshape'
          ? 'Bend path'
          : 'Draw path';
      range.textContent = count ? edit.first + offset + ' → ' + (edit.last + offset) : '';
      status.textContent = drag?.error
        ? 'Limit'
        : !count
          ? drag?.edge === 'reshape'
            ? 'Drag a point'
            : 'Drag from ring'
          : edit.limited
            ? 'Limit'
            : state === 'live'
              ? 'Live physics'
              : state === 'deferred'
                ? 'On release'
                : 'Solving…';
      status.title = drag?.reason ?? edit?.reason ?? '';
      return;
    }
    status.title = '';
    const shown =
      drag?.edge === 'add'
        ? (drag.edit ?? drag.plan)
        : drag?.placement || drag?.plan
          ? current
          : (drag?.edit ?? current);
    if (!shown) return;
    const { first, last } = shown;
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
    const clippedStart = first === bounds.left && bounds.left > 0;
    const clippedEnd = last === bounds.right && bounds.right < bounds.count - 1;
    range.textContent =
      '↓ ' + (clippedStart ? '…' : first + offset) + '   ↑ ' + (clippedEnd ? '…' : last + offset);
    if (drag?.placement && !drag.plan) {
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
      (drag?.plan
        ? drag.edge === 'add'
          ? 'Adding step'
          : 'Removing step'
        : clippedStart || clippedEnd
          ? 'Seek to edge'
          : !current.plant && !current.lift
            ? 'Fixed edges'
            : 'Plant  →  Lift');
    if (drag && (!drag.placement || drag.plan)) highlight(drag.edit);
  }
  function rebuild(frames, clock, view) {
    bank = frames;
    route.load(view);
    const { count, duration, first } = clock;
    const cache = new Map();
    sample = (i, world = false) => {
      if (!frames[i - first] && !cache.has(i)) {
        if (cache.size >= 16) cache.clear();
        cache.set(i, view.evaluator.pose(i));
      }
      const frame = frames[i - first] ?? cache.get(i);
      const anchor = clock.inPlace ? (world ? step : i) : 0;
      return { frame, dx: view ? -view.dx : ((i - anchor) * frame.travel) / (count - 1) };
    };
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
      if (route.active()) route.close();
      route.load();
      overlay.hidden = true;
      bank = chosen = selected = sample = cameraView = undefined;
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
    if (route.active()) return route.draw({ camera, width, height, project }, pose, dx, drag);
    // The rail sits beside the feet on short landscape displays.
    // Allow room for the full touch target, including its outer edge.
    let covered = () => false;
    const paths = route.available();
    if (height <= 216 || paths) {
      const canvas = overlay.getBoundingClientRect();
      const boxes = [bar, tools, footer]
        .filter((el) => el?.offsetHeight)
        .map((el) => el.getBoundingClientRect());
      covered = (x, y) =>
        boxes.some(
          (box) =>
            x + canvas.left > box.left - 16 &&
            x + canvas.left < box.right + 16 &&
            y + canvas.top > box.top - 16 &&
            y + canvas.top < box.bottom + 16,
        );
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
      let x = clamp(p.x + side * 32, 16, width - 16);
      let y = clamp(p.y - 24, 16, height - 16);
      if (covered(x, y) && p.y + 27 < height - 16 && !covered(x, p.y + 27)) y = p.y + 27;
      while (y > 40 && used.some((q) => Math.abs(q.x - x) < 31 && Math.abs(q.y - y) < 30)) y -= 31;
      if (covered(x, y)) {
        const open = labelPoint({ x, y }, { width, height, covered }, [...used, p]);
        if (open) ({ x, y } = open);
      }
      used.push({ x, y });
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
      pin.style.setProperty('--length', Math.hypot(x - p.x, y - p.y) + 'px');
      pin.style.setProperty('--angle', Math.atan2(p.y - y, p.x - x) + 'rad');
    }
    cameraView = { camera, width, height, project, covered, paths };
    if (drag?.edge === 'add') {
      footprint.draw(pose, foot, dx, false, project, width, height, camera, drag, used, covered);
    } else if (!current || (drag && !drag.placement)) footprint.hide();
    else {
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
    route.handles(cameraView, step, drag, used);
    markers.draw(cameraView, sample, current, step, offset, drag, used);
  }
  function start(edge, event, marker, stroke) {
    if (drag) return;
    const drawing = edge === 'route' || edge === 'reshape';
    const planning = drawing || edge === 'add' || edge === 'remove';
    const previous = chosen;
    if (marker) {
      chosen = marker.part.joint;
      displayInterval(marker.part);
    }
    const placement = marker?.plane ?? ((edge === 'move' || edge === 'turn') && footprint.begin(edge));
    if (!planning && !placement && !current?.[edge]) return;
    const origin = planning
      ? step
      : marker
        ? current.first
        : placement
          ? clamp(step, current.first, current.last)
          : edge === 'plant'
            ? current.first
            : current.last;
    try {
      // All numbered steps share the playhead's world origin. In an
      // in-place preview hold that origin fixed when reaching ahead.
      const input = open(marker ? step : origin);
      if (!input) {
        if (marker) selectStep(marker.part);
        return;
      }
      const session = contactPreview(input, stroke ?? current, edge, redraw, origin, foot);
      const { plan } = session;
      if (plan && edge === 'add') {
        rail.hidden = false;
        fitInterval(plan);
      }
      chosen = foot;
      drag = {
        session,
        plan,
        origin: drawing ? origin : (plan?.step ?? origin),
        travel: input.travel,
        dx: input.dx,
        from: step,
        previous,
        edge,
        placement,
        drawing,
        pointer: event?.pointerId,
        x: event?.clientX,
        y: event?.clientY,
        scale: (bounds.end - bounds.start) / Math.max(1, rail.getBoundingClientRect().width),
      };
      if (event) controls[edge].setPointerCapture(event.pointerId);
      bar.dataset.drag = edge;
      if (drawing) return drag;
      if (plan) {
        move({});
        if (edge === 'add' && drag && event && !drag.error) {
          // A small drag on the button nudges the suggested landing.
          // Dragging it out into the scene drops the sole under the pointer.
          const preview = session.display({}).evaluator?.pose(drag.edit.step);
          if (!preview) return;
          const a = preview.joints[foot].p,
            b = preview.joints[foot + 1].p;
          const centre = a.clone().lerp(b, 0.5).setY(Math.min(a.y, b.y));
          centre.x -= input.dx ?? 0;
          drag.placement = footprintDrag({ ...cameraView, centre, camera: cameraView.camera.clone() }, false);
          const p = cameraView.project(centre);
          if (p) {
            const rect = overlay.getBoundingClientRect();
            drag.landing = { x: rect.left + p.x, y: rect.top + p.y };
          }
        }
      } else seek(origin);
    } catch (error) {
      finish(false);
      if (marker) selectStep(marker.part);
      warn(error.message);
    }
  }
  function move(target) {
    if (!drag || drag.target === target) return;
    drag.target = target;
    drag.edit = drag.error = drag.reason = undefined;
    try {
      drag.edit = drag.session.move(target);
    } catch (error) {
      drag.error = 'Limit';
      drag.reason = error.message;
    }
    if (drag.drawing) markLandings(drag.edit);
    seek(drag.edit?.step ?? drag.origin);
    render();
  }
  function finish(save, closing = false) {
    if (!drag) return;
    const last = drag;
    if (last.drawing) {
      markLandings();
      route.close();
    } else highlight(null);
    drag = null;
    delete bar.dataset.drag;
    delete bar.dataset.physics;
    const handle = controls[last.edge];
    if (last.pointer !== undefined && handle.hasPointerCapture(last.pointer))
      handle.releasePointerCapture(last.pointer);
    try {
      last.session.finish(save && !last.error);
      if (closing) return;
      if (!save || last.error) {
        chosen = last.previous;
        seek(last.from);
      }
      if (save && last.error) warn(last.reason);
      if (save && last.drawing && last.edit?.reason) warn(last.edit.reason);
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
  for (const action of ['add', 'remove']) {
    const button = (controls[action] = node(row, 'button', 'planButton'));
    button.dataset.plan = action;
    const add = action === 'add';
    button.setAttribute('aria-label', add ? 'Add footstep' : 'Remove footstep');
    button.title = add
      ? 'Add a step near the playhead · Hold to preview or drag to place'
      : 'Remove this step · Hold to preview';
    button.innerHTML = icon(add ? 'M4 12h16M12 4v16' : 'M4 12h16');
    // Keyboard and assistive activation have no preceding pointer drag.
    button.onclick = (e) => {
      if (e.detail || drag) return;
      start(action);
      if (drag) finish(true);
    };
  }
  const route = createRouteTool(overlay, bar, row, icon, {
    arm: () => seek(step),
    start: (stroke) => (stroke ? start('reshape', undefined, undefined, stroke) : start('route')),
    move,
    finish,
  });
  for (const [edge, button] of Object.entries(controls)) {
    button.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      button.focus({ preventScroll: true });
      start(edge, e);
    };
    button.onpointermove = (e) => {
      if (drag?.pointer !== e.pointerId || (drag.plan && !drag.placement)) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (drag.placement) {
        if (drag.plan && !drag.moved && Math.hypot(dx, dy) < 3) return;
        drag.moved = true;
        if (drag.landing && (Math.abs(dy) > 24 || Math.abs(dx) > 80)) drag.dropping = true;
        move(
          drag.dropping
            ? drag.placement.pointer(e.clientX - drag.landing.x, e.clientY - drag.landing.y)
            : drag.placement.pointer(dx, dy),
        );
      } else move(drag.origin + Math.round(dx * drag.scale));
    };
    button.onpointerup = (e) => {
      if (drag?.pointer === e.pointerId) finish(true);
    };
    button.onpointercancel = button.onlostpointercapture = (e) => {
      if (drag?.pointer === e.pointerId) finish(false);
    };
    button.onkeydown = (e) => {
      if (button.dataset.plan) return;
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
      if (!drag && route.active() && e.key === 'Escape') {
        route.close();
        redraw();
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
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
    drawing: route.active,
    reshaping: () => drag?.edge === 'reshape',
    hasRoute: route.available,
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
