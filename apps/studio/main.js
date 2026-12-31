import { createDesigner } from './designer.js';
import { createCapture } from './capture.js';
import { openVideoMotion } from './video-file.js';
import { createClipEditor } from './clip-editor.js';
import { createPlayer } from './recording-player.js';
import { sameSkeleton } from './rig.js';
import { createComparison } from './comparison.js';
import { createHelp } from './help.js';
import { TrialPanel } from './trials.js';
import { createMuscles } from './muscles.js';
import { createReview } from './review.js';
import { createBench } from './bench.js';
import { Core, fresh, rigs, steps, movements, healthyDrive, validateTiming } from './core.js';
import { bake } from './glb.js';
import { Viewport } from './viewport.js';
import { icon, miniature } from './icons.js';
import { initializeTimeline, drawTracks, showTime, advancePhase, startPhase, stepAt } from './timeline.js';

const el = (id) => document.getElementById(id);
const press = (id, value) => el(id).setAttribute('aria-pressed', value);
let messageTimer;
function notify(message) {
  clearTimeout(messageTimer);
  el('notice').textContent = message;
  el('notice').hidden = false;
  messageTimer = setTimeout(() => {
    el('notice').hidden = true;
  }, 3200);
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function slider(parent, id, title, min, max, step, format, apply) {
  const label = document.createElement('label');
  label.className = 'range';
  label.innerHTML = '<span class="rangeHead"><span></span><output></output></span><input type="range">';
  label.firstChild.firstChild.textContent = title;
  const input = label.lastChild;
  const output = label.firstChild.lastChild;
  Object.assign(input, { id, min, max, step });
  input.setAttribute('aria-label', title);
  el(parent).append(label);
  let grouping = false;
  input.oninput = () => {
    grouping = apply(Number(input.value), grouping);
  };
  input.onchange = input.onblur = () => {
    grouping = false;
  };
  return (value) => {
    input.value = value;
    input.style.setProperty('--value', (100 * (value - min)) / (max - min) + '%');
    output.textContent = format(value);
  };
}

function start() {
  const bytes = Uint8Array.from(atob(AF_WASM), (c) => c.charCodeAt(0));
  const core = new Core(bytes);
  const view = new Viewport(el('view'), el('axes'), el('musclePath'), el('ghost'), () => {
    el('camera').value = 'orbit';
  });
  const rigsState = rigs.map((_, i) => ({
    take: fresh(i),
    undo: [],
    redo: [],
    saved: JSON.stringify(fresh(i)),
  }));
  let state = rigsState[0];
  let phase = 0.05,
    playing = false,
    looping = true,
    thin = false;
  let selected = 1,
    posing = false,
    frames = [],
    roles,
    seconds = 1;
  let last = performance.now(),
    serial = 0,
    walked = 0;
  const ranges = {},
    rotation = [];
  const intervals = () => (trial ? trial.frames.length - 1 : steps);
  const currentStep = () =>
    clip.active() ? clip.step() : trial ? Math.round(phase * intervals()) : stepAt(phase);
  const finalStep = () => (clip.active() ? clip.end() : trial ? intervals() : steps - 1);
  const authoredStep = () => currentStep() % steps;
  const changed = (s) => s.saved !== JSON.stringify(s.take);
  const keyHere = (k) => k.joint === selected && k.step === authoredStep();

  document.querySelectorAll('[data-i]').forEach((b) => {
    b.insertAdjacentHTML('afterbegin', icon(b.dataset.i));
    if (b.title && !b.textContent.trim()) {
      b.setAttribute('aria-label', b.title);
      b.classList.add('icon-only');
    }
  });

  let physics = false;
  let trial = null;
  const redraw = () => {
    refreshReview();
    show();
  };
  const muscles = createMuscles({
    el,
    core,
    take: () => state.take,
    commit,
    redraw: show,
    notify,
    seek,
    frames: () => frames,
    pause: () => playback(false),
    onSelect: redraw,
  });
  const comparison = createComparison({
    el,
    bytes,
    take: () => state.take,
    current: () => trial,
    slot: () => muscles.selectedIndex(),
    seek,
    redraw,
  });
  const review = createReview({
    el,
    bytes,
    core,
    take: () => state.take,
    step: authoredStep,
    commit,
    seek,
    notify,
    redraw,
    motion: () => setPanel(false),
  });
  const panel = new TrialPanel({
    el,
    slider,
    bytes,
    act,
    download,
    seek,
    joints: () => frames[0].joints,
    take: () => state.take,
    change: (options, grouped, run) => commit({ ...state.take, physics: options }, grouped, run),
    publish(result, redraw = true) {
      const prior = trial;
      // Pose keys and protected ranges always belong to one authored cycle.
      if (prior?.cycles > 1 && !result) phase = authoredStep() / steps;
      trial = result;
      el('scrub').setAttribute('aria-valuemax', finalStep());
      el('export').disabled = physics && !trial;
      if (redraw && (trial || prior)) {
        playback(false);
        if (trial) {
          phase = trial.movement ? 0.5 : 0.05 / trial.cycles;
          el('notice').hidden = true;
          walked = 0;
        }
        refresh({ fit: true });
      }
    },
  });

  const designer = createDesigner({
    el,
    core,
    bytes,
    states: rigsState,
    active: () => state,
    choose,
    commit,
    notify,
    redraw: show,
    exitPanel: () => {
      playback(false);
      setPanel(false);
    },
    pose: (i) => setPanel(true, i),
  });

  const showRecording = createPlayer(
    el,
    bytes,
    download,
    () => playback(false),
    (...args) => clip.open(...args),
  );
  const capture = createCapture({
    download,
    showRecording,
    el,
    bytes,
    take: () => state.take,
    pause: () => playback(false),
    apply(next, joint, solved) {
      if (!commit(next, false, false)) return false;
      setPanel(!solved, joint, !!solved, false, solved);
      seek(0);
      if (solved) playback(true);
      return true;
    },
  });

  const clip = createClipEditor({
    el,
    view,
    rotation,
    capture,
    download,
    notify,
    playback,
    thin: () => thin,
    enter() {
      ++serial;
      designer.close();
      if (document.body.classList.contains('focus')) focus();
      if (el('dataTab')?.getAttribute('aria-expanded') === 'true') el('dataTab').click();
      if (physics && !trial) panel.cancel(false);
      el('hover').hidden = true;
      el('notice').hidden = true;
    },
    leave() {
      ++serial;
      el('scrub').setAttribute('aria-valuemax', finalStep());
      refresh({ rebuild: true, fit: true });
      if (physics && !trial) panel.run();
    },
  });

  function updateHistory() {
    el('undo').disabled = state.undo.length === 0;
    el('redo').disabled = state.redo.length === 0;
    el('draft').textContent = changed(state) ? 'Unsaved edits' : '';
  }
  function playback(value) {
    playing = value;
    last = performance.now();
    el('play').innerHTML = icon(playing ? 'pause' : 'play');
    press('play', playing);
  }

  function updateKeys() {
    const exists = state.take.keys.some(keyHere);
    const locked = review.protectedAt(authoredStep());
    el('addKey').disabled = exists || locked;
    if (!posing) return;
    const angles = core.angles(selected, phase);
    rotation.forEach((set, i) => {
      set(angles[i]);
      el('axis' + i).disabled = locked;
    });
    el('removeKey').disabled = !exists || locked;
    el('addKey').lastChild.textContent = locked ? 'Protected' : exists ? 'Keyed' : 'Add key';
  }

  function show() {
    const t = state.take;
    const i = currentStep();
    const position = trial ? i / intervals() : phase;
    const pose = trial ? frames[i] : core.sample(phase);
    if (trial) panel.show(pose, trial.movement, i);
    const route = physics ? muscles.show(pose, i) : null;
    view.compare(physics ? comparison.show(i) : review.show(pose, phase, selected));
    view.pose(
      pose,
      position,
      t.travel,
      designer.open() ? designer.selected() : posing ? selected : -1,
      walked,
      route,
    );
    showTime(position, seconds, i);
    updateKeys();
  }

  function seek(step) {
    if (clip.active()) return clip.seek(step);
    playback(false);
    const count = finalStep() + 1;
    phase = (((step % count) + count) % count) / intervals();
    show();
  }
  function refreshReview() {
    const reference = review.refresh(physics, frames);
    const baseline = comparison.refresh();
    view.bounds(frames, state.take.travel, physics ? baseline : reference);
  }
  function setPanel(isPose, joint = selected, isPhysics = false, editMuscles = false, solved = null) {
    el('inspector').scrollTop = 0;
    press('physicsTab', isPhysics && !editMuscles);
    muscles.toggle(isPhysics && editMuscles);
    // Both inspector tabs share the same trial. Keep its playhead and worker alive.
    if (physics && isPhysics && trial && !solved) {
      redraw();
      return;
    }
    const switchMode = physics !== isPhysics;
    physics = isPhysics;
    panel.cancel();
    if (switchMode) refreshReview();
    el('physics').hidden = !physics;
    el('readout').hidden = physics;
    if (isPose) seek(currentStep());
    selected = joint;
    posing = isPose;
    press('poseTab', posing);
    press('motionTab', !posing && !physics);
    el('pose').hidden = !posing;
    el('motion').hidden = posing || physics;
    el('joint').value = selected;
    const { joints } = frames[0];
    const parent = joints[selected].parent;
    el('pivot').textContent =
      parent < 0
        ? 'Rotate the whole rig about the pelvis.'
        : 'Pivot at ' + joints[parent].name + ' · Followers rotate with the bone.';
    drawTracks(frames, state.take.keys, posing ? selected : -1, roles);
    show();
    if (physics) panel.run(solved);
  }

  function refresh({ rebuild = false, fit = false, resetCamera = false } = {}) {
    const t = state.take;
    const [driver, prop, action] = rigs[t.species];
    const name = t.design?.name ?? driver;
    el('takeName').textContent =
      name + ' / ' + (trial ? movements[trial.movement] + ' · Physics' : t.acting ? action : 'Walk cycle');
    el('trialProp').textContent = prop;
    el('loaded').checked = t.acting;
    el('propLabel').textContent = prop;
    el('actName').textContent = action;
    el('travel').checked = t.travel;
    el('trialTravel').checked = t.travel;
    el('acting').checked = t.acting;
    el('action').disabled = !t.acting;
    press('walk', !t.acting);
    press('act', t.acting);
    for (const [key, set] of Object.entries(ranges)) set(t[key]);
    rigs.forEach((_, i) => press('rig' + i, !t.design && t.species === i));
    frames = trial?.frames ?? Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const rig = frames[0];
    selected = Math.min(selected, rig.joints.length - 1);
    muscles.refresh(rig.joints);
    seconds = trial ? rig.duration : rig.duration / t.speed;
    el('duration').textContent = seconds.toFixed(2) + ' s';
    el('distance').textContent = rig.travel.toFixed(2) + ' m';
    el('keyCount').textContent = t.keys.length;
    el('rigInfo').textContent =
      (t.species < 2 ? 'Biped' : 'Quadruped') +
      '  ·  ' +
      rig.joints.length +
      ' joints' +
      (t.acting ? '  ·  ' + prop : '');
    if (rebuild) {
      const driverBones = t.design && core.rigTemplate(t.species).bones;
      roles = t.design?.bones.map((b) => driverBones[b.source]?.name ?? 'Custom');
      view.rebuild(rig, t.species === 0, thin, roles);
      el('joint').replaceChildren(...rig.joints.map((j, i) => new Option(j.name, i)));
      el('joint').value = selected;
    }
    refreshReview();
    if (resetCamera) el('camera').value = 'orbit';
    if (fit) view.fit(el('camera').value);
    drawTracks(frames, trial ? [] : t.keys, posing ? selected : -1, roles);
    updateHistory();
    designer.refresh();
    show();
  }

  function commit(data, grouped = false, run = true) {
    const old = state.take;
    let next;
    try {
      next = review.load(data, old);
    } catch (error) {
      notify(error.message);
      updateKeys();
      return false;
    }
    if (!grouped) {
      state.undo.push(old);
      if (state.undo.length > 64) state.undo.shift();
    }
    ++serial;
    state.redo.length = 0;
    // Capturing or accepting an unchanged trial must not reset its playhead.
    const onlyReview =
      physics && trial && JSON.stringify({ ...next, review: undefined }) === JSON.stringify(trial.take);
    if (physics && !onlyReview) panel.cancel(false);
    state.take = next;
    if (onlyReview) {
      updateHistory();
      redraw();
      return true;
    }
    const rebuild = old.acting !== next.acting || JSON.stringify(old.design) !== JSON.stringify(next.design);
    refresh({ rebuild, fit: rebuild || old.travel !== next.travel });
    if (physics && run) panel.run();
    return true;
  }

  function history(back) {
    if (clip.active()) return clip.history(back);
    const from = back ? state.undo : state.redo;
    const to = back ? state.redo : state.undo;
    if (!from.length) return;
    const next = review.load(from.at(-1));
    to.push(state.take);
    from.pop();
    ++serial;
    const fit =
      next.acting !== state.take.acting ||
      next.travel !== state.take.travel ||
      JSON.stringify(next.design) !== JSON.stringify(state.take.design);
    if (physics) panel.cancel(false);
    state.take = next;
    refresh({ rebuild: fit, fit });
    if (physics) panel.run();
  }

  function choose(species, loaded, preview) {
    ++serial;
    panel.cancel(false);
    designer.close(false);
    state = rigsState[species];
    if (loaded?.design) {
      state = { take: loaded, undo: [], redo: [], saved: preview === 'new' ? '' : JSON.stringify(loaded) };
      rigsState.push(state);
    } else if (loaded) {
      state.undo.push(state.take);
      if (state.undo.length > 64) state.undo.shift();
      state.redo.length = 0;
      state.saved = JSON.stringify(loaded);
      state.take = loaded;
    }
    core.load(state.take);
    phase = loaded ? 0 : 0.05;
    walked = 0;
    selected = 1;
    posing = false;
    refresh({ rebuild: true, fit: true, resetCamera: true });
    const editing = loaded ? preview === 'muscles' : !el('muscles').hidden;
    setPanel(false, selected, loaded ? editing || preview === 'physics' : physics, editing);
  }
  function key(change, grouped = false) {
    if (clip.active()) return clip.key(change, grouped);
    if (!posing) setPanel(true);
    seek(currentStep());
    if (review.protectedAt(currentStep())) {
      notify('Protected step. Unlock it in Review before editing.');
      return false;
    }
    const t = state.take;
    const degrees = change?.degrees || core.angles(selected, phase);
    if (change?.axis !== undefined) degrees[change.axis] = change.angle;
    const keys = t.keys.filter((k) => !keyHere(k));
    keys.push({ joint: selected, step: currentStep(), degrees });
    return commit({ ...t, keys }, grouped);
  }
  function removeKey() {
    if (clip.active()) return clip.removeKey();
    if (!posing || !state.take.keys.some(keyHere)) return;
    seek(currentStep());
    commit({ ...state.take, keys: state.take.keys.filter((k) => !keyHere(k)) });
  }
  function act(value) {
    if (value === state.take.acting) return;
    const next = { ...state.take, acting: value };
    const condition = next.physics?.condition;
    if (!value && condition?.point === frames[0].joints.length) {
      // Dropping the prop removes its incoming rod. Keep the rig-wide response time.
      next.physics = { ...next.physics, condition: { ...healthyDrive, responseMs: condition.responseMs } };
    }
    commit(next);
  }
  function focus() {
    document.body.classList.toggle('focus');
    press('expand', document.body.classList.contains('focus'));
  }

  for (const [i, [name]] of rigs.entries()) {
    core.load(fresh(i));
    const button = document.createElement('button');
    button.id = 'rig' + i;
    button.innerHTML = miniature(core.sample(0.075));
    button.append(name);
    button.onclick = () => {
      if (state !== rigsState[i]) choose(i);
    };
    el('rigs').append(button);
  }
  const pct = (n) => Math.round(n * 100) + '%';
  for (const [id, label, min, max, step, format] of [
    ['speed', 'Speed', 0.25, 2, 0.05, (n) => n.toFixed(2) + '×'],
    ['stride', 'Stride length', 0.5, 1.2, 0.01, pct],
    ['lift', 'Step height', 0.5, 1.5, 0.01, pct],
    ['action', 'Intensity', 0, 1, 0.01, pct],
  ]) {
    ranges[id] = slider(
      id === 'action' ? 'effort' : 'settings',
      id,
      label,
      min,
      max,
      step,
      format,
      (value, grouped) => commit({ ...state.take, [id]: value }, grouped),
    );
  }
  ['Roll · X', 'Pitch · Y', 'Yaw · Z'].forEach((name, axis) => {
    rotation.push(
      slider(
        'rotations',
        'axis' + axis,
        name,
        -180,
        180,
        1,
        (n) => Math.round(n) + '°',
        (angle, grouped) => key({ axis, angle }, grouped),
      ),
    );
  });

  el('undo').onclick = () => history(true);
  el('redo').onclick = () => history(false);
  el('motionTab').onclick = () => (clip.active() ? clip.exit() : setPanel(false));
  el('poseTab').onclick = () => {
    if (!clip.active()) setPanel(true);
  };
  el('physicsTab').onclick = () => setPanel(false, selected, true);
  el('muscleTab').onclick = () => setPanel(false, selected, true, el('muscles').hidden);
  el('driveShortcut').onclick = () => {
    setPanel(false, selected, true);
    if (!state.take.physics?.muscleOnly) {
      el('driveMode').value = 'muscles';
      el('driveMode').onchange();
    }
  };
  el('joint').onchange = (e) =>
    clip.active() ? clip.select(Number(e.target.value)) : setPanel(true, Number(e.target.value));
  el('reset').onclick = () => {
    if (!commit({ ...fresh(state.take.species), design: state.take.design, review: state.take.review }))
      return;
    seek(0);
    view.fit();
    notify('Take reset. Undo restores your edits.');
  };
  el('addKey').onclick = () => key();
  el('removeKey').onclick = removeKey;
  el('travel').onchange = el('trialTravel').onchange = (e) =>
    commit({ ...state.take, travel: e.target.checked });
  el('walk').onclick = () => act(false);
  el('act').onclick = () => act(true);
  el('acting').onchange = (e) => act(e.target.checked);
  el('camera').onchange = (e) => view.fit(e.target.value);
  el('fit').onclick = () => view.fit();
  el('expand').onclick = focus;
  el('grid').onclick = () => {
    const enabled = el('grid').getAttribute('aria-pressed') !== 'true';
    view.grid(enabled);
    press('grid', enabled);
  };
  el('bones').onclick = () => {
    thin = !thin;
    press('bones', thin);
    if (clip.active()) return clip.rebuild();
    refresh({ rebuild: true });
  };
  el('play').onclick = () => {
    if (playing) {
      seek(currentStep());
      return;
    }
    if (clip.active()) {
      if (currentStep() === finalStep()) seek(0);
    } else phase = trial ? (currentStep() === finalStep() ? 0 : phase) : startPhase(phase, looping);
    playback(true);
  };
  el('loop').onclick = () => {
    if (clip.active()) return clip.toggleLoop();
    looping = !looping;
    press('loop', looping);
  };
  el('home').onclick = () => seek(0);
  el('prev').onclick = () => seek(currentStep() - 1);
  el('next').onclick = () => seek(currentStep() + 1);
  createBench(core, el, download, () => playback(false));
  const openHelp = createHelp(el, (target) => {
    clip.exit();
    designer.close();
    if (document.body.classList.contains('focus')) focus();
    if (target === 'motionTab' && el('library').hidden) el('closeReview').click();
    const button = el(target);
    // Some of the tab actions toggle when selected a second time.
    if (button.getAttribute('aria-pressed') !== 'true') button.click();
    if (!el('bench').open) button.focus();
  });

  const filename = () =>
    (state.take.design?.name ?? rigs[state.take.species][0]).toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, '-') +
    (state.take.acting ? '-action' : '-walk');
  el('muscleExport').onclick = () => {
    const { species, acting, muscles = [] } = state.take;
    const profile = { ...fresh(species), design: state.take.design, acting, travel: true, muscles };
    download(
      rigs[species][0].toLowerCase() + '-muscles.af.json',
      new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' }),
    );
  };
  el('muscleImport').onclick = () => el('profileFile').click();
  el('profileFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const revision = ++serial;
    try {
      if (file.size > 1024 * 1024) throw new Error('Muscle profiles must fit in 1 MiB.');
      const bytes = await file.arrayBuffer();
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (revision !== serial) throw new Error('Take changed while importing. Try again.');
      const source = parsed?.take ?? parsed;
      if (source?.version !== 1 || !sameSkeleton(state.take, source) || !Array.isArray(source.muscles))
        throw new Error('Choose a muscle profile for this rig.');
      muscles.importProfile(source.muscles);
    } catch (error) {
      notify(error instanceof SyntaxError ? 'Invalid profile JSON.' : error.message);
    }
  };
  el('save').onclick = () => {
    if (clip.active()) return clip.downloadClip(false);
    if (physics) {
      try {
        validateTiming(state.take);
      } catch (error) {
        return notify(error.message + ' Save from Pose to keep this draft.');
      }
    }
    const preview = el('muscles').hidden ? 'physics' : 'muscles';
    const text = JSON.stringify(physics ? { ...state.take, preview } : state.take);
    download(filename() + '.af.json', new Blob([text], { type: 'application/json' }));
    state.saved = JSON.stringify(state.take);
    updateHistory();
    notify('Editable take sent to Downloads.');
  };
  el('open').onclick = () => el('file').click();
  el('file').onchange = async (e) => {
    if (e.target.files.length) clip.exit();
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const revision = ++serial;
    try {
      if (file.name.toLowerCase().endsWith('.afvideo')) {
        const { name, sequence } = await openVideoMotion(new Core(bytes), file);
        if (revision !== serial) return notify('Take changed while opening. Try again.');
        await showRecording({ name }, null, { sequence });
        return;
      }
      const motion = file.name.toLowerCase().endsWith('.afmotion.json');
      if (file.size > (motion ? 192 * 1024 * 1024 : 256 * 1024))
        throw new Error(motion ? 'Motion files must fit in 192 MiB.' : 'Take files must fit in 256 KB.');
      const data = JSON.parse(await file.text());
      if (revision !== serial) {
        notify('Take changed while opening. Try again.');
        return;
      }
      if (data?.format === 'ActionFigure motion') {
        if (data.version !== 1 || !data.track) throw new Error('Unsupported recording.');
        await showRecording(data);
        return;
      }
      const loaded = review.read(data);
      playback(false);
      choose(loaded.species, loaded, data.preview);
      notify(
        loaded.design
          ? 'Custom rig opened in the library.'
          : 'Take opened. Undo restores the previous take for this rig.',
      );
    } catch (error) {
      notify(error instanceof SyntaxError ? 'Invalid project JSON.' : error.message);
    }
  };
  el('export').onclick = () => {
    if (clip.active()) return clip.downloadClip(true);
    try {
      const bytes = bake(core, state.take, trial);
      const label = trial ? '-' + ['walk', 'jump', 'leap'][trial.movement] + '-physics' : '';
      download(filename() + label + '.glb', new Blob([bytes], { type: 'model/gltf-binary' }));
      notify(
        trial
          ? 'Exported ' + trial.frames.length + ' simulated samples.'
          : 'Baked one skeleton loop with 121 samples.',
      );
    } catch (error) {
      notify(error.message);
    }
  };

  let gesture;
  const canvas = el('view');
  // Intercept bone gestures before OrbitControls sees the pointer. A drag
  // owns the initial orientation and makes one undoable edit, however many
  // pointer events the browser delivers.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (clip.active()) return clip.pointerDown(e);
      el('hover').hidden = true;
      if (e.button !== 0 || !e.isPrimary || gesture || e.altKey) return;
      const index = view.pick(e.clientX, e.clientY);
      if (index === undefined) return;
      e.stopImmediatePropagation();
      if (designer.pick(index) || muscles.pick(index)) return;
      canvas.setPointerCapture(e.pointerId);
      setPanel(true, index);
      gesture = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        grouped: false,
        serial,
        step: currentStep(),
        joint: index,
        move: view.drag(index, e, core.sample(phase), (i) => core.angles(i, phase)),
      };
    },
    true,
  );
  canvas.addEventListener('lostpointercapture', (e) => {
    if (clip.active()) return clip.pointerEnd(e);
    if (gesture?.id !== e.pointerId) return;
    gesture = null;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (clip.active()) return clip.pointerMove(e);
    if (e.pointerId === gesture?.id) {
      if (
        serial !== gesture.serial ||
        currentStep() !== gesture.step ||
        selected !== gesture.joint ||
        !posing ||
        playing
      )
        return;
      if (!gesture.grouped && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 4) return;
      gesture.grouped = key({ degrees: gesture.move(e.clientX, e.clientY) }, gesture.grouped);
      gesture.serial = serial;
      return;
    }
    if (e.buttons) return;
    const index = view.pick(e.clientX, e.clientY);
    const tag = el('hover');
    tag.hidden = index === undefined;
    canvas.style.cursor = muscles.picking() ? 'crosshair' : tag.hidden ? 'grab' : 'move';
    if (tag.hidden) return;
    tag.textContent = frames[0].joints[index].name;
    tag.style.left = Math.min(e.offsetX + 12, canvas.clientWidth - 115) + 'px';
    tag.style.top = Math.max(5, e.offsetY - 31) + 'px';
  });
  canvas.addEventListener('pointerleave', () => {
    el('hover').hidden = true;
  });
  window.addEventListener('keydown', (e) => {
    if (e.altKey) return;
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'F1' || (e.key === '?' && !e.target.matches('input,textarea')))
    ) {
      e.preventDefault();
      openHelp();
      return;
    }
    if (
      el('guide').open ||
      el('bench').open ||
      el('newRig').open ||
      el('capture').open ||
      el('recording').open
    )
      return;
    if (e.key === 'Escape' && muscles.cancelPick()) {
      e.preventDefault();
      return;
    }
    if (e.target.matches('input[type=text],input[type=number]')) return;
    const k = e.key.toLowerCase();
    if (designer.open()) {
      if (k === 'escape') {
        e.preventDefault();
        designer.close();
        return;
      }
      if (k === 'k' || k === 'delete') return;
    }
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      e.target.matches('input,select') &&
      (k.startsWith('arrow') || ['home', 'end', ' '].includes(k))
    )
      return;
    const bindings =
      e.ctrlKey || e.metaKey
        ? {
            s: 'save',
            o: 'open',
            z: e.shiftKey ? 'redo' : 'undo',
            y: 'redo',
          }
        : {
            ' ': 'play',
            home: 'home',
            arrowleft: 'prev',
            arrowright: 'next',
            f: 'fit',
            v: 'expand',
            k: 'addKey',
            delete: 'removeKey',
            escape: document.body.classList.contains('focus') ? 'expand' : 'motionTab',
          };
    const id = Object.hasOwn(bindings, k) && bindings[k];
    if (id) {
      e.preventDefault();
      el(id).click();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (clip.dirty() || rigsState.some(changed)) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      panel.cancel(false);
      el('recording').close();
      el('capture').close();
      capture.discard();
      comparison.dispose();
      view.dispose();
    }
  });
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
  });
  initializeTimeline(seek, finalStep);
  choose(0);
  playback(false);
  function animate(now) {
    // Freeze at the exact subframe. A trial that finishes under the dialog
    // still owns its normal pause and playhead reset.
    if (clip.active()) {
      if (playing && !el('guide').open) clip.advance((now - last) / 1000);
    } else if (playing && !el('guide').open && !el('newRig').open) {
      const next = advancePhase(phase, (now - last) / 1000, seconds, looping);
      if (next.wrapped) walked = view.wrapGrid(walked + frames[0].travel);
      if (next.ended) playback(false);
      phase = next.ended && trial ? 1 : next.phase;
      show();
    }
    last = now;
    view.render();
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

try {
  start();
} catch (error) {
  el('fatal').hidden = false;
  el('fatal').textContent =
    'Studio could not start. Use a browser with WebGL 2 and WebAssembly. ' + error.message;
  console.error(error);
}
