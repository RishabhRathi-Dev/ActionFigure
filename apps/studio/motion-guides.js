import { Matrix4, Vector3 } from 'three';
import { defaults, plantedJoint } from './core.js';
import { massMotion, pressureGuide } from './weight-guide.js';
import { supportHull } from './pose-balance.js';
import { contactSource, clipSupportHull } from './clip-contacts.js';
import { autoController } from './auto-pose.js';
import { flightSteps, jointPaths, massPath, onionNeighbors, pathHit, pathTicks } from './motion-path.js';
import { poseSteps } from './pose-timing.js';
import { jumpMoments } from './jump-phases.js';
import { createJumpArc } from './jump-arc.js';
import { secondaryControls } from './secondary-controls.js';
import { createSelfContact } from './self-contact.js';
import { createBoneToolbar } from './bone-toolbar.js';
import { drawPathHandles, pathControls } from './path-controls.js';
import { brushWindow } from './path-brush.js';
import { timingClock, spacingTrace } from './path-spacing.js';
import { createContactControls } from './contact-controls.js';

const svg = (name) => document.createElementNS('http://www.w3.org/2000/svg', name);
// Carry the selected overlays between capture, playback and Studio.
export const preferences = new Map();
const coords = (p) => p.x + ',' + p.y;
const point = (p) => (p ? 'M' + coords(p) + 'h0' : '');
const link = (a, b) => (a && b ? 'M' + coords(a) + 'L' + coords(b) : '');

function stroke(parent, name) {
  const path = svg('path');
  path.setAttribute('class', name);
  parent.append(path);
  return (d) => path.setAttribute('d', d);
}

// The arrow points along the projected velocity. Limit its screen length
// on fast leaps and while zoomed into a small character.
function arrow(a, b) {
  if (!a || !b) return '';
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 11) return '';
  const u = dx / length,
    v = dy / length;
  const x = a.x + Math.min(84, length) * u,
    y = a.y + Math.min(84, length) * v;
  const wing = (s) => coords({ x: x - 6 * u + s * v, y: y - 6 * v - s * u });
  const end = coords({ x, y });
  return 'M' + coords(a) + 'L' + end + 'M' + wing(-4) + 'L' + end + 'L' + wing(4);
}

function trace(parent, data) {
  const group = svg('g');
  parent.append(group);
  group.style.color = data.color;
  if (data.joint !== undefined) group.dataset.joint = data.joint;
  if (data.peer) group.classList.add('peerPath');
  if (data.mass) group.classList.add('massPath');
  const line = stroke(group, 'arcLine');
  const spacing = data.timing && spacingTrace(group);
  const dots = stroke(group, 'arcDots');
  const diamonds = stroke(group, 'arcKeys');
  const markers = data.editable && svg('g');
  if (markers) group.append(markers);
  return {
    ...data,
    spacingTrace: spacing,
    screen: [],
    draw(project, step) {
      this.screen = this.points.map((p) => project(p));
      let d = '',
        ticks = '',
        keys = '';
      this.screen.forEach((p, i, points) => {
        if (!p) return;
        const linked = points[i - 1] && (!this.timing || this.timing.connected(this.first + i));
        d += (linked ? 'L' : 'M') + coords(p);
        if (this.ticks.has(i)) ticks += point(p);
        if (this.steps?.has(i)) keys += 'M' + coords(p) + 'm0 -5 5 5 -5 5 -5 -5z';
      });
      this.d = d;
      line(d);
      if (spacing) spacing(this);
      dots(ticks);
      diamonds(keys);
      if (markers) drawPathHandles(markers, this, step);
    },
    updatePlayhead(step) {
      if (markers && this.markerStep !== step) drawPathHandles(markers, this, step);
    },
  };
}

function skeleton(frame, dx, project) {
  const sites = frame.joints.map((joint) => project(joint.p, dx));
  let path = '';
  for (const [i, joint] of frame.joints.entries()) path += link(sites[joint.parent], sites[i]);
  if (frame.prop) {
    const { joint, axis, length } = frame.prop;
    const tip = frame.joints[joint].p.clone().addScaledVector(axis, length);
    path += link(sites[joint], project(tip, dx));
  }
  return path;
}

// A second projection makes depth editable without changing the shot.
// Keep the same scale and origin throughout a gesture, including in Follow.
function createPlan(el) {
  const panel = el('placement');
  if (!panel) return;
  const pad = el('posePad');
  let x, z, scale;
  return (pose, index, mass, region, dx, selected) => {
    panel.hidden = index < 0;
    if (panel.hidden) return;
    const target = pose.joints[index].p;
    const peers = selected.filter((i) => i !== index).map((i) => pose.joints[i].p);
    const feet = pose.joints.flatMap((j, i) => (j.foot ? [[j.p, pose.joints[i + 1].p]] : []));
    if (!pad.hasAttribute('data-drag')) {
      const points = [pose.joints[0].p, target, ...peers, ...feet.flat()];
      const range = (axis) => {
        const v = points.map((p) => p[axis]);
        const low = Math.min(...v),
          high = Math.max(...v);
        return [(low + high) / 2, high - low];
      };
      const [cx, width] = range('x'),
        [cz, height] = range('z');
      x = cx;
      z = cz;
      scale = Math.min(174 / width, 84 / height, 160);
      pad.dataset.scale = scale;
    }
    const project = (p, shift = 0) => ({ x: 120 + (p.x + shift - x) * scale, y: 63 + (p.z - z) * scale });
    el('planBody').setAttribute('d', skeleton(pose, 0, project));
    el('planFeet').setAttribute('d', feet.map(([a, b]) => link(project(a), project(b))).join(''));
    const polygon = region.map((p) => coords(project(p, dx)));
    el('planStance').setAttribute(
      'd',
      polygon.length ? 'M' + polygon.join('L') + (polygon.length === 1 ? 'h0' : 'Z') : '',
    );
    el('planWeight').setAttribute('d', mass ? point(project(mass)) : '');
    el('planPeers').setAttribute('d', peers.map((p) => point(project(p))).join(''));
    const dot = project(target);
    el('planTarget').setAttribute('cx', dot.x);
    el('planTarget').setAttribute('cy', dot.y);
    el('planDot').setAttribute('d', point(dot));
  };
}

export function createMotionGuides(el, seek, redraw, idFor = (id) => id) {
  const tools = el('motionTools');
  const plan = createPlan(el);
  tools.classList.add('motionTools');
  const layer = svg('svg');
  layer.id = idFor('motionGuides');
  layer.classList.add('motionGuides');
  layer.setAttribute('aria-hidden', 'true');
  el('view').after(layer);
  const previous = stroke(layer, 'previousPose');
  const next = stroke(layer, 'nextPose');
  const onionLabels = ['previous', 'next'].map((side) => {
    const label = svg('text');
    label.setAttribute('class', 'onionLabel ' + side);
    layer.append(label);
    return label;
  });
  const beforeWeight = stroke(layer, 'weightBefore');
  const traces = svg('g');
  layer.append(traces);
  const trajectory = stroke(layer, 'jumpTrajectory');
  const support = stroke(layer, 'weightSupport');
  const bearing = stroke(layer, 'weightShift');
  const limit = stroke(layer, 'reachLimit');
  const plumb = stroke(layer, 'weightLine');
  const footprint = stroke(layer, 'weightFoot');
  const velocityArrow = stroke(layer, 'weightVelocity');
  const pressureGap = stroke(layer, 'pressureGap');
  const pressureMark = stroke(layer, 'pressurePoint');
  const speedReadout = el('massSpeed'),
    pressureReadout = el('pressureDistance');
  let motion, pressure, blending;
  const centre = stroke(layer, 'weightCentre');
  const centreDot = stroke(layer, 'weightDot');
  const handles = svg('g');
  layer.append(handles);
  const overlaps = stroke(layer, 'selfOverlap');
  const moments = document.createElement('div');
  moments.id = idFor('flightSteps');
  moments.className = 'jumpMoments';
  moments.setAttribute('role', 'group');
  moments.setAttribute('aria-label', 'Jump poses');
  moments.hidden = true;
  tools.after(moments);
  const arc = createJumpArc(moments);
  const toolbar = createBoneToolbar(tools, idFor);
  const editor = pathControls(layer, el('view'), toolbar, idFor, seek);
  const contacts = createContactControls(tools, idFor, seek, redraw);
  const pencil = toolbar.editPaths;
  const timer = toolbar.timePaths;
  const timing = () => timer.getAttribute('aria-pressed') === 'true';
  const editingPaths = () => timing() || pencil.getAttribute('aria-pressed') === 'true';
  function chooseTool(button) {
    if (!bank) return;
    const on = button.getAttribute('aria-pressed') !== 'true';
    pencil.setAttribute('aria-pressed', button === pencil && on);
    timer.setAttribute('aria-pressed', button === timer && on);
    preferences.set('editPaths', pencil.getAttribute('aria-pressed'));
    preferences.set('timePaths', timer.getAttribute('aria-pressed'));
    rebuild();
    if (clipView) clipView.show();
    else redraw();
  }
  pencil.onclick = () => chooseTool(pencil);
  timer.onclick = () => chooseTool(timer);
  editor.spacing.pick((e) => {
    if (timer.hidden || !timing() || blending) return;
    return editTarget(e);
  });
  toolbar.bindWheel(el('view'));
  toolbar.bindWheel(layer);
  let selectedBones = [];
  let selectionChanged = false;
  function selection(view, indices, joints, collapse, stepChain) {
    view.selection(indices);
    const group = indices ?? [];
    if (group.length !== selectedBones.length || group.some((i, k) => i !== selectedBones[k])) {
      selectionChanged = group.length > 1 || selectedBones.length > 1;
      selectedBones = group.slice();
    }
    const many = selectedBones.length > 1;
    if (!secondary.active()) toolbar.show(selectedBones, joints, collapse, stepChain);
    if (idFor('view') === 'view') {
      const heading = el('boneHeading');
      const text = many ? selectedBones.length + ' selected · Active bone' : 'Selected bone';
      if (heading.textContent !== text) heading.textContent = text;
    }
  }

  let bank, focus, take, roles, mass, paths, weight, pose, phase, step, enabled, drag, clipView;
  function toggle(id, label, hint, icon, on) {
    const button = document.createElement('button');
    button.id = idFor(id);
    button.dataset.tool = id;
    button.title = hint;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', on);
    button.innerHTML =
      '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"><path d="' +
      icon +
      '"/></svg><span>' +
      label +
      '</span>';
    button.onclick = () => {
      if (!bank) return;
      button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') !== 'true');
      if (id === 'autoPose' || id === 'reach')
        el(id === 'reach' ? 'autoPose' : 'reach').setAttribute('aria-pressed', 'false');
      for (const tool of tools.children)
        if (!['autoPhysics', 'secondary'].includes(tool.dataset.tool))
          preferences.set(tool.dataset.tool, tool.getAttribute('aria-pressed'));
      rebuild();
      if (clipView) clipView.show();
      else redraw();
    };
    tools.append(button);
    // A pending simulation temporarily disables interaction. Rebuild
    // the chosen handles before the first solved pose is displayed.
    return () => button.getAttribute('aria-pressed') === 'true';
  }
  const autoPose = toggle(
    'autoPose',
    'Auto pose',
    'Drag selected rings together. Lift the gold pelvis ring or all feet to jump. Pull the pelvis down to crouch.',
    'M15 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M3 7l9 2 8-4 M12 9l-2 6-5 6 M10 15l6 1 3 5',
    true,
  );
  toggle(
    'autoPhysics',
    'Auto physics',
    'Ease momentum, shift weight and plant feet between key poses on an editable copy.',
    'M2 17Q8 -6 15 17Q19 7 22 17M2 21h20M11 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    false,
  );
  toggle(
    'secondary',
    'Secondary',
    'Secondary motion',
    'M3 5Q15 3 15 13T21 20M3 10q6-1 7 5t5 6M5 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M23 20a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    false,
  );
  const secondary = secondaryControls(tools, layer, el('secondary'), idFor, redraw, toolbar);
  const showPaths = toggle(
    'paths',
    'Paths',
    'Drag a dot or selected trail to pose. Click to seek. Turn off the pencil to scrub.',
    'M3 18C6 18 6 6 12 6S18 18 21 18 M3 17v2m18-2v2M10 4h4v4h-4z',
    true,
  );
  const showWeight = toggle(
    'weight',
    'Weight',
    'Drag the gold trail to shift weight. Choose the clock to retime it. The arrow shows velocity and the diamond estimates pressure.',
    'M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
    false,
  );
  const showContacts = toggle(
    'contacts',
    'Contacts',
    'Plan footsteps. Draw a route for automatic steps or use + and − for individual steps. Drag a footprint to move it or the gold handle to turn it.',
    'M4 21h16M7 4v12m-4-4 4 4 4-4M17 16V4m-4 4 4-4 4 4',
    false,
  );
  const showOnions = toggle(
    'onions',
    'Onion skin',
    'See the previous key in amber and the next in mint. Without a key, look 0.2 seconds away.',
    'M6 6H3v12h3 M10 4H7v16h3 M11 3h10v18H11z',
    false,
  );
  const reach = toggle(
    'reach',
    'Reach',
    'Drag a wrist or ankle ring to bend two bones together.',
    'M5 18 10 6l9 5 M8 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    false,
  );
  let targets = [],
    free = false,
    currentMass;
  const projection = new Matrix4(),
    projected = new Matrix4();
  let projectedWidth = 0,
    projectedHeight = 0,
    projectedShift = 0;
  let clock, columns;

  function rebuild() {
    editor.hover(null);
    selectionChanged = false;
    projectedWidth = 0;
    traces.replaceChildren();
    paths = [];
    weight = null;
    targets = [];
    handles.replaceChildren();
    const { joints } = bank[0];
    // The solve already includes any draft rotations. A new edit on the
    // solved samples starts with independent, empty correction tracks.
    const constraints = bank[0].stats ? { keys: [] } : take;
    const role = (i) => roles?.[i] ?? joints[i]?.name;
    free = false;
    joints.forEach(({ parent }, i) => {
      // Only the original rig chain qualifies. Renaming a branch to
      // "wrist" in the designer must not turn it into an IK controller.
      const root = joints[parent]?.parent;
      const chain = [root, parent, i].map((j) => role(j)?.split(' ').at(-1)).join(' ');
      const limb =
        (chain === 'shoulder elbow wrist' || chain === 'hip knee ankle') &&
        !plantedJoint(constraints, joints, i);
      free ||= limb;
      if (!(autoPose() ? i === 0 || autoController(joints, roles, i) : limb)) return;
      if (joints[i].foot && constraints.keys.some((k) => !k.offset && k.joint >= i - 2 && k.joint <= i))
        return;
      const ring = svg('circle');
      ring.setAttribute('class', autoPose() ? 'autoHandle' : 'reachHandle');
      if (i === 0) ring.classList.add('bodyHandle');
      ring.setAttribute('r', autoPose() ? 9 : 10);
      ring.dataset.joint = i;
      handles.append(ring);
      targets.push({ ring, i });
    });
    el('reach').title = free
      ? 'Drag a wrist or ankle ring to bend two bones together.'
      : 'No free limbs. Turn off Plant feet to pose a support.';
    const ticks = pathTicks(bank.length, clipView?.times, clipView?.first);
    // Every trajectory is a different handle for the same body clock.
    const time =
      !showContacts() && timing() && ((showPaths() && focus >= 0) || (mass && showWeight()))
        ? timingClock(clock, clipView?.source, take.review?.lock)
        : null;
    if (showPaths() && !showContacts()) {
      const boneTime = focus >= 0 ? time : null;
      const group =
        autoPose() && focus > 0 && selectedBones.includes(focus) && targets.some((t) => t.i === focus)
          ? targets.map((t) => t.i).filter((i) => i > 0 && selectedBones.includes(i))
          : [];
      paths = jointPaths(bank, take.travel, focus, roles, group).map((path) => {
        const i = path.joint;
        const wrist =
          autoPose() && autoController(joints, roles, i) && !joints[i].foot && roles?.[i] !== 'Custom'
            ? joints[i].parent
            : -1;
        const steps = new Set(
          constraints.keys.filter((key) => key.joint === i || key.joint === wrist).map((key) => key.step),
        );
        // Timing moves complete samples, so a traced elbow, tail or
        // custom attachment works even without an IK controller.
        const editable =
          !!boneTime || (autoPose() && !timing() && editingPaths() && targets.some((t) => t.i === i));
        const feet = (group.length ? group : [i]).filter((n) => joints[n].foot);
        const markers = new Set(jumps.map((jump) => jump.apex - (clipView?.first ?? 0)));
        for (const i of ticks) markers.add(i);
        if (clock.cyclic) {
          markers.delete(bank.length - 1);
          if (take.travel) markers.add(bank.length - 2);
        }
        return trace(traces, {
          ...path,
          ticks: markers,
          steps,
          editable,
          selected: focus >= 0,
          first: clipView?.first ?? 0,
          frameOffset: clipView ? 1 : 0,
          count: clock.count,
          timing: boneTime,
          window:
            editable &&
            (boneTime?.window ??
              brushWindow(
                clock,
                bank,
                clipView?.keys ?? constraints.keys,
                feet,
                i === 0 || feet.length ? jumps : null,
                clipView?.source,
                take.review?.lock,
              )),
        });
      });
    }
    if (mass && showWeight()) {
      weight = trace(traces, {
        mass: true,
        label: time ? 'Weight' : 'Centre of mass',
        color: 'var(--weight)',
        points: mass.points,
        ticks,
        timing: time,
        editable: !!time,
        selected: true,
        steps: new Set(),
        first: clock.first,
        count: clock.count,
        frameOffset: clipView ? 1 : 0,
        window:
          time?.window ??
          brushWindow(
            clock,
            bank,
            clipView?.keys ?? constraints.keys,
            [],
            jumps,
            clipView?.source,
            take.review?.lock,
          ),
      });
      paths.push(weight);
    }
  }

  let jumps = [],
    displayed,
    profile,
    beginEdit;
  arc.bind(() => profile && beginEdit(profile));
  // Always measure the three anchors in world coordinates, independent
  // of Follow, timeline zoom and the 181-frame viewport cache.
  function profileFor(jump) {
    const period = bank.length - 1;
    const { apex } = jump;
    const a = jump.takeoff - (!clipView && jump.takeoff > apex ? period : 0);
    const b = jump.landing + (!clipView && jump.landing < apex ? period : 0);
    const sample = (i) => {
      if (clipView) return clipView.evaluator.pose(i).joints[0].p;
      const row = bank[pose.stats ? i : (i + period) % period];
      const p = row.joints[0].p.clone();
      if (take.travel || pose.stats) p.x += row.travel * (i / period);
      return p;
    };
    const start = sample(a),
      peak = sample(apex),
      end = sample(b);
    const time = (i) => (clipView ? clipView.times[i] : i);
    const points = [];
    for (const [lo, hi] of [
      [a, apex],
      [apex, b],
    ]) {
      const n = Math.min(40, hi - lo);
      for (let k = 0; k < n; ++k) points.push(sample(lo + Math.round(((hi - lo) * k) / n)));
    }
    points.push(end);
    return {
      jump,
      start,
      peak,
      end,
      points,
      last: clipView ? clipView.times.length - 1 : pose.stats ? period : undefined,
      fraction: (time(apex) - time(a)) / (time(b) - time(a)),
      startY: start.y,
      endY: end.y,
      height: peak.y - (start.y + end.y) / 2,
      range: end.x - start.x,
    };
  }
  function showMoments(current) {
    const distance = (j) => {
      const d = Math.abs(current - j.apex);
      return clipView || pose.stats ? d : Math.min(d, bank.length - 1 - d);
    };
    const nearest = jumps.reduce((best, j) => (!best || distance(j) < distance(best) ? j : best), null);
    if (nearest !== displayed) {
      displayed = nearest;
      moments.replaceChildren();
      for (const [name, i] of Object.entries(nearest ?? {})) {
        const button = document.createElement('button');
        button.textContent = name[0].toUpperCase() + name.slice(1);
        button.title = 'Go to ' + name + (clipView ? ' · frame ' + (i + 1) : ' · step ' + i);
        button.dataset.step = i;
        button.onclick = () => seek(i);
        moments.append(button);
      }
    }
    for (const button of moments.children)
      button.setAttribute('aria-current', Number(button.dataset.step) === current);
  }

  function refresh(core, frames, active, selected, labels, trial, clipKeys, view) {
    clipView = view;
    for (const [tool, state] of preferences) el(tool).setAttribute('aria-pressed', state);
    if (bank !== frames) {
      columns =
        trial || frames[0].stats ? [] : poseSteps((clipKeys ?? active.keys).filter((k) => !k.contact));
      clock = {
        times: clipView?.times,
        poseTimes: clipView?.source.poseTimes,
        count: clipView?.count ?? frames.length,
        duration: clipView?.duration ?? frames[0].duration / (trial ? 1 : active.speed),
        cyclic: !clipView && !trial && !frames[0].stats,
        first: clipView?.first ?? 0,
        travel: clipView ? 0 : frames[0].travel,
        inPlace: !active.travel,
      };
      mass = massPath(core, frames, active.travel);
      el('weight').disabled = !mass;
      const flight = trial?.movement && flightSteps(frames);
      jumps = flight
        ? [flight]
        : trial
          ? []
          : jumpMoments(clipKeys ?? active.keys, frames[0].joints, !clipKeys);
    }
    bank = frames;
    focus = selected;
    take = active;
    roles = labels;
    rebuild();
    return mass?.points;
  }

  // Bound guide work independently of recording length. Viewport positions
  // follow the camera, while contact tests stay in original world space.
  function showClip(core, clip, frame, dx, render, preview = false) {
    const { source, evaluator, follow, step: i, keys } = clip;
    const joint = clip.selection?.active ?? clip.joint;
    if (
      clipView?.evaluator !== evaluator ||
      follow !== clipView.follow ||
      joint !== focus ||
      // Keep the velocity window in the bank until a real clip boundary.
      (clipView.first > 0 && i < clipView.first + 12) ||
      (clipView.first + bank.length < source.count && i >= clipView.first + bank.length - 12)
    ) {
      const first = Math.max(0, Math.min(i - 90, source.count - 181));
      // Keep every guide in world space. Follow shifts the entire trail by
      // the current pelvis, so planted feet and forward travel stay visible.
      const samples = Array.from({ length: Math.min(181, source.count) }, (_, n) =>
        evaluator.pose(first + n),
      );
      const local = keys.filter((k) => !k.contact).map((k) => ({ ...k, step: k.step - first }));
      const view = {
        source,
        keys,
        evaluator,
        follow,
        first,
        times: source.times,
        count: source.count,
        duration: source.rig.duration,
        ghosts: [],
        show: render,
        contacts: createSelfContact(source),
      };
      refresh(
        core,
        samples,
        { ...source.take, travel: false, keys: local },
        joint,
        source.roles,
        null,
        keys,
        view,
      );
    }
    // Compare both mass paths in the same camera frame. Keep only the
    // visible neighborhood even when the capture contains hours of samples.
    if (weight && !clipView.before && clip.authored && (clip.resolved ?? source.resolved)?.autoPhysics) {
      clipView.before = bank.map((_, n) => mass.sample(clip.authored.pose(clipView.first + n), 0));
      projectedWidth = 0;
    }
    clipView.dx = dx;
    clipView.hits = [];
    if (weight) {
      const row = new Float32Array(frame.joints.length * 3);
      for (const [j, b] of frame.joints.entries()) b.p.toArray(row, 3 * j);
      clipView.hits = clipView.contacts(row).filter((h) => h.depth > 0.001);
    }
    clipView.secondary = clip.model ? clip.model.settings.secondary : source.resolved?.secondary;
    clipView.region = source.track?.positions
      ? clipSupportHull(contactSource(clip), i, frame)
      : supportHull(frame);
    if (follow) for (const j of frame.joints) j.p.x -= dx;
    show(frame, i / (source.count - 1), i - clipView.first, false, false, preview);
    const auto = clip.model
      ? clip.model.solve && clip.model.settings.autoPhysics
      : source.resolved?.autoPhysics;
    el('autoPhysics').setAttribute('aria-pressed', contacts.solving() || !!auto);
  }

  let massEditable = false;
  function show(frame, position, i, editing, physics, preview = false) {
    if (selectionChanged) rebuild();
    pose = frame;
    phase = position;
    step = i;
    blending = preview;
    enabled = !editing;
    const waiting = physics && !frame.stats;
    const feet = enabled && !waiting && !secondary.active() && !blending && showContacts();
    el('contacts').disabled = waiting || secondary.active() || blending;
    contacts.show(feet, bank, clock, clipView, focus, step + clock.first);
    const bonePath = showPaths() && focus >= 0;
    toolbar.showClock(!feet && enabled && !waiting && !secondary.active() && (bonePath || !!weight));
    pencil.hidden = timer.hidden || !bonePath || !autoPose() || !targets.some((t) => t.i === focus);
    massEditable =
      !!weight &&
      !feet &&
      enabled &&
      !waiting &&
      !blending &&
      !secondary.active() &&
      (timer.hidden || !timing());
    const activePath = paths.find((p) => p.editable && p.joint === focus) ?? (weight?.timing && weight);
    editor.show(drag?.mass ? weight : !timer.hidden && activePath, step);
    currentMass = mass?.sample(frame, position);
    el('massHeight').textContent = currentMass ? currentMass.y.toFixed(3) + ' m' : 'Unavailable';
    motion = currentMass && !waiting && !preview ? massMotion(mass.points, step, clock) : null;
    pressure =
      motion &&
      pressureGuide(
        currentMass,
        motion.acceleration,
        clipView?.region ?? supportHull(frame),
        clipView ? -clipView.dx : take.travel ? position * frame.travel : 0,
        take.physics?.gravity ?? defaults.gravity,
        frame.stats,
      );
    if (speedReadout) speedReadout.textContent = motion ? motion.velocity.length().toFixed(2) + ' m/s' : '—';
    if (pressureReadout)
      pressureReadout.textContent = pressure
        ? pressure.gap < 0.001
          ? 'Inside'
          : (pressure.gap * 100).toFixed(1) + ' cm'
        : '—';
    if (enabled) {
      const hint = el('viewfoot').firstElementChild.lastChild;
      const message = feet
        ? contacts.reshaping()
          ? 'Bend the path  ·  Scroll for range  ·  Release to apply  ·  Esc cancels'
          : contacts.drawing()
            ? 'Draw on the floor from the ring  ·  Scroll for stride  ·  Release to apply  ·  Esc cancels'
            : contacts.hasRoute()
              ? 'Drag violet points to bend the path  ·  Square moves the end  ·  Scroll during a drag for range'
              : 'Draw a route  ·  + Add step   − Remove  ·  Drag footprints to move or gold to turn'
        : blending
          ? 'Amber shows the earlier pose  ·  Mint shows the later pose  ·  Enter to key  ·  Esc to cancel'
          : drag?.mass
            ? (drag.limited ? 'Reach limit  ·  ' : '') +
              (drag.flight ? 'Shaping flight' : drag.supported ? 'Keeping feet planted' : 'Shifting weight') +
              '  ·  Scroll for falloff  ·  Esc cancels'
            : massEditable && !drag
              ? 'Drag the gold trail to shift weight  ·  Choose the clock to retime it'
              : (!pencil.hidden || (!timer.hidden && timing())) && !drag
                ? !editingPaths()
                  ? 'Drag to scrub  ·  Pencil to pose  ·  Clock to retime'
                  : timing()
                    ? 'Slide a dot along the trail  ·  Mint speeds up  ·  Gold slows down  ·  Scroll to resize'
                    : focus === 0
                      ? 'Drag violet to move the hips  ·  Lift the gold ring to jump'
                      : 'Drag the trail to pose  ·  Scroll while dragging to adjust falloff  ·  Click to seek'
                : weight && !drag && !secondary.active() && !clipView?.hits.length
                  ? 'Gold arrow shows velocity  ·  Diamond estimates pressure  ·  Coral marks gaps'
                  : physics
                    ? !waiting && (reach() || autoPose())
                      ? 'Drag a ring to edit a copy  ·  Click a bone to trace its path'
                      : 'Click a bone to trace its path  ·  Drag a path to scrub'
                    : drag
                      ? (drag.limited ? 'Reach limit  ·  ' : '') +
                        (drag.flight
                          ? 'In flight  ·  Drag to adjust jump height'
                          : drag.supported
                            ? 'Gold shows weight shift  ·  Mint shows support'
                            : 'No other planted support')
                      : secondary.active()
                        ? 'Choose a bone  ·  Mint bends with momentum  ·  Grey stays rigid'
                        : clipView?.hits.length
                          ? 'Coral rings show overlapping bones  ·  Gold shows the centre of mass'
                          : auto(0) && focus === 0
                            ? 'Lift the pelvis to jump  ·  Pull down to crouch'
                            : autoGroup().length > 1
                              ? 'Drag a selected ring to move the group  ·  Esc keeps one'
                              : selectedBones.length > 1
                                ? 'Ctrl + scroll adjusts the chain  ·  Shift-click toggles a bone  ·  Esc keeps one'
                                : weight && clipView?.before
                                  ? 'Gold shows weight after Auto physics  ·  The dashed line shows the original path'
                                  : autoPose()
                                    ? 'Drag mint rings to pose  ·  Lift gold to jump  ·  Shift-click to select more'
                                    : reach()
                                      ? 'Drag a ring to reach  ·  Shift-drag a diamond to move the paired keys'
                                      : 'Drag a bone to pose  ·  Drag empty space to orbit  ·  Scroll to zoom';
      if (hint.textContent !== message) hint.textContent = message;
    }
    tools.hidden = !enabled;
    showMoments(i + (clipView?.first ?? 0));
    moments.hidden = feet || !enabled || !moments.childElementCount;
    if (!beginEdit || moments.hidden || waiting) profile = null;
    else if (profile?.jump !== displayed) profile = profileFor(displayed);
    arc.show(profile);
    el('reach').disabled = waiting || !free;
    el('autoPose').disabled = waiting;
    el('autoPhysics').disabled = waiting;
    secondary.set({ rig: bank[0], roles, take }, clipView?.secondary, focus, selectedBones);
    if (waiting) el('secondary').disabled = true;
    if (!clipView) el('autoPhysics').setAttribute('aria-pressed', contacts.solving());
    handles.toggleAttribute('hidden', feet || waiting || (!autoPose() && !reach()));
    if (plan) {
      const joint =
        !physics && selectedBones.includes(focus) && !el('pose').hidden && auto(focus) ? focus : -1;
      const mass =
        currentMass && take.travel
          ? currentMass.clone().setX(currentMass.x - pose.travel * phase)
          : currentMass;
      plan(
        frame,
        joint,
        mass,
        joint < 0 ? [] : (clipView?.region ?? supportHull(frame)),
        -(clipView?.dx ?? 0),
        autoGroup(),
      );
    }
    layer.toggleAttribute(
      'hidden',
      !enabled ||
        (!profile &&
          !feet &&
          !secondary.active() &&
          !paths.length &&
          !showOnions() &&
          !blending &&
          handles.hasAttribute('hidden')),
    );
  }

  // Project from the same camera and playhead as the WebGL figure. Motion
  // guides never enter the picking mesh, the simulation or the bake.
  const v = new Vector3();
  function draw(camera, width, height) {
    if (layer.hasAttribute('hidden')) return;
    function project(p, dx = 0) {
      v.copy(p);
      v.x += dx;
      v.project(camera);
      if (!(v.z >= -1 && v.z <= 1)) return null;
      return { x: Math.round((1 + v.x) * width * 5) / 10, y: Math.round((1 - v.y) * height * 5) / 10 };
    }
    const shift = clipView ? -clipView.dx : 0;
    const first = clipView?.first ?? 0;
    const neighbors = blending || showOnions() ? onionNeighbors(clock, first + step, columns) : [];
    let priorLabel;
    const neighbor = (side) => {
      const label = onionLabels[side];
      const ghost = neighbors[side];
      if (!ghost) {
        label.textContent = '';
        return '';
      }
      // Keep at most two extra poses for keys beyond the 181-sample
      // trace. Orbiting the camera should never run the pose solver.
      let sample = bank[ghost.index - first];
      if (!sample) {
        const { ghosts, evaluator } = clipView;
        if (ghosts[side]?.index !== ghost.index)
          ghosts[side] = { index: ghost.index, sample: evaluator.pose(ghost.index) };
        sample = ghosts[side].sample;
      }
      const offset = take.travel ? (ghost.unwrapped * sample.travel) / (bank.length - 1) : shift;
      let top;
      const outline = skeleton(sample, offset, (p, dx) => {
        const q = project(p, dx);
        if (q && q.x >= 0 && q.x <= width && q.y >= 0 && q.y <= height && (!top || q.y < top.y)) top = q;
        return q;
      });
      if (top) {
        // On portrait stages the camera controls fill the top row.
        // Keep the two labels in the lane between the side toolbars.
        const compact = width < 520 && height > 240;
        const inset = compact ? Math.min(116, width / 2) : 45;
        const x = Math.max(inset, Math.min(width - inset, top.x + (side ? 46 : -46)));
        let y = Math.max(compact ? 66 : 24, top.y - 12);
        if (priorLabel && Math.abs(x - priorLabel.x) < 90 && Math.abs(y - priorLabel.y) < 18)
          y = priorLabel.y + 18;
        priorLabel = { x, y };
        label.setAttribute('x', x);
        label.setAttribute('y', y);
        const frame = (ghost.keyed ? 'Key ' : '') + (ghost.index + (clipView ? 1 : 0));
        label.textContent = side ? frame + ' ›' : '‹ ' + frame;
      } else label.textContent = '';
      return outline;
    };
    previous(neighbor(0));
    next(neighbor(1));
    let flight = '';
    if (profile) {
      const cycle = take.travel && !clipView ? Math.round(phase - profile.jump.apex / (bank.length - 1)) : 0;
      const shift = clipView
        ? -clipView.dx
        : pose.stats
          ? take.travel
            ? 0
            : -phase * pose.travel
          : cycle * pose.travel;
      let pen = 'M';
      for (const p of profile.points) {
        const here = project(p, shift);
        if (here) flight += pen + coords(here);
        pen = here ? 'L' : 'M';
      }
    }
    trajectory(flight);
    // A five-cycle trial can have thousands of samples. Moving the
    // playhead alone never changes their projected paths.
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (
      projectedWidth !== width ||
      projectedHeight !== height ||
      projectedShift !== shift ||
      !projected.equals(projection)
    ) {
      editor.hover(null);
      for (const path of paths) {
        path.shift = -shift;
        path.draw((p) => project(p, shift), step);
      }
      editor.spacing.project(weight);
      let d = '',
        pen = 'M';
      if (weight && clipView?.before)
        for (const sample of clipView.before) {
          const p = project(sample, shift);
          if (p) d += pen + coords(p);
          pen = p ? 'L' : 'M';
        }
      beforeWeight(d);
      projectedWidth = width;
      projectedHeight = height;
      projectedShift = shift;
      projected.copy(projection);
    } else if (weight?.timing && !editor.spacing.active()) weight.updatePlayhead(step);
    const dx = take.travel ? pose.travel * phase : 0;
    contacts.draw(pose, dx, project, width, height, camera);
    secondary.draw(pose, project, dx);
    let rings = '';
    if (weight && clipView?.hits.length) {
      const site = (j, u) => {
        const b = pose.joints[j];
        return pose.joints[b.parent].p.clone().lerp(b.p, u);
      };
      for (const { a, b, u, v } of clipView.hits) {
        const p = project(site(a, u).lerp(site(b, v), 0.5), dx);
        if (p) rings += 'M' + coords(p) + 'm-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0';
      }
    }
    overlaps(rings);
    const p = (weight || drag) && currentMass;
    const c = p && project(p);
    const level = clipView?.region[0]?.y ?? 0;
    const origin = clipView ? -clipView.dx : dx;
    const floor = p && project(v.set(p.x, level, p.z));
    velocityArrow(
      weight && motion && p ? arrow(c, project(v.copy(p).addScaledVector(motion.velocity, 0.12))) : '',
    );
    const mark = weight && pressure && project(pressure.target);
    const outside = mark && pressure.gap >= 0.001;
    layer.classList.toggle('outsideSupport', !!outside);
    pressureMark(mark ? 'M' + coords(mark) + 'm0 -6 6 6-6 6-6-6z' : '');
    pressureGap(outside ? link(mark, project(pressure.nearest)) : '');
    plumb(link(c, floor));
    footprint(point(floor));
    centre(point(c));
    centreDot(point(c));
    const region = p ? (clipView?.region ?? supportHull(pose)).map((q) => project(q, origin)) : [];
    support(
      region.length && region.every(Boolean)
        ? 'M' + region.map(coords).join('L') + (region.length > 2 ? 'Z' : region.length === 1 ? 'h0' : '')
        : '',
    );
    bearing(drag ? link(project(v.copy(drag.start).setY(level), origin), floor) : '');
    limit(
      drag?.limited
        ? drag.mass
          ? link(c, project(drag.goal, origin))
          : drag.goals
              .map(({ i, goal }) => link(project(pose.joints[i].p, dx), project(goal, origin)))
              .join('')
        : '',
    );
    if (!handles.hasAttribute('hidden')) {
      for (const target of targets) {
        const { ring, i } = target;
        const pos = project(pose.joints[i].p, take.travel ? pose.travel * phase : 0);
        target.pos = pos;
        ring.toggleAttribute('hidden', !pos);
        if (!pos) continue;
        ring.classList.toggle('active', focus === i);
        ring.classList.toggle('member', selectedBones.length > 1 && selectedBones.includes(i));
        ring.setAttribute('cx', pos.x);
        ring.setAttribute('cy', pos.y);
      }
    }
    editor.hips(
      !pencil.hidden && !timing() && focus === 0 && paths[0]?.editable ? paths[0] : null,
      step,
      targets,
      width,
      height,
    );
    editor.massGrip(
      massEditable ? weight : null,
      c,
      step,
      handles.hasAttribute('hidden') ? [] : targets,
      width,
      height,
    );
    editor.draw(pose, dx, project, paths, drag, currentMass);
  }

  function editTarget(e, ring) {
    if (massEditable && weight) {
      const controller = ring === undefined ? null : targets.find((t) => t.i === ring)?.pos;
      const target = editor.massHit(e, weight, step, controller, clock.cyclic, take.travel);
      if (target) return target;
    }
    if (
      (ring !== undefined && !timing()) ||
      !enabled ||
      secondary.active() ||
      (!timing() && handles.hasAttribute('hidden')) ||
      !editingPaths() ||
      (timing() && (timer.hidden || blending))
    )
      return;
    return editor.hit(e, paths, step, focus, clock.cyclic, take.travel);
  }
  function beginPath(view, e, hit) {
    return editor.begin(view, e, hit, pose, clipView?.dx ?? 0);
  }

  function handle(x, y) {
    if (!enabled || handles.hasAttribute('hidden')) return;
    let nearest,
      radius = 14;
    for (const { pos, i } of targets) {
      if (!pos) continue;
      const d = Math.hypot(pos.x - x, pos.y - y);
      if (d < radius) {
        nearest = i;
        radius = d;
      }
    }
    return nearest;
  }

  function pick(x, y, path) {
    if (!enabled || (path && !paths.includes(path))) return null;
    const hit = pathHit(path ? [path] : paths, x, y, step, path ? 40 : 7);
    if (hit && clipView) return { ...hit, step: hit.step + clipView.first };
    if (hit && !pose.stats && hit.step === bank.length - 1) hit.step = take.travel ? hit.step - 1 : 0;
    return hit;
  }
  function auto(index) {
    return enabled && !handles.hasAttribute('hidden') && autoPose() && targets.some((t) => t.i === index);
  }
  function autoGroup() {
    return selectedBones.filter((i) => i !== 0 && auto(i));
  }
  function dragging(info) {
    drag = info;
  }
  function clear() {
    contacts.clear();
    editor.end();
    moments.hidden = true;
    profile = null;
    arc.show(null);
    toolbar.clear();
    selectedBones = [];
    secondary.close();
    clipView = drag = pose = bank = mass = take = roles = currentMass = weight = null;
    targets = paths = [];
    enabled = false;
    traces.replaceChildren();
    handles.replaceChildren();
    tools.hidden = true;
    layer.toggleAttribute('hidden', true);
  }
  return {
    spacing: editor.spacing,
    contacts,
    canMoveMass: () => massEditable,
    bindArc(handler) {
      beginEdit = handler;
    },
    refresh,
    show,
    showClip,
    jump: () => (moments.hidden ? null : displayed),
    draw,
    editTarget,
    beginPath,
    hoverPath: editor.hover,
    endPath: editor.end,
    pick,
    handle,
    auto,
    autoGroup,
    dragging,
    clear,
    secondary,
    selection,
    toolbar,
  };
}
