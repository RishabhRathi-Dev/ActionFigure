import { listFootstepRoutes } from './footstep-reshape.js';
import { labelPoint } from './footstep-markers.js';
import { footprintDrag } from './footprint-controls.js';

export function shape(parent, tag, name) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  node.setAttribute('class', name);
  parent.append(node);
  return node;
}

export function trace(points, project) {
  let pen = 'M',
    d = '';
  for (const point of points) {
    const p = project(point);
    if (p) d += pen + p.x + ',' + p.y;
    pen = p ? 'L' : 'M';
  }
  return d;
}

// Show the editable path at the current time. Scrubbing across a join
// picks the next stroke, without moving or splitting the shared stance.
function nearest(routes, step) {
  let best,
    distance = Infinity;
  for (const route of routes) {
    const gap = Math.max(route.step - step, step - route.end, 0);
    if (gap < distance || (gap === distance && route.step > best.step)) {
      best = route;
      distance = gap;
    }
  }
  return best;
}

export function createRouteHandles(overlay, pickup) {
  const root = document.createElement('div');
  root.className = 'routeHandles';
  root.hidden = true;
  overlay.append(root);
  const svg = shape(root, 'svg', 'routeGuide');
  const original = shape(svg, 'path', 'routeOriginal');
  const curve = shape(svg, 'path', 'routeCurve');
  const leaders = shape(svg, 'path', 'routeLeaders');
  const origin = shape(svg, 'circle', 'routeStart');
  origin.setAttribute('r', '4');
  const knobs = [];
  let clip,
    routes = [];
  function load(view) {
    if (clip?.keys !== view?.keys || clip?.source !== view?.source)
      routes = view?.keys?.some((k) => k.heading !== undefined) ? listFootstepRoutes(view) : [];
    clip = view;
    if (!routes.length) root.hidden = true;
  }
  function createKnob() {
    const button = document.createElement('button');
    button.className = 'routePoint';
    root.append(button);
    const slot = { button };
    knobs.push(slot);
    const begin = (e, nudge) => {
      const { view, route, handle, centre } = slot;
      const plane = footprintDrag({ ...view, centre, camera: view.camera.clone() }, false);
      pickup(e, route, handle.index, plane, nudge);
    };
    button.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      begin(e);
    };
    button.onkeydown = (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      begin(e, true);
    };
    return slot;
  }
  function draw(view, step, drag, used) {
    const editing = drag?.edge === 'reshape';
    const route = editing ? drag.plan : nearest(routes, step);
    root.hidden = !route || (!!drag && !editing);
    if (root.hidden) return;
    const shift = -(editing ? (drag.dx ?? 0) : clip.dx);
    const project = (p) => view.project(p, shift);
    const shown = drag?.edit ?? route;
    original.setAttribute('d', editing ? trace(route.path, project) : '');
    curve.setAttribute('d', trace(shown.path, project));
    const first = project(route.origin);
    origin.style.display = first ? '' : 'none';
    if (first) {
      origin.setAttribute('cx', first.x);
      origin.setAttribute('cy', first.y);
    }
    // On narrow stages favour the end and middle. Offset a handle
    // with a fine leader if its actual point is underneath a foot pin.
    let handles = shown.handles;
    const limit = view.width < 430 || view.height < 210 ? 3 : 7;
    if (handles.length > limit) {
      handles = Array.from(
        { length: limit },
        (_, i) => handles[Math.round((i * (handles.length - 1)) / (limit - 1))],
      );
    }
    if (editing) handles = shown.handles.filter((h) => h.index === drag.point);
    let count = 0,
      lines = '';
    for (const handle of handles) {
      const p = project(handle.point);
      if (!p || p.x < 0 || p.x > view.width || p.y < 0 || p.y > view.height) continue;
      const target = editing ? p : labelPoint(p, view, used);
      if (!target) continue;
      const slot = knobs[count] ?? createKnob();
      count++;
      const { button } = slot;
      const centre = handle.point.clone();
      centre.x += shift;
      Object.assign(slot, { view, route, handle, centre });
      button.hidden = false;
      button.dataset.point = handle.index;
      button.classList.toggle('endpoint', !!handle.endpoint);
      button.classList.toggle('moving', editing);
      button.style.left = target.x + 'px';
      button.style.top = target.y + 'px';
      const name = handle.endpoint ? 'Move path end' : 'Bend path · Point ' + (handle.index + 1);
      button.title = name + ' · Drag or use arrow keys · Scroll for range';
      button.setAttribute('aria-label', name);
      if (target.x !== p.x || target.y !== p.y)
        lines += 'M' + p.x + ',' + p.y + 'L' + target.x + ',' + target.y;
      used.push(target);
    }
    leaders.setAttribute('d', lines);
    for (let i = count; i < knobs.length; i++) knobs[i].button.hidden = true;
  }
  return { load, draw, available: () => !!routes.length };
}
