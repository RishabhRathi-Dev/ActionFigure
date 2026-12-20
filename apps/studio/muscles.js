import { createEstimator } from './estimator.js';

// Edit immutable take data through the same commit and history path as pose keys.
// Only the selected slot and uncommitted form values live in this inspector.
export function createMuscles({ el, core, take, commit, redraw, notify }) {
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
  const library = new Map();
  const estimator = createEstimator({ el, core, apply: (capacity) => edit({ capacity }) });
  const routes = () => take().muscles ?? [];
  let index = 0;
  let species = -1;
  let joints = [];
  const visible = () => !el('muscles').hidden;

  function presets() {
    if (!library.has(species)) library.set(species, core.musclePresets(species));
    return library.get(species);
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
    }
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
        muscle.restLength = core.fitMuscle(species, muscle);
      } catch (error) {
        notify(error.message);
        refresh(joints);
        return;
      }
    }
    list[index] = muscle;
    replace(list, index);
  }

  function add() {
    const list = routes();
    if (list.length >= 32) return;
    const source = list[index] ?? presets()[0];
    const name = 'Muscle ' + (list.length + 1);
    replace([...list, { ...source, name, excitation: 0, stiffness: 0, damping: 0 }], list.length);
  }

  function percent() {
    const input = el('excitation');
    input.style.setProperty('--value', input.value + '%');
    el('excitationValue').textContent = input.value + '%';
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
    group.append(caption, select, position);
    el('anchorControls').append(group);
    select.onchange = () => {
      const joint = Number(select.value);
      const previous = routes()[index][key];
      const fraction = joint < 0 ? 1 : previous.joint < 0 ? 0.5 : previous.fraction;
      edit({ [key]: { joint, fraction } }, true);
    };
    number(position, (n) => edit({ [key]: { ...routes()[index][key], fraction: n / 100 } }, true));
  }

  function toggle(open) {
    el('muscleTab').setAttribute('aria-pressed', open);
    el('trialHeading').textContent = open ? 'Custom pulls' : 'Body trial';
    el('trialSetup').hidden = el('trialReport').hidden = open;
    el('muscles').hidden = el('driveShortcut').hidden = !open;
    refresh(joints);
  }
  el('muscleChoice').onchange = (event) => {
    index = Number(event.target.value);
    refresh(joints);
    redraw();
  };
  el('muscleNew').onclick = el('muscleAdd').onclick = add;
  el('muscleRemove').onclick = () =>
    replace(
      routes().filter((_, i) => i !== index),
      index,
    );
  el('loadAnatomy').onclick = () => {
    replace(estimator.profile(species).muscles, 0);
    el('estimator').open = true;
  };
  el('musclePresets').onclick = el('muscleReset').onclick = () => replace(presets(), 0);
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

  function refresh(skeleton) {
    joints = skeleton;
    if (species !== take().species) {
      species = take().species;
      index = 0;
      for (const [key] of anchors) {
        const options = joints.slice(1).map((j, i) => new Option(j.name, i + 1));
        if (key === 'guide') options.unshift(new Option('No guide', -1));
        el(key + 'Joint').replaceChildren(...options);
      }
    }
    if (!visible()) return;
    const drive = take().physics;
    const mode = drive?.muscleOnly
      ? 'Muscles only'
      : drive?.assisted === false
        ? 'Motors'
        : 'Motors + stance guide';
    el('muscleMode').textContent = 'Active drive · ' + mode;
    const list = routes();
    el('muscleEmpty').hidden = list.length > 0;
    el('muscleEditor').hidden = !list.length;
    if (!list.length) {
      el('musclePresets').textContent = 'Load ' + presets().length + ' presets';
      return;
    }
    index = Math.min(index, list.length - 1);
    const m = list[index];
    estimator.bind(species, m);
    el('muscleChoice').replaceChildren(...list.map((item, i) => new Option(i + 1 + ' · ' + item.name, i)));
    el('muscleChoice').value = index;
    el('muscleAdd').disabled = list.length >= 32;
    el('muscleName').value = m.name;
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

  function show(frame) {
    if (!visible() || !routes()[index]) return null;
    const sample = frame.muscles?.[index];
    const valid = sample?.length > 0;
    el('muscleTension').textContent = valid ? sample.tension.toFixed(2) + ' N' : '—';
    el('muscleActivation').textContent = valid ? (100 * sample.activation).toFixed(1) + '%' : '—';
    el('muscleLength').textContent = valid ? (1000 * sample.length).toFixed(1) + ' mm' : '—';
    el('muscleRate').textContent = valid ? sample.rate.toFixed(3) + ' m/s' : '—';
    el('muscleLever').textContent = valid ? (1000 * sample.momentArm).toFixed(1) + ' mm' : '—';
    el('muscleWork').textContent = valid ? sample.work.toPrecision(3) + ' J' : '—';
    el('muscleLimited').hidden = !valid || !(frame.muscleScale < 1);
    if (!el('muscleLimited').hidden)
      el('muscleLimited').textContent = 'Pull limited to ' + (frame.muscleScale * 100).toFixed(1) + '%';
    return routes()[index];
  }

  return { refresh, show, toggle, importProfile: (routes) => replace(routes, 0) };
}
