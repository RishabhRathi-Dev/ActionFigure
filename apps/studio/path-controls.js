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
export function drawPathHandles(group, path) {
  const indices = pathHandles(path.screen, path.ticks, path.steps, path.selected ? 14 : 30);
  path.handles = indices;
  let count = 0;
  for (const i of indices) {
    const marker = group.children[count++] ?? shape(group, 'circle', 'pathHandle');
    const p = path.screen[i];
    const key = path.steps.has(i);
    marker.dataset.joint = path.joint;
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
      for (const i of path.handles) {
        const q = path.screen[i];
        room = Math.min(room, Math.hypot(x - q.x, y - q.y));
      }
      if (!best || room > best.room) best = { x, y, room };
      if (room >= 16) break;
    }
    handle = { ...best, path };
    tether.setAttribute('d', 'M' + p.x + ',' + p.y + 'L' + best.x + ',' + best.y);
    grip.toggleAttribute('hidden', false);
    grip.dataset.step = path.first + step;
    grip.setAttribute('cx', best.x);
    grip.setAttribute('cy', best.y);
  }
  let alignLeft;
  const spacing = createPathSpacing(layer, canvas, brush, seek, mark, hide, (state, label) => {
    if (state) layer.dataset.timingPhysics = state;
    else {
      delete layer.dataset.timingPhysics;
      alignLeft = undefined;
    }
    physics.textContent = label ?? '';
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
    cursor.toggleAttribute('hidden', true);
  }
  hide();
  canvas.addEventListener('pointerleave', () => {
    if (!active && !spacing.active()) hide();
  });
  // On a compact canvas the path toolbar sits above the rig and the
  // motion tools cover its left edge. Keep all three lines together in
  // the remaining space, even when a dot runs underneath either toolbar.
  function timingLabel(p) {
    const rect = canvas.getBoundingClientRect();
    const tools = document.getElementById(idFor('motionTools')).getBoundingClientRect();
    const bar = toolbar.timePaths.parentElement.getBoundingClientRect();
    const min = Math.max(6, tools.right - rect.left + 6);
    const width = Math.max(1, Math.min(192, rect.width - min - 6));
    // In landscape the range slider can hang below the toolbar. Use the
    // gap between the two toolbars and keep the same side for the drag.
    const gap = bar.left - rect.left - width - 6;
    const right = rect.height < 220 && gap >= min ? gap : rect.width - width - 6;
    alignLeft ??= p.x + 16 > right;
    const x = Math.max(min, Math.min(right, alignLeft ? p.x - width - 16 : p.x + 16));
    const top = x <= gap || x > bar.right - rect.left ? 6 : bar.bottom - rect.top + 6;
    const y = Math.min(rect.height - 62, p.y - 74 >= top ? p.y - 74 : Math.max(top, p.y + 18));
    labelGroup.setAttribute('transform', 'translate(' + (x - p.x) + ',' + (y - p.y) + ')');
    backdrop.setAttribute('width', width);
    for (const [i, text] of [badge, extent, physics].entries()) {
      text.setAttribute('text-anchor', 'start');
      text.setAttribute('x', 9);
      text.setAttribute('y', 16 + 16 * i);
    }
  }
  function mark(p, label, window, offset) {
    if (!p) return hide();
    cursor.toggleAttribute('hidden', false);
    cursor.setAttribute('transform', 'translate(' + p.x + ',' + p.y + ')');
    if (physics.textContent) timingLabel(p);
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
    badge.textContent = label;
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
    const found = pick(false) ?? (focus >= 0 && pick(true));
    if (!found) return;
    const { path } = found;
    let i = found.step;
    if (cyclic && !path.timing && i === path.points.length - 1) i = travel ? i - 1 : 0;
    return { path, i, joint: path.joint, step: path.first + i };
  }
  function begin(view, e, target, pose, dx) {
    const { path, i, joint, step } = target;
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
    const point = path.points[i].clone();
    point.x -= dx;
    const move = view.pathDrag(point, e, !joint || pose.joints[joint].foot);
    active = { ...target, point };
    original.setAttribute('d', path.d);
    canvas.style.cursor = 'grabbing';
    return {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      joint,
      step,
      move,
      auto: true,
      grouped: false,
      pathEdit: brush.begin(target, dx),
    };
  }
  function hover(target) {
    if (active || spacing.active()) return;
    if (!target) return hide();
    const { path, i, step } = target;
    if (path.timing) {
      spacing.hover(target);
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
  function draw(pose, dx, project, paths, guide) {
    if (!active) return;
    const { joint, point, step, path } = active;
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
    hide();
    original.removeAttribute('d');
  }
  return { begin, hit, hover, draw, end, hips, show: brush.show, spacing };
}
