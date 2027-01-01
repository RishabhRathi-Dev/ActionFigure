import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Shapes, makeProp } from './shapes.js';
import { beginDrag, beginTranslation } from './drag.js';
import { frameCamera } from './framing.js';

const up = new T.Vector3(0, 1, 0);
const white = '#ececf3',
  graphite = '#34394b',
  mint = '#8affad',
  purple = '#ae91ff';
const accent = (name) =>
  name.startsWith('Left') ? '#51e0cb' : name.startsWith('Right') ? '#ffab71' : '#b59eff';

function floorGrid() {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { scale: { value: 0.25 }, shift: { value: 0 } },
    vertexShader: `
      varying vec2 floorPoint;
      void main() {
        vec4 p = modelMatrix * vec4(position,1.);
        floorPoint = p.xz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 floorPoint;
      uniform float scale,shift;
      float grid(vec2 p) {
        vec2 g = abs(fract(p-.5)-.5) / max(fwidth(p),vec2(.0001));
        return 1. - min(min(g.x,g.y),1.);
      }
      void main() {
        vec2 pos = (floorPoint+vec2(shift,0.))/scale;
        float fade = 1.-smoothstep(3.,22.,length(floorPoint)/scale);
        float lines = .16*grid(pos) + .18*grid(.2*pos);
        gl_FragColor = vec4(.56,.59,.72,fade*lines);
      }`,
  });
  const grid = new T.Mesh(new T.PlaneGeometry(200, 200), material);
  grid.rotation.x = -Math.PI / 2;
  grid.renderOrder = -2;
  return grid;
}

function shadow() {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clip: { value: new T.Vector2() } },
    vertexShader: `varying vec2 v;
      varying float side;
      uniform vec2 clip;
      void main(){
        v=uv;
        side=clip.x*((modelMatrix*vec4(position,1.)).x-clip.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 v;
      varying float side;
      void main(){
        if(side<0.)discard;
        float d = length(v-.5);
        gl_FragColor=vec4(.018,.02,.04,.66*(1.-smoothstep(0.,.5,d)));
      }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = -1;
  return mesh;
}

// Draw just the part of the landing plane under the recorded route. The
// local origin remains on the measured edge for either travel direction.
export function landingSurface({ height, edge, direction }, reach) {
  const geometry = new T.BoxGeometry().translate(direction / 2, 0.5, 0);
  const box = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ color: '#93a6e2', transparent: true, opacity: 0.22, depthWrite: false }),
  );
  const outline = new T.LineSegments(
    new T.EdgesGeometry(geometry),
    new T.LineBasicMaterial({ color: '#a9bdfd', transparent: true, opacity: 0.55, depthWrite: false }),
  );
  box.add(outline);
  box.renderOrder = -2;
  outline.renderOrder = -1;
  box.scale.set(Math.max(1, reach + 0.5), height, 1);
  const upper = shadow();
  return {
    box,
    upper,
    update(offset, lower) {
      const x = edge - offset;
      box.position.x = x;
      // Split the contact shadow at the riser instead of abruptly lifting
      // the entire shadow as the body centre crosses it.
      lower.material.uniforms.clip.value.set(-direction, x);
      upper.material.uniforms.clip.value.set(direction, x);
      upper.scale.copy(lower.scale);
      upper.position.set(lower.position.x, height, lower.position.z);
    },
    dispose() {
      for (const mesh of [box, outline, upper]) {
        mesh.removeFromParent();
        mesh.material.dispose();
        mesh.geometry.dispose();
      }
    },
  };
}

function bone(shapes, joint, human, thin, index) {
  const { name, radius: r } = joint;
  const end = new T.Group(),
    link = new T.Group();
  const part = (...args) => shapes.part(...args);
  const head = name === 'Head',
    face = name === 'Face';
  const trunk = /Spine|Chest/.test(name);
  const marker = /toe|claw|tip|ear|horn|tusk|Hinge/.test(name);
  const nearFloor = joint.foot || /toe|claw/.test(name);
  const axis = new T.Vector3();
  let shell;
  if (!thin && head && human) {
    end.scale.setScalar(r / 0.101);
    shell = part(end, 'ball', white, [0.101, 0.123, 0.099]);
    part(end, 'ball', '#24283b', [0.061, 0.063, 0.094], [0.051, 0.008, 0]);
    part(end, 'ball', '#72ebde', [0.022, 0.011, 0.069], [0.094, 0.011, 0], true);
    for (let side of [-1, 1]) {
      part(end, 'ball', graphite, [0.042, 0.044, 0.021], [-0.015, 0.006, side * 0.09]);
      part(end, 'ball', purple, [0.025, 0.025, 0.012], [-0.015, 0.006, side * 0.103]);
    }
  } else if (!thin && !human && head) {
    shell = part(end, 'ball', white, [r * 1.25, r, r]);
    for (const s of [-1, 1]) {
      part(end, 'ball', graphite, [r * 0.24, r * 0.24, r * 0.24], [r * 0.49, r * 0.32, r * 0.78]);
      part(end, 'ball', '#8ef8e9', [r * 0.1, r * 0.1, r * 0.1], [r * 0.6, r * 0.36, r * 0.94], true);
    }
  } else if (!(human && face && !thin)) {
    const size = thin ? Math.max(0.014, r * 0.48) : r * (marker ? 0.61 : 0.92);
    const jointColor = marker || /Tail|Trunk/.test(name) ? white : graphite;
    shell = part(
      end,
      'ball',
      thin ? accent(name) : jointColor,
      [size, nearFloor ? size * 0.58 : size, size],
      [0, nearFloor ? size * 0.5 : 0, 0],
      thin,
    );
    if (!thin && !marker && !/Tail|Trunk/.test(name)) {
      for (const s of [-1, 1]) {
        part(
          end,
          'ball',
          accent(name),
          [size * 0.56, size * 0.56, size * 0.23],
          [0, nearFloor ? size * 0.5 : 0, s * size * 0.85],
        );
      }
    }
  }

  let body;
  if (index && (!face || thin)) {
    const factor = thin ? 0.19 : 1;
    const w = r * factor;
    const color = thin ? accent(name) : /ear|horn/.test(name) ? '#d2c9ef' : white;
    body = part(
      link,
      thin ? 'cylinder' : 'bone',
      color,
      [w * (trunk && human ? 1.45 : 1), thin ? 1 : 0.93, w * (trunk && human ? 1.28 : 1)],
      [0, 0, 0],
      thin,
    );
    if (!thin && /knee|wrist|elbow|ankle|shoulder/.test(name)) {
      part(link, 'cylinder', accent(name), [w * 1.02, 0.066, w * 1.02], [0, -0.25, 0]);
    }
    if (!thin && human && name === 'Chest') {
      for (const s of [-1, 1]) {
        part(link, 'ball', '#c1c8da', [0.08, 0.38, 0.068], [0.004, 0.11, s * 0.074]);
      }
    }
  }

  for (const group of [end, link])
    group.traverse((node) => {
      node.userData.bone = index;
    });
  const pad = joint.foot
    ? part(new T.Group(), 'ring', accent(name), [r * 2.1, r * 2.1, 1], [0, 0, 0], true)
    : null;
  if (pad) pad.rotation.x = -Math.PI / 2;
  const normal = body?.material,
    normalJoint = shell?.material;
  function highlight(material) {
    if (shell) shell.material = material ?? normalJoint;
    if (body) body.material = material ?? normal;
  }
  function update(j, parent, forward) {
    end.position.copy(j.p);
    if (head && forward) {
      axis.subVectors(forward.p, j.p).normalize();
      end.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), axis);
    }
    if (parent && body) {
      axis.subVectors(j.p, parent.p);
      link.position.lerpVectors(j.p, parent.p, 0.5);
      if (nearFloor && !joint.foot) link.position.y += r * 0.55;
      link.scale.y = axis.length();
      link.quaternion.setFromUnitVectors(up, axis.normalize());
    }
    if (pad) {
      pad.visible = j.planted;
      pad.position.set(j.p.x, 0.003, j.p.z);
    }
  }
  return { end, link, pad, update, highlight };
}

export class Viewport {
  #renderer;
  #scene = new T.Scene();
  #camera = new T.PerspectiveCamera(32, 1, 0.01, 200);
  #controls;
  #shapes = new Shapes();
  #grid = floorGrid();
  #shadow = shadow();
  #landing;
  #figure = new T.Group();
  #nodes = [];
  #selected = -1;
  #selection = null;
  #pickable = [];
  #item;
  #look;
  #size = new T.Vector3();
  #center = new T.Vector3();
  #ray = new T.Raycaster();
  #axes = [];
  #ghost;
  #reference;
  #route;
  #drawGuides;
  #sites;
  #projection = new T.Vector3();
  #resize;
  #dirty = true;
  #view = 'orbit';

  constructor(canvas, axes, route, ghost, onOrbit, drawGuides) {
    this.#drawGuides = drawGuides;
    this.#ghost = ghost;
    this.#route = route;
    this.#sites = ['origin', 'guide', 'insertion'].map((key, i) => ({
      key,
      point: new T.Vector3(),
      marker: route.querySelectorAll('circle')[i],
    }));
    this.#renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.#controls = new OrbitControls(this.#camera, canvas);
    this.#controls.maxPolarAngle = Math.PI / 2 - 0.01;
    this.#controls.addEventListener('change', () => {
      this.#dirty = true;
    });
    this.#controls.addEventListener('start', () => {
      this.#view = 'orbit';
      onOrbit();
    });
    this.#scene.add(
      this.#grid,
      this.#shadow,
      this.#figure,
      new T.HemisphereLight('#f5f6ff', '#928eb8', 1.55),
    );
    for (const [color, power, x, y, z] of [
      ['#fff6ec', 2.25, 4, 8, 4],
      ['#bda4ff', 3, -4, 5, -5],
      ['#acdfff', 1.1, -5, 2, 2],
    ]) {
      const light = new T.DirectionalLight(color, power);
      light.position.set(x, y, z);
      this.#scene.add(light);
    }
    for (const [name, unit, color] of [
      ['X', [1, 0, 0], '#ff8d8b'],
      ['Y', [0, 0, -1], '#82dfac'],
      ['Z', [0, 1, 0], '#9bb9ff'],
    ]) {
      const g = document.createElementNS(axes.namespaceURI, 'g');
      g.innerHTML =
        '<line stroke="' +
        color +
        '" stroke-width="1.6"/><text fill="' +
        color +
        '" text-anchor="middle">' +
        name +
        '</text>';
      axes.append(g);
      this.#axes.push({ unit: new T.Vector3(...unit), g });
    }
    this.#resize = new ResizeObserver(() => {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      this.#renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      this.#camera.aspect = canvas.clientWidth / canvas.clientHeight;
      this.#camera.updateProjectionMatrix();
      this.fit(this.#view);
    });
    this.#resize.observe(canvas);
  }

  rebuild(pose, human, thin, roles) {
    this.#figure.clear();
    this.#pickable.length = 0;
    // User labels are never rendering instructions. Only the template role
    // can select a decoration or hide an internal aim marker.
    const labels = roles ?? pose.joints.map((j) => j.name);
    this.#look = labels.findIndex((name) => name === 'Face' || name === 'Snout');
    this.#nodes = pose.joints.map((j, i) => {
      const node = bone(this.#shapes, { ...j, name: labels[i] }, human, thin, i);
      this.#figure.add(node.link, node.end);
      if (node.pad) this.#figure.add(node.pad);
      this.#pickable.push(node.link, node.end);
      return node;
    });
    this.#item = pose.prop && makeProp(this.#shapes, pose.prop.kind);
    if (this.#item) {
      this.#item.scale.setScalar(pose.prop.length);
      this.#item.traverse((o) => {
        o.userData.bone = pose.prop.joint;
      });
      this.#figure.add(this.#item);
      this.#pickable.push(this.#item);
    }
    this.#highlight();
  }

  // An explicit empty selection is different from following pose()'s joint.
  selection(indices) {
    if (
      indices == null
        ? this.#selection === null
        : indices.length === this.#selection?.length && indices.every((j, i) => j === this.#selection[i])
    )
      return;
    this.#selection = indices?.slice() ?? null;
    this.#highlight();
  }

  #highlight() {
    const members = new Set();
    let active;
    for (const i of this.#selection ?? [this.#selected]) {
      if (!Number.isInteger(i) || !this.#nodes[i]) continue;
      members.delete(i);
      members.add(i);
      active = i;
    }
    const primary = this.#shapes.material(purple, true);
    const other = this.#shapes.material(mint);
    this.#nodes.forEach((node, i) => node.highlight(i === active ? primary : members.has(i) ? other : null));
    const { dataset } = this.#renderer.domElement;
    const selected = [...members].join(' ');
    if (dataset.selected !== selected) dataset.selected = selected;
    this.#dirty = true;
  }

  landing(level, reach) {
    this.#landing?.dispose();
    if (!level) {
      this.#landing = null;
      this.#shadow.material.uniforms.clip.value.set(0, 0);
      this.#dirty = true;
      return;
    }
    this.#landing = landingSurface(level, reach);
    this.#scene.add(this.#landing.box, this.#landing.upper);
    this.#dirty = true;
  }

  bounds(poses, travel, reference) {
    const box = new T.Box3();
    const expand = (frames, root) =>
      frames.forEach((pose, i) => {
        const dx = root ? (pose.travel * i) / (frames.length - 1) : 0;
        for (const j of pose.joints) {
          const p = j.p.clone();
          p.x += dx;
          box.expandByPoint(p.clone().addScalar(j.radius));
          box.expandByPoint(p.addScalar(-j.radius));
        }
        if (pose.prop) {
          const { joint, axis, length } = pose.prop;
          const tip = pose.joints[joint].p.clone().addScaledVector(axis, length);
          tip.x += dx;
          box.expandByPoint(tip);
        }
      });
    expand(poses, travel);
    box.getSize(this.#size);
    const d = Math.max(this.#size.x, this.#size.y);
    this.#grid.material.uniforms.scale.value = d > 3 ? 0.5 : 0.25;
    this.#shadow.scale.set(
      Math.max(this.#size.x - (travel ? poses[0].travel : 0), d * 0.69),
      Math.max(d * 0.45, this.#size.z * 1.5),
      1,
    );
    // Frame the two performances together without enlarging B's floor shadow.
    if (reference) {
      expand(reference.frames, reference.take.travel);
      box.getSize(this.#size);
    }
    box.getCenter(this.#center);
    if (this.#landing) {
      this.#landing.box.position.z = this.#center.z;
      this.#landing.box.scale.z = Math.max(0.8, this.#size.z + 0.3);
    }
  }

  rememberCamera() {
    const position = this.#camera.position.clone();
    const view = this.#view;
    const { minDistance, maxDistance } = this.#controls;
    const target = this.#controls.target.clone();
    return () => {
      this.#view = view;
      this.#controls.minDistance = minDistance;
      this.#controls.maxDistance = maxDistance;
      this.#controls.target.copy(target);
      this.#camera.position.copy(position);
      this.#controls.update();
      this.#dirty = true;
    };
  }

  fit(mode = this.#view, keepAngle = false) {
    this.#view = mode;
    const direction = keepAngle ? this.#camera.position.clone().sub(this.#controls.target) : undefined;
    const { dir, distance: dist } = frameCamera(
      this.#size,
      this.#camera.aspect,
      mode,
      this.#camera.fov,
      direction,
    );
    this.#controls.target.copy(this.#center);
    this.#controls.minDistance = dist * 0.14;
    this.#controls.maxDistance = dist * 5;
    this.#camera.position.copy(this.#center).addScaledVector(dir, dist);
    this.#controls.update();
    this.#dirty = true;
  }

  grid(value) {
    this.#grid.visible = value;
    this.#dirty = true;
  }
  pathDrag(point, start, vertical) {
    return beginTranslation(
      this.#camera,
      this.#renderer.domElement.getBoundingClientRect(),
      point,
      start,
      vertical,
    );
  }
  drag(index, start, pose, angles, reach) {
    return beginDrag(
      this.#camera,
      this.#renderer.domElement.getBoundingClientRect(),
      pose,
      this.#figure.position.x,
      index,
      start,
      angles,
      reach,
    );
  }

  pick(x, y) {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    this.#ray.setFromCamera(
      new T.Vector2(((x - rect.left) * 2) / rect.width - 1, 1 - ((y - rect.top) * 2) / rect.height),
      this.#camera,
    );
    return this.#ray.intersectObjects(this.#pickable, true)[0]?.object.userData.bone;
  }

  wrapGrid(distance) {
    return distance % (5 * this.#grid.material.uniforms.scale.value);
  }

  compare(reference) {
    this.#reference = reference;
    this.#ghost.toggleAttribute('hidden', !reference);
    this.#dirty = true;
  }

  // A single unpickable overlay projects reference A through the same camera
  // as B. Omit segments behind the camera when orbiting close to a joint.
  #drawGhost() {
    if (!this.#reference) return;
    const { pose, x } = this.#reference;
    const { clientWidth, clientHeight } = this.#renderer.domElement;
    const project = (point) => {
      const p = this.#projection.copy(point);
      p.x += x;
      p.project(this.#camera);
      if (p.z < -1 || p.z > 1) return null;
      return (1 + p.x) * clientWidth * 0.5 + ',' + (1 - p.y) * clientHeight * 0.5;
    };
    const sites = pose.joints.map((j) => project(j.p));
    let links = '';
    let pins = '';
    for (const [i, joint] of pose.joints.entries()) {
      const a = sites[joint.parent];
      const b = sites[i];
      if (a && b) links += 'M' + a + 'L' + b;
      if (b) pins += 'M' + b + 'h0';
    }
    if (pose.prop) {
      const { joint, axis, length } = pose.prop;
      const tip = project(pose.joints[joint].p.clone().addScaledVector(axis, length));
      if (sites[joint] && tip) links += 'M' + sites[joint] + 'L' + tip;
    }
    // Preserve both actual poses. Only the direction glyph has a fixed screen length.
    let arrow = '';
    const vector = this.#reference.vector;
    if (vector) {
      const start = sites[vector.joint],
        end = project(vector.end);
      if (start && end) {
        const [u, v] = start.split(',').map(Number);
        const [a, b] = end.split(',').map(Number);
        const norm = Math.hypot(a - u, b - v);
        if (norm > 1e-5) {
          const dx = (a - u) / norm,
            dy = (b - v) / norm;
          const tip = Math.max(norm, 38);
          const p = (s, t = 0) => u + s * dx - t * dy + ',' + (v + s * dy + t * dx);
          arrow = 'M' + p(0) + 'L' + p(tip) + 'M' + p(tip - 9, -5) + 'L' + p(tip) + 'L' + p(tip - 9, 5);
        }
      }
    }
    this.#ghost.children[1].setAttribute('d', arrow);
    this.#ghost.firstElementChild.setAttribute('d', links);
    this.#ghost.lastElementChild.setAttribute('d', pins);
  }

  pose(pose, phase, travel, selected, walked, muscle) {
    const { joints, prop } = pose;
    const dx = pose.travel * phase;
    this.#figure.position.x = travel ? dx : 0;
    this.#grid.material.uniforms.shift.value = travel ? 0 : dx + walked;
    this.#shadow.position.x = this.#figure.position.x + (joints[0].p.x + joints[2].p.x) * 0.5;
    this.#shadow.position.z = (joints[0].p.z + joints[2].p.z) * 0.5;
    this.#landing?.update(walked, this.#shadow);
    if (selected !== this.#selected) {
      this.#selected = selected;
      if (this.#selection === null) this.#highlight();
    }
    joints.forEach((j, i) => this.#nodes[i].update(j, joints[j.parent], joints[this.#look]));
    if (prop) {
      this.#item.position.copy(joints[prop.joint].p);
      this.#item.quaternion.setFromUnitVectors(up, prop.axis);
    }
    this.#route.toggleAttribute('hidden', !muscle);
    if (muscle) {
      for (const { key, point, marker } of this.#sites) {
        const { joint, fraction } = muscle[key];
        marker.toggleAttribute('hidden', joint < 0);
        if (joint < 0) continue;
        const child = joints[joint];
        point.lerpVectors(joints[child.parent].p, child.p, fraction).add(this.#figure.position);
      }
    }
    this.#dirty = true;
  }

  // The inspector's cable is visible through the skeleton. Project the fixed
  // attachment sites after camera updates so orbit and zoom keep them aligned.
  #drawRoute() {
    if (this.#route.hasAttribute('hidden')) return;
    const { clientWidth, clientHeight } = this.#renderer.domElement;
    let points = '';
    for (const { point, marker } of this.#sites) {
      if (marker.hasAttribute('hidden')) continue;
      const p = this.#projection.copy(point).project(this.#camera);
      if (p.z < -1 || p.z > 1) {
        this.#route.style.visibility = 'hidden';
        return;
      }
      const x = (1 + p.x) * clientWidth * 0.5;
      const y = (1 - p.y) * clientHeight * 0.5;
      marker.setAttribute('cx', x);
      marker.setAttribute('cy', y);
      points += x + ',' + y + ' ';
    }
    this.#route.style.visibility = '';
    for (const path of this.#route.querySelectorAll('polyline')) path.setAttribute('points', points);
  }

  render() {
    if (!this.#dirty) return;
    const inverse = this.#camera.quaternion.clone().invert();
    for (const { unit, g } of this.#axes) {
      const v = unit.clone().applyQuaternion(inverse);
      g.firstChild.setAttribute('x2', v.x * 21);
      g.firstChild.setAttribute('y2', -v.y * 21);
      g.lastChild.setAttribute('x', v.x * 29);
      g.lastChild.setAttribute('y', 3 - v.y * 29);
    }
    this.#renderer.render(this.#scene, this.#camera);
    const canvas = this.#renderer.domElement;
    this.#drawGuides?.(this.#camera, canvas.clientWidth, canvas.clientHeight);
    this.#drawGhost();
    this.#drawRoute();
    this.#dirty = false;
  }

  dispose() {
    this.#resize.disconnect();
    this.#controls.dispose();
    this.#shapes.dispose();
    this.#landing?.dispose();
    for (const mesh of [this.#shadow, this.#grid]) {
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
    this.#renderer.dispose();
  }
}
