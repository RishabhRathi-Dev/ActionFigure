import { MathUtils, Vector3 } from 'three';

const up = new Vector3(0, 1, 0);

// Project the delta from the *centre* of the sole, even if the toe was
// grabbed. Freeze the camera and working plane for the entire gesture.
export function footprintDrag({ camera, width, height, centre }, turn) {
  const start = centre.clone().project(camera);
  const eye = camera.position;
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  right.y = 0;
  right.normalize();
  const depth = right.clone().cross(up);
  const pixel = (2 * eye.distanceTo(centre)) / (height * camera.projectionMatrix.elements[5]);
  function ground(x, y, scale) {
    const d = right
      .clone()
      .multiplyScalar(x * scale)
      .addScaledVector(depth, y * scale);
    return { dx: d.x, dz: d.z, yaw: 0 };
  }
  const rotate = (degrees) => ({
    dx: 0,
    dz: 0,
    yaw: -MathUtils.degToRad(MathUtils.clamp(degrees, -180, 180)),
  });
  return {
    pointer(x, y) {
      if (turn) return rotate(x);
      if (!x && !y) return ground(0, 0, 0);
      const ray = new Vector3(start.x + (2 * x) / width, start.y - (2 * y) / height, 0.5)
        .unproject(camera)
        .sub(eye)
        .normalize();
      // Near the horizon the intersection runs to infinity. Retain a
      // usable depth control even in a level, ground-height shot.
      if (Math.abs(ray.y) < 0.04 || ray.y * (centre.y - eye.y) <= 0) return ground(x, y, pixel);
      const p = ray
        .multiplyScalar((centre.y - eye.y) / ray.y)
        .add(eye)
        .sub(centre);
      return { dx: p.x, dz: p.z, yaw: 0 };
    },
    nudge(key, scale) {
      const x = Number(key === 'ArrowRight') - Number(key === 'ArrowLeft');
      const y = Number(key === 'ArrowDown') - Number(key === 'ArrowUp');
      return turn ? rotate((x - y) * scale) : ground(x, y, 0.01 * scale);
    },
  };
}

// A flattened sole, wider at the toe. Project the actual ground geometry
// rather than rotating a screen-space icon as the camera moves.
export function outline(heel, toe, project) {
  const along = toe.clone().sub(heel);
  along.y = 0;
  if (along.lengthSq() < 1e-8) return '';
  const across = along.clone().cross(up);
  let clipped = false;
  const pt = (x, z) => {
    const p = project(heel.clone().addScaledVector(along, x).addScaledVector(across, z));
    if (!p) clipped = true;
    return p ? p.x + ',' + p.y : '';
  };
  const shape = [
    'M',
    pt(-0.23, 0),
    'Q',
    pt(-0.23, -0.29),
    pt(0.08, -0.27),
    'C',
    pt(0.58, -0.21),
    pt(1.27, -0.56),
    pt(1.27, 0),
    'C',
    pt(1.27, 0.56),
    pt(0.58, 0.21),
    pt(0.08, 0.27),
    'Q',
    pt(-0.23, 0.29),
    pt(-0.23, 0),
    'Z',
  ];
  return clipped ? '' : shape.join(' ');
}

function heading(p, tip) {
  const start = 'M' + p.x + ',' + p.y;
  const len = Math.hypot(tip.x - p.x, tip.y - p.y);
  if (len < 0.1) return start;
  const u = (tip.x - p.x) / len,
    v = (tip.y - p.y) / len;
  const end = Math.max(21, len * 1.45);
  const point = (d, w) => p.x + d * u - w * v + ',' + (p.y + d * v + w * u);
  return (
    start + 'L' + point(end, 0) + 'm0 0L' + point(end - 5, 3) + 'M' + point(end, 0) + 'L' + point(end - 5, -3)
  );
}

const ns = 'http://www.w3.org/2000/svg';
export function createFootprint(overlay, controls, icon) {
  const group = document.createElement('div');
  group.className = 'footprint';
  overlay.append(group);
  const svg = document.createElementNS(ns, 'svg');
  group.append(svg);
  function path(name) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('class', name);
    svg.append(p);
    return p;
  }
  const before = path('footprintBefore');
  const link = path('footprintLink');
  const sole = path('footprintSole');
  const axis = path('footprintAxis');
  const target = path('footprintTarget');
  function button(name, d) {
    const b = document.createElement('button');
    b.className = 'footprint' + name;
    b.innerHTML = icon(d);
    group.append(b);
    return b;
  }
  const move = (controls.move = button(
    'Move',
    'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
  ));
  const turn = (controls.turn = button(
    'Turn',
    'M20 10a8 8 0 0 0-14-3L4 10m0-6v6h6m-6 4a8 8 0 0 0 14 3l2-3m0 6v-6h-6',
  ));
  target.onpointerdown = (event) => move.onpointerdown(event);
  let plane;
  function position(handle, p) {
    handle.style.left = p.x + 'px';
    handle.style.top = p.y + 'px';
  }
  function hide() {
    group.hidden = true;
    plane = null;
  }
  hide();
  function draw({ joints }, joint, dx, ghost, project, width, height, camera, drag, pins, covered) {
    const heel = joints[joint].p.clone(),
      toe = joints[joint + 1].p.clone();
    heel.x += dx;
    toe.x += dx;
    heel.y = toe.y = Math.min(heel.y, toe.y);
    const centre = heel.clone().lerp(toe, 0.5);
    const p = project(centre),
      tip = project(toe);
    if (!p || !tip || !project(heel) || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return hide();
    plane = { camera, width, height, centre, heel, toe };
    group.hidden = false;
    group.classList.toggle('away', ghost);
    group.classList.toggle('adjusting', !!drag);
    const name = joints[joint].name;
    for (const [b, label] of [
      [move, 'Move footprint'],
      [turn, 'Turn footprint · Drag left or right'],
    ]) {
      b.dataset.joint = joint;
      b.title = name + ' · ' + label;
      b.setAttribute('aria-label', b.title);
    }
    const d = outline(heel, toe, project);
    sole.setAttribute('d', d);
    target.setAttribute('d', d);
    const from = drag?.placement;
    before.setAttribute('d', from?.heel ? outline(from.heel, from.toe, project) : '');
    axis.setAttribute('d', heading(p, tip));
    position(move, p);
    const side = p.x < width / 2 ? -1 : 1;
    const radius = MathUtils.clamp(Math.hypot(p.x - tip.x, p.y - tip.y) + 24, 43, 76);
    const spots = [];
    for (const dy of [0, -0.82, 0.82, -1, 1])
      for (const sign of [side, -side]) {
        const x = p.x + sign * Math.sqrt(1 - dy * dy) * radius;
        const y = p.y + dy * radius;
        if (x > 16 && x < width - 16 && y > 16 && y < height - 16 && !covered(x, y)) spots.push({ x, y });
      }
    const grip =
      (drag?.edge === 'turn' ? from.grip : null) ??
      spots.find(({ x, y }) => pins.every((q) => Math.hypot(q.x - x, q.y - y) > 32)) ??
      spots[0] ??
      p;
    plane.grip = grip;
    position(turn, grip);
    const mid = (p.x + grip.x) / 2 + ',' + ((p.y + grip.y) / 2 - 10);
    link.setAttribute('d', 'M' + p.x + ',' + p.y + 'Q' + mid + ' ' + grip.x + ',' + grip.y);
    pins.push(p, grip);
  }
  return {
    hide,
    draw,
    begin(edge) {
      if (!plane) return;
      return { ...plane, ...footprintDrag({ ...plane, camera: plane.camera.clone() }, edge === 'turn') };
    },
  };
}
