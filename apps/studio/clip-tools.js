import { recordingIndex } from './recording.js';
import { defaults } from './core.js';
import { createClipMuscleSamples } from './clip-muscle.js';
import { peakShift, withCorrection } from './clip-results.js';
import { runWorker } from './recording-job.js';
import { trackedPose } from './tracked-preview.js';

const mm = (distance) => (1000 * distance).toFixed(2) + ' mm';
const tabs = ['pose', 'motion', 'physics', 'muscle'];
const sliders = [
  ['clipStrength', 'strength', 100],
  ['clipFriction', 'friction', 1],
  ['clipInfluence', 'influence', 100],
];

export function clipModel(source) {
  const { resolved, editorKeys = [], take } = source;
  const {
    strength = 1,
    friction = take.physics?.friction ?? defaults.friction,
    influence = 1,
  } = resolved ?? {};
  const settings = { strength, friction, influence };
  if (resolved?.autoPhysics) settings.autoPhysics = true;
  if (resolved?.secondary) settings.secondary = resolved.secondary;
  if (resolved?.secondaryOnly) settings.secondaryOnly = true;
  return { keys: editorKeys, take, settings, solve: !!resolved };
}

export function withAutoPhysics(model, enabled) {
  const settings = { ...model.settings };
  if (enabled) settings.autoPhysics = true;
  else delete settings.autoPhysics;
  if (settings.secondary && !enabled) settings.secondaryOnly = true;
  else delete settings.secondaryOnly;
  return { ...model, settings, solve: enabled || !!settings.secondary };
}

export function withSecondary(model, profile) {
  const { secondary, secondaryOnly, ...settings } = model.settings;
  const primary = model.solve && !secondaryOnly;
  if (profile) {
    settings.secondary = profile;
    if (!primary) settings.secondaryOnly = true;
  }
  return { ...model, settings, solve: primary || !!profile };
}

export function withCorrectionPass(model) {
  const { secondaryOnly, ...settings } = model.settings;
  return { ...model, settings, solve: true };
}

// Only the active clip owns these controls. Draft and clip have different
// clocks, WASM instances, history and worker lifetimes.
export function createClipTools({
  el,
  bytes,
  get,
  motionCore,
  muscles,
  change,
  update,
  show,
  seek,
  notify,
  dragging,
}) {
  const controls = el('clipControls').content;
  el('pose').before(
    ...['clipActions', 'clipPhysics', 'clipMotion'].map((id) => controls.querySelector('#' + id)),
  );
  el('muscleWindow').after(controls.querySelector('#clipPulse'));
  const curve = el('muscleShiftCurve');
  const changeSeek = el('clipChangeSeek');
  changeSeek.oninput = () => seek(changeSeek.valueAsNumber);
  const ghosts = ['clipCompare', 'clipBefore', 'clipEdited', 'muscleCompare'];
  let prior, worker, timer, muted, metrics;
  const active = () => !!prior;
  const mode = () => document.body.dataset.clip;
  const status = (message) => (el('clipStatus').textContent = message);
  const busy = () => !!worker && !worker.compare;
  const refreshButtons = () => {
    const clip = get();
    el('clipActions').setAttribute('aria-busy', busy());
    el('save').disabled = el('export').disabled = el('clipCorrect').disabled = busy();
    el('clipCorrect').textContent = busy() ? 'Correcting…' : clip.resolved ? 'Recalculate' : 'Correct motion';
    el('clipClear').hidden = !clip.model.solve;
    el('clipEditedRow').hidden = !clip.resolved;
    el('clipReset').disabled = clip.model === clip.initial;
    el('reset').disabled = el('clipReset').disabled;
    el('reviewTab').setAttribute('aria-pressed', mode() === 'motion');
  };

  function cancel() {
    clearTimeout(timer);
    worker?.controller.abort();
    worker = undefined;
  }

  function forgetMute() {
    if (worker?.compare) cancel();
    muted = undefined;
    curve.toggleAttribute('hidden', true);
    el('musclePeakShift').hidden = true;
  }

  function exclusive(id) {
    if (el(id).checked) for (const name of ghosts) if (name !== id) el(name).checked = false;
    compare();
    show();
  }
  for (const id of ghosts.slice(0, 3)) el(id).onchange = () => exclusive(id);

  function report(stats) {
    const target = el('clipReport');
    target.replaceChildren();
    el('clipSlip').hidden = !stats;
    if (!stats) return;
    const peakSlip = Math.max(stats.slipBefore, stats.slipAfter, 1e-9);
    el('clipSlip').toggleAttribute('data-still', peakSlip < 1e-6);
    el('clipSlip').querySelector('h3').textContent =
      peakSlip < 1e-6 ? 'No measured foot slip' : 'Peak foot slip';
    el('clipSlipBefore').style.width = (100 * stats.slipBefore) / peakSlip + '%';
    el('clipSlipAfter').style.width = (100 * stats.slipAfter) / peakSlip + '%';
    el('clipCorrectionPeak').hidden = !(stats.peak.distance > 0);
    el('clipCorrectionPeak').onclick = () => seek(stats.peak.step);
    const row = (name, value) => {
      const p = document.createElement('p');
      const label = document.createElement('strong');
      label.textContent = value;
      p.append(name, document.createElement('br'), label);
      target.append(p);
    };
    row('Peak contact slip', mm(stats.slipBefore) + '/s → ' + mm(stats.slipAfter) + '/s');
    row('Largest joint correction', mm(stats.peak.distance) + ' · sample ' + (stats.peak.step + 1));
    row('Contact pass', stats.changed + ' adjusted · ' + stats.protected + ' protected');
    if (stats.plants !== undefined) {
      row('Stable foot plants', String(stats.plants));
      if (stats.lifted) row('Floor clearance', stats.lifted + ' samples adjusted');
      row('Peak centre of mass shift', mm(stats.weightShift));
      row('Weight transfer', stats.balanced + ' samples adjusted');
      if (stats.flights) row('Flight arcs adjusted', String(stats.flights));
      if (stats.selfPeak) {
        const { a, b, depth, step } = stats.selfPeak;
        const joints = get().source.rig.joints;
        row(
          'Self contacts',
          stats.selfContacts + ' detected · ' + stats.selfCorrections + ' samples adjusted',
        );
        row('Deepest overlap before separation', joints[a].name + ' / ' + joints[b].name + ' · ' + mm(depth));
        const button = document.createElement('button');
        button.className = 'secondary';
        button.id = 'clipSelfContact';
        button.textContent = 'Review sample ' + (step + 1);
        button.onclick = () => {
          if (el('weight').getAttribute('aria-pressed') !== 'true') el('weight').click();
          seek(step);
        };
        target.append(button);
      }
    }
    if (stats.secondaryBones !== undefined)
      row('Secondary motion', stats.secondaryBones + ' soft bones · ' + mm(stats.secondaryPeak) + ' peak');
    if (get().model.take.muscles?.length)
      row('Muscle pass', stats.pulled + ' adjusted · ' + mm(stats.pullShift) + ' peak');
    if (stats.skipped) row('Solver intervals skipped', String(stats.skipped));
  }

  function review() {
    const clip = get();
    if (mode() !== 'motion' || busy() || dragging()) {
      clip.reviewed = undefined;
      return;
    }
    if (clip.reviewed !== clip.evaluator) {
      const a = clip.source.track.positions;
      const b = clip.evaluator.bake().track.positions;
      const values = new Float64Array(Math.min(480, clip.source.count));
      const peak = peakShift(clip.source, a, b, values);
      changeSeek.max = clip.source.count - 1;
      el('clipChangeCurve').setAttribute(
        'd',
        Array.from(
          values,
          (squared, i) =>
            (i ? 'L' : 'M') +
            (240 * i) / (values.length - 1) +
            ' ' +
            (56 - (52 * Math.sqrt(squared)) / (peak.distance || 1)),
        ).join(' '),
      );
      clip.reviewed = clip.evaluator;
      clip.peak = peak;
      el('clipPeak').disabled = !peak.distance;
      el('clipDelta').textContent = peak.distance
        ? 'Largest change from the recording · ' +
          clip.source.rig.joints[peak.joint].name +
          ' moved ' +
          mm(peak.distance) +
          ' at sample ' +
          (peak.step + 1) +
          '.'
        : 'All joints match the original motion.';
    }
  }

  function displayComparison(positions) {
    const clip = get();
    const values = new Float64Array(Math.min(480, clip.source.count));
    const peak = peakShift(clip.source, clip.resolved.positions, positions, values);
    muted = { source: { ...clip.source, track: { positions } }, peak };
    el('musclePeakShift').hidden = peak.distance === 0;
    el('muscleCompareStatus').textContent = peak.distance
      ? mm(peak.distance) +
        ' peak · ' +
        clip.source.rig.joints[peak.joint].name +
        ' · sample ' +
        (peak.step + 1)
      : 'No measurable displacement from this pull.';
    const points = values.map((n) => 48 - (44 * Math.sqrt(n)) / (peak.distance || 1));
    curve
      .querySelector('path')
      .setAttribute(
        'd',
        Array.from(points, (y, i) => (i ? 'L' : 'M') + (200 * i) / (values.length - 1) + ' ' + y).join(' '),
      );
    curve.toggleAttribute('hidden', false);
    show();
  }

  function compare() {
    forgetMute();
    if (!el('muscleCompare').checked || mode() !== 'muscle') return;
    const index = muscles.selectedIndex();
    if (index < 0) return;
    const label = el('muscleCompareStatus');
    if (busy()) {
      label.textContent = 'Waiting for correction…';
      return;
    }
    if (!get().resolved) {
      label.textContent = 'Choose Correct motion to apply the pulls first.';
      return;
    }
    label.textContent = 'Solving without this pull…';
    schedule(index);
  }

  // A delayed or aborted calculation must never overwrite a new edit.
  // Post only the input bank. Never send the detector or an older solve.
  function schedule(mute) {
    cancel();
    const clip = get();
    const { source, keys, model } = clip;
    const { before, ...input } = source;
    const job = { controller: new AbortController(), compare: mute !== undefined };
    worker = job;
    if (!job.compare)
      status(
        model.settings.secondaryOnly
          ? 'Calculating follow-through…'
          : model.settings.autoPhysics
            ? 'Balancing motion and planting feet…'
            : 'Updating contacts and muscle pulls…',
      );
    refreshButtons();
    async function solve() {
      if (job !== worker) return;
      if (dragging()) {
        timer = setTimeout(solve, 90);
        return;
      }
      try {
        const payload = { source: input, keys, settings: model.settings, mute };
        const result = await runWorker({ bytes, clip: payload }, job.controller.signal);
        // A user may have just grabbed a handle while the worker was
        // finishing. Keep the drag evaluator stable until release. The
        // first actual edit will cancel this job and invalidate its result.
        while (worker === job && dragging()) await new Promise((resolve) => setTimeout(resolve, 60));
        if (worker !== job) return;
        worker = undefined;
        if (job.compare) return displayComparison(result.positions);
        clip.resolved = { ...model.settings, positions: result.positions };
        clip.stats = result.stats;
        clip.evaluator = withCorrection(source, clip.authored, clip.resolved);
        refresh();
        update();
      } catch (error) {
        if (job.controller.signal.aborted) return;
        worker = undefined;
        if (job.compare) el('muscleCompareStatus').textContent = error.message;
        else {
          status('Showing edited poses. ' + error.message);
          refreshButtons();
          muscles.refresh(clip.source.rig.joints);
          review();
          show();
          notify(error.message);
        }
      }
    }
    timer = setTimeout(solve, 140);
  }

  function measurements() {
    const clip = get();
    if (mode() !== 'muscle' || !clip.model.take.muscles?.length || busy() || dragging()) return;
    if (metrics?.evaluator === clip.evaluator) return metrics;
    const sequence = clip.evaluator.bake();
    const sample = createClipMuscleSamples(motionCore(), sequence);
    const last = sequence.count - 1;
    const n = Math.min(960, last);
    // Preserve even a one-sample pulse on a long take. Include both
    // sides of every transition in addition to the overview samples.
    const indices = new Set(Array.from({ length: n + 1 }, (_, i) => Math.round((last * i) / n)));
    for (const route of sequence.take.muscles) {
      for (const fraction of [route.onset, route.release]) {
        const i = recordingIndex(sequence, fraction * sequence.rig.duration, false);
        for (let j = Math.max(0, i - 1); j <= Math.min(last, i + 1); ++j) indices.add(j);
      }
    }
    const steps = [...indices].sort((a, b) => a - b);
    const frames = steps.map(sample);
    const phase = (i) => sequence.times[i] / sequence.rig.duration;
    metrics = { evaluator: clip.evaluator, sample, frames, steps, phase, last };
    return metrics;
  }

  function refresh() {
    const clip = get();
    const { model, resolved, stats } = clip;
    const auto = model.solve && model.settings.autoPhysics;
    el('clipPhysicsTitle').textContent = auto ? 'Auto physics' : 'Motion correction';
    el('clipPhysicsHint').textContent = auto
      ? 'Carry momentum through poses, plant feet and ease limbs apart. Weight shows the centre of mass and any remaining overlaps.'
      : 'Settle contacts between poses. Keys and timing stay fixed. Further edits update the correction automatically.';
    el('clipStrengthLabel').textContent = auto ? 'Physics strength' : 'Contact correction';
    metrics = undefined;
    forgetMute();
    for (const [id, key, scale] of sliders) {
      el(id).value = model.settings[key] * scale;
      el(id).oninput();
    }
    el('clipSpeed').value = clip.speed;
    el('clipSpeed').oninput();
    report(stats);
    status(
      resolved
        ? stats
          ? (stats.peak.distance ? mm(stats.peak.distance) + ' peak correction' : 'No correction applied') +
            ' · keys protected' +
            (stats.skipped ? ' · some intervals skipped' : '')
          : 'Saved correction · keys protected'
        : 'Keep original timing and protect every keyed pose.',
    );
    if (model.solve && !resolved) schedule();
    if (busy()) {
      el('clipChangeCurve').setAttribute('d', '');
      el('clipDelta').textContent = 'Calculating changes…';
      el('clipPeak').disabled = true;
    }
    refreshButtons();
    muscles.refresh(clip.source.rig.joints);
    review();
    compare();
  }

  function panel(name, slot) {
    if (!active() || !tabs.includes(name)) return;
    if (!el('dataPanel').hidden) el('dataTab').click();
    document.body.dataset.clip = name;
    el('pose').hidden = name !== 'pose';
    el('physics').hidden = name !== 'muscle';
    el('clipMotion').hidden = name !== 'motion';
    el('clipPhysics').hidden = name !== 'physics';
    for (const tab of tabs) el(tab + 'Tab').setAttribute('aria-pressed', tab === name);
    if (name !== 'muscle') {
      el('muscleCompare').checked = false;
      metrics = undefined;
    }
    muscles.toggle(name === 'muscle', get().source.rig.joints, slot);
    el('inspector').scrollTop = 0;
    refreshButtons();
    review();
    compare();
    show();
  }

  function enter() {
    const ids = [...tabs.map((tab) => tab + 'Tab'), 'reviewTab'];
    const handlers = ['reviewTab', 'muscleCompare', 'musclePeakShift', 'muscleShiftCurve'];
    prior = {
      tabs: ids.map((id) => [id, el(id).getAttribute('aria-pressed'), el(id).getAttribute('aria-controls')]),
      handlers: handlers.map((id) => [id, el(id).onclick, el(id).onchange]),
      physicsHidden: el('physics').hidden,
      muscles: !el('muscles').hidden,
      // The main editor has already switched its take provider here.
      // Remember the parked selection independently of the incoming routes.
      slot: muscles.currentSlot(),
      compare: el('muscleCompare').checked,
      reset: el('reset').title,
      disabled: el('reset').disabled,
      save: el('save').disabled,
    };
    el('reset').title = 'Restore opening version of this motion';
    el('physicsTab').setAttribute('aria-controls', 'clipPhysics');
    el('motionTab').setAttribute('aria-controls', 'clipMotion');
    el('reviewTab').setAttribute('aria-controls', 'clipMotion');
    el('reviewTab').onclick = () => panel(mode() === 'motion' ? 'pose' : 'motion');
    el('muscleCompare').onchange = () => exclusive('muscleCompare');
    el('musclePeakShift').onclick = () => {
      if (muted) seek(muted.peak.step);
    };
    curve.onclick = (e) => {
      if (!muted) return;
      const box = curve.getBoundingClientRect();
      seek(Math.round(((e.clientX - box.left) / box.width) * (get().source.count - 1)));
    };
    for (const id of ghosts) el(id).checked = false;
    panel(get().panel ?? 'pose', get().slot ?? 0);
    refresh();
  }

  function leave() {
    get().panel = mode();
    get().slot = muscles.currentSlot();
    cancel();
    forgetMute();
    metrics = undefined;
    for (const [id, pressed, controls] of prior.tabs) {
      el(id).setAttribute('aria-pressed', pressed);
      el(id).setAttribute('aria-controls', controls);
    }
    for (const [id, click, change] of prior.handlers) {
      el(id).onclick = click;
      el(id).onchange = change;
    }
    el('physics').hidden = prior.physicsHidden;
    el('muscleCompare').checked = prior.compare;
    el('reset').title = prior.reset;
    el('reset').disabled = prior.disabled;
    el('save').disabled = prior.save;
    const { muscles: open, slot } = prior;
    prior = undefined;
    return (joints) => muscles.toggle(open, joints, slot);
  }

  function route(frame, step) {
    if (mode() === 'motion') {
      changeSeek.value = step;
      const x = (240 * step) / (get().source.count - 1);
      el('clipChangeCursor').setAttribute('x1', x);
      el('clipChangeCursor').setAttribute('x2', x);
    }
    const selected = muscles.selectedIndex();
    if (selected >= 0) {
      const { source, model } = get();
      const { onset, release } = model.take.muscles[selected];
      const duration = source.rig.duration;
      const t = source.times[step] / duration;
      el('clipOnset').disabled = t >= release || t === onset;
      el('clipRelease').disabled = t <= onset || t === release;
      el('clipWindow').textContent =
        (onset * duration).toFixed(3) + ' s – ' + (release * duration).toFixed(3) + ' s';
    }
    const sampler = measurements();
    if (sampler) Object.assign(frame, sampler.sample(step));
    if (muted) {
      const x = (200 * step) / (get().source.count - 1);
      const line = curve.querySelector('line');
      line.setAttribute('x1', x);
      line.setAttribute('x2', x);
    }
    return muscles.show(frame, step);
  }
  function fill(field) {
    const level = (field.valueAsNumber - Number(field.min)) / (Number(field.max) - Number(field.min));
    field.style.setProperty('--value', 100 * level + '%');
  }
  for (const [id, key, scale] of sliders) {
    const field = el(id);
    const output = field.closest('label').querySelector('output');
    field.oninput = () => {
      fill(field);
      output.textContent = scale === 100 ? field.value + '%' : field.valueAsNumber.toFixed(2);
    };
    field.onchange = () =>
      change(
        withCorrectionPass({
          ...get().model,
          settings: { ...get().model.settings, [key]: field.valueAsNumber / scale },
        }),
      );
  }
  el('clipSpeed').oninput = () => {
    fill(el('clipSpeed'));
    get().speed = el('clipSpeed').valueAsNumber;
    el('clipSpeed').closest('label').querySelector('output').textContent = get().speed.toFixed(2) + '×';
  };
  // Re-solving an opened file can change its saved result. It must
  // create an undo point even if the numerical settings did not change.
  el('clipCorrect').onclick = () => change(withCorrectionPass(get().model));
  function markPulse(start) {
    const { source, step, model } = get();
    const { onset, release } = model.take.muscles[muscles.selectedIndex()];
    const t = source.times[step] / source.rig.duration;
    muscles.setWindow(start ? t : onset, start ? release : t);
  }
  el('clipOnset').onclick = () => markPulse(true);
  el('clipRelease').onclick = () => markPulse(false);
  el('clipClear').onclick = () => change(withSecondary(withAutoPhysics(get().model, false), null));
  el('clipEditMuscles').onclick = () => panel('muscle');
  el('clipPeak').onclick = () => seek(get().peak.step);
  el('clipReset').onclick = () => change(get().initial);
  el('clipStart').onclick = () => seek(0);
  el('clipEnd').onclick = () => seek(get().source.count - 1);
  return {
    enter,
    endDrag() {
      if (mode() === 'muscle' && !busy()) muscles.refresh(get().source.rig.joints);
      review();
    },
    leave,
    refresh,
    measurements,
    panel,
    compare,
    route,
    busy,
    cancel,
    ghost(step) {
      if (muted) return trackedPose(muted.source, step);
      if (get().resolved && el('clipEdited').checked) return get().authored.pose(step);
    },
  };
}
