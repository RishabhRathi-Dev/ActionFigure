import { editPathHit, pathHandles } from './motion-path.js';
import { modifiesSelection } from './bone-selection.js';
import { createPathBrush } from './path-brush.js';
import { createPathSpacing } from './path-spacing.js';
import { steps } from './core.js';

function shape(parent, type, name) {
  const node = document.createElementNS(parent.namespaceURI, type);
  node.setAttribute('class', name);
  parent.append(node);
  return node;
}

// Reuse markers while the camera follows the rig. Steps in a long clip
// belong to a moving window, but the displayed numbers are absolute.
export function drawPathHandles(group, path, step) {
  let ticks = path.ticks;
  if (path.mass) {
    // The current gold centre is itself a handle. Prioritize it when
    // samples coincide, then interior dots before fixed or cache edges.
    const last = path.screen.length - 1;
    const interior = (i) => i > 0 && i < last && !path.timing.stops.has(path.first + i);
    const available = [...ticks].filter(interior);
    if (!available.length) {
      const middle = Math.floor(last / 2);
      if (interior(middle)) available.push(middle);
    }
    available.sort((a, b) => Math.abs(a - step) - Math.abs(b - step));
    if (interior(step)) available.unshift(step);
    ticks = new Set([...available, ...ticks]);
    path.markerStep = step;
  }
  const indices = pathHandles(path.screen, ticks, path.steps, path.selected ? 14 : 30);
  path.handles = indices;
  let count = 0;
  for (const i of indices) {
    const marker = group.children[count++] ?? shape(group, 'circle', 'pathHandle');
    const p = path.screen[i];
    const key = path.steps.has(i);
    if (!path.mass) marker.dataset.joint = path.joint;
    marker.dataset.step = i + path.first;
    marker.classList.toggle('keyed', key);
    marker.setAttribute('r', key ? 7 : path.selected ? 4.5 : 3.5);
    marker.setAttribute('cx', p.x);
    marker.setAttribute('cy', p.y);
  }
  while (group.childElementCount > count) group.lastChild.remove();
}

export function pathControls(layer, canvas, toolbar, idFor, seek) {
  const brush = createPathBrush(layer, canvas, toolbar, idFor);
  const original = shape(layer, 'path', 'pathOriginal');
  // At rest (or on an in-place walk), the entire hip path can fit
  // underneath the jump ring. Give the current sample its own grip.
  const tether = shape(layer, 'path', 'hipTether');
  const grip = shape(layer, 'circle', 'hipGrip');
  grip.setAttribute('r', 6);
  grip.toggleAttribute('hidden', true);
  let handle;
  function hips(path, step, rings, width, height) {
    const p = path?.screen[step];
    if (!p || active) {
      if (handle) {
        handle = null;
        tether.removeAttribute('d');
        grip.toggleAttribute('hidden', true);
      }
      return;
    }
    const best = freeSpot(p, rings, width, height, path);
    handle = { ...best, path };
    tether.setAttribute('d', 'M' + p.x + ',' + p.y + 'L' + best.x + ',' + best.y);
    grip.toggleAttribute('hidden', false);
    grip.dataset.step = path.first + step;
    grip.setAttribute('cx', best.x);
    grip.setAttribute('cy', best.y);
  }
  function freeSpot(p, rings, width, height, path) {
    // Prefer the same side as the camera orbits. Stay clear of other
    // controllers and avoid covering an adjacent part of the trail.
    let best;
    for (const [dx, dy] of [
      [24, -20],
      [-24, -20],
      [24, 20],
      [-24, 20],
    ]) {
      const x = p.x + dx,
        y = p.y + dy;
      let room = Math.min(20, x, width - x, y, height - y);
      for (const { pos } of rings) if (pos) room = Math.min(room, Math.hypot(x - pos.x, y - pos.y) - 8);
      for (const i of path.handles ?? path.ticks) {
        const q = path.screen[i];
        if (q) room = Math.min(room, Math.hypot(x - q.x, y - q.y));
      }
      if (!best || room > best.room) best = { x, y, room };
      if (room >= 16) break;
    }
    return best;
  }
  // The mass path has a single grip. Offset it only when it would hide
  // another controller, leaving the actual mass marked on the body.
  const lead = shape(layer, 'path', 'massTether');
  const gold = shape(layer, 'circle', 'massGrip');
  const cross = shape(layer, 'path', 'massCross');
  gold.setAttribute('r', 8);
  gold.toggleAttribute('hidden', true);
  let massHandle;
  function massGrip(path, p, step, rings, width, height) {
    if (!path || !p || (active && !active.mass) || spacing.active()) {
      if (massHandle) {
        lead.removeAttribute('d');
        cross.removeAttribute('d');
        gold.toggleAttribute('hidden', true);
        massHandle = null;
      }
      return;
    }
    const near = (q) => q && Math.hypot(q.x - p.x, q.y - p.y) < 17;
    let q = p;
    if (active?.grip?.offset) {
      const { x, y } = active.grip.offset;
      q = { x: p.x + x, y: p.y + y };
    } else if (!active && (near(handle) || rings.some(({ pos }) => near(pos))))
      q = freeSpot(p, handle ? [...rings, { pos: handle }] : rings, width, height, path);
    const offset = q !== p && { x: q.x - p.x, y: q.y - p.y };
    massHandle = { x: q.x, y: q.y, path, center: p, offset };
    lead.setAttribute('d', offset ? 'M' + p.x + ',' + p.y + 'L' + q.x + ',' + q.y : '');
    cross.setAttribute('d', offset ? 'M' + q.x + ',' + q.y + 'm-4 0h8m-4 -4v8' : '');
    gold.classList.toggle('offset', !!offset);
    gold.toggleAttribute('hidden', false);
    gold.dataset.step = path.first + step;
    gold.setAttribute('cx', q.x);
    gold.setAttribute('cy', q.y);
  }
  function massHit(e, path, step, ring, cyclic, travel) {
    if (e.altKey || modifiesSelection(toolbar.modifiers(e))) return;
    const touch = e.pointerType === 'touch';
    const distance = (p) => Math.hypot(e.offsetX - p.x, e.offsetY - p.y);
    const direct = massHandle?.path === path && distance(massHandle) <= (touch ? 15 : 10);
    // A displaced grip leaves the gold centre itself draggable too.
    // Keep the bone control when its centre is the closer of the two.
    const onCenter =
      massHandle?.path === path &&
      distance(massHandle.center) <= 7 &&
      (!ring || distance(massHandle.center) < distance(ring));
    if (!direct && !onCenter && ring) return;
    let i = step;
    if (!direct && !onCenter) {
      const hit = editPathHit(
        [{ ...path, editable: true }],
        e.offsetX,
        e.offsetY,
        step,
        touch ? 10 : 5,
        true,
      );
      if (!hit) return;
      i = hit.step;
    }
    if (cyclic && i === path.points.length - 1) i = travel ? i - 1 : 0;
    return { path, joint: 0, mass: true, i, step: path.first + i, grip: direct ? massHandle : null };
  }
  let alignLeft,
    physicsLabel = '';
  const spacing = createPathSpacing(layer, canvas, brush, seek, mark, hide, (state, label) => {
    if (state) layer.dataset.timingPhysics = state;
    else {
      delete layer.dataset.timingPhysics;
      alignLeft = undefined;
    }
    physics.textContent = physicsLabel = label ?? '';
  });
  const cursor = shape(layer, 'g', 'pathCursor');
  const halo = shape(cursor, 'circle', 'pathHalo');
  halo.setAttribute('r', 11);
  const labelGroup = shape(cursor, 'g', 'pathLabel');
  const backdrop = shape(labelGroup, 'rect', 'timingBackdrop');
  backdrop.setAttribute('rx', 7);
  backdrop.setAttribute('height', 56);
  const badge = shape(labelGroup, 'text', 'pathFrame');
  const extent = shape(labelGroup, 'text', 'pathExtent');
  const physics = shape(labelGroup, 'text', 'timingPhysics');
  let active;
  function hide() {
    brush.preview(null);
    if (!active) alignLeft = undefined;
    cursor.classList.remove('massCursor', 'massTimingCursor');
    cursor.toggleAttribute('hidden', true);
  }
  hide();
  canvas.addEventListener('pointerleave', () => {
    if (!active && !spacing.active()) hide();
  });
  // On a compact canvas the path toolbar sits above the rig and the
  // motion tools cover its left edge. On phones keep the weight distance
  // below the tools so it never covers the grip or support line.
  function fitLabel(p, mass, label, massTiming) {
    const rect = canvas.getBoundingClientRect();
    const tools = document.getElementById(idFor('motionTools')).getBoundingClientRect();
    const bar = toolbar.timePaths.parentElement.getBoundingClientRect();
    const min = Math.max(6, tools.right - rect.left + 6);
    const strip = massTiming && rect.width < 430 && rect.height < 500;
    const compact = strip || (massTiming && rect.height < 330 && rect.width < 660);
    labelGroup.classList.toggle('compactTime', compact);
    if (strip) {
      // Keep both support feet visible on short portrait screens. A
      // single line fits below the ground plane, even at 320 px wide.
      const width = rect.width - 12;
      labelGroup.setAttribute('transform', 'translate(' + (6 - p.x) + ',' + (rect.height - 27 - p.y) + ')');
      backdrop.setAttribute('width', width);
      backdrop.setAttribute('height', 20);
      badge.textContent = label.replace(/^Weight · /, '');
      physics.textContent = physicsLabel
        .replace('Live physics', 'Live')
        .replace('Updating physics', 'Updating');
      const middle = physicsLabel ? width * 0.46 : width - 6;
      for (const [text, x, anchor] of [
        [badge, 6, 'start'],
        [extent, middle, physicsLabel ? 'middle' : 'end'],
        [physics, width - 6, 'end'],
      ]) {
        text.setAttribute('text-anchor', anchor);
        text.setAttribute('x', x);
        text.setAttribute('y', 14);
      }
      return;
    }
    if (physics.textContent !== physicsLabel) physics.textContent = physicsLabel;
    const preferred = compact ? 146 : mass ? (label.length > 18 ? 162 : 121) : 192;
    const width = Math.max(1, Math.min(preferred, rect.width - min - 6));
    const height = compact ? (physics.textContent ? 39 : 27) : mass ? 24 : physics.textContent ? 56 : 40;
    // In landscape the range slider can hang below the toolbar. Use the
    // gap between the two toolbars and keep the same side for the drag.
    const gap = bar.left - rect.left - width - 6;
    const right = rect.height < 220 && gap >= min ? gap : rect.width - width - 6;
    if (!active && mass) alignLeft = undefined;
    alignLeft ??= p.x + 16 > right;
    const corner =
      (mass || massTiming) && rect.width < 660 && rect.bottom - tools.bottom >= height + (compact ? 2 : 12);
    const x = corner ? 9 : Math.max(min, Math.min(right, alignLeft ? p.x - width - 16 : p.x + 16));
    const top = x <= gap || x > bar.right - rect.left ? 6 : bar.bottom - rect.top + 6;
    const above = p.y - height - 18;
    const y = corner
      ? rect.height - height - (compact ? 2 : 9)
      : Math.min(rect.height - height - 6, above >= top ? above : Math.max(top, p.y + 18));
    labelGroup.setAttribute('transform', 'translate(' + (x - p.x) + ',' + (y - p.y) + ')');
    backdrop.setAttribute('width', width);
    backdrop.setAttribute('height', height);
    for (const [i, text] of [badge, extent, physics].entries()) {
      text.setAttribute('text-anchor', 'start');
      text.setAttribute('x', compact ? 6 : 9);
      text.setAttribute('y', compact ? 11 + 12 * i : 16 + 16 * i);
    }
  }
  function mark(p, label, window, offset, massTiming = false) {
    if (!p) return hide();
    cursor.classList.toggle('massTimingCursor', massTiming);
    cursor.toggleAttribute('hidden', false);
    cursor.setAttribute('transform', 'translate(' + p.x + ',' + p.y + ')');
    badge.textContent = label;
    const mass = cursor.classList.contains('massCursor');
    if (physics.textContent || massTiming || mass) fitLabel(p, mass, label, massTiming);
    else {
      labelGroup.removeAttribute('transform');
      const left = p.x > canvas.clientWidth / 2;
      for (const text of [badge, extent]) {
        text.setAttribute('text-anchor', left ? 'end' : 'start');
        text.setAttribute('x', left ? -14 : 14);
      }
      badge.setAttribute('y', p.y > 55 ? -29 : 22);
      extent.setAttribute('y', p.y > 55 ? -13 : 38);
    }
    extent.textContent =
      typeof window === 'string'
        ? window
        : window
          ? (window.flight ? 'Jump arc' : offset ? 'Frames' : 'Steps') +
            '  ' +
            (window.first + offset) +
            (window.last < window.first ? '–' + (steps - 1) + '  ↻  0–' : '–') +
            (window.last + offset)
          : '';
  }
  function hit(e, paths, step, focus, cyclic, travel) {
    if (e.altKey || modifiesSelection(toolbar.modifiers(e))) return;
    const radius = e.pointerType === 'touch' ? 12 : 7;
    if (
      handle &&
      focus === 0 &&
      paths.includes(handle.path) &&
      Math.hypot(e.offsetX - handle.x, e.offsetY - handle.y) <= radius + 3
    ) {
      return { path: handle.path, joint: 0, i: step, step: handle.path.first + step, grip: handle };
    }
    // A dot must remain easy to grab even on a densely sampled curve.
    const pick = (anywhere) => editPathHit(paths, e.offsetX, e.offsetY, step, radius, anywhere);
    const found = pick(false) ?? ((focus >= 0 || paths.some((p) => p.mass && p.timing)) && pick(true));
    if (!found) return;
    const { path } = found;
    let i = found.step;
    if (cyclic && !path.timing && i === path.points.length - 1) i = travel ? i - 1 : 0;
    return { path, i, joint: path.joint, mass: path.mass, step: path.first + i };
  }
  function begin(view, e, target, pose, dx) {
    const { path, i, joint, step } = target;
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
    const point = path.points[i].clone();
    point.x -= dx;
    const move = view.pathDrag(point, e, !joint || pose.joints[joint].foot);
    const pathEdit = brush.begin(target, dx);
    active = { ...target, point, id: e.pointerId, pathEdit };
    layer.classList.toggle('massDrag', !!target.mass);
    original.setAttribute('d', path.d);
    canvas.style.cursor = 'grabbing';
    return {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      joint,
      step,
      move,
      mass: target.mass,
      auto: true,
      grouped: false,
      pathEdit,
    };
  }
  function hover(target) {
    if (active || spacing.active()) return;
    if (!target) return hide();
    const { path, i, step } = target;
    cursor.classList.toggle('massCursor', !!target.mass && !path.timing);
    if (path.timing) {
      spacing.hover(target);
      return true;
    }
    if (target.mass) {
      brush.preview(target);
      mark(target.grip ?? path.screen[i], 'Shift weight · ' + (step + path.frameOffset));
      canvas.style.cursor = 'grab';
      return true;
    }
    mark(
      target.grip ?? path.screen[i],
      path.label +
        ' · ' +
        (step + path.frameOffset) +
        (path.steps.has(i) ? ' · Key' : '') +
        (target.grip ? ' · Move hips' : ' · Drag to pose'),
      brush.preview(target),
      path.frameOffset,
    );
    canvas.style.cursor = 'move';
    return true;
  }
  function draw(pose, dx, project, paths, guide, center) {
    if (!active) return;
    const { joint, point, step, path } = active;
    if (active.mass) {
      if (!center) return;
      cursor.classList.add('massCursor');
      const cm = center.distanceTo(point) * 100;
      brush.draw(paths, guide);
      mark(
        massHandle ?? project(center),
        'Weight · ' + cm.toFixed(1) + ' cm' + (guide?.limited ? ' · Limit' : ''),
      );
      return;
    }
    const now = pose.joints[joint].p.clone();
    now.x += dx;
    const cm = now.distanceTo(point) * 100;
    mark(
      project(now),
      path.label + ' · ' + (step + path.frameOffset) + ' · ' + cm.toFixed(1) + ' cm',
      brush.draw(paths, guide),
      path.frameOffset,
    );
  }
  function end() {
    spacing.cancel();
    brush.end();
    if (active) canvas.style.cursor = 'grab';
    active = null;
    alignLeft = undefined;
    layer.classList.remove('massDrag');
    hide();
    original.removeAttribute('d');
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!active?.mass || e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      active.pathEdit.cancelled = true;
      if (canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id);
    },
    true,
  );
  return { begin, hit, hover, draw, end, hips, massGrip, massHit, show: brush.show, spacing };
}
