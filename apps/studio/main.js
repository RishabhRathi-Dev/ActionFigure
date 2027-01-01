import { Vector3 } from 'three';
import { createBoneSelection, modifiesSelection } from './bone-selection.js';
import { boneKeyState, editBoneKeys } from './bone-keys.js';
import { createDesigner } from './designer.js';
import { createMotionGuides } from './motion-guides.js';
import { editJump, trialJumpKeys } from './jump-trajectory.js';
import { autoController, beginAutoPose } from './auto-pose.js';
import { createWorkspace } from './workspace.js';
import { createCapture } from './capture.js';
import { openVideoMotion } from './video-file.js';
import { createClipEditor } from './clip-editor.js';
import { bindFrameControls } from './frame-controls.js';
import { createPoseStrip } from './pose-strip.js';
import { previewTime } from './pose-timing.js';
import { bindPlaybackRate } from './playback-rate.js';
import { newMotion, trialMotion } from './custom-motion.js';
import { createAnimationGraph } from './animation-graph.js';
import { createPlayer } from './recording-player.js';
import { sameSkeleton } from './rig.js';
import { createComparison } from './comparison.js';
import { createHelp } from './help.js';
import { TrialPanel } from './trials.js';
import { createMuscles } from './muscles.js';
import { createReview } from './review.js';
import { createBench } from './bench.js';
import { Core, fresh, rigs, steps, movements, healthyDrive, validateTiming, plantedJoint } from './core.js';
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
    grouping = apply(Number(input.value), grouping) || grouping;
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
  let scratch, pathSource;
  const guides = createMotionGuides(el, seek, show);
  const view = new Viewport(
    el('view'),
    el('axes'),
    el('musclePath'),
    el('ghost'),
    () => {
      el('camera').value = 'orbit';
    },
    guides.draw,
  );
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
  const selection = createBoneSelection(),
    traces = createBoneSelection();
  const keyHere = (k) => selection.has(k.joint) && k.step === authoredStep();
  const constrained = (joint = selected) => plantedJoint(state.take, frames[0].joints, joint);

  document.querySelectorAll('[data-i]').forEach((b) => {
    b.insertAdjacentHTML('afterbegin', icon(b.dataset.i));
    if (b.title && !b.textContent.trim()) {
      b.setAttribute('aria-label', b.title);
      b.classList.add('icon-only');
    }
  });

  let physics = false;
  let traced = -1;
  let trial = null;
  let clip;
  const redraw = () => {
    if (clip?.active()) return;
    refreshReview();
    show();
  };
  const muscleTake = () => (clip?.active() ? clip.take() : state.take);
  const muscles = createMuscles({
    el,
    core,
    getCore: () => (clip?.active() ? motionCore() : core),
    take: muscleTake,
    commit: (data) => (clip.active() ? clip.setMuscles(data) : commit(data)),
    redraw: () => (clip.active() ? clip.show() : show()),
    recording: () => (clip.active() ? clip.measurements() : undefined),
    notify,
    seek,
    frames: () => (clip.active() ? [] : frames),
    pause: () => playback(false),
    onSelect: () => (clip.active() ? clip.compare() : redraw()),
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
    modifiers: guides.toolbar.modifiers,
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
    pose: (i, ids) => {
      selection.restore(frames[0].joints, ids ?? [i]);
      setPanel(true, i);
    },
  });
  guides.toolbar.bindWheel(el('boneList'));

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
      selection.reset(joint);
      setPanel(!solved, joint, !!solved, false, solved);
      seek(0);
      if (solved) playback(true);
      return true;
    },
  });

  let clipCore;
  const motionCore = () => (clipCore ??= new Core(bytes));
  let section;
  const poseStrip = createPoseStrip(el, {
    notify,
    seek,
    redraw: show,
    pause: () => playback(false),
    preview(first, last) {
      seek(first);
      section = { first, last, elapsed: 0 };
      poseStrip.previewing(true);
      playback(true);
    },
    commit(keys) {
      if (clip.active()) return clip.keyContext().commit(keys);
      if (physics || designer.open() || gesture) return false;
      const next = { ...state.take, keys };
      if (keys.some((k) => k.offset)) (scratch ??= new Core(bytes)).checkAutoPose(next);
      return commit(next);
    },
  });
  // A preview may close without opening a clip. Apply guide changes on
  // return too, without replacing the current take or resetting its clock.
  for (const dialog of [el('recording'), el('capture'), el('stateGraph')])
    dialog.addEventListener('close', () => {
      if (clip.active() || el('capture').open || el('recording').open) return;
      refreshTracks();
      show();
    });
  clip = createClipEditor({
    poseStrip,
    bytes,
    muscles,
    guides,
    motionCore,
    el,
    view,
    rotation,
    capture,
    download,
    notify,
    playback,
    thin: () => thin,
    enter(keepCamera) {
      ++serial;
      designer.close();
      if (!keepCamera && document.body.classList.contains('focus')) focus();
      if (el('dataTab')?.getAttribute('aria-expanded') === 'true') el('dataTab').click();
      if (physics && !trial) panel.cancel(false);
      el('hover').hidden = true;
      el('notice').hidden = true;
    },
    leave(keepCamera, restoreMuscles) {
      restoreMuscles(frames[0].joints);
      ++serial;
      el('scrub').setAttribute('aria-valuemax', finalStep());
      refresh({ rebuild: true, fit: !keepCamera });
      if (physics && !trial) panel.run();
    },
  });

  const playbackRate = bindPlaybackRate(el);
  const graph = createAnimationGraph({
    el,
    bytes,
    download,
    pause: () => playback(false),
    current(graphCore) {
      if (clip.active()) return clip.snapshot();
      if (physics && !trial) throw new Error('Wait for the trial to finish.');
      const source = trialMotion(
        graphCore,
        trial ?? { take: state.take, frames },
        currentStep(),
        review.protectedAt,
      );
      const name = source.take.design?.name ?? rigs[source.take.species][0];
      return {
        name: name + ' ' + (trial ? movements[trial.movement] : state.take.acting ? 'Action' : 'Walk'),
        source,
      };
    },
    edit: clip.fromGraph,
  });
  function applyMotionEffect(gesture) {
    if (physics && !trial) return;
    try {
      const step = currentStep();
      const source = trialMotion(
        motionCore(),
        trial ?? { take: state.take, frames },
        step,
        review.protectedAt,
      );
      // Draft pose keys are already in the sampled copy. Only review
      // locks constrain their arrival times in a new timing edit.
      if (gesture.timing && source.pinSteps) {
        source.pinSteps = source.pinSteps.filter((i) => review.protectedAt(i % steps));
        if (!source.pinSteps.length) delete source.pinSteps;
      }
      const name = source.take.design?.name ?? rigs[source.take.species][0];
      return clip.open(source, name + ' ' + (trial ? movements[trial.movement] : 'Walk'), step, false, {
        ...gesture,
        selection: (posing ? selection : traces).indices,
        keepCamera: true,
      });
    } catch (error) {
      notify(error.message);
    }
  }
  el('autoPhysics').onclick = () =>
    clip.active() ? clip.togglePhysics() : applyMotionEffect({ autoPhysics: true });
  guides.contacts.bind((origin) => {
    if (clip.active()) return clip.contactSession();
    if (gesture || (physics && !trial)) return;
    const original = frames;
    const source = trialMotion(
      motionCore(),
      trial ?? { take: state.take, frames },
      origin,
      review.protectedAt,
    );
    const name =
      (source.take.design?.name ?? rigs[source.take.species][0]) +
      ' ' +
      (trial ? movements[trial.movement] : state.take.acting ? 'Action' : 'Walk');
    return {
      bytes,
      clip: { source, keys: [] },
      travel: state.take.travel,
      apply(keys, step, live) {
        if (original !== frames || clip.active()) return;
        clip.open(source, name, step, false, {
          keys,
          live,
          keepCamera: true,
          selection: (posing ? selection : traces).indices,
        });
      },
    };
  }, notify);
  guides.spacing.bind((timing, step, joint, live) => {
    try {
      if (clip.active()) clip.retime(timing, live);
      else if (applyMotionEffect({ timing, joint }))
        notify('Timing applied to an editable copy. The draft is unchanged.');
    } catch (error) {
      notify(error.message);
      if (clip.active()) clip.show();
    }
  });
  guides.bindArc((profile) => {
    if (gesture || designer.open()) return;
    playback(false);
    const fromTrial = physics && !clip.active();
    if (fromTrial && (!trial?.movement || !applyMotionEffect({}))) return;
    const draft = state.take;
    const ctx = clip.active() ? clip.keyContext() : { keys: draft.keys, joints: frames[0].joints };
    if (fromTrial) ctx.keys = trialJumpKeys(ctx.joints, profile.jump);
    let grouped = false;
    return (height, range) => {
      try {
        const keys = editJump(ctx.keys, ctx.joints, profile, height, range);
        const next = { ...draft, keys };
        if (!ctx.commit) (scratch ??= new Core(bytes)).checkAutoPose(next);
        if (ctx.commit ? ctx.commit(keys, grouped) : commit(next, grouped)) grouped = true;
      } catch (error) {
        notify(error.message);
      }
    };
  });
  guides.secondary.bind((secondary, joint) =>
    clip.active() ? clip.secondary(secondary) : applyMotionEffect({ secondary, joint }),
  );
  el('newMotion').onclick = () => {
    try {
      const source = newMotion(motionCore(), state.take, Number(el('motionDuration').value));
      const name = state.take.design?.name ?? rigs[state.take.species][0];
      clip.open(source, name + ' pose study', 0, false);
    } catch (error) {
      notify(error.message);
    }
  };

  const frameShortcut = bindFrameControls(el, {
    pause: () => playback(false),
    seek,
    range: () => (clip.active() ? { first: 1, last: clip.end() + 1 } : { first: 0, last: finalStep() }),
    notify,
    resize(count) {
      playback(false);
      try {
        if (!clip.active()) {
          if (designer.open()) throw new Error('Finish the rig before editing the timeline.');
          if (physics && !trial) throw new Error('Wait for the trial to finish.');
          const step = currentStep();
          const source = trialMotion(
            motionCore(),
            trial ?? { take: state.take, frames },
            step,
            review.protectedAt,
          );
          if (count < source.count) throw new Error('Extend past the current cycle to edit a longer copy.');
          const name = source.take.design?.name ?? rigs[source.take.species][0];
          if (
            !clip.open(source, name + ' motion', step, false, {
              generated: true,
              keepCamera: true,
              selection: (posing ? selection : traces).indices,
            })
          )
            return;
        }
        if (clip.resize(count)) notify(count.toLocaleString() + ' frames · Timing preserved');
      } catch (error) {
        notify(error.message);
      }
    },
    context() {
      if (clip.active()) return clip.keyContext();
      if (physics || designer.open()) throw new Error('Open Pose to copy or paste pose keys.');
      const step = authoredStep();
      return {
        keys: state.take.keys,
        step,
        selected: posing ? selection.indices : [],
        joints: frames[0].joints,
        roles,
        bones: state.take.design?.bones,
        capacity: 256,
        commit(keys) {
          if (review.protectedAt(step)) throw new Error('Choose an unlocked step to paste keys.');
          return commit({
            ...state.take,
            keys,
            plantFeet: state.take.plantFeet || keys.some((k) => k.offset),
          });
        },
      };
    },
  });

  function updateHistory() {
    el('undo').disabled = state.undo.length === 0;
    el('redo').disabled = state.redo.length === 0;
    el('draft').textContent = changed(state) ? 'Unsaved edits' : '';
  }
  function playback(value) {
    if (!value && section) {
      section = null;
      poseStrip.previewing(false);
    }
    if (playing && !value && clip.active()) clip.show();
    playing = value;
    last = performance.now();
    el('play').innerHTML = icon(playing ? 'pause' : 'play');
    press('play', playing);
  }

  function updateKeys() {
    if (!posing) {
      el('addKey').disabled =
        review.protectedAt(authoredStep()) ||
        constrained() ||
        state.take.keys.some((k) => k.joint === selected && k.step === authoredStep());
      return;
    }
    const {
      keyed,
      canAdd,
      locked: planted,
    } = boneKeyState(state.take.keys, authoredStep(), selection, constrained);
    const locked = review.protectedAt(authoredStep());
    el('addKey').disabled = !canAdd || locked;
    const preview = poseStrip.previewAt(frames, authoredStep());
    const angles =
      preview?.keys?.find((k) => k.step === authoredStep() && k.joint === selected)?.degrees ??
      core.angles(selected, phase);
    rotation.forEach((set, i) => {
      set(angles[i]);
      el('axis' + i).disabled = locked || planted;
    });
    el('removeKey').disabled = !keyed || locked;
    el('addKey').lastChild.textContent = locked
      ? 'Protected'
      : !selection.size
        ? 'Select a bone'
        : !canAdd && keyed
          ? 'Keyed'
          : !canAdd
            ? 'Planted'
            : selection.size > 1
              ? 'Add keys'
              : 'Add key';
  }

  function show() {
    if (clip?.active()) return clip.show();
    const t = state.take;
    const i = currentStep();
    const position = trial ? i / intervals() : phase;
    const preview = poseStrip.previewAt(frames, i);
    const pose = guides.contacts.trialPose(trial ? frames[i] : (preview?.frame ?? core.sample(phase)), i);
    if (trial) panel.show(pose, trial.movement, i);
    const route = physics ? muscles.show(pose, i) : null;
    view.compare(physics ? comparison.show(i) : review.show(pose, phase, selected));
    const indices = designer.open()
      ? designer.indices()
      : posing
        ? selection.indices
        : physics
          ? traces.indices
          : null;
    guides.selection(
      view,
      indices,
      pose.joints,
      () => {
        if (designer.open()) designer.pick(designer.selected());
        else if (posing) pickPose(selected);
        else if (physics) traceJoint(traced);
      },
      (grow) => {
        if (gesture) return;
        if (designer.open()) return designer.stepChain(grow);
        if (posing && selection.step(pose.joints, grow)) setPanel(true, selection.active);
        else if (physics && traces.step(pose.joints, grow)) {
          traced = traces.active;
          playback(false);
          refreshTracks();
          show();
        }
      },
    );
    guides.show(pose, position, i, designer.open(), physics, !!preview);
    view.pose(
      pose,
      position,
      t.travel,
      designer.open() ? designer.selected() : posing ? selected : traced,
      walked,
      route,
    );
    showTime(position, seconds, i);
    workspace.show(i);
    updateKeys();
    poseStrip.show({
      owner: trial ?? state,
      revision: frames,
      step: i,
      last: finalStep(),
      intervals: intervals(),
      keys: physics || designer.open() ? [] : t.keys,
      selection: posing ? selection.indices : [],
      evaluate: (keys) => (scratch ??= new Core(bytes)).probe({ ...t, keys }, i / steps),
      jump: guides.jump(),
      pose: (step) => frames[step],
      roles,
      capacity: 256,
      protectedAt: review.protectedAt,
      readOnly: physics || designer.open(),
    });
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
  function refreshTracks() {
    const joint = posing ? selection.active : traced;
    const centers = guides.refresh(core, frames, state.take, joint, roles, trial);
    drawTracks(frames, physics ? [] : state.take.keys, joint, roles, centers, posing ? selection : undefined);
    el('plantFeet').checked = !!state.take.plantFeet;
    el('plantFeet').disabled = !!state.take.review?.lock;
    const { joints } = frames[0];
    const released = joints.filter(
      (j, index) => j.foot && state.take.plantFeet && !plantedJoint(state.take, joints, index),
    );
    el('plantNotice').hidden = !released.length;
    if (released.length)
      el('plantNotice').textContent =
        'Leg keys override planting for ' + released.map((j) => j.name).join(', ') + '.';
    const parent = joints[selected].parent;
    const controlled = state.take.keys.some(
      (k) => k.offset && k.joint && selected >= k.joint - 2 && selected <= k.joint + 1,
    );
    const hand =
      autoController(joints, roles, selected) && !joints[selected].foot && roles?.[selected] !== 'Custom';
    if (posing) el('joint').value = selection.active;
    el('pivot').textContent = !selection.size
      ? 'Select a bone on the figure.'
      : selection.size > 1
        ? 'Drag selected Auto pose rings together or use the sliders to rotate the group. K adds keys.'
        : hand
          ? 'Auto pose keys the arm. These sliders rotate the hand at the wrist.'
          : controlled
            ? 'Drag the foot ring with Auto pose. Remove its position keys for manual rotation.'
            : constrained()
              ? 'Turn off Plant feet to pose this joint.'
              : parent < 0
                ? 'With Auto pose on, lift the gold ring to jump or pull down to crouch. The sliders turn the body.'
                : 'Pivot at ' + joints[parent].name + ' · Followers rotate with the bone.';
  }
  function pickPose(index, event) {
    if (!posing) selection.reset();
    const active = selection.pick(frames[0].joints, index, event);
    setPanel(true, active < 0 ? selected : active);
  }
  function setPanel(isPose, joint = selected, isPhysics = false, editMuscles = false, solved = null) {
    workspace.closeData();
    press('physicsTab', isPhysics && !editMuscles);
    muscles.toggle(isPhysics && editMuscles);
    // Both inspector tabs share the same trial. Keep its playhead and worker alive.
    if (physics && isPhysics && trial && !solved) {
      redraw();
      return;
    }
    const switchMode = physics !== isPhysics;
    if (switchMode) traced = traces.reset();
    physics = isPhysics;
    panel.cancel();
    if (switchMode) refreshReview();
    el('physics').hidden = !physics;
    if (isPose) seek(currentStep());
    selected = joint;
    posing = isPose;
    press('poseTab', posing);
    press('motionTab', !posing && !physics);
    el('pose').hidden = !posing;
    el('motion').hidden = posing || physics;
    el('joint').value = selected;
    refreshTracks();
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
    const previous = frames?.[0]?.joints;
    frames = trial?.frames ?? Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const rig = frames[0];
    selected = Math.min(selected, rig.joints.length - 1);
    if (
      previous &&
      (previous.length !== rig.joints.length || previous.some((b, i) => b.parent !== rig.joints[i].parent))
    ) {
      selection.reset(selected);
      traced = traces.reset();
      guides.toolbar.release();
    }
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
    refreshTracks();
    workspace.refresh(t, frames, trial);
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
      for (const [key, set] of Object.entries(ranges)) set(old[key]);
      el('plantFeet').checked = !!old.plantFeet;
      el('loaded').checked = el('acting').checked = old.acting;
      el('travel').checked = el('trialTravel').checked = old.travel;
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
    guides.toolbar.clear();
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
    selected = selection.reset(1);
    traced = traces.reset();
    posing = false;
    refresh({ rebuild: true, fit: true, resetCamera: true });
    const editing = loaded ? preview === 'muscles' : !el('muscles').hidden;
    setPanel(false, selected, loaded ? editing || preview === 'physics' : physics, editing);
  }
  function key(change, grouped = false) {
    if (clip.active()) return clip.key(change, grouped);
    if (!posing) pickPose(selected);
    seek(currentStep());
    if (!selection.size) return false;
    if (constrained() && (change || selection.size === 1)) {
      notify(el('pivot').textContent);
      return false;
    }
    if (review.protectedAt(currentStep())) {
      notify('Protected step. Unlock it in Review before editing.');
      return false;
    }
    const t = state.take;
    if (!change?.bend) {
      const keys = editBoneKeys(
        {
          keys: t.keys,
          step: currentStep(),
          selection,
          constrained,
          angles: (i) => core.angles(i, phase),
          offset: () => core.offset(0, phase),
        },
        change,
      );
      return !!keys && commit({ ...t, keys }, grouped);
    }
    const bend = frames[0].joints[selected].parent;
    const keys = t.keys.filter((k) => k.step !== currentStep() || (k.joint !== selected && k.joint !== bend));
    keys.push(
      { joint: bend, step: currentStep(), degrees: change.bend },
      { joint: selected, step: currentStep(), degrees: change.degrees },
    );
    return commit({ ...t, keys }, grouped);
  }
  function removeKey() {
    if (clip.active()) return clip.removeKey();
    if (!posing || review.protectedAt(authoredStep()) || !state.take.keys.some(keyHere)) return;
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
  el('motionTab').onclick = () => (clip.active() ? clip.panel('motion') : setPanel(false));
  el('poseTab').onclick = () => {
    if (clip.active()) clip.panel('pose');
    else if (selection.size) setPanel(true);
    else pickPose(selected);
  };
  el('physicsTab').onclick = () => (clip.active() ? clip.panel('physics') : setPanel(false, selected, true));
  el('muscleTab').onclick = () =>
    clip.active() ? clip.panel('muscle') : setPanel(false, selected, true, el('muscles').hidden);
  el('driveShortcut').onclick = () => {
    setPanel(false, selected, true);
    if (!state.take.physics?.muscleOnly) {
      el('driveMode').value = 'muscles';
      el('driveMode').onchange();
    }
  };
  el('joint').onchange = (e) =>
    clip.active() ? clip.select(Number(e.target.value)) : pickPose(Number(e.target.value));
  el('reset').onclick = () => {
    if (clip.active()) return el('clipReset').click();
    if (!commit({ ...fresh(state.take.species), design: state.take.design, review: state.take.review }))
      return;
    seek(0);
    view.fit();
    notify('Take reset. Undo restores your edits.');
  };
  el('addKey').onclick = () => key();
  el('plantFeet').onchange = (e) => commit({ ...state.take, plantFeet: e.target.checked });
  el('removeKey').onclick = removeKey;
  el('travel').onchange = el('trialTravel').onchange = (e) =>
    commit({ ...state.take, travel: e.target.checked });
  el('walk').onclick = () => act(false);
  el('act').onclick = () => act(true);
  el('acting').onchange = (e) => act(e.target.checked);
  // Recompute clip bounds only when reframing. While dragging, keep the
  // projection fixed so the selected ring stays under the pointer.
  el('camera').onchange = (e) => (clip.active() ? clip.fit() : view.fit(e.target.value));
  el('fit').onclick = () => (clip.active() ? clip.fit() : view.fit());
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
    if (!['poseTab', 'motionTab', 'physicsTab', 'muscleTab', 'reviewTab', 'dataTab'].includes(target))
      clip.exit();
    designer.close();
    workspace.closeData();
    if (document.body.classList.contains('focus')) focus();
    if (!clip.active() && target === 'motionTab' && el('library').hidden) el('closeReview').click();
    const button = el(target);
    // Some of the tab actions toggle when selected a second time.
    if (button.getAttribute('aria-pressed') !== 'true') button.click();
    if (!el('bench').open) button.focus();
  });

  const filename = () =>
    (state.take.design?.name ?? rigs[state.take.species][0]).toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, '-') +
    (state.take.acting ? '-action' : '-walk');
  el('muscleExport').onclick = () => {
    const { species, acting, muscles = [], design } = muscleTake();
    const profile = { ...fresh(species), design, acting, travel: true, muscles };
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
      if (source?.version !== 1 || !sameSkeleton(muscleTake(), source) || !Array.isArray(source.muscles))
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
    notify('Sent to Downloads');
  };
  el('open').onclick = () => el('file').click();
  el('file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.afgraph')) return graph.open(file);
    clip.exit();
    const revision = ++serial;
    try {
      if (file.name.toLowerCase().endsWith('.afvideo')) {
        const { name, sequence } = await openVideoMotion(new Core(bytes), file);
        if (revision !== serial) return notify('Take changed while opening. Try again.');
        await showRecording({ name }, null, { sequence, saved: true });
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
  function traceJoint(index, event) {
    traced =
      !modifiesSelection(event) && traces.size === 1 && traced === index
        ? traces.reset()
        : traces.pick(frames[0].joints, index, event);
    if (traced >= 0 && el('paths').getAttribute('aria-pressed') !== 'true') el('paths').click();
    refreshTracks();
    show();
  }
  // Intercept bone gestures before OrbitControls sees the pointer. A drag
  // owns the initial orientation and makes one undoable edit, however many
  // pointer events the browser delivers.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (clip.active()) return clip.pointerDown(e);
      el('hover').hidden = true;
      if (e.button !== 0 || !e.isPrimary || gesture || e.altKey) return;
      const handle = guides.handle(e.offsetX, e.offsetY);
      const target = !muscles.picking() && (!physics || trial) && guides.editTarget(e, handle);
      if (target) {
        const picked = trial ? traces : selection;
        gesture = {
          ...guides.beginPath(view, e, target),
          serial,
          trial,
          groupDrag: (posing || !!trial) && picked.size > 1 && picked.has(target.joint),
        };
        el('notice').hidden = true;
        seek(target.step);
        return;
      }
      const index = handle ?? view.pick(e.clientX, e.clientY);
      if (index === undefined) {
        const hit = guides.pick(e.offsetX, e.offsetY);
        if (!hit) return;
        e.stopImmediatePropagation();
        canvas.setPointerCapture(e.pointerId);
        gesture = { id: e.pointerId, path: hit.path };
        seek(hit.step);
        return;
      }
      e.stopImmediatePropagation();
      const modifiers = guides.toolbar.modifiers(e);
      if (designer.pick(index, true, modifiers) || muscles.pick(index)) return;
      if (modifiesSelection(modifiers)) {
        playback(false);
        if (physics) traceJoint(index, modifiers);
        else pickPose(index, modifiers);
        return;
      }
      if (physics && !trial) return traceJoint(index);
      const auto = guides.auto(index);
      const picked = trial ? traces : selection;
      const groupDrag =
        (posing || !!trial) &&
        (auto || (handle === undefined && (!!trial || !constrained(index)))) &&
        picked.size > 1 &&
        picked.has(index);
      if (auto) el('notice').hidden = true;
      canvas.setPointerCapture(e.pointerId);
      if (trial) playback(false);
      else {
        if (groupDrag) setPanel(true, selection.promote(index));
        else pickPose(index);
        if (!auto && constrained()) return;
      }
      gesture = {
        trial,
        groupDrag,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        grouped: false,
        serial,
        step: currentStep(),
        joint: index,
        reach: handle !== undefined,
        auto,
        move: view.drag(
          index,
          e,
          trial ? frames[currentStep()] : core.sample(phase),
          trial ? () => [0, 0, 0] : (i) => core.angles(i, phase),
          auto ? 'auto' : handle !== undefined,
        ),
      };
    },
    true,
  );
  canvas.addEventListener('pointercancel', (e) => {
    if (gesture?.trial && gesture.id === e.pointerId) {
      guides.endPath();
      gesture = null;
    }
  });
  const pad = el('posePad');
  function startPlan(e, move) {
    if (gesture || pad.hasAttribute('data-drag')) return false;
    el('notice').hidden = el('hover').hidden = true;
    const start = { id: e.pointerId, auto: true, x: e.clientX, y: e.clientY, move };
    if (clip.active()) return clip.startPlan(start);
    if (!posing || !guides.auto(selected)) return false;
    seek(currentStep());
    gesture = { ...start, step: currentStep(), joint: selected, serial };
    return true;
  }
  pad.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const scale = (pad.dataset.scale * pad.getBoundingClientRect().width) / 240;
    const move = (x, y) => new Vector3((x - e.clientX) / scale, 0, (y - e.clientY) / scale);
    if (!startPlan(e, move)) return;
    pad.setPointerCapture(e.pointerId);
    pad.setAttribute('data-drag', '');
  };
  pad.onpointermove = (e) => {
    if (pad.hasPointerCapture(e.pointerId)) dragGesture(e);
  };
  pad.onlostpointercapture = (e) => {
    pad.removeAttribute('data-drag');
    finishGesture(e);
  };
  pad.onkeydown = (e) => {
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dz = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dz) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = new Vector3(dx, 0, dz).multiplyScalar(e.shiftKey ? 0.05 : 0.01);
    if (startPlan(e, () => delta)) {
      dragGesture(e);
      finishGesture(e);
    }
  };
  canvas.addEventListener('pointerup', finishGesture);
  canvas.addEventListener('lostpointercapture', finishGesture);
  function finishGesture(e) {
    if (clip.active()) return clip.pointerEnd(e);
    if (gesture?.id !== e.pointerId) return;
    if (gesture.pathEdit) {
      guides.endPath();
      guides.dragging(null);
      show();
    } else if (gesture.trial && gesture.trial === trial && gesture.serial === serial)
      traceJoint(gesture.joint);
    else if (gesture.groupDrag && !gesture.grouped && gesture.serial === serial && e.type === 'pointerup')
      pickPose(gesture.joint);
    else if (gesture.auto) {
      guides.dragging(null);
      show();
    }
    gesture = null;
  }
  canvas.addEventListener('pointermove', dragGesture);
  function dragGesture(e) {
    if (clip.active()) return clip.pointerMove(e);
    if (e.pointerId === gesture?.id) {
      if (gesture.path) {
        const hit = guides.pick(e.offsetX, e.offsetY, gesture.path);
        if (hit && currentStep() !== hit.step) seek(hit.step);
        return;
      }
      if (serial !== gesture.serial || currentStep() !== gesture.step || playing) return;
      if (
        !gesture.grouped &&
        e.type !== 'keydown' &&
        Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 4
      )
        return;
      if (gesture.trial || gesture.mass) {
        const start = gesture;
        gesture = null;
        if (trial !== start.trial || start.pathEdit?.cancelled) return guides.endPath();
        if (start.mass) {
          start.selection = (posing ? selection : traces).indices;
          if (review.protectedAt(start.step % steps)) {
            guides.endPath();
            return notify('Protected step. Unlock it in Review before editing.');
          }
        } else if (start.groupDrag) {
          traced = traces.promote(start.joint);
          start.selection = traces.indices;
        }
        try {
          const source = trialMotion(
            motionCore(),
            trial ?? { take: state.take, frames },
            start.step,
            review.protectedAt,
          );
          // The selected draft pose is already baked into the copy. Keep
          // every other key and all review locks as falloff boundaries.
          if (start.mass && !trial && source.pinSteps) {
            source.pinSteps = source.pinSteps.filter((i) => i !== start.step);
            if (!source.pinSteps.length) delete source.pinSteps;
          }
          const name =
            (source.take.design?.name ?? rigs[source.take.species][0]) +
            ' ' +
            (trial ? movements[trial.movement] : 'Walk');
          if (clip.open(source, name, start.step, false, start)) clip.pointerMove(e);
          else guides.endPath();
        } catch (error) {
          guides.endPath();
          notify(error.message);
        }
        return;
      }
      if (gesture.pathEdit && !gesture.solve) {
        if (gesture.groupDrag) setPanel(true, selection.promote(gesture.joint));
        else if (!posing || selected !== gesture.joint) pickPose(gesture.joint);
      }
      if (selected !== gesture.joint || !posing) return;
      const move = gesture.move(e.clientX, e.clientY);
      if (gesture.auto) {
        if (review.protectedAt(gesture.step))
          return notify('Protected step. Unlock it in Review before editing.');
        try {
          // Resizing a drag must start from the same curves. The live
          // WASM reactor already holds the previous pointer preview.
          const edit = gesture.pathEdit;
          if (edit) {
            gesture.original ??= state.take;
            edit.resize = () => {
              gesture.solve = null;
              dragGesture(e);
            };
          }
          let source = core;
          if (!gesture.solve && edit && gesture.original !== state.take) {
            source = pathSource ??= new Core(bytes);
            source.load(gesture.original);
          }
          gesture.solve ??= beginAutoPose(
            source,
            (scratch ??= new Core(bytes)),
            gesture.original ?? state.take,
            gesture.step,
            selected,
            roles,
            selection.indices,
            gesture.pathEdit,
          );
          const { take, guide } = gesture.solve(move);
          if (take === state.take) return;
          guides.dragging(guide);
          // The solver snapshots the initial curves. Keep the current
          // review state once the first pointer move revokes acceptance.
          const revision = state.take.review ? { ...take, review: state.take.review } : take;
          if (commit(revision, gesture.grouped)) gesture.grouped = true;
          else guides.dragging(null);
        } catch (error) {
          notify(error.message);
        }
      } else
        gesture.grouped = key(gesture.reach ? move : { degrees: move }, gesture.grouped) || gesture.grouped;
      gesture.serial = serial;
      return;
    }
    if (e.buttons) return;
    const handle = guides.handle(e.offsetX, e.offsetY);
    if (guides.hoverPath(!muscles.picking() && guides.editTarget(e, handle))) {
      el('hover').hidden = true;
      return;
    }
    const index = handle ?? view.pick(e.clientX, e.clientY);
    const hit = index === undefined && guides.pick(e.offsetX, e.offsetY);
    const tag = el('hover');
    tag.hidden = index === undefined && !hit;
    canvas.style.cursor = muscles.picking()
      ? 'crosshair'
      : tag.hidden
        ? 'grab'
        : hit
          ? 'ew-resize'
          : physics && !trial
            ? 'pointer'
            : 'move';
    if (tag.hidden) return;
    const group = guides.autoGroup();
    const action = guides.auto(index)
      ? index === 0
        ? ' · Lift to jump or pull down to crouch'
        : group.length > 1 && group.includes(index)
          ? ' · Drag the selected rings together'
          : ' · Drag to auto pose'
      : handle !== undefined
        ? ' · Drag to reach'
        : physics && !muscles.picking()
          ? index === traced
            ? ' · Show feet'
            : ' · Trace joint'
          : '';
    tag.textContent = hit
      ? hit.path.label + ' · ' + hit.step + ' · Drag to scrub'
      : frames[0].joints[index].name + action;
    tag.style.left = Math.max(0, Math.min(e.offsetX + 12, canvas.clientWidth - tag.offsetWidth - 6)) + 'px';
    tag.style.top = Math.max(5, e.offsetY - 31) + 'px';
  }
  canvas.addEventListener('pointerleave', () => {
    el('hover').hidden = true;
  });
  window.addEventListener('keydown', (e) => {
    if (e.altKey || el('stateGraph').open) return;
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
    if (poseStrip.shortcut(e) || frameShortcut(e)) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' && guides.toolbar.dismiss()) return e.preventDefault();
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
            escape: document.body.classList.contains('focus')
              ? 'expand'
              : clip.active()
                ? 'clipExit'
                : 'motionTab',
          };
    const id = Object.hasOwn(bindings, k) && bindings[k];
    if (id) {
      e.preventDefault();
      el(id).click();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (graph.dirty() || clip.dirty() || rigsState.some(changed)) {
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
  const workspace = createWorkspace(el, { take: () => state.take, commit, seek });
  initializeTimeline(seek, finalStep, {
    select(joint, step) {
      if (physics || designer.open()) return;
      if (!posing || !selection.has(joint)) pickPose(joint);
      else {
        setPanel(true, selection.promote(joint));
      }
      seek(step);
      return state.take;
    },
    retime({ take, joint, step, target, copy, all }) {
      if (state.take !== take || !posing || joint !== selected) return;
      const picked = take.keys.filter((k) => k.step === step && (all || selection.has(k.joint)));
      if (!picked.length || step === target) return;
      const channels = new Set(picked.map((k) => k.joint));
      if (take.keys.some((k) => channels.has(k.joint) && k.step === target)) {
        notify('A selected bone already has a key here. Choose an empty step.');
        seek(step);
        return;
      }
      const keys = take.keys.filter((k) => copy || k.step !== step || !channels.has(k.joint));
      keys.push(...picked.map(({ pathCenter, ...key }) => ({ ...key, step: target })));
      seek(commit({ ...take, keys }) ? target : step);
    },
  });
  choose(0);
  playback(false);
  function animate(now) {
    // Freeze at the exact subframe. A trial that finishes under the dialog
    // still owns its normal pause and playhead reset.
    const elapsed = (now - last) / 1000;
    const rate = playbackRate();
    if (clip.active()) {
      if (playing && !el('guide').open) clip.advance(elapsed * rate, section);
    } else if (playing && !el('guide').open && !el('newRig').open) {
      if (section) {
        phase = previewTime(section, elapsed * rate, (i) => (i * seconds) / intervals()) / seconds;
      } else {
        const next = advancePhase(phase, elapsed, seconds, looping, rate);
        if (next.wrapped) walked = view.wrapGrid(walked + frames[0].travel);
        if (next.ended) playback(false);
        phase = next.ended && trial ? 1 : next.phase;
      }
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
