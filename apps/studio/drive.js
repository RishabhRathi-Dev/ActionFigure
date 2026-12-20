import { healthyDrive, movements, rigs, steps, validCycles } from './core.js';

// Channels are always ordered by the incoming rod in the solver, including
// the additional grip if loaded. The root has no actuator channels.
const directions = ['+X', '−X', '+Y', '−Y', '+Z', '−Z'];
const direction = (channel) => directions[channel] ?? 'all six';
const force = (n) => (n >= 10000 ? (n / 1000).toFixed(1) + ' kN' : n.toFixed(2) + ' N');
const percent = (n) => (100 * n).toFixed(1) + '%';
const offset = (point) => (point - 1) * 12;

// A particle index is local to one layout. Source numbers survive pruning,
// free branches have unique names, and the payload moves after every append.
export function drivePoints(take, count) {
  const points = Array.from({ length: count }, (_, i) => {
    const bone = take.design?.bones[i];
    return bone?.source === -1 ? 'branch:' + bone.name : (bone?.source ?? i);
  });
  if (take.acting) points.push('payload');
  return points;
}

export function jointTrace(trial, point) {
  const { frames, take, movement } = trial;
  const start = frames[0];
  const count = start.joints.length + Number(take.acting);
  if (trial.muscleOnly !== true || !Number.isInteger(point) || point < 1 || point >= count)
    throw new Error('Select an active joint or grip.');
  const intervals = frames.length - 1;
  const ticks = start.stats.ticks;
  const routes = 6 * (count - 1);
  if (
    !Number.isInteger(take.species) ||
    !rigs[take.species] ||
    typeof take.acting !== 'boolean' ||
    !Number.isInteger(movement) ||
    !movements[movement] ||
    !validCycles(trial.cycles, movement, true) ||
    intervals !== steps * trial.cycles ||
    !Number.isSafeInteger(ticks) ||
    ticks <= 0 ||
    ticks % intervals !== 0 ||
    !Number.isFinite(start.duration) ||
    start.duration / ticks < 1 / 2000 - 1e-12 ||
    start.duration / ticks > 1 / 240 + 1e-12 ||
    start.duration <= 0 ||
    start.duration > Math.min(120, 30 * trial.cycles)
  )
    throw new Error('Invalid muscle trial or sample clock.');
  // Numeric values only. The sign belongs in the header, never a data cell.
  const header = [
    'species',
    'movement',
    'loaded',
    'point',
    'step',
    'tick',
    'seconds',
    ...directions.flatMap((dir) => {
      const name = (dir.startsWith('+') ? 'pos_' : 'neg_') + dir.at(-1);
      return ['activation_' + name, 'mean_tension_N_' + name];
    }),
  ];
  const rows = [header.join(',')];
  for (let step = 1; step <= intervals; ++step) {
    const frame = frames[step];
    if (
      frame.duration !== start.duration ||
      frame.stats.ticks !== ticks ||
      frame.joints.length !== start.joints.length ||
      Boolean(frame.prop) !== take.acting ||
      frame.stats.routes !== routes ||
      frame.drive?.length !== 2 * routes
    )
      throw new Error('Incomplete muscle drive history.');
    const tick = step * (ticks / intervals);
    const channels = frame.drive.subarray(offset(point), offset(point) + 12);
    if (channels.some((v, i) => !Number.isFinite(v) || v < 0 || (i % 2 === 0 && v > 1)))
      throw new Error('Invalid activation or tension.');
    rows.push(
      [
        take.species,
        movement,
        Number(take.acting),
        point,
        step,
        tick,
        (frame.duration * step) / intervals,
        ...channels,
      ].join(','),
    );
  }
  return rows.join('\r\n') + '\r\n';
}

export function createDriveMonitor({ el, slider, download, seek, change }) {
  const joint = el('drivePoint');
  const channel = el('driveChannel');
  channel.add(new Option('All six channels', -1));
  const rows = directions.map((label, index) => {
    channel.add(new Option(label, index));
    const row = el('driveRows').insertRow();
    row.insertCell().textContent = label;
    const activation = row.insertCell();
    const tension = row.insertCell();
    return { row, activation, tension };
  });

  let frame, trial, names, species, scale, responseMs;
  let points = [];
  let condition = healthyDrive;
  const setScale = slider(
    'conditionControls',
    'localCapacity',
    'Local capacity',
    0,
    1,
    0.01,
    percent,
    (value) => {
      scale = value;
      setScale(value);
    },
  );
  const setResponse = slider(
    'conditionControls',
    'globalResponse',
    'Global response',
    1,
    50,
    0.1,
    (n) => n.toFixed(2) + ' ms',
    (value) => {
      responseMs = value;
      setResponse(value);
    },
  );

  function show(sample) {
    frame = sample;
    const point = Number(joint.value);
    const data = frame?.drive;
    rows.forEach(({ row, activation, tension }, k) => {
      const at = offset(point) + k * 2;
      const amount = data?.[at] ?? 0;
      row.dataset.reduced =
        condition.point === point && (condition.channel === -1 || condition.channel === k);
      activation.style.setProperty('--amount', amount * 100 + '%');
      activation.textContent = data ? percent(amount) : '—';
      tension.textContent = data ? force(data[at + 1]) : '—';
    });
  }
  function chooseChannel() {
    const matched = Number(joint.value) === condition.point && Number(channel.value) === condition.channel;
    scale = matched ? condition.scale : 1;
    setScale(scale);
  }
  function chooseJoint() {
    channel.value = Number(joint.value) === condition.point ? condition.channel : -1;
    chooseChannel();
    show(frame);
  }
  joint.onchange = chooseJoint;
  channel.onchange = chooseChannel;
  el('applyDrive').onclick = () =>
    change({
      condition: {
        point: scale < 1 ? Number(joint.value) : 0,
        channel: scale < 1 ? Number(channel.value) : -1,
        scale,
        responseMs,
      },
    });
  el('resetDrive').onclick = () => change({ condition: undefined });
  el('driveCSV').onclick = () => {
    if (!trial) return;
    const point = Number(joint.value);
    const name = rigs[species][0].toLowerCase() + '-drive-' + point + '.csv';
    download(name, new Blob([jointTrace(trial, point)], { type: 'text/csv' }));
  };
  el('seekLimit').onclick = () => {
    if (!trial?.firstLimit) return;
    const { tick, point } = trial.firstLimit;
    joint.value = point;
    chooseJoint();
    seek(Math.ceil((tick * (trial.frames.length - 1)) / trial.frames[0].stats.ticks));
  };

  function clear() {
    trial = frame = undefined;
    el('driveMonitor').hidden = true;
    el('driveCSV').disabled = el('seekLimit').disabled = true;
  }

  function bind(take, joints) {
    const previous = species === take.species ? points[Number(joint.value)] : undefined;
    points = drivePoints(take, joints.length);
    species = take.species;
    condition = take.physics?.condition ?? healthyDrive;
    names = joints.map((j) => j.name);
    if (take.acting) names.push(rigs[species][1] + ' grip');
    joint.replaceChildren(...names.slice(1).map((name, i) => new Option(name, i + 1)));
    const retained = points.indexOf(previous);
    // All six movement frames have the left rear ankle at source 5.
    joint.value = condition.point || (retained > 0 ? retained : Math.max(1, points.indexOf(5)));
    chooseJoint();
    responseMs = condition.responseMs;
    setResponse(responseMs);
    const reduction = condition.point
      ? names[condition.point] + ' ' + direction(condition.channel) + ' at ' + percent(condition.scale)
      : 'No local reduction';
    el('driveCurrent').textContent = reduction + ' · ' + responseMs.toFixed(2) + ' ms';
    el('driveMonitor').hidden = false;
    el('driveLimit').textContent = 'Awaiting trial results.';
  }

  function complete(result) {
    trial = result;
    el('driveCSV').disabled = false;
    const event = trial.firstLimit;
    el('seekLimit').disabled = !event;
    if (!event) {
      el('driveLimit').textContent = 'No limits reached in this trial.';
      return;
    }
    const { point, channel, reason, tick, requested, available, pads } = event;
    const first = trial.frames[0];
    const time = ((tick * first.duration) / first.stats.ticks).toFixed(4);
    const cause = reason === 1 ? 'Capacity' : 'Response time';
    el('driveLimit').textContent = [
      cause + ' · ' + names[point] + ' ' + direction(channel),
      'Tick ' + tick + ' · ' + time + ' s · ' + pads + ' pads',
      'Need ' + force(requested) + ' · Have ' + force(available),
    ].join('\n');
  }
  return { show, clear, bind, complete };
}
