import { movements, restoreVectors } from './core.js';

const mm = (m) => (m * 1000).toFixed(m < 0.001 ? 3 : 1) + ' mm';
const seconds = (trial) => trial.frames[0].duration;
const distance = (frame, phase, travel) => (travel ? frame.travel * phase : 0);

// Compare actual samples, never interpolated forces or invented contact states.
// The playhead belongs to B. The final sample of a flight is not its first.
export function compareSamples(a, b, mode) {
  const last = a.frames.length - 1;
  const ratio = mode === 'time' ? seconds(b) / seconds(a) : 1;
  let peak = 0;
  const rows = [];
  for (const [i, frame] of b.frames.entries()) {
    const phase = i / (b.frames.length - 1);
    const index = Math.min(last, Math.round(phase * ratio * last));
    const original = a.frames[index];
    // Root motion is a view/export preference. Show both trials in B's space.
    const x = distance(original, index / last, b.take.travel);
    const dx = x - distance(frame, phase, b.take.travel);
    let shift = -1,
      joint = 0;
    if (original.joints.length !== frame.joints.length) throw new Error('The rigs have different skeletons.');
    frame.joints.forEach((target, j) => {
      const source = original.joints[j];
      if (source.parent !== target.parent || source.name !== target.name)
        throw new Error('Joint mapping changed.');
      const d = Math.hypot(source.p.x + dx - target.p.x, source.p.y - target.p.y, source.p.z - target.p.z);
      if (d > shift) {
        joint = j;
        shift = d;
      }
    });
    rows.push({ index, joint, shift, x });
    if (shift > rows[peak].shift) peak = i;
  }
  return { rows, peak };
}

function label(trial) {
  const kind = trial.muscleOnly ? 'Muscles' : trial.take.physics?.assisted === false ? 'Motors' : 'Guided';
  return [movements[trial.movement], kind, seconds(trial).toFixed(2) + ' s'].join(' · ');
}

// One independent, cancellable baseline. The foreground simulation continues
// to own the timeline, export and diagnostics. Snapshots store inputs only.
export function createComparison({ el, bytes, take, current, slot, seek, redraw }) {
  let job, cached, result;
  const enabled = () => !el('reviewPane').hidden && !el('reviewTrial').hidden;
  function stop() {
    if (job) {
      job.worker.terminate();
      URL.revokeObjectURL(job.url);
      job = undefined;
    }
  }
  function dispose() {
    stop();
    cached = result = undefined;
  }
  function update() {
    redraw();
  }
  el('captureSim').onclick = () => {
    el('muscleCompare').checked = false;
    el('simGhost').checked = true;
    el('snapshot').click();
  };
  el('clearSim').onclick = () => el('clearReference').click();
  el('simRestore').onclick = () => el('revertTake').click();
  el('simAccept').onclick = () => el('acceptTake').click();
  el('simGhost').onchange = () => {
    if (el('simGhost').checked) el('muscleCompare').checked = false;
    update();
  };
  el('syncMode').onchange = update;
  el('muscleCompare').onchange = update;
  el('muscleShiftCurve').onclick = (event) => {
    if (!result?.mute) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    seek(Math.round(fraction * (result.rows.length - 1)));
  };
  el('musclePeakShift').onclick = () => {
    if (result?.mute) seek(result.peak);
  };
  el('simPeak').onclick = () => {
    if (result) seek(result.peak);
  };

  function run(source, key) {
    stop();
    const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
    try {
      const worker = new Worker(url);
      job = { worker, url, key };
      const finish = ({ trial, error }) => {
        if (job?.worker !== worker) return;
        stop();
        cached = {
          key,
          trial: trial && restoreVectors(trial),
          error: error || 'Comparison failed. Check the reference settings.',
        };
        update();
      };
      worker.onmessage = (event) => finish(event.data);
      worker.onerror = worker.onmessageerror = () => finish({});
      worker.postMessage({ bytes, take: source, options: source.physics });
    } catch {
      if (job) stop();
      else URL.revokeObjectURL(url);
      cached = { key, error: 'Comparison worker unavailable.' };
    }
  }

  function refresh() {
    result = undefined;
    el('musclePeakShift').hidden = true;
    el('muscleShiftCurve').toggleAttribute('hidden', true);
    const b = current();
    const data = take();
    const reference = data.review?.reference;
    const index = slot();
    const mute = index >= 0 && el('muscleCompare').checked && !!data.muscles?.[index];
    el('simResults').hidden = true;
    el('captureSim').disabled = !b;
    el('captureSim').textContent = reference ? 'Replace simulation A' : 'Capture simulation A';
    el('clearSim').hidden = !reference;
    el('simAccept').disabled = !!data.review?.accepted;
    el('simAccept').textContent = data.review?.accepted ? 'Accepted' : 'Accept B';
    el('muscleDelta').textContent = '—';
    el('muscleCompareStatus').textContent = 'Run a trial to measure the effect.';
    el('simStatus').textContent = mute
      ? 'Showing the trial without the selected pull. Turn off that comparison in Muscles to see A.'
      : !b
        ? 'Run a trial to compare.'
        : !reference
          ? 'No reference captured.'
          : '';
    if (!b || (!mute && (!enabled() || !reference))) {
      stop();
      if (!b || !reference) cached = undefined;
      return;
    }
    const source = mute ? { ...b.take, muscles: b.take.muscles.filter((_, i) => i !== index) } : reference;
    const status = el(mute ? 'muscleCompareStatus' : 'simStatus');
    const key = JSON.stringify(source);
    if (job?.key !== key) stop();
    if (key === JSON.stringify(b.take)) cached = { key, trial: b };
    if (cached?.key !== key && !job) run(source, key);
    if (job) {
      status.textContent = mute ? 'Solving without this pull…' : 'Simulating A…';
      return;
    }
    const a = cached.trial;
    if (!a) {
      status.textContent = cached.error;
      return;
    }
    try {
      result = { ...compareSamples(a, b, mute ? 'phase' : el('syncMode').value), a, b, mute };
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    const { rows, peak } = result;
    const max = rows[peak].shift;
    el(mute ? 'muscleShiftCurve' : 'simCurve').firstElementChild.setAttribute(
      'd',
      rows
        .map(
          ({ shift }, i) =>
            (i ? 'L' : 'M') + (200 * i) / (rows.length - 1) + ' ' + (50 - (48 * shift) / Math.max(max, 1e-9)),
        )
        .join(''),
    );
    if (mute) {
      el('musclePeakShift').hidden = false;
      el('muscleShiftCurve').toggleAttribute('hidden', false);
      status.textContent =
        'Blue ghost omits this pull. The gold arrow shows direction only. Peak shift ' +
        mm(max) +
        ' at ' +
        peak +
        '.';
    } else {
      status.textContent =
        'Blue ghost A · current rig B. Both ' +
        (b.take.travel ? 'with travel' : 'in place') +
        '. Nearest samples' +
        (el('syncMode').value === 'time' && seconds(a) < seconds(b) ? ', A holds its last frame.' : '.');
      el('simA').textContent = 'A · ' + label(a);
      el('simB').textContent = 'B · ' + label(b);
      showPeak('a', a.floorPeak);
      showPeak('b', b.floorPeak);
      el('simResults').hidden = false;
      el('simPeak').textContent = 'Peak ' + mm(max) + ' · step ' + peak;
    }
    return { frames: a.frames, take: { travel: b.take.travel } };
  }

  function showPeak(prefix, { forceN, tick, seconds }) {
    el(prefix + 'FloorPeak').textContent = forceN.toFixed(0);
    el(prefix + 'PeakTick').textContent = tick || '—';
    el(prefix + 'PeakTime').textContent = tick ? seconds.toFixed(4) : '—';
  }

  function metrics(prefix, frame, i, count) {
    el(prefix + 'Time').textContent = ((i * frame.duration) / (count - 1)).toFixed(2);
    el(prefix + 'Force').textContent = i ? frame.stats.force.toFixed(0) : '—';
    el(prefix + 'Guide').textContent = i ? frame.stats.guide.toFixed(0) : '—';
    el(prefix + 'Slip').textContent = i ? (frame.stats.slip * 1000).toFixed(1) : '—';
    el(prefix + 'Pads').textContent = i ? frame.joints.filter((j) => j.planted).length : '—';
  }
  function show(i) {
    if (!result || result.b !== current()) return null;
    const { a, b, rows, mute } = result;
    const { index, joint, shift, x } = rows[i];
    const pose = a.frames[index];
    const name = pose.joints[joint].name;
    if (mute) {
      el('muscleDelta').textContent = shift < 1e-9 ? 'No shift' : name + ' · ' + mm(shift);
    } else {
      el('simJoint').textContent = shift < 1e-9 ? 'No shift' : name;
      el('simShift').textContent = mm(shift);

      metrics('a', pose, index, a.frames.length);
      metrics('b', b.frames[i], i, b.frames.length);
    }
    const playhead = el(mute ? 'muscleShiftCurve' : 'simCurve').lastElementChild;
    for (const attr of ['x1', 'x2']) playhead.setAttribute(attr, (200 * i) / (rows.length - 1));
    if (mute && shift > 1e-9) {
      const end = b.frames[i].joints[joint].p.clone();
      end.x += distance(b.frames[i], i / (rows.length - 1), b.take.travel) - x;
      return { pose, x, vector: { joint, end } };
    }
    return mute || el('simGhost').checked ? { pose, x } : null;
  }
  return { refresh, show, dispose };
}
