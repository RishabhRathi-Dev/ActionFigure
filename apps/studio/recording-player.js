import { Viewport } from './viewport.js';
import { rigs } from './core.js';
import { recordingPose, assess, recordingIndex } from './recording.js';
import { bakeRecording } from './glb.js';

export function runRecording(bytes, take, track, signal, onProgress) {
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
    let timer;
    function refreshTimeout() {
      clearTimeout(timer);
      timer = setTimeout(
        () => finish(new Error('The solver stopped responding. Try a shorter section.')),
        240000,
      );
    }
    refreshTimeout();
    function finish(error, value) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    worker.onerror = worker.onmessageerror = () => finish(new Error('Recording simulation unavailable.'));
    worker.onmessage = ({ data }) => {
      if (Number.isFinite(data.progress)) {
        refreshTimeout();
        onProgress?.(data.progress);
        return;
      }
      if (data.recording) finish(null, data.recording);
      else finish(new Error(data.error));
    };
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
  const buttons = ['Play', 'Fit', 'Compare', 'Save', 'Export', 'Scrub', 'Back', 'Ahead', 'Jump'];
  function seekBy(seconds) {
    slider.value = recordingIndex(sequence, sequence.times[slider.valueAsNumber] + seconds);
    play(false);
  }
  get('Back').onclick = () => seekBy(-10);
  get('Ahead').onclick = () => seekBy(10);
  get('Jump').onchange = () => {
    if (get('Jump').value === '') return;
    slider.value = recordingIndex(sequence, Number(get('Jump').value));
    get('Jump').selectedIndex = 0;
    play(false);
  };
  const play = (value) => {
    playing = value;
    if (playing) {
      if (slider.valueAsNumber === sequence.count - 1) slider.value = 0;
      origin = performance.now() - sequence.times[slider.valueAsNumber] * 1000;
    }
    get('Play').textContent = playing ? 'Pause' : slider.value === slider.max ? 'Replay' : 'Play';
  };
  let last = -1;
  function draw(now) {
    if (!sequence || !dialog.open) return;
    if (playing && el('guide').open) play(false);
    const { count, rig, peaks } = sequence;
    const end = count - 1;
    if (playing) {
      const t = Math.max(0, (now - origin) / 1000);
      slider.value = recordingIndex(sequence, t, false);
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
      const fmt = (t) => {
        const cs = Math.round(t * 100);
        const pad = (n) => String(n).padStart(2, '0');
        return (
          Math.floor(cs / 360000) +
          ':' +
          pad(Math.floor(cs / 6000) % 60) +
          ':' +
          pad(Math.floor(cs / 100) % 60) +
          '.' +
          pad(cs % 100)
        );
      };
      const time = sequence.times[i];
      get('Time').textContent =
        rig.duration >= 60
          ? fmt(time) + ' / ' + fmt(rig.duration)
          : time.toFixed(2) + ' / ' + rig.duration.toFixed(2) + ' s';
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
    if (!sequence || e.target.matches('select')) return;
    if (e.code === 'KeyJ' || e.code === 'KeyL') {
      e.preventDefault();
      seekBy(e.code === 'KeyJ' ? -10 : 10);
      return;
    }
    if (e.target.matches('button,input')) return;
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
      const result =
        solved ??
        (await runRecording(bytes, take, input, signal, (progress) => {
          get('Status').textContent = 'Solving motion… ' + Math.floor(progress * 100) + '%';
        }));
      if (signal.aborted || !dialog.open) return;
      sequence = result;
      track = input;
      const { rig, count, take: loaded } = sequence;
      const assessment = assess(sequence, track.jumps);
      for (const k of ['Back', 'Ahead']) get(k).hidden = rig.duration < 20;
      const jumpMenu = get('Jump');
      jumpMenu.hidden = track.jumps.length === 0;
      jumpMenu.replaceChildren(new Option('Jumps', ''));
      for (const [index, event] of track.jumps.entries())
        jumpMenu.add(
          new Option('#' + (index + 1) + ' · ' + event.apex.toFixed(2) + ' s', String(event.apex)),
        );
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
      const indices = new Set([count - 1]);
      for (let i = 0; i < count; i += stride) indices.add(i);
      // Sparse timeline samples can miss an entire jump. Include the
      // highest planned and measured apex without building every pose.
      for (const target of [false, true]) {
        let highest = 0,
          top = -Infinity;
        for (const { apex } of track.jumps) {
          const index = recordingIndex(sequence, apex);
          const row = index * sequence.width + 8 + (target ? 3 : 0);
          for (let j = 0; j < rig.joints.length; ++j) {
            const height = sequence.samples[row + j * 7 + 1] + rig.joints[j].radius;
            if (height > top) {
              highest = index;
              top = height;
            }
          }
        }
        indices.add(highest);
      }
      const bounds = [...indices].flatMap((i) => [
        recordingPose(sequence, i),
        recordingPose(sequence, i, true),
      ]);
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
