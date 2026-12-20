import { Viewport } from './viewport.js';
import { rigs } from './core.js';
import { recordingPose, assess } from './recording.js';
import { bakeRecording } from './glb.js';

export function runRecording(bytes, take, track, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
    let worker;
    try {
      worker = new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const abort = () => finish(signal.reason);
    const timer = setTimeout(() => finish(new Error('Simulation timed out. Try a shorter section.')), 240000);
    function finish(error, value) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    worker.onerror = worker.onmessageerror = () => finish(new Error('Recording simulation unavailable.'));
    worker.onmessage = ({ data }) =>
      data.recording ? finish(null, data.recording) : finish(new Error(data.error));
    signal.addEventListener('abort', abort, { once: true });
    try {
      worker.postMessage({ bytes, take, track });
    } catch (error) {
      finish(error);
    }
  });
}

export function createPlayer(el, bytes, download, pauseEditor) {
  const get = (key) => el('recording' + key);
  const dialog = get(''),
    slider = get('Scrub');
  let view,
    sequence,
    track,
    job,
    raf,
    origin = 0,
    playing = false,
    compare = false;
  const buttons = ['Play', 'Fit', 'Compare', 'Save', 'Export', 'Scrub'];
  const play = (value) => {
    playing = value;
    if (playing) {
      if (slider.valueAsNumber === sequence.count - 1) slider.value = 0;
      origin =
        performance.now() - (slider.valueAsNumber * sequence.rig.duration * 1000) / (sequence.count - 1);
    }
    get('Play').textContent = playing ? 'Pause' : slider.value === slider.max ? 'Replay' : 'Play';
  };
  let last = -1;
  function draw(now) {
    if (!sequence || !dialog.open) return;
    const { count, rig, peaks } = sequence;
    const end = count - 1;
    if (playing) {
      const t = Math.max(0, (now - origin) / 1000);
      slider.value = t >= rig.duration ? end : Math.floor((t * end) / rig.duration);
      if (t >= rig.duration) play(false);
    }
    const i = slider.valueAsNumber;
    if (i !== last) {
      last = i;
      const pose = recordingPose(sequence, i);
      view.pose(pose, i / end, false, -1, 0, null);
      view.compare(compare ? { pose: recordingPose(sequence, i, true), x: 0 } : null);
      const { force, contacts, error } = pose.stats;
      get('Stats').textContent =
        (force > 0 ? contacts + ' loaded pads' : 'Airborne') +
        ' · ' +
        Math.round(force) +
        ' N · ' +
        (error * 1000).toFixed(2) +
        ' mm error · Peak ' +
        Math.round(peaks[2]) +
        ' N at ' +
        peaks[5].toFixed(3) +
        ' s' +
        (peaks[3] > 0 ? ' · Peak guide ' + Math.round(peaks[3]) + ' N' : '');
      get('Time').textContent =
        ((i / end) * rig.duration).toFixed(2) + ' / ' + rig.duration.toFixed(2) + ' s';
      slider.style.setProperty('--value', (i / end) * 100 + '%');
    }
    view.render();
    raf = requestAnimationFrame(draw);
  }
  function release() {
    job?.abort();
    job = null;
    cancelAnimationFrame(raf);
    sequence = track = null;
    playing = false;
    last = -1;
    view?.dispose();
    view = null;
    get('Axes').replaceChildren();
  }
  dialog.onclose = release;
  get('Close').onclick = () => dialog.close();
  get('Fit').onclick = () => view.fit('orbit');
  get('Compare').onclick = () => {
    compare = !compare;
    last = -1;
    get('Compare').setAttribute('aria-pressed', compare);
    get('Compare').textContent = compare ? 'Hide target' : 'Show target';
  };
  get('Play').onclick = () => play(!playing);
  slider.oninput = () => play(false);
  dialog.onkeydown = (e) => {
    if (!sequence || e.target.matches('button,input')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      play(!playing);
    }
  };
  const stem = () => rigs[sequence.take.species][0] + '-Capture';
  get('Save').onclick = () =>
    download(
      stem() + '.afmotion.json',
      new Blob(
        [
          JSON.stringify({
            format: 'ActionFigure motion',
            version: 1,
            take: sequence.take,
            track,
          }),
        ],
        { type: 'application/json' },
      ),
    );
  get('Export').onclick = () => {
    play(false);
    try {
      download(stem() + '.glb', new Blob([bakeRecording(sequence)], { type: 'model/gltf-binary' }));
    } catch (error) {
      get('Status').textContent = error.message;
    }
  };
  return async ({ take, track: input }, solved = null) => {
    if (dialog.open) return;
    pauseEditor();
    release();
    job = new AbortController();
    const signal = job.signal;
    buttons.forEach((k) => (get(k).disabled = true));
    get('Status').textContent = 'Solving motion…';
    get('Title').textContent = 'Recording';
    get('Stats').textContent = get('Time').textContent = '';
    get('Ghost').setAttribute('hidden', '');
    dialog.showModal();
    try {
      const result = solved ?? (await runRecording(bytes, take, input, signal));
      if (signal.aborted || !dialog.open) return;
      sequence = result;
      track = input;
      const { rig, count, take: loaded } = sequence;
      const assessment = assess(sequence, track.jumps);
      get('Title').textContent = (loaded.design?.name ?? rigs[loaded.species][0]) + ' · Recording';
      get('Status').textContent = assessment.message;
      get('Status').dataset.warning = assessment.warning;
      view = new Viewport(
        get('Canvas'),
        get('Axes'),
        document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
        get('Ghost'),
        () => {},
      );
      view.rebuild(recordingPose(sequence, 0), loaded.species === 0, !!loaded.design, sequence.roles);
      const stride = Math.max(1, Math.floor(count / 240));
      const bounds = [];
      for (let i = 0; i < count; i += stride) bounds.push(recordingPose(sequence, i));
      bounds.push(recordingPose(sequence, count - 1));
      view.bounds(bounds, false);
      view.fit('orbit');
      slider.max = count - 1;
      slider.value = 0;
      buttons.forEach((k) => (get(k).disabled = false));
      play(true);
      draw(performance.now());
    } catch (error) {
      if (signal.aborted) return;
      release();
      get('Status').textContent = error.message;
      get('Status').dataset.warning = true;
    }
  };
}
