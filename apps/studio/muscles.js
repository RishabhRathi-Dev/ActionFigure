import { createEstimator } from './estimator.js';
import { steps } from './core.js';

// Two different scales. Command and activation share 0–100% in the upper
// strip. Tension uses 0–peak newtons below it. Each point is an actual
// output sample, not an interpolated estimate of an internal solver tick.
function createTrace(el, seek) {
  const trace = el('muscleTrace');
  const slider = el('traceSeek');
  const peak = el('tracePeak');
  el('viewport').insertBefore(trace, el('hover'));
  const roomy = matchMedia('(min-width: 1000px) and (min-height: 620px)');
  trace.open = roomy.matches;
  roomy.onchange = () => {
    if (!roomy.matches) trace.open = false;
  };
  let clock;
  slider.oninput = () => {
    if (!clock) return seek(slider.valueAsNumber);
    const phase = slider.valueAsNumber / clock.last;
    let lo = 0,
      hi = clock.last;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (clock.phase(mid) < phase) lo = mid;
      else hi = mid;
    }
    seek(phase - clock.phase(lo) <= clock.phase(hi) - phase ? lo : hi);
  };
  let highest = 0;
  peak.onclick = () => seek(highest);
  const px = (x) => Number(x.toFixed(3));

  function bind(muscle, frames, index, recorded) {
    clock = recorded;
    if (clock) frames = clock.frames;
    trace.hidden = !muscle || !frames.at(-1)?.muscles?.[index];
    if (trace.hidden) return;
    const last = frames.length - 1;
    const cycles = clock ? 1 : last / steps;
    const width = 240 / cycles;
    let ticks = 'M0 38H240M0 78H240';
    let command = '';
    for (let i = 0; i < cycles; i++) {
      if (i) ticks += 'M' + px(i * width) + ' 0V80';
      const a = px((i + muscle.onset) * width);
      const b = px((i + muscle.release) * width);
      command += 'M' + a + ' 38V' + px(38 - 35 * muscle.excitation) + 'H' + b + 'V38Z';
    }
    el('traceTicks').setAttribute('d', ticks);
    el('traceCommand').setAttribute('d', command);
    let max = 0;
    highest = 0;
    for (let i = 1; i <= last; i++) {
      const value = frames[i].muscles[index].tension;
      if (value > max) {
        max = value;
        highest = clock ? clock.steps[i] : i;
      }
    }
    // Sample zero is the initial state. It has no measured tick.
    let response = 'M0 38';
    let force = '';
    for (let i = 1; i <= last; i++) {
      const sample = frames[i].muscles[index];
      const x = px(240 * (clock ? clock.phase(clock.steps[i]) : i / last));
      response += 'L' + x + ' ' + px(38 - 35 * sample.activation);
      force += (i === 1 ? 'M' : 'L') + x + ' ' + px(78 - 33 * (sample.tension / (max || 1)));
    }
    el('traceResponse').setAttribute('d', response);
    el('traceForce').setAttribute('d', force);
    el('traceMuscleName').textContent = muscle.name;
    el('traceEnd').textContent = clock ? clock.last + 1 : last;
    slider.max = clock?.last ?? last;
    peak.disabled = max === 0;
    peak.textContent = max > 0 ? 'Peak ' + formatForce(max) + ' ↗' : 'No tension';
  }

  function update(step, sample) {
    if (trace.hidden) return;
    const force = sample ? formatForce(sample.tension) : 'Initial';
    el('traceMuscleForce').textContent = force;
    slider.value = clock ? clock.phase(step) * clock.last : step;
    slider.setAttribute('aria-valuetext', 'Sample ' + (clock ? step + 1 : step) + ' · ' + force);
    const x = px(240 * (clock ? clock.phase(step) : step / slider.max));
    el('traceCursor').setAttribute('x1', x);
    el('traceCursor').setAttribute('x2', x);
  }
  return { bind, update };
}

function formatForce(value) {
  return (value > 0 && value < 0.01 ? value.toExponential(1) : value.toFixed(2)) + ' N';
}

function showEffect(el, muscle, sample) {
  const effect = el('muscleEffect');
  const hint = el('muscleInterpretation');
  if (!sample) {
    effect.textContent = 'No force sample';
    hint.textContent = document.body.hasAttribute('data-clip')
      ? 'Scrub the take to inspect this pull.'
      : 'Scrub a completed trial past its first frame to see the response.';
  } else if (!sample.tension) {
    effect.textContent = 'No pull at this sample';
    hint.textContent = !muscle.capacity
      ? 'Set a nonzero capacity to enable active force.'
      : !muscle.excitation
        ? 'Raise excitation for an active pull. The spring can still pull above slack length.'
        : 'Scrub into the excitation window or select Peak on the graph.';
  } else {
    effect.textContent =
      sample.work > 0
        ? 'Shortening · adds energy'
        : sample.work < 0
          ? 'Lengthening · absorbs energy'
          : 'Holding tension';
    const passive =
      sample.length > muscle.restLength &&
      muscle.stiffness * (sample.length - muscle.restLength) + muscle.damping * sample.rate > 0;
    hint.textContent = passive
      ? 'The stretched passive branch contributes to this pull.'
      : 'A longer moment arm gives more torque for the same pull.';
  }
}

// Edit immutable take data through the same commit and history path as pose keys.
// Only the selected slot and uncommitted form values live in this inspector.
export function createMuscles({
  el,
  core,
  getCore = () => core,
  take,
  commit,
  redraw,
  notify,
  frames,
  recording = () => undefined,
  pause,
  seek,
  onSelect,
}) {
  const fields = [
    ['muscleOnset', 'onset', 100],
    ['muscleRelease', 'release', 100],
    ['muscleCapacity', 'capacity', 1],
    ['muscleResponse', 'activationTime', 1000],
    ['muscleRest', 'restLength', 1000],
    ['muscleStiffness', 'stiffness', 1],
    ['muscleDamping', 'damping', 1],
  ];
  const anchors = [
    ['origin', 'Origin'],
    ['guide', 'Guide'],
    ['insertion', 'Insertion'],
  ];
  const trace = createTrace(el, seek);
  const cable = el('musclePath');
  cable.insertAdjacentHTML(
    'afterbegin',
    `<defs>
    <marker id="inwardPull" viewBox="0 0 14 8" refX="14" refY="4" markerWidth="14" markerHeight="8"
      markerUnits="userSpaceOnUse" orient="auto-start-reverse">
      <path d="M7 0L0 4L7 8Z" fill="white"/>
    </marker>
  </defs>`,
  );
  const estimator = createEstimator({ el, getCore, apply: (capacity) => edit({ capacity }) });
  const routes = () => take().muscles ?? [];
  let index = 0;
  let species = -1;
  let design;
  let library;
  let joints = [];
  const visible = () => !el('muscles').hidden;
  const selectedIndex = () => (visible() && routes()[index] ? index : -1);

  function presets() {
    if (!library) {
      try {
        library = getCore().musclePresets(species);
      } catch (error) {
        if (!design) throw error;
        // A valid hand-built rig can lack one of the anatomical landmarks.
        library = [];
      }
    }
    return library;
  }

  function replace(next, selection) {
    const data = { ...take() };
    if (next.length) data.muscles = next;
    else delete data.muscles;
    const prior = index;
    index = selection;
    if (!commit(data)) {
      index = prior;
      refresh(joints);
      return false;
    }
    return true;
  }

  function edit(change, fit = false) {
    const list = routes().slice();
    const selected = list[index];
    if (!selected) return;
    const muscle = { ...selected, ...change };
    if (muscle.onset >= muscle.release) {
      notify('Start excitation before release.');
      refresh(joints);
      return;
    }
    if (fit) {
      try {
        muscle.restLength = getCore().fitMuscle(species, muscle);
      } catch (error) {
        notify(error.message);
        refresh(joints);
        return;
      }
    }
    list[index] = muscle;
    return replace(list, index);
  }

  function add() {
    const list = routes();
    if (list.length >= 32) return;
    const source = list[index] ?? presets()[0];
    if (!source) return;
    const name = 'Muscle ' + (list.length + 1);
    replace([...list, { ...source, name, excitation: 0, stiffness: 0, damping: 0 }], list.length);
  }

  // Keep a partly drawn route out of the project, history and worker.
  // The second click fits the cable and submits one atomic edit.
  const banner = el('musclePickBanner');
  el('viewport').insertBefore(banner, el('hover'));
  const picker = el('musclePickJoint');
  const emptyAnchor = { joint: -1, fraction: 1 };
  let pending;
  function displayPicker() {
    banner.hidden = el('musclePicker').hidden = !pending;
    el('muscleDraw').setAttribute('aria-pressed', pending?.key === 'draw');
    for (const [key] of anchors) el(key + 'Pick').setAttribute('aria-pressed', pending?.key === key);
    if (!pending) return;
    const instruction =
      pending.key !== 'draw'
        ? 'Pick a bone for the ' + pending.key
        : pending.origin
          ? '2 / 2 · ' + joints[pending.origin.joint].name + ' → pick end bone'
          : '1 / 2 · Pick start bone';
    banner.firstElementChild.textContent = el('musclePrompt').textContent = instruction;
    picker.value = '';
  }

  function cancelPick() {
    if (!pending) return false;
    pending = undefined;
    displayPicker();
    redraw();
    return true;
  }

  function startPick(key) {
    if (pending?.key === key) return cancelPick();
    pause();
    pending = { key, take: take(), index };
    displayPicker();
    redraw();
    if (matchMedia('(max-width: 680px)').matches) el('viewport').scrollIntoView({ block: 'nearest' });
  }

  function attach(key, joint) {
    const previous = routes()[index]?.[key];
    if (!previous) return false;
    const fraction = joint < 0 ? 1 : previous.joint < 0 ? 0.5 : previous.fraction;
    return edit({ [key]: { joint, fraction } }, true);
  }

  function pick(joint) {
    if (!pending || !visible()) return false;
    if (!Number.isInteger(joint) || joint <= 0 || joint >= joints.length) {
      notify('Pick a bone with a parent. The root has no segment.');
      return true;
    }
    if (pending.key !== 'draw') {
      attach(pending.key, joint);
    } else if (!pending.origin) {
      pending.origin = { joint, fraction: 0.5 };
      displayPicker();
      redraw();
    } else {
      const origin = pending.origin;
      const insertion = { joint, fraction: 0.5 };
      const muscle = {
        name: 'Pull ' + (routes().length + 1),
        origin,
        insertion,
        guide: emptyAnchor,
        capacity: 10,
        excitation: 0,
        activationTime: 0.04,
        onset: 0,
        release: 1,
        stiffness: 0,
        damping: 0,
      };
      try {
        muscle.restLength = getCore().fitMuscle(species, muscle);
      } catch (error) {
        notify(error.message);
        picker.value = '';
        return true;
      }
      replace([...routes(), muscle], routes().length);
    }
    return true;
  }

  picker.onchange = () => pick(Number(picker.value));
  el('muscleDraw').onclick = () => startPick('draw');
  el('muscleCancel').onclick = el('muscleStopPick').onclick = cancelPick;

  function percent() {
    const input = el('excitation');
    input.style.setProperty('--value', input.value + '%');
    el('excitationValue').textContent = input.value + '%';
    const muscle = routes()[index];
    const pct = (v) => Number((100 * v).toFixed(2)) + '%';
    el('muscleWindow').textContent =
      input.valueAsNumber !== Math.round(muscle.excitation * 100)
        ? document.body.hasAttribute('data-clip')
          ? 'Release to update the correction'
          : 'Release to rerun the simulation'
        : pct(muscle.onset) +
          ' – ' +
          pct(muscle.release) +
          (document.body.hasAttribute('data-clip') ? ' of this take · ' : ' of each cycle · ') +
          formatForce(muscle.capacity) +
          ' capacity';
  }

  function number(input, update) {
    input.onchange = () => {
      if (input.validity.valid) update(input.valueAsNumber);
      else {
        notify('Enter a value from ' + input.min + ' to ' + input.max + '.');
        refresh(joints);
      }
    };
  }

  for (const [id, field, multiplier] of fields) number(el(id), (n) => edit({ [field]: n / multiplier }));

  for (const [key, label] of anchors) {
    const group = document.createElement('div');
    group.className = 'routeSite';
    const caption = document.createElement('label');
    caption.htmlFor = key + 'Joint';
    caption.textContent = label;
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.id = key + 'Pick';
    pick.textContent = 'Pick';
    pick.title = 'Pick ' + key + ' bone in viewport';
    pick.setAttribute('aria-label', pick.title);
    pick.onclick = () => startPick(key);
    const select = document.createElement('select');
    select.id = caption.htmlFor;
    const position = document.createElement('input');
    Object.assign(position, {
      id: key + 'Position',
      type: 'number',
      min: 0,
      max: 100,
      step: 'any',
      required: true,
    });
    position.setAttribute('aria-label', label + ' position in percent');
    group.append(caption, pick, select, position);
    el('anchorControls').append(group);
    select.onchange = () => attach(key, Number(select.value));
    number(position, (n) => edit({ [key]: { ...routes()[index][key], fraction: n / 100 } }, true));
  }

  function toggle(open, skeleton = joints, slot) {
    el('muscleTab').setAttribute('aria-pressed', open);
    el('trialHeading').textContent = open ? 'Custom pulls' : 'Body trial';
    el('trialSetup').hidden = el('trialReport').hidden = open;
    el('muscles').hidden = el('driveShortcut').hidden = !open;
    refresh(skeleton, slot);
  }
  el('muscleChoice').onchange = (event) => {
    index = Number(event.target.value);
    refresh(joints);
    redraw();
    onSelect?.();
  };
  el('muscleNew').onclick = () => {
    const source = presets()[0];
    if (!source || routes().length) return;
    replace([{ ...source, name: 'Knee pulse', excitation: 0.35, onset: 0.2, release: 0.5 }], 0);
  };
  el('muscleNeutral').onclick = el('muscleAdd').onclick = add;
  el('muscleRemove').onclick = () =>
    replace(
      routes().filter((_, i) => i !== index),
      index,
    );
  el('loadAnatomy').onclick = () => {
    const profile = estimator.profile(species);
    if (profile && replace(profile.muscles, 0)) el('estimator').open = true;
  };
  el('musclePresets').onclick = el('muscleReset').onclick = () => {
    if (presets().length) replace(presets(), 0);
  };
  el('muscleClear').onclick = () => replace([], 0);
  el('muscleFit').onclick = () => edit({}, true);
  el('muscleName').onchange = (event) => {
    const name = event.target.value.trim();
    if (name) edit({ name });
    else refresh(joints);
  };
  el('excitation').oninput = percent;
  el('excitation').onchange = (event) => edit({ excitation: event.target.valueAsNumber / 100 });
  el('muscles').onkeydown = (event) => {
    if (!event.target.matches('input[type=text],input[type=number]')) return;
    if (event.key === 'Escape') refresh(joints);
    if (event.key === 'Enter' || event.key === 'Escape') event.target.blur();
  };

  function refresh(skeleton, slot) {
    joints = skeleton;
    if (species !== take().species || design !== getCore().activeDesign) {
      species = take().species;
      design = getCore().activeDesign;
      library = undefined;
      index = 0;
      const choices = () => joints.slice(1).map((j, i) => new Option(j.name, i + 1));
      const placeholder = new Option('Choose a bone…', '');
      placeholder.disabled = true;
      picker.replaceChildren(placeholder, ...choices());
      for (const [key] of anchors) {
        const options = choices();
        if (key === 'guide') options.unshift(new Option('No guide', -1));
        el(key + 'Joint').replaceChildren(...options);
      }
    }
    if (slot >= 0) index = slot;
    if (pending && (!visible() || pending.take !== take() || pending.index !== index)) pending = undefined;
    displayPicker();
    const list = routes();
    index = Math.min(index, Math.max(list.length - 1, 0));
    trace.bind(visible() && list[index], frames(), index, visible() ? recording() : undefined);
    if (!visible()) return;
    const drive = take().physics;
    const mode = drive?.muscleOnly
      ? 'Muscles only'
      : drive?.assisted === false
        ? 'Motors'
        : 'Motors + stance guide';
    const clip = document.body.hasAttribute('data-clip');
    el('muscleMode').textContent = clip
      ? 'Recorded motion · pulls follow the full take'
      : 'Active drive · ' + mode;
    el('muscleProperties').querySelector('p').textContent = clip
      ? 'Start and release are percentages of the full take. Activation rises and fades with the response time.'
      : 'Excitation runs between these points in each cycle. Activation rises and fades with the response time.';
    el('muscleEmpty').hidden = list.length > 0;
    el('muscleEditor').hidden = !list.length;
    el('muscleDraw').disabled = list.length >= 32;
    const count = presets().length;
    el('musclePresets').hidden = !!list.length || !count;
    el('musclePresets').textContent = 'Load ' + count + ' presets';
    el('muscleReset').hidden = !count;
    el('muscleNeutral').hidden = !count;
    el('loadAnatomy').hidden = !estimator.profile(species)?.muscles.length;
    el('muscleNew').closest('.muscleIntro').hidden = !count;
    if (!list.length) return;
    const m = list[index];
    estimator.bind(species, m);
    el('muscleChoice').replaceChildren(...list.map((item, i) => new Option(i + 1 + ' · ' + item.name, i)));
    el('muscleChoice').value = index;
    el('muscleAdd').disabled = list.length >= 32;
    el('muscleName').value = m.name;
    el('muscleRoute').textContent = anchors
      .map(([key]) => joints[m[key].joint]?.name)
      .filter(Boolean)
      .join(' → ');
    el('excitation').value = m.excitation * 100;
    percent();
    for (const [key] of anchors) {
      const anchor = m[key];
      el(key + 'Joint').value = anchor.joint;
      el(key + 'Position').disabled = anchor.joint < 0;
      el(key + 'Position').value = anchor.joint < 0 ? '' : Number((100 * anchor.fraction).toFixed(4));
    }
    for (const [id, field, multiplier] of fields)
      el(id).value = Number((m[field] * multiplier).toPrecision(8));
  }

  function show(frame, step) {
    if (pending?.origin) {
      cable.removeAttribute('data-pulling');
      return { origin: pending.origin, guide: emptyAnchor, insertion: emptyAnchor };
    }
    if (!visible() || !routes()[index]) return null;
    const muscle = routes()[index];
    const sample = frame.muscles?.[index];
    const valid = sample?.length > 0;
    const force = valid ? sample.tension : 0;
    const fraction = force ? Math.min(1, force / (muscle.capacity || force)) : 0;
    cable.style.setProperty('--pull-width', (2.5 + 5 * fraction).toFixed(2));
    cable.toggleAttribute('data-pulling', force > 0);
    trace.update(step, valid ? sample : null);
    showEffect(el, muscle, valid ? sample : null);
    el('muscleTension').textContent = valid ? formatForce(sample.tension) : '—';
    el('muscleActivation').textContent = valid ? (100 * sample.activation).toFixed(1) + '%' : '—';
    el('muscleLength').textContent = valid ? (1000 * sample.length).toFixed(1) + ' mm' : '—';
    el('muscleRate').textContent = valid ? sample.rate.toFixed(3) + ' m/s' : '—';
    el('muscleLever').textContent = valid ? (1000 * sample.momentArm).toFixed(1) + ' mm' : '—';
    el('muscleTorque').textContent = valid
      ? (sample.tension * sample.momentArm).toPrecision(3) + ' N·m'
      : '—';
    el('muscleWork').textContent = valid ? sample.work.toPrecision(3) + ' J' : '—';
    el('muscleLimited').hidden = !valid || !(frame.muscleScale < 1);
    if (!el('muscleLimited').hidden)
      el('muscleLimited').textContent =
        'All custom pulls limited to ' + (frame.muscleScale * 100).toFixed(1) + '%';
    return muscle;
  }

  return {
    refresh,
    show,
    toggle,
    selectedIndex,
    currentSlot: () => index,
    setWindow: (onset, release) => edit({ onset, release }),
    pick,
    cancelPick,
    picking: () => !!pending,
    importProfile: (routes) => replace(routes, 0),
  };
}
