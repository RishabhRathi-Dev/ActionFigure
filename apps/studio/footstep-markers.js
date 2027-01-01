import { footprintDrag, outline } from './footprint-controls.js';

const ns = 'http://www.w3.org/2000/svg';
const coord = (p) => p.x + ',' + p.y;

// The small landing labels are also handles. Leave the active footprint,
// pins and timing controls clear even when several steps share a location.
export function labelPoint(p, view, used) {
  const { width, height, covered } = view;
  for (const radius of [0, 32, 56, 80]) {
    const n = radius ? 12 : 1;
    for (let i = 0; i < n; ++i) {
      const angle = ((i % 2 ? -1 : 1) * Math.ceil(i / 2) * 2 * Math.PI) / n;
      const x = p.x + Math.sin(angle) * radius,
        y = p.y + Math.cos(angle) * radius;
      if (x < 17 || x > width - 17 || y < 17 || y > height - 17 || covered(x, y)) continue;
      if (used.every((q) => Math.hypot(q.x - x, q.y - y) >= 31)) return { x, y };
    }
  }
}

export function createStepMarkers(overlay, select, pickup) {
  const root = document.createElement('div');
  root.className = 'stepMarkers';
  overlay.append(root);
  const svg = document.createElementNS(ns, 'svg');
  root.append(svg);
  const controls = [];
  function line(name) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', name);
    svg.append(path);
    return path;
  }
  const trail = line('stepTrail');
  const removed = line('stepRemoved');

  function marker() {
    const button = document.createElement('button');
    button.className = 'footstepMarker';
    root.append(button);
    const sole = line('stepShape'),
      link = line('stepLeader');
    const slot = { button, sole, link };
    button.onclick = (e) => {
      if (!e.detail) select(slot.part);
    };
    button.onpointerdown = sole.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      const { camera, ...plane } = slot.plane;
      pickup(e, slot.part, { ...plane, ...footprintDrag({ ...plane, camera: camera.clone() }, false) });
    };
    controls.push(slot);
    return slot;
  }

  let nearby = [];
  function choose(intervals, current, at, left) {
    // Cache the candidate list between camera updates. A long take
    // never creates a DOM node for every sample or every footfall.
    nearby = intervals
      .filter((s) => s !== current && (!left || s.first !== left))
      .sort((a, b) => Math.abs(a.first - at) - Math.abs(b.first - at))
      .slice(0, 8);
  }
  function draw(view, sample, current, step, offset, drag, used) {
    const { width, height, project, camera } = view;
    const limit = height < 210 || width < 430 ? (view.paths ? 1 : 2) : 5;
    let count = 0;
    const route = [];
    const projectStep = (part) => {
      const { frame, dx } = sample(part.first, true);
      const heel = frame.joints[part.joint].p.clone();
      const toe = frame.joints[part.joint + 1].p.clone();
      heel.x += dx;
      toe.x += dx;
      heel.y = toe.y = Math.min(heel.y, toe.y);
      const centre = heel.clone().lerp(toe, 0.5);
      return { heel, toe, centre, p: project(centre), name: frame.joints[part.joint].name };
    };
    const removing = drag?.edge === 'remove';
    const selected = current && projectStep(current);
    removed.setAttribute('d', removing && selected ? outline(selected.heel, selected.toe, project) : '');
    if (selected?.p && !drag) route.push({ p: selected.p, at: current.first });
    for (const part of nearby) {
      if (drag || count >= limit) break;
      // A bearing foot already has a pin. Keep markers for earlier
      // and later landings rather than covering the active pose.
      if (part.first <= step && step <= part.last) continue;
      const { heel, toe, centre, p, name } = projectStep(part);
      if (!p || p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
      const target = labelPoint(p, view, used);
      if (!target) continue;
      used.push(target);
      const item = controls[count] ?? marker();
      ++count;
      item.part = part;
      item.plane = { heel, toe, centre, width, height, camera };
      const { button, sole, link } = item;
      const number = part.first + offset;
      const label = name + ' · Landing ' + number + ' · Select or drag';
      button.hidden = false;
      button.textContent = number;
      button.title = label;
      button.setAttribute('aria-label', label);
      Object.assign(button.dataset, { joint: part.joint, first: part.first, last: part.last });
      button.style.left = target.x + 'px';
      button.style.top = target.y + 'px';
      button.classList.toggle('earlier', part.last < step);
      sole.setAttribute('d', outline(heel, toe, project));
      link.setAttribute('d', 'M' + coord(p) + 'L' + coord(target));
      if (part.joint === current?.joint) route.push({ p, at: part.first });
    }
    for (const { button, sole, link } of controls.slice(count)) {
      button.hidden = true;
      sole.setAttribute('d', '');
      link.setAttribute('d', '');
    }
    trail.setAttribute(
      'd',
      route.length < 2
        ? ''
        : route
            .sort((a, b) => a.at - b.at)
            .map(({ p }, i) => (i ? 'L' : 'M') + coord(p))
            .join(''),
    );
  }
  return { choose, draw };
}
