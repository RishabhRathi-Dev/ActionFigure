import { runWorker } from './recording-job.js';
import { saveVideoMotion } from './video-file.js';
import { withCorrection } from './clip-results.js';
import { compileClipKeys } from './clip-keys.js';
import { createRecordingTools } from './recording-tools.js';
import { stageLanding } from './clip-source.js';
import { setupPreviewData } from './capture-guides.js';
import { Viewport } from './viewport.js';
import { Core, rigs, restoreVectors } from './core.js';
import { recordingPose, assess, recordingIndex } from './recording.js';
import { bakeRecording, bakeTracked } from './glb.js';
import { isTrackedPreview, recordingStem, trackedPose, trackedPreview } from './tracked-preview.js';

export async function runRecording(bytes, take, track, signal, onProgress) {
  const result = await runWorker({ bytes, take, track }, signal, onProgress);
  // Worker messages lose the Vector3 prototype. The editor also needs
  // the rest pose for its independent link-length validation on Save.
  restoreVectors({ frames: [result.rig] });
  return result;
}

export async function reconstructVideo(bytes, take, frames, options, signal) {
  const result = await runWorker({ bytes, take, frames, options }, signal);
  restoreVectors({ frames: [result.rig] });
  return result;
}

export function createPlayer(el, bytes, download, pauseEditor, edit) {
  const get = (key) => el('recording' + key);
  setupPreviewData(get);
  const dialog = get(''),
    video = get('Video'),
    slider = get('Scrub');
  let view,
    sequence,
    corrections,
    track,
    stem,
    titleStem,
    job,
    raf,
    sourceStart,
    origin = 0,
    playing = false,
    compare = false;
  const buttons = [
    'DataTab',
    'Play',
    'Fit',
    'Follow',
    'Compare',
    'Save',
    'Export',
    'Edit',
    'Scrub',
    'Back',
    'Ahead',
    'Jump',
    'Prev',
    'Next',
    'Source',
  ];
  function showSource(visible) {
    dialog.toggleAttribute('data-paired', visible);
    get('Reference').hidden = !visible;
    get('Source').setAttribute('aria-pressed', String(visible));
    get('Source').textContent = visible ? 'Hide video' : 'Show video';
  }
  function detachSource() {
    sourceStart = undefined;
    showSource(false);
    get('Source').hidden = true;
    get('VideoTime').textContent = '';
    if (!video.hasAttribute('src')) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  function syncSource() {
    if (sourceStart === undefined || !video.readyState) return;
    // Pausing, scrubbing and single stepping show the original frame
    // for this sample, even after seeking into a trimmed take.
    if (!playing) video.pause();
    video.currentTime = Math.min(video.duration, sourceStart + sequence.times[slider.valueAsNumber]);
    if (!playing) return;
    const { signal } = job;
    video.play().catch((error) => {
      if (signal.aborted || !playing || error.name === 'AbortError' || sourceStart === undefined) return;
      play(false);
      get('Status').textContent = 'Video playback unavailable. Scrub or step through the motion.';
      get('Status').dataset.warning = true;
    });
  }
  function attachSource({ video: original, start }, signal) {
    const url = original.currentSrc || original.src;
    if (!url.startsWith('blob:') || !Number.isFinite(start) || start < 0)
      throw new Error('Reopen the local video to compare this take.');
    // Borrow the capture's object URL. Never move its playhead, revoke
    // its URL, or seek a second time on each animation frame.
    sourceStart = start;
    get('Source').hidden = false;
    showSource(true);
    video.addEventListener('loadedmetadata', syncSource, { signal, once: true });
    video.addEventListener(
      'error',
      () => {
        detachSource();
        play(false);
        get('Status').textContent = 'Source video unavailable. You can still play and export the motion.';
        get('Status').dataset.warning = true;
      },
      { signal, once: true },
    );
    video.src = url;
  }
  get('Source').onclick = () => showSource(get('Reference').hidden);
  function step(direction) {
    slider.value = Math.min(sequence.count - 1, Math.max(0, slider.valueAsNumber + direction));
    play(false);
  }
  get('Prev').onclick = () => step(-1);
  get('Next').onclick = () => step(1);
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
    if (playing && !value) last = -1;
    playing = value;
    if (playing) {
      if (slider.valueAsNumber === sequence.count - 1) slider.value = 0;
      origin = performance.now() - sequence.times[slider.valueAsNumber] * 1000;
    }
    syncSource();
    get('Play').textContent = playing ? 'Pause' : slider.value === slider.max ? 'Replay' : 'Play';
  };
  let last = -1;
  const tools =
    edit &&
    createRecordingTools({
      el,
      bytes,
      seek(i) {
        slider.value = i;
        play(false);
      },
      pause() {
        play(false);
      },
      invalidate() {
        last = -1;
      },
      warn(message) {
        get('Status').textContent = message;
        get('Status').dataset.warning = true;
      },
      apply({ source, step, follow, joint, keys, autoPhysics, secondary, selection, timing }) {
        if (edit(source, titleStem, step, follow, { joint, keys, autoPhysics, secondary, selection, timing }))
          dialog.close();
      },
    });
  function viewingAngle() {
    if (!sequence.sourceMotion || sequence.selfAnimated) return 'orbit';
    return sequence.mode === 'front' ? 'videoFront' : 'video';
  }
  function poseAt(i) {
    if (corrections) return corrections.pose(i);
    return sequence.tracked ? trackedPose(sequence, i) : recordingPose(sequence, i);
  }
  let follow = false;
  // trackedPose owns its vectors. Only move the preview, keeping the
  // source, before/after separation and export in world coordinates.
  function centre(pose, dx) {
    for (const joint of pose.joints) joint.p.x -= dx;
  }
  function frameRoute(enabled) {
    follow = enabled;
    last = -1;
    get('Follow').setAttribute('aria-pressed', String(enabled));
    get('Follow').textContent = enabled ? 'Show path' : 'Follow rig';
    const indices = new Set([sequence.count - 1]);
    if (sequence.landing) {
      const { first, last } = sequence.landing;
      indices
        .add(first)
        .add(last)
        .add(Math.round((first + last) / 2));
    }
    const step = Math.max(1, Math.floor(sequence.count / 240));
    for (let i = 0; i < sequence.count; i += step) indices.add(i);
    const bounds = [...indices].map(poseAt);
    if (follow) for (const pose of bounds) centre(pose, pose.joints[0].p.x);
    view.bounds(bounds, false);
    view.fit(viewingAngle());
  }
  get('Follow').onclick = () => {
    if (sequence?.sourceMotion) frameRoute(!follow);
  };
  function draw(now) {
    if (!sequence || !dialog.open) return;
    if (playing && el('guide').open) play(false);
    const { count, rig, peaks } = sequence;
    const end = count - 1;
    let seconds;
    if (playing) {
      // The media clock may stall while decoding. The 3D view should
      // wait too, rather than drifting away from the displayed action.
      const paired = sourceStart !== undefined;
      const t = paired ? video.currentTime - sourceStart : (now - origin) / 1000;
      if (!paired || (video.readyState >= 2 && !video.seeking)) {
        slider.value = recordingIndex(sequence, Math.max(0, t), paired);
        if (tools && !paired && !compare) seconds = t;
        if (t >= rig.duration || (paired && video.ended)) {
          slider.value = end;
          play(sequence.loop === true);
        }
      }
    }
    const i = slider.valueAsNumber;
    if (i !== last || seconds !== undefined) {
      last = i;
      const pose = poseAt(i);
      const offset = follow ? pose.joints[0].p.x : 0;
      if (tools) tools.show(i, follow, seconds);
      else {
        if (follow) centre(pose, offset);
        view.pose(pose, i / end, false, -1, offset, null);
      }
      const reference = compare
        ? sequence.before
          ? trackedPose({ ...sequence, track: { positions: sequence.before } }, i)
          : sequence.sourceMotion
            ? trackedPose(sequence, i)
            : recordingPose(sequence, i, true)
        : null;
      view.compare(reference ? { pose: reference, x: -offset } : null);
      if (sequence.tracked) {
        get('Stats').textContent =
          (sequence.before || sequence.resolved
            ? 'Physics'
            : sequence.sourceMotion
              ? 'Rig'
              : 'Tracked poses') +
          ' · Sample ' +
          (i + 1) +
          ' / ' +
          count;
      } else {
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
      }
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
      if (sourceStart !== undefined) get('VideoTime').textContent = 'Source · ' + fmt(sourceStart + time);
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
    detachSource();
    cancelAnimationFrame(raf);
    tools?.reset();
    corrections = sequence = track = stem = titleStem = null;
    playing = compare = follow = false;
    last = -1;
    view?.dispose();
    view = null;
    get('Axes').replaceChildren();
  }
  dialog.onclose = () => {
    if (!dialog.open) release();
  };
  get('Close').onclick = () => dialog.close();
  get('Fit').onclick = () => view.fit(viewingAngle());
  get('Compare').onclick = () => {
    if (!sequence || (sequence.tracked && !sequence.before && !corrections)) return;
    compare = !compare;
    last = -1;
    get('Compare').setAttribute('aria-pressed', compare);
    get('Compare').textContent = sequence.sourceMotion
      ? compare
        ? 'Hide original'
        : 'Show original'
      : compare
        ? 'Hide target'
        : 'Show target';
  };
  get('Play').onclick = () => play(!playing);
  slider.oninput = () => play(false);
  dialog.onkeydown = (e) => {
    if (!sequence || e.target.matches('select')) return;
    if (e.key === 'Escape' && tools?.dismiss()) {
      e.preventDefault();
      return;
    }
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
  get('Save').onclick = () => {
    if (!sequence) return;
    if (sequence.sourceMotion) {
      try {
        download(titleStem + '.afvideo', saveVideoMotion(sequence, titleStem));
      } catch (error) {
        get('Status').textContent = error.message;
        get('Status').dataset.warning = true;
      }
      return;
    }
    if (sequence.tracked) return;
    download(
      stem + '.afmotion.json',
      new Blob(
        [
          JSON.stringify({
            format: 'ActionFigure motion',
            version: 1,
            name: stem,
            take: sequence.take,
            track,
          }),
        ],
        { type: 'application/json' },
      ),
    );
  };
  get('Edit').onclick = () => {
    if (!sequence || !edit) return;
    play(false);
    try {
      // Transfer the owned recording before close releases the preview.
      // A failed handoff leaves all preview and download actions available.
      if (edit(sequence, titleStem, slider.valueAsNumber, follow, { selection: tools?.selection() }))
        dialog.close();
    } catch (error) {
      get('Status').textContent = error.message;
      get('Status').dataset.warning = true;
    }
  };
  get('Export').onclick = () => {
    if (!sequence) return;
    play(false);
    try {
      const data = sequence.tracked ? bakeTracked(corrections?.bake() ?? sequence) : bakeRecording(sequence);
      download(stem + '.glb', new Blob([data], { type: 'model/gltf-binary' }));
    } catch (error) {
      get('Status').textContent = error.message;
      get('Status').dataset.warning = true;
    }
  };
  return async (candidate, solved = null, reference = null) => {
    if (dialog.open) return;
    pauseEditor();
    release();
    const { take, track: input, name } = candidate;
    // Only a local capture can supply a video and source motion. Never
    // treat extra fields inside a recording opened from disk as trusted.
    const motion = reference?.sequence?.sourceMotion === true;
    const tracked = motion || isTrackedPreview(candidate);
    const authored = motion && reference.sequence.selfAnimated;
    const edited =
      motion && reference.saved && (reference.sequence.resolved || reference.sequence.editorKeys?.length);
    const mode = authored
      ? 'Custom motion'
      : motion
        ? edited
          ? 'Saved motion'
          : 'Video motion'
        : tracked
          ? 'Tracked poses'
          : 'In-place simulation';
    job = new AbortController();
    const signal = job.signal;
    buttons.forEach((k) => (get(k).disabled = true));
    get('Edit').hidden = !edit;
    get('Save').hidden = tracked && !motion;
    get('Save').textContent =
      authored || edited ? 'Save motion' : motion ? 'Save video motion' : 'Save in-place test';
    get('Save').title = motion
      ? 'Reopen this exact performance in Studio (.afvideo)'
      : 'Replay stationary targets in Studio or Windows Lab (.afmotion.json)';
    get('Compare').hidden =
      tracked &&
      !(
        motion &&
        (reference.sequence.before || reference.sequence.resolved || reference.sequence.editorKeys?.length)
      );
    get('Compare').textContent = motion ? 'Show original' : 'Show target';
    get('Compare').setAttribute('aria-pressed', 'false');
    get('Prev').hidden = get('Next').hidden = !motion;
    get('Follow').hidden = !motion;
    get('Fit').textContent = motion && !authored ? 'Video view' : 'Fit';
    get('Export').textContent = motion ? 'Export motion GLB' : tracked ? 'Export raw GLB' : 'Export GLB';
    get('Export').title =
      motion && reference.sequence.landing
        ? 'GLB preserves the landing height in world coordinates. Add the platform separately in your scene.'
        : '';
    get('Canvas').setAttribute(
      'aria-label',
      (tracked ? mode : 'Physics recording') + '. Drag to orbit and scroll to zoom.',
    );
    const jumpMenu = get('Jump');
    jumpMenu.hidden = true;
    jumpMenu.replaceChildren(new Option('Jumps', ''));
    get('Status').textContent = tracked ? 'Preparing tracked poses…' : 'Solving motion…';
    get('Status').dataset.warning = false;
    get('Title').textContent = mode;
    get('Repeat').textContent = motion && reference.sequence.loop ? 'Loop' : 'Play once';
    get('MassHeight').textContent = 'Unavailable';
    get('Stats').textContent = get('Time').textContent = '';
    get('Ghost').setAttribute('hidden', '');
    dialog.showModal();
    try {
      const result = motion
        ? reference.sequence
        : tracked
          ? trackedPreview(new Core(bytes), candidate)
          : (solved ??
            (await runRecording(bytes, take, input, signal, (progress) => {
              get('Status').textContent = 'Solving motion… ' + Math.floor(progress * 100) + '%';
            })));
      if (signal.aborted || !dialog.open) return;
      sequence = result;
      let authored;
      if (motion && (sequence.resolved || sequence.editorKeys?.length)) {
        authored = compileClipKeys(sequence, sequence.editorKeys ?? []);
        corrections = withCorrection(sequence, authored, sequence.resolved);
        corrections.validate?.();
      }
      track = tracked ? null : input;
      const { rig, count, take: loaded } = sequence;
      titleStem = recordingStem(loaded.species, name, tracked && !motion);
      stem = titleStem + (motion ? '-Motion' : '');
      const jumps = tracked ? [] : track.jumps;
      const assessment = motion
        ? sequence.quality
        : tracked
          ? {
              message: 'Raw poses before jump and contact planning. Export a GLB or close to test physics.',
              warning: false,
            }
          : assess(sequence, jumps);
      for (const k of ['Back', 'Ahead']) get(k).hidden = rig.duration < 20;
      jumpMenu.hidden = !jumps.length;
      for (const [index, event] of jumps.entries())
        jumpMenu.add(
          new Option('#' + (index + 1) + ' · ' + event.apex.toFixed(2) + ' s', String(event.apex)),
        );
      const title = name
        ? recordingStem(loaded.species, name)
        : (loaded.design?.name ?? rigs[loaded.species][0]);
      get('Title').textContent = title + ' · ' + mode;
      get('Status').textContent = tracked
        ? assessment.message
        : 'Fixed stance · Error measures the in-place target. ' + assessment.message;
      get('Status').dataset.warning = assessment.warning;
      if (motion && reference.video) attachSource(reference, signal);
      view = new Viewport(
        get('Canvas'),
        get('Axes'),
        document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
        get('Ghost'),
        () => {},
        tools?.draw,
      );
      tools?.open(view, sequence, poseAt, authored);
      view.rebuild(poseAt(0), loaded.species === 0, !!loaded.design, sequence.roles);
      if (motion) {
        const stride = 3 * (rig.joints.length + Number(!!rig.prop));
        const { positions } = sequence.track;
        let lo = Infinity,
          hi = -Infinity;
        for (let k = 0; k < positions.length; k += stride) {
          lo = Math.min(lo, positions[k]);
          hi = Math.max(hi, positions[k]);
        }
        const height = Math.max(...rig.joints.map((j) => j.p.y + j.radius));
        stageLanding(view, sequence);
        frameRoute(hi - lo > 2 * height);
      } else {
        const stride = Math.max(1, Math.floor(count / 240));
        const indices = new Set([count - 1]);
        for (let i = 0; i < count; i += stride) indices.add(i);
        // Sparse timeline samples can miss an entire jump. Include the
        // highest planned and measured apex without building every pose.
        for (const target of [false, true]) {
          let highest = 0,
            top = -Infinity;
          for (const { apex } of jumps) {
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
        const bounds = [...indices].map(poseAt);
        if (!tracked) for (const i of indices) bounds.push(recordingPose(sequence, i, true));
        view.bounds(bounds, false);
        view.fit(viewingAngle());
      }
      slider.max = count - 1;
      slider.value = 0;
      buttons.forEach((k) => (get(k).disabled = get(k).hidden));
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
