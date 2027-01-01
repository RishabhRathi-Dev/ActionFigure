import { MathUtils, Vector3 } from 'three';
import { outline } from './footprint-controls.js';

const ns = 'http://www.w3.org/2000/svg';
function shape(parent, tag, name) {
  const node = document.createElementNS(ns, tag);
  node.setAttribute('class', name);
  parent.append(node);
  return node;
}

// Freeze the floor projection at pickup. Clip the ray short of the horizon
// so a stroke that passes behind the camera can't double back under the rig.
function floorPoint(view, origin, dx, rect) {
  const { width, height } = view;
  const camera = view.camera.clone();
  const eye = camera.position;
  const level = origin.y - eye.y;
  const point = new Vector3();
  return (event) => {
    const u = (event.clientX - rect.left) / width;
    const v = (event.clientY - rect.top) / height;
    const ray = point
      .set(2 * u - 1, 1 - 2 * v, 0.5)
      .unproject(camera)
      .sub(eye)
      .normalize();
    if (Math.abs(level) < 0.001 || ray.y * level <= 0 || Math.abs(ray.y) < 0.025) return;
    const p = ray
      .clone()
      .multiplyScalar(level / ray.y)
      .add(eye);
    p.x += dx;
    return p;
  };
}

function trace(points, project) {
  let pen = 'M',
    d = '';
  for (const point of points) {
    const p = project(point);
    if (p) d += pen + p.x + ',' + p.y;
    pen = p ? 'L' : 'M';
  }
  return d;
}

export function createRouteTool(overlay, bar, row, icon, { arm, start, move, finish }) {
  const toggle = document.createElement('button');
  toggle.className = 'planButton routeButton';
  toggle.dataset.plan = 'route';
  toggle.title = 'Draw a footstep path on the floor';
  toggle.setAttribute('aria-label', 'Draw footsteps');
  toggle.setAttribute('aria-pressed', 'false');
  const routeIcon = icon(
    'M5 18c0-7 14-1 14-8s-14 1-14-6M5 2a2 2 0 1 1 0 4 2 2 0 1 1 0-4m0 14a2 2 0 1 1 0 4 2 2 0 1 1 0-4',
  );
  toggle.innerHTML = routeIcon + '<span>Draw</span>';
  const stride = document.createElement('label');
  stride.className = 'routeStride';
  stride.innerHTML =
    '<span>Stride</span><input aria-label="Footstep stride" type="range" min="70" max="130" value="100" step="10"><output>100%</output>';
  const control = stride.querySelector('input');
  row.append(stride, toggle);
  const canvas = document.createElement('div');
  canvas.className = 'routeCanvas';
  canvas.hidden = true;
  overlay.append(canvas);
  const svg = shape(canvas, 'svg', 'routeGuide');
  const sketch = shape(svg, 'path', 'routeSketch');
  const path = shape(svg, 'path', 'routePath');
  const soles = shape(svg, 'g', 'routeSteps');
  const origin = shape(svg, 'circle', 'routeOrigin');
  origin.setAttribute('r', '10');
  const dot = shape(svg, 'circle', 'routeDot');
  dot.setAttribute('r', '3');
  const end = shape(svg, 'circle', 'routeEnd');
  end.setAttribute('r', '4');
  const active = () => !canvas.hidden;
  let view, stroke, frame, rendered, sites;
  function set(value) {
    canvas.hidden = !value;
    bar.toggleAttribute('data-draw', value);
    toggle.setAttribute('aria-pressed', value);
    toggle.innerHTML = value ? icon('M6 6l12 12M6 18L18 6') : routeIcon + '<span>Draw</span>';
    toggle.title = value ? 'Cancel drawing · Esc' : 'Draw a footstep path on the floor';
    toggle.setAttribute('aria-label', value ? 'Cancel drawing' : 'Draw footsteps');
    if (value) {
      refreshStride();
      bar.dataset.steps = '0';
      return;
    }
    const pointer = stroke?.pointer;
    stroke = rendered = sites = undefined;
    cancelAnimationFrame(frame);
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    delete bar.dataset.stride;
    delete bar.dataset.steps;
    delete bar.dataset.limited;
    soles.replaceChildren();
    path.setAttribute('d', '');
    sketch.setAttribute('d', '');
  }
  toggle.onclick = () => {
    if (stroke) finish(false);
    else {
      set(!active());
      arm();
    }
  };
  function refreshStride() {
    bar.dataset.stride = control.value;
    control.style.setProperty('--value', ((control.value - 70) / 60) * 100 + '%');
    stride.lastElementChild.value = control.value + '%';
    if (stroke?.moved) schedule();
  }
  control.oninput = refreshStride;
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!e.deltaY) return;
      e.preventDefault();
      e.stopPropagation();
      control.value = MathUtils.clamp(Number(control.value) - 10 * Math.sign(e.deltaY), 70, 130);
      refreshStride();
    },
    { passive: false },
  );
  // Keep all of the bends in a quick pen stroke, but only generate a
  // correction and request the balance solve once per display frame.
  function flush() {
    cancelAnimationFrame(frame);
    if (!stroke?.pending) return;
    stroke.pending = false;
    move({ points: stroke.points.slice(), stride: Number(control.value) / 100 });
  }
  function schedule() {
    if (stroke.pending) return;
    stroke.pending = true;
    frame = requestAnimationFrame(flush);
  }
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || stroke || !view) return;
    e.preventDefault();
    const drag = start();
    if (!drag) return;
    const { origin, spacing } = drag.plan;
    const read = floorPoint(view, origin, drag.dx ?? 0, canvas.getBoundingClientRect());
    const first = read(e);
    const close = first && first.distanceTo(origin) < spacing * 0.45;
    stroke = {
      pointer: e.pointerId,
      points: !first || close ? [] : [first],
      read,
      x: e.clientX,
      y: e.clientY,
      tolerance: Math.max(0.001, spacing * 0.02),
    };
    canvas.setPointerCapture(e.pointerId);
  };
  function collect(e) {
    if (stroke?.pointer !== e.pointerId) return;
    if (!stroke.moved && Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) < 4) return;
    const sample = stroke.read(e);
    if (!sample) return;
    const { points, tolerance } = stroke;
    if (points.length && points.at(-1).distanceTo(sample) < tolerance) return;
    stroke.moved = true;
    if (points.length >= 2048) points.splice(0, points.length, ...points.filter((p, i) => i % 2 === 0));
    points.push(sample);
    schedule();
  }
  canvas.onpointermove = (e) => {
    for (const sample of e.getCoalescedEvents?.() ?? []) collect(sample);
    collect(e);
  };
  canvas.onpointerup = (e) => {
    if (stroke?.pointer !== e.pointerId) return;
    collect(e);
    const changed = stroke.moved;
    flush();
    finish(!!changed);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    if (stroke?.pointer === e.pointerId) finish(false);
  };
  function place(node, p) {
    node.style.display = p ? '' : 'none';
    if (!p) return;
    node.setAttribute('cx', p.x);
    node.setAttribute('cy', p.y);
  }
  function draw(cameraView, pose, dx, drag) {
    view = cameraView;
    const { project } = view;
    let center;
    if (drag) center = drag.plan.origin;
    else {
      const feet = pose.joints.filter((j) => j.foot);
      center = new Vector3();
      for (const foot of feet) center.add(foot.p);
      center.divideScalar(Math.max(1, feet.length));
      center.y = Math.min(...feet.map((j) => j.p.y));
    }
    const projectSite = (p) => project(p, drag ? -(drag.dx ?? 0) : dx);
    const p = projectSite(center);
    place(origin, p);
    place(dot, p);
    const edit = drag?.edit;
    const route = edit?.path ?? [];
    sketch.setAttribute('d', stroke?.moved ? trace([center, ...stroke.points], projectSite) : '');
    path.setAttribute('d', trace(route, projectSite));
    place(end, route.length ? projectSite(route.at(-1)) : null);
    // Reuse world-space landings when a worker update or a camera resize
    // requests another redraw. The soles are taken from the actual IK fit.
    if (rendered !== edit) {
      rendered = edit;
      soles.replaceChildren();
      const authored = drag.session.display({}).authored;
      sites = (edit?.landings ?? []).map(({ joint, step }) => {
        const { joints } = authored.pose(step);
        const heel = joints[joint].p.clone(),
          toe = joints[joint + 1].p.clone();
        heel.y = toe.y = Math.min(heel.y, toe.y);
        const node = shape(soles, 'path', 'routeSole');
        node.dataset.joint = joint;
        node.dataset.step = step;
        return { node, heel, toe };
      });
    }
    for (const { node, heel, toe } of sites ?? []) node.setAttribute('d', outline(heel, toe, projectSite));
  }
  return { active, draw, close: () => set(false), toggle };
}
