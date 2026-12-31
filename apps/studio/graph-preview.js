import { Viewport } from './viewport.js';
import { recordingIndex } from './recording.js';
import { trackedPose } from './tracked-preview.js';
import { compileClipKeys } from './clip-keys.js';
import { icon } from './icons.js';
import { createRecordingTools } from './recording-tools.js';
import { stageLanding } from './clip-source.js';

export const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);

const evaluators = new WeakMap();
function sample(source, i) {
  if (source.resolved) return trackedPose({ ...source, track: { positions: source.resolved.positions } }, i);
  if (!source.editorKeys?.length) return trackedPose(source, i);
  if (!evaluators.has(source)) evaluators.set(source, compileClipKeys(source, source.editorKeys));
  return evaluators.get(source).pose(i);
}

// Render compact silhouettes from the real clip, including custom branches.
export function thumbnail(source, i) {
  const { joints, prop } = sample(source, i);
  const points = joints.map((j) => j.p);
  if (prop) points.push(points[prop.joint].clone().addScaledVector(prop.axis, prop.length));
  const outline = svg('svg');
  outline.classList.add('graphThumb');
  outline.setAttribute('aria-hidden', 'true');
  outline.setAttribute('viewBox', '0 0 56 56');
  const xs = points.map((p) => 0.85 * p.x + 0.52 * p.z),
    ys = points.map((p) => -p.y + 0.12 * p.z);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const scale = 46 / Math.max(w, h, 0.01);
  const point = (j) =>
    [28 + (xs[j] - x - w / 2) * scale, 28 + (ys[j] - y - h / 2) * scale].map((v) => v.toFixed(2)).join(' ');
  const path = svg('path');
  let d = '';
  for (const [j, b] of joints.entries()) if (b.parent >= 0) d += 'M' + point(b.parent) + 'L' + point(j);
  if (prop) d += 'M' + point(prop.joint) + 'L' + point(joints.length);
  path.setAttribute('d', d);
  path.setAttribute('stroke-width', '2.4');
  outline.append(path);
  return outline;
}

export function createGraphPreview(el, bytes, apply, warn, onStep) {
  let view,
    frame,
    source,
    sections,
    seconds = 0,
    step = -1,
    playing = false,
    last;
  const button = el('graphPreview'),
    slider = el('graphScrub');
  const controls = createRecordingTools({
    el,
    bytes,
    canvas: el('graphView'),
    prefix: 'graph',
    apply,
    warn,
    pause: () => play(false),
    seek: (i) => {
      slider.value = i;
      slider.oninput();
    },
    invalidate: () => {
      if (source && step >= 0) display();
    },
  });
  function display() {
    controls.show(step, true, playing ? seconds : undefined);
    el('graphAutoPhysics').setAttribute('aria-pressed', el('graphAuto').checked);
  }
  function play(value) {
    const settle = playing && !value && source && step >= 0;
    playing = value;
    if (settle) display();
    button.setAttribute('aria-pressed', value);
    button.setAttribute('aria-label', value ? 'Pause path' : 'Play path');
    button.innerHTML = icon(value ? 'pause' : 'play');
    last = performance.now();
  }
  function pose(i) {
    const p = sample(source, i);
    const dx = p.joints[0].p.x;
    for (const j of p.joints) j.p.x -= dx;
    return p;
  }
  function draw(i) {
    if (!source) return;
    if (step === i) {
      if (playing) display();
      return;
    }
    step = i;
    slider.value = i;
    slider.style.setProperty('--value', (100 * i) / (source.count - 1) + '%');
    display();
    el('graphTime').textContent = source.times[i].toFixed(2) + ' / ' + source.rig.duration.toFixed(2) + ' s';
    if (sections) onStep(sections.find((s) => s.end >= i));
  }
  function tick(now) {
    if (playing) {
      seconds += Math.max(0, now - last) / 1000;
      if (seconds >= source.rig.duration) {
        if (source.loop) seconds %= source.rig.duration;
        else {
          seconds = source.rig.duration;
          play(false);
        }
      }
      draw(recordingIndex(source, seconds));
    }
    last = now;
    view.render();
    frame = requestAnimationFrame(tick);
  }
  function show(input, label, i = 0, parts) {
    play(false);
    if (!view) {
      view = new Viewport(el('graphView'), svg('svg'), svg('svg'), svg('svg'), () => {}, controls.draw);
      frame = requestAnimationFrame(tick);
    }
    source = input;
    sections = parts;
    const end = source.count - 1;
    i = Math.max(0, Math.min(i, end));
    slider.max = end;
    el('graphNow').textContent = label;
    step = -1;
    seconds = source.times[i];
    const span = Math.min(end, 90);
    view.rebuild(pose(i), source.take.species === 0, !!source.take.design, source.roles);
    stageLanding(view, source);
    controls.open(
      view,
      input,
      (k) => sample(input, k),
      input.resolved && compileClipKeys(input, input.editorKeys ?? []),
    );
    view.bounds(
      Array.from({ length: span + 1 }, (_, n) => pose(Math.round((end * n) / span))),
      false,
    );
    view.fit('orbit');
    draw(i);
  }
  slider.oninput = () => {
    if (!source) return;
    play(false);
    seconds = source.times[slider.valueAsNumber];
    draw(slider.valueAsNumber);
  };
  return {
    secondary: controls.secondary,
    selection: controls.selection,
    dismiss: controls.dismiss,
    show,
    play,
    isPlaying: () => playing,
    toggle() {
      if (step === source.count - 1 || !sections) seconds = 0;
      play(!playing);
    },
    close() {
      play(false);
      controls.reset();
      cancelAnimationFrame(frame);
      view?.dispose();
      view = source = sections = null;
    },
  };
}
