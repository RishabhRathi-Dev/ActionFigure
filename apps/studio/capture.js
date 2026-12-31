import { Core, rigs } from './core.js';
import { captureStep, links, retarget, recordMotion, landmark, landmarkIds } from './retarget.js';
import { maxRecordingSeconds, maxRecordingJumps } from './recording-limits.js';
import {
  detectJumps,
  rawPose,
  trackingLimit,
  slipLimit,
  recordingPose,
  recordingIndex,
} from './recording.js';
import { reconstructVideo, runRecording } from './recording-player.js';
import { createTakePicker } from './take-picker.js';
import { possibleSubjectChange } from './video-cuts.js';
import { readAim, saveAim } from './video-aim-file.js';
import { trackedRange } from './video-takes.js';
import { tuneTake, tuningSummary } from './take-tuning.js';
import { until, trackVideo, scanWeapon, correctLandmark, recordingSampling } from './video-track.js';

function preview(canvas, poses, front) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const project = (p) => [front ? -p.z : p.x, -p.y];
  const points = poses.flatMap((p) => p.joints.map((j) => project(j.p)));
  const bounds = [0, 1].map((i) => [
    Math.min(...points.map((p) => p[i])),
    Math.max(...points.map((p) => p[i])),
  ]);
  const scale = Math.min(...bounds.map(([a, b], i) => (i ? 232 : 405) / Math.max(0.01, b - a)));
  const pixel = (p) =>
    project(p).map((v, i) => (i ? 138 : 250) + scale * (v - (bounds[i][0] + bounds[i][1]) / 2));
  for (const [index, pose] of poses.entries()) {
    ctx.strokeStyle = index ? '#61deca' : '#b39aff';
    ctx.lineWidth = index ? 3 : 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const joint of pose.joints) {
      if (joint.parent < 0) continue;
      ctx.moveTo(...pixel(pose.joints[joint.parent].p));
      ctx.lineTo(...pixel(joint.p));
    }
    ctx.stroke();
  }
}

export function createCapture({ download, el, bytes, take, pause, apply, showRecording }) {
  const get = (id) => el('capture' + id);
  const dialog = get(''),
    video = get('Video'),
    canvas = get('Canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const mode = () => get('Mode').value;
  const once = () => get('Output').value === 'once';
  const following = () => !!source && get('Workflow').value === 'video';
  const timeline = () => once() || following();
  const shaft = () => following() && marker() && source.acting && get('MarkerTarget').value === 'marker';
  const tracksWeapon = () =>
    following() && !marker() && source.acting && get('Grip').value.startsWith('track');
  const limit = () => (once() ? maxRecordingSeconds : 12);
  const seconds = () => Math.max(0.2, get('Out').valueAsNumber - get('In').valueAsNumber);
  const sampling = () => recordingSampling(seconds(), Number(get('Rate').value));
  const pageSize = 12;
  let jumps = [],
    manualJumps = false,
    jumpPage = 0,
    missedJumps = false;
  const marker = () => ['side', 'front'].includes(mode());
  let core,
    source,
    sourceUrl,
    videoBytes,
    job,
    frames = [],
    cycleFrames = [],
    seeds = [],
    candidate,
    solved,
    front = false,
    index = 0,
    raf,
    drag;
  const picker = createTakePicker(
    get,
    video,
    () => ({ frames, jumps: manualJumps ? jumps : undefined, seeds }),
    activateTake,
    say,
  );
  function activateTake(take, observations) {
    stopVideo();
    clearResult();
    seeds = take.seeds ?? [];
    frames = observations;
    front = mode() !== 'side';
    core.load(source);
    video.currentTime = take.start;
    if (frames.length) {
      manualJumps = take.jumps !== undefined;
      if (manualJumps) jumps = take.jumps.slice();
      else if (!marker()) findJumps();
      showJumps();
      showSamples();
    } else say(marker() ? 'Select two points at the start of this take.' : 'Ready to track this take.');
    rebuild();
  }
  function say(message, state = '') {
    get('Status').textContent = message;
    get('Status').dataset.state = state;
  }
  function stopVideo() {
    video.pause();
    cancelAnimationFrame(raf);
    get('Play').textContent = 'Play';
  }
  function validRange() {
    const start = get('In').valueAsNumber,
      end = get('Out').valueAsNumber;
    return (
      start >= 0 &&
      start < end &&
      end <= video.duration + 1e-6 &&
      end - start >= 0.2 - 1e-9 &&
      end - start <= limit()
    );
  }
  function trimRange() {
    if (following() && once() && !marker())
      return picker.visibleRange(frames, manualJumps ? jumps : undefined);
  }
  function sync() {
    const busy = !!job,
      ready = !!sourceUrl && video.readyState >= 1;
    for (const key of [
      'Open',
      'Browse',
      'Count',
      'Rate',
      'Output',
      'Lift',
      'Mode',
      'Workflow',
      'MarkerTarget',
      'PartialTravel',
      'MarkerRelative',
      'Bone',
      'Relative',
      'Feet',
      'Fit',
      'Blend',
      'Smooth',
      'AutoTune',
      'RestoreTune',
      'MotionSmooth',
      'Depth',
      'ProfileWalk',
      'Camera',
      'EaseTurns',
      'Correct',
      'Trim',
      'UndoAim',
      'Grip',
      'Weapon',
      'Forelegs',
    ])
      get(key).disabled = busy;
    get('Tuning').hidden = !once();
    get('Workflow').options[1].textContent = once() ? 'In-place physics test' : 'Editable walk keys';
    get('MethodInfo').textContent = marker()
      ? shaft()
        ? 'Mark the grip, then the tip. The prop follows that direction on the rig’s socket.'
        : mode() === 'side'
          ? 'Mark the parent and tip of one bone. For a side-view walk, choose Full body.'
          : 'Mark the parent and tip of one bone. Only the marked direction and movement in this camera plane are observed.'
      : mode() === 'upper'
        ? 'Follow a person’s torso, head and arms. Legs are estimated. Mark jump peaks manually.'
        : 'Track one person’s steps, turns and jumps and transfer them to the selected rig.';
    get('MarkerRow').hidden = !source?.acting || !marker();
    get('MarkerRelative').parentElement.hidden = !marker() || shaft();
    get('PartialTravel').parentElement.hidden = mode() === 'body';
    get('TravelHint').hidden = mode() === 'body' || !get('PartialTravel').checked;
    get('Depth').parentElement.hidden = marker() || (mode() === 'upper' && !get('PartialTravel').checked);
    get('TurnsRow').hidden =
      marker() || !source?.species || (mode() === 'upper' && !get('PartialTravel').checked);
    get('CameraRow').hidden = get('ProfileWalkRow').hidden = mode() !== 'body';
    get('Forelegs').options[0].textContent = mode() === 'upper' ? 'Supported stance' : 'Opposite steps';
    get('SourcePanel').hidden = get('Motion').hidden = !following();
    const range = trimRange();
    get('TrimRow').hidden = !range;
    if (range) {
      const times = range.start.toFixed(2) + '–' + range.end.toFixed(2) + ' s';
      get('TrimHint').textContent = get('Trim').checked
        ? 'Rig playback and export use ' +
          times +
          '. Source playback keeps the full selection.' +
          (range.partialShot ? ' Omits a shot shorter than 0.2 s.' : '')
        : 'Using the full selection. Enable to limit rig playback and export to ' + times + '.';
    }
    get('TestPanel').hidden = get('Apply').hidden = get('Solve').hidden = following();
    get('SimulationLabel').hidden = !once();
    get('PropHint').hidden = !!source?.acting;
    get('TuneAll').hidden = following() || get('Take').options.length < 2;
    get('GripRow').hidden = marker() || !source?.acting;
    get('ForelegsRow').hidden = marker() || !(source?.species >= 2);
    get('Aim').hidden = !tracksWeapon();
    for (const key of ['SaveAim', 'LoadAim', 'NextAim']) get(key).disabled = busy || !frames.length;

    get('Motion').disabled = busy || !frames.length || !following();
    get('PreviewTake').textContent = 'Preview targets';
    get('Solve').textContent = once() ? 'Test in place' : 'Test physics';
    const info = picker.tuning();
    get('TuningInfo').textContent = get('AutoTune').checked
      ? (info?.text ??
        'Test physics adjusts smoothing, then influence if needed. Move a slider to lock your values.')
      : 'Manual settings. Test physics uses these values. Tune all skips this take.';
    get('RestoreTune').hidden = !info?.start;
    if (info?.start)
      get('RestoreTune').textContent =
        'Restore ' + info.start.blend + '% influence · ' + info.start.smooth + '% smoothing';
    for (const key of ['Count', 'Fit', 'Feet']) get(key).parentElement.hidden = timeline();
    get('Rate').parentElement.hidden = !timeline();
    get('Range').hidden = !once() || !ready;
    get('Takes').hidden = !once() || !ready;
    get('Takes').disabled = busy || !validRange();
    get('Full').disabled = busy || !ready || video.duration > maxRecordingSeconds;
    if (once() && ready) {
      const plan = get('Plan');
      if (validRange()) {
        const { count, effectiveRate, reduced } = sampling();
        const coarse = effectiveRate < 6;
        plan.dataset.warning = String(reduced || coarse);
        plan.textContent =
          seconds().toFixed(2) +
          ' s · ' +
          count.toLocaleString() +
          ' samples · ' +
          effectiveRate.toFixed(2) +
          ' Hz' +
          (reduced ? ' (rate reduced to fit the full duration)' : '') +
          (coarse ? '. Short motions can be missed. Mark jumps manually or trim for more detail.' : '');
      } else {
        plan.dataset.warning = 'true';
        plan.textContent = 'Choose 0.2 seconds to 24 hours within this video.';
      }
    }
    get('Events').hidden = !timeline();
    get('Mark').disabled = busy || !frames.length || jumps.length >= maxRecordingJumps;
    get('ClearJumps').hidden = !jumps.length;
    get('ClearJumps').disabled = busy;
    get('Previous').disabled = busy || !jumpPage;
    get('Next').disabled = busy || (jumpPage + 1) * pageSize >= jumps.length;
    get('Detect').disabled =
      busy ||
      !frames.length ||
      mode() !== 'body' ||
      (timeline() && validRange() && sampling().effectiveRate < 2 / 0.9);
    get('Marks')
      .querySelectorAll('button')
      .forEach((b) => (b.disabled = busy));
    get('Stop').hidden = !busy;
    for (const key of ['Scrub', 'In', 'Out', 'Play']) get(key).disabled = busy || !ready;
    get('Reset').disabled = busy || (!seeds.length && !frames.length);
    get('Track').disabled = busy || !ready || !validRange() || (marker() && seeds.length !== 2);
    get('Solve').disabled = busy || !candidate || jumps.length > maxRecordingJumps;
    get('PreviewTake').hidden = !once() || following();
    get('PreviewTake').disabled = busy || !candidate;
    get('Peak').hidden =
      !once() || !solved?.trackingPeak || !(solved.peaks[0] > trackingLimit || solved.peaks[1] > slipLimit);
    get('Peak').disabled = busy;
    get('Apply').disabled = busy || !candidate || (once() && !solved);
    get('Apply').textContent = once() ? 'Play in-place test' : solved ? 'Apply & play' : 'Edit keys';
    get('Solved').hidden = !solved;
    get('Before').textContent = once() ? 'Before planning' : 'Target';
    get('BoneRow').hidden = !marker() || shaft();
    get('Time').textContent = video.currentTime.toFixed(2) + ' s';
    get('Hint').textContent = marker()
      ? frames.length
        ? 'Select a sample, then drag either dot to correct it. The target bone rotates about its parent.'
        : 'Mark the parent, then the tip at the start of the clip. Use two distinct textured features. ' +
          seeds.length +
          ' / 2 marked.'
      : 'Keep one person visible. Drag a detected joint to correct its position. Upper body leaves the gait in charge of the feet.';
    if (shaft())
      get('Hint').textContent = frames.length
        ? 'Drag a dot to correct the marked grip or tip.'
        : 'Mark the grip, then the tip at the start of the clip. ' + seeds.length + ' / 2 marked.';
    if (mode() === 'upper')
      get('Hint').textContent = 'Keep one person’s shoulders and hands in view. Drag dots to correct a pose.';
    if (!once() && ready && video.duration > limit())
      get('Hint').textContent +=
        ' Walk cycle uses up to 12 seconds. Choose Full video to track the entire recording.';
    if (timeline()) {
      if (mode() === 'body')
        get('Hint').textContent =
          'Track one person with both feet in view. A fixed camera works best. Drag dots to correct a pose.';
      get('Hint').textContent +=
        ' After tracking, scrub to each high point to add a jump. Select a mark to seek or × to remove.';
      if (jumps.length >= maxRecordingJumps)
        get('Hint').textContent +=
          ' Maximum ' + maxRecordingJumps + ' jumps. Remove extra marks or shorten the range.';
    }
    for (const id of ['Smooth', 'Blend', 'MotionSmooth']) {
      get(id + 'Value').textContent = get(id).value + '%';
      get(id).style.setProperty('--value', get(id).value + '%');
    }
    get('Channels').textContent = candidate?.refits.length
      ? 'Foot contacts on. Leg movement steers ' +
        candidate.refits.join(', ') +
        ' up to 6° before the legs are refitted.'
      : once() || get('Feet').checked
        ? ''
        : 'Direct keys can move planted feet and break the physics solve.';
    get('Summary').textContent = candidate
      ? candidate.channels.length +
        (candidate.channels.length === 1 ? ' bone · ' : ' bones · ') +
        candidate.added +
        ' keys · ' +
        candidate.replaced +
        ' replaced · ' +
        candidate.duration.toFixed(2) +
        ' s'
      : 'Use a section with matching start and end poses. The take loops at the rig’s supported speed.';
    if (once())
      get('Summary').textContent = candidate
        ? frames.length +
          ' samples · ' +
          candidate.channels.length +
          ' channels · ' +
          candidate.duration.toFixed(2) +
          ' s · ' +
          jumps.length +
          (jumps.length === 1 ? ' jump' : ' jumps')
        : 'Full video up to 24 hours, in place at Earth gravity. Uses the current rig, prop and drive. The original walk and its keys stay separate.';
    get('Angle').textContent = front ? 'Front' : 'Side';
  }
  function clearResult() {
    solved = candidate = undefined;
    index = 0;
    frames = [];
    cycleFrames = [];
    jumps = [];
    manualJumps = false;
    jumpPage = 0;
    missedJumps = false;
    get('Pages').hidden = true;
    get('Marks').replaceChildren();
    drag = undefined;
    get('Samples').replaceChildren();
  }
  function release() {
    stopVideo();
    picker.clear();
    job?.abort();
    job = undefined;
    video.removeAttribute('src');
    video.load();
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    sourceUrl = undefined;
    clearResult();
    seeds = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    get('Welcome').hidden = false;
    get('FileName').textContent = 'Local processing · no uploads';
  }
  function points(frame) {
    if (frame?.image) {
      const points = [];
      for (const i of landmarkIds) {
        if (i >= 25 && mode() !== 'body') continue;
        const p = landmark(frame.image, i);
        if (p) points[i] = { x: p.x * canvas.width, y: p.y * canvas.height, visibility: p.visibility };
      }
      return points;
    }
    return frame?.pair ?? seeds;
  }
  function overlay(frame) {
    const ps = points(frame);
    const edges = frame?.image ? links : [[0, 1]];
    const r = Math.max(3, canvas.width / 140);
    ctx.lineWidth = r * 0.6;
    ctx.strokeStyle = '#79ffdf';
    for (const [a, b] of edges)
      if (ps[a] && ps[b]) {
        ctx.beginPath();
        ctx.moveTo(ps[a].x, ps[a].y);
        ctx.lineTo(ps[b].x, ps[b].y);
        ctx.stroke();
      }
    ctx.strokeStyle = '#17181e';
    for (const p of ps) {
      if (!p) continue;
      ctx.fillStyle = p.visibility < 0.45 ? '#ffab57' : '#a7ffe4';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (tracksWeapon() && ps[16] && Number.isFinite(frame?.weaponAngle)) {
      const angle = (frame.weaponAngle * Math.PI) / 180;
      const grip = ps[16],
        reach = canvas.height * 0.28;
      ctx.strokeStyle = '#ffb278';
      ctx.beginPath();
      ctx.moveTo(grip.x, grip.y);
      ctx.lineTo(grip.x + Math.cos(angle) * reach, grip.y - Math.sin(angle) * reach);
      ctx.stroke();
    }
  }
  function render() {
    if (!dialog.open || job || !source) return;
    const t = video.currentTime;
    get('Scrub').value = t;
    get('Scrub').style.setProperty('--value', (100 * t) / get('Scrub').max + '%');
    get('Time').textContent = t.toFixed(2) + ' s';
    if (frames.length) {
      if (timeline()) {
        const phase = (t - frames[0].time) / (frames.at(-1).time - frames[0].time);
        index = Math.round(Math.min(1, Math.max(0, phase)) * (frames.length - 1));
      } else {
        index = frames.reduce(
          (best, f, i) => (Math.abs(t - f.time) < Math.abs(t - frames[best].time) ? i : best),
          0,
        );
      }
      if (timeline()) showSamples();
      for (const b of get('Samples').children)
        b.setAttribute('aria-pressed', String(Number(b.dataset.index) === index));
    }
    if (video.readyState >= 2) {
      get('UndoAim').hidden = !Number.isFinite(frames[index]?.weaponAngle);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      overlay(frames[index]);
    }
    if (following()) return;
    if (once()) {
      const poses = [candidate ? rawPose(candidate, index) : core.stance(source.physics?.load)];
      if (solved)
        poses.push(
          recordingPose(solved, recordingIndex(solved, video.currentTime - get('In').valueAsNumber)),
        );
      preview(get('Rig'), poses, front);
      return;
    }
    const step = frames.length ? captureStep(index, frames.length) : 0;
    const poses = [core.sample(step / 120)];
    if (solved) poses.push(solved.frames[step]);
    preview(get('Rig'), poses, front);
  }
  function rebuild() {
    solved = candidate = undefined;
    core.load(source);
    if (frames.length && following()) {
      const count = frames.reduce((sum, f) => sum + Number(!f.image && !f.pair), 0);
      const message =
        !once() || get('Cuts').disabled
          ? 'Play video motion to compare the rig with the source.'
          : 'Multiple shots detected. Choose Split at cuts to save each performance separately.';
      const change = count && frames.find((f, i) => !f?.image && possibleSubjectChange(frames, i));
      const hint = change ? 'Tracking jumped at ' + change.time.toFixed(2) + ' s. Check the performer. ' : '';
      say(hint + (count ? count + ' missed samples. ' : '') + message, count ? 'warn' : '');
    } else if (frames.length) {
      try {
        candidate = (once() ? recordMotion : retarget)(core, source, frames, {
          jumps,
          mode: mode(),
          joint: Number(get('Bone').value),
          relative: get('Relative').checked,
          preserveFeet: get('Feet').checked,
          blend: get('Blend').value / 100,
          smoothing: get('Smooth').value / 100,
          seconds: seconds(),
        });
        const missing = frames.reduce((n, f) => n + Number(!f.image && !f.pair), 0);
        const retimed = Math.abs(candidate.duration - (get('Out').value - get('In').value)) > 0.01;
        say(
          (missing ? missing + ' missed samples. ' : '') +
            (retimed ? 'Retimed to the available speed range. ' : '') +
            (missedJumps
              ? 'Too many jump detections. Mark jumps manually or shorten the selected range.'
              : once()
                ? 'This test uses fixed supports. Choose Video motion to follow the performer.'
                : once()
                  ? 'Preview poses now or test physics to plan contacts and jumps.'
                  : 'Check the purple pose. Test physics to compare the solved rig.'),
          missedJumps ? 'warn' : '',
        );
      } catch (error) {
        core.load(source);
        say(error.message, 'error');
      }
    }
    sync();
    render();
  }
  async function run(task) {
    if (job) return;
    stopVideo();
    const owner = new AbortController();
    job = owner;
    sync();
    try {
      await task(owner.signal);
    } catch (error) {
      if (!owner.signal.aborted) say(error.message, 'error');
    } finally {
      owner.abort();
      if (job === owner) {
        job = undefined;
        sync();
        render();
      }
    }
  }
  function reset() {
    stopVideo();
    clearResult();
    if (once()) {
      picker.clearTuning();
      picker.track([]);
    }
    seeds = [];
    if (sourceUrl && validRange()) video.currentTime = Number(get('In').value);
    say(marker() ? 'Select two points in the video.' : 'Ready to track one person.');
    rebuild();
  }
  function timing() {
    if (!validRange()) {
      if (once() && picker.title() && video.duration <= maxRecordingSeconds) {
        picker.restoreRange();
        return say('Choose at least 0.2 seconds inside the video. Kept the previous range.', 'warn');
      }
      say('Select 0.2 to ' + limit() + ' seconds inside this clip.', 'error');
      stopVideo();
      clearResult();
      seeds = [];
      core.load(source);
      sync();
      render();
      return;
    }
    if (once() && sourceUrl) picker.range(get('In').valueAsNumber, get('Out').valueAsNumber);
    else reset();
  }
  get('Open').onclick = get('Browse').onclick = () => get('File').click();
  get('File').onchange = () => {
    const file = get('File').files[0];
    get('File').value = '';
    if (!file || job || !dialog.open) return;
    release();
    run(async (signal) => {
      say('Opening local video…');
      videoBytes = file.size;
      sourceUrl = URL.createObjectURL(file);
      try {
        await until(video, 'loadeddata', signal, () => {
          video.src = sourceUrl;
        });
        if (video.duration === Infinity) {
          await until(video, 'seeked', signal, () => {
            video.currentTime = 1e9;
          });
          await until(video, 'seeked', signal, () => {
            video.currentTime = 0;
          });
        }
        if (
          !Number.isFinite(video.duration) ||
          video.duration < 0.2 ||
          !video.videoWidth ||
          !video.videoHeight
        )
          throw new Error('Choose a seekable video at least 0.2 seconds long.');
        const k = Math.min(1, 800 / video.videoWidth, 600 / video.videoHeight);
        canvas.width = Math.round(video.videoWidth * k);
        canvas.height = Math.round(video.videoHeight * k);
        get('Welcome').hidden = true;
        get('FileName').textContent = file.name;
        for (const key of ['In', 'Out', 'Scrub']) get(key).max = video.duration;
        get('In').value = 0;
        get('Out').value = once() ? video.duration : Math.min(limit(), video.duration);
        picker.start();
        timing();
      } catch (error) {
        if (!signal.aborted) {
          const message = error.message;
          release();
          sync();
          say(message, 'error');
        }
      }
    });
  };
  get('In').onchange = get('Out').onchange = timing;
  get('Full').onclick = () => {
    get('In').value = 0;
    get('Out').value = video.duration;
    timing();
  };
  get('Output').onchange = () => {
    if (sourceUrl && !once()) picker.save();
    get('Workflow').value = 'video';
    if (sourceUrl && once()) {
      if (!picker.title()) picker.start();
      get('Relative').checked = true;
      if (source.species !== 0) get('Blend').value = 40;
      picker.restore();
      return;
    }
    if (sourceUrl) get('Out').value = Math.min(video.duration, get('In').valueAsNumber + limit());
    get('Relative').checked = once() || marker() || source.species !== 0;
    if (once() && source.species !== 0) get('Blend').value = 40;
    if (sourceUrl && !validRange()) return timing();
    reset();
    say(
      once()
        ? 'Track a continuous performance. Use Split at cuts for separate takes.'
        : 'Track one stride. Play video motion loops this section. Choose Editable walk keys to apply it to the editor.',
    );
  };
  get('Rate').onchange = get('Reset').onclick = reset;
  // One uniformly sampled take serves both the continuous preview and
  // editable keys. The loop end is measured but is not a duplicate key.
  function selectCycleSamples() {
    if (once() || !cycleFrames.length) return;
    const count = Number(get('Count').value);
    frames = following()
      ? cycleFrames
      : Array.from(
          { length: count },
          (_, i) => cycleFrames[Math.round((captureStep(i, count) * (cycleFrames.length - 1)) / 120)],
        );
    index = 0;
    get('Samples').replaceChildren();
    showSamples();
  }
  get('Count').onchange = () => {
    selectCycleSamples();
    rebuild();
  };
  get('PartialTravel').onchange = get('MarkerTarget').onchange = () => {
    sync();
    render();
  };
  get('Workflow').onchange = () => {
    selectCycleSamples();
    if (!frames.length)
      say(
        following()
          ? marker()
            ? 'Mark two points to follow their movement.'
            : 'Track one person to follow their movement.'
          : once()
            ? 'In-place physics tests forces with fixed supports.'
            : 'Track a stride to create editable keys.',
      );
    rebuild();
  };
  get('Mode').onchange = () => {
    front = mode() !== 'side';
    get('Relative').checked = once() || marker() || source.species !== 0;
    if (frames.length && marker() === !!frames[0].pair) {
      if (once()) picker.clearTuning();
      if (!manualJumps) findJumps();
      rebuild();
    } else reset();
  };
  for (const key of ['Relative', 'Feet', 'Fit', 'Bone'])
    get(key).oninput = () => {
      if (once()) picker.clearTuning();
      rebuild();
    };
  get('AutoTune').onchange = () => {
    picker.clearTuning();
    sync();
  };
  get('RestoreTune').onclick = () => {
    const start = picker.tuning()?.start;
    if (!start || job) return;
    get('Blend').value = start.blend;
    get('Smooth').value = start.smooth;
    get('AutoTune').checked = false;
    picker.clearTuning();
    rebuild();
  };
  // Large retargets run once on release instead of on every pointer event.
  for (const key of ['Blend', 'Smooth']) {
    get(key).oninput = () => {
      if (once()) {
        get('AutoTune').checked = false;
        picker.clearTuning();
      }
      if (frames.length < 2000) return rebuild();
      candidate = solved = undefined;
      sync();
    };
    get(key).onchange = () => {
      if (frames.length >= 2000) rebuild();
    };
  }
  get('Angle').onclick = () => {
    front = !front;
    sync();
    render();
  };
  get('Scrub').oninput = () => {
    stopVideo();
    video.currentTime = get('Scrub').valueAsNumber;
  };
  video.onseeked = render;
  video.onended = stopVideo;
  function loop() {
    if (video.paused || video.currentTime >= Number(get('Out').value)) {
      stopVideo();
      return;
    }
    render();
    raf = requestAnimationFrame(loop);
  }
  get('Play').onclick = async () => {
    if (!video.paused) {
      stopVideo();
      return;
    }
    if (video.currentTime < Number(get('In').value) || video.currentTime >= Number(get('Out').value) - 0.02)
      video.currentTime = Number(get('In').value);
    try {
      await video.play();
      get('Play').textContent = 'Pause';
      loop();
    } catch {
      say('Video playback unavailable. Scrub to inspect samples.', 'error');
    }
  };
  get('Track').onclick = async () => {
    if (once() && !picker.fits(sampling().count))
      return say('Save and remove unused takes to free space for tracking.', 'warn');
    clearResult();
    if (once()) {
      picker.clearTuning();
      picker.track([]);
    }
    core.load(source);
    await run(async (signal) => {
      say(marker() ? 'Tracking your marks…' : 'Starting the local pose detector…');
      const start = Number(get('In').value);
      const count = once() ? sampling().count : Math.max(25, sampling().count);
      frames = await trackVideo({
        video,
        canvas,
        signal,
        start,
        end: Number(get('Out').value),
        count,
        recording: true,
        detectCuts: once(),
        weapon: tracksWeapon() && get('Weapon').value,
        pair: marker() ? seeds : null,
        progress: (frame, i) => {
          overlay(frame);
          say('Tracking sample ' + (i + 1) + ' of ' + count + '…');
        },
      });
      if (signal.aborted) return;
      if (once()) picker.track(frames);
      else {
        cycleFrames = frames;
        selectCycleSamples();
      }
      if (!marker()) findJumps();
      showSamples();
      video.currentTime = start;
      rebuild();
    });
  };
  function showSamples() {
    const size = timeline() ? (frames.length > 9999 ? 12 : 20) : 24;
    const first = timeline()
      ? Math.max(0, Math.min(index - Math.floor(size / 2) + 1, frames.length - size))
      : 0;
    if (Number(get('Samples').firstElementChild?.dataset.index) === first) return;
    get('Samples').replaceChildren(
      ...frames.slice(first, first + size).map((frame, offset) => {
        const i = first + offset;
        const b = document.createElement('button');
        b.dataset.index = i;
        b.classList.toggle('missing', !frame.image && !frame.pair);
        b.textContent = String(i + 1);
        b.title = 'Sample ' + (i + 1) + ' · ' + frame.time.toFixed(3) + ' s';
        b.onclick = () => {
          if (!job) {
            stopVideo();
            video.currentTime = frame.time;
            render();
          }
        };
        return b;
      }),
    );
  }
  function showJumps() {
    const pages = Math.ceil(jumps.length / pageSize);
    jumpPage = Math.max(0, Math.min(jumpPage, pages - 1));
    const first = jumpPage * pageSize;
    get('Pages').hidden = pages < 2;
    get('Page').textContent =
      'Jumps ' + (first + 1) + '–' + Math.min(jumps.length, first + pageSize) + ' of ' + jumps.length;
    get('Marks').replaceChildren(
      ...jumps.slice(first, first + pageSize).map(({ apex, lift }, offset) => {
        const i = first + offset;
        const row = document.createElement('span'),
          seek = document.createElement('button'),
          remove = document.createElement('button');
        const time = get('In').valueAsNumber + apex;
        seek.textContent = time.toFixed(2) + ' s · ' + lift + '×';
        seek.title = 'Seek to apex in source video';
        seek.onclick = () => {
          stopVideo();
          video.currentTime = time;
        };
        remove.textContent = '×';
        remove.title = 'Remove jump at ' + time.toFixed(2) + ' s';
        remove.onclick = () => {
          manualJumps = true;
          jumps.splice(i, 1);
          updateJumps();
        };
        row.append(seek, remove);
        return row;
      }),
    );
  }
  function updateJumps() {
    const restored = picker.clearTuning();
    showJumps();
    if (!candidate || restored) return rebuild();
    solved = undefined;
    candidate.track.jumps = jumps;
    sync();
    render();
    if (missedJumps) say('Too many detections. Mark jumps manually or shorten the range.', 'warn');
    else say('Jump marks updated. Test physics to check the landings.');
  }
  get('Previous').onclick = () => {
    --jumpPage;
    showJumps();
    sync();
  };
  get('Next').onclick = () => {
    ++jumpPage;
    showJumps();
    sync();
  };
  function findJumps() {
    manualJumps = false;
    const detected =
      mode() !== 'body'
        ? []
        : detectJumps(
            once() ? frames : cycleFrames,
            get('Out').valueAsNumber - get('In').valueAsNumber,
            core.stance(source.physics?.load).duration,
          );
    missedJumps = detected.length > maxRecordingJumps;
    if (!missedJumps) jumps = detected;
    jumpPage = 0;
    showJumps();
  }
  get('Mark').onclick = () => {
    stopVideo();
    const apex = video.currentTime - get('In').valueAsNumber;
    if (apex <= 0 || apex >= get('Out').valueAsNumber - get('In').valueAsNumber)
      return say('Choose an apex inside the selected section.', 'error');
    jumps = jumps.filter((j) => Math.abs(j.apex - apex) > 0.025);
    manualJumps = true;
    jumps.push({ apex, lift: Number(get('Lift').value) });
    jumps.sort((a, b) => a.apex - b.apex);
    jumpPage = Math.floor(jumps.findIndex((j) => j.apex === apex) / pageSize);
    missedJumps = false;
    updateJumps();
  };
  get('Detect').onclick = () => {
    findJumps();
    updateJumps();
  };
  get('ClearJumps').onclick = () => {
    manualJumps = true;
    jumps = [];
    jumpPage = 0;
    missedJumps = false;
    updateJumps();
  };
  get('Peak').onclick = () => {
    if (!solved?.trackingPeak) return;
    stopVideo();
    const time =
      solved.peaks[0] / trackingLimit >= solved.peaks[1] / slipLimit
        ? solved.trackingPeak.seconds
        : solved.slipTime;
    video.currentTime = get('In').valueAsNumber + time;
  };
  get('Stop').onclick = () => {
    job?.abort();
    job = undefined;
    if (!video.readyState) release();
    say('Stopped. Completed takes keep their settings.');
    sync();
    render();
  };
  async function checkTake(item, observations, active, signal, prefix) {
    const { Mode, Bone, Blend, Smooth } = item.settings;
    const initial = { blend: Number(Blend), smooth: Number(Smooth) };
    const duration = Math.max(0.2, item.end - item.start);
    core.load(source);
    const marks = active
      ? jumps
      : (item.jumps ??
        (['side', 'front'].includes(Mode)
          ? []
          : detectJumps(observations, duration, core.stance(source.physics?.load).duration)));
    if (marks.length > maxRecordingJumps)
      throw new Error('Too many jump marks. Trim or mark jumps manually.');
    const motion = (settings) => {
      if (active && settings === initial) return candidate;
      return recordMotion(core, source, observations, {
        jumps: marks,
        mode: Mode,
        joint: Number(Bone),
        relative: item.relative,
        seconds: duration,
        blend: settings.blend / 100,
        smoothing: settings.smooth / 100,
      });
    };
    const result = await tuneTake({
      initial,
      seconds: duration,
      jumps: marks,
      signal,
      // Replay an already fitted take exactly until its inputs change.
      auto: item.auto && !item.tuning?.settings,
      evaluate(settings, attempt) {
        const label =
          prefix +
          'Trial ' +
          attempt +
          ' · ' +
          settings.blend +
          '% influence · ' +
          settings.smooth +
          '% smoothing';
        say(label);
        const m = motion(settings);
        return runRecording(bytes, m.take, m.track, signal, (fraction) => {
          if (!signal.aborted) say(label + ' · ' + Math.floor(100 * fraction) + '%');
        });
      },
    });
    signal.throwIfAborted();
    // Publish a matched target and solve together only after the search.
    if (active) {
      candidate = motion(result.settings);
      solved = result.sequence;
    }
    if (item.auto)
      picker.applyTuning(item, item.tuning?.settings ? item.tuning : tuningSummary(initial, result));
    return result.score.report;
  }
  function checkRecordings(all) {
    return run(async (signal) => {
      const queue = picker.queue(all);
      let ready = 0,
        review = 0,
        skipped = 0;
      for (const [i, item] of queue.entries()) {
        signal.throwIfAborted();
        const active = i === queue.length - 1;
        const observations = active ? frames : trackedRange(item);
        if (all && (!item.auto || !observations.length)) {
          ++skipped;
          continue;
        }
        const prefix = all ? item.name + ' (' + (i + 1) + '/' + queue.length + ') · ' : '';
        try {
          if (active && (!candidate || missedJumps)) throw new Error('Check tracking and jump marks.');
          const report = await checkTake(item, observations, active, signal, prefix);
          signal.throwIfAborted();
          if (report.warning) ++review;
          else ++ready;
          if (!all)
            say(
              (report.warning ? 'Playable with warnings. ' : '') + report.message,
              report.warning ? 'warn' : 'ok',
            );
        } catch (error) {
          signal.throwIfAborted();
          if (!all) throw error;
          ++review;
          picker.markForReview(item, error.message);
        }
      }
      if (all)
        say(
          ready +
            ' ready · ' +
            review +
            ' to review · ' +
            skipped +
            ' manual or untracked. Select a take and test physics to play it.',
          review ? 'warn' : 'ok',
        );
    });
  }
  get('TuneAll').onclick = () => checkRecordings(true);
  get('Solve').onclick = () =>
    once()
      ? checkRecordings(false)
      : run(
          (signal) =>
            new Promise((resolve, reject) => {
              say('Simulating contacts, balance and muscle forces…');
              const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
              let worker;
              try {
                worker = new Worker(url);
              } finally {
                URL.revokeObjectURL(url);
              }
              const original = candidate.take;
              const speeds = [original.speed];
              if (get('Fit').checked) {
                for (const speed of [1, 0.9, 0.8, 0.65, 0.5])
                  if (speed < original.speed - 0.001) speeds.push(speed);
              }
              let best,
                attempt = 0;
              const timeout = setTimeout(
                () => finish(new Error('Simulation timed out. Try fewer samples.')),
                45000,
              );
              const finish = (error) => {
                clearTimeout(timeout);
                worker.terminate();
                if (error) reject(error);
                else resolve();
              };
              signal.addEventListener('abort', () => finish(), { once: true });
              worker.onerror = worker.onmessageerror = () => finish(new Error('Simulation unavailable.'));
              function simulate() {
                const take = { ...original, speed: speeds[attempt++] };
                try {
                  worker.postMessage({ bytes, take, options: take.physics });
                } catch (error) {
                  finish(error);
                }
              }
              worker.onmessage = ({ data }) => {
                if (signal.aborted) return;
                if (data.trial) {
                  const score = Math.max(
                    ...data.trial.frames.map(({ stats }) => Math.max(stats.error / 0.05, stats.slip / 0.1)),
                  );
                  if (!best || score < best.score) best = { score, trial: data.trial };
                }
                if ((!best || best.score > 1) && attempt < speeds.length) {
                  say('Checking slower timing for foot contact and tracking…');
                  simulate();
                  return;
                }
                if (!best) {
                  finish(
                    new Error(
                      'Physics could not follow these keys. Enable foot contacts, reduce influence or try upper body.',
                    ),
                  );
                  return;
                }
                solved = best.trial;
                const slower = solved.take.speed < original.speed;
                candidate.take = solved.take;
                candidate.duration = solved.frames[0].duration;
                const peak = Math.max(...solved.frames.map((f) => f.stats.error));
                const slip = Math.max(...solved.frames.map((f) => f.stats.slip));
                let change = 0,
                  name;
                for (const [i, f] of solved.frames.entries()) {
                  const { joints } = core.sample(i / 120);
                  for (const [j, { p }] of f.joints.entries()) {
                    const gap = joints[j].p.distanceTo(p);
                    if (gap > change) {
                      change = gap;
                      name = joints[j].name;
                    }
                  }
                }
                const warning = peak > 0.05 || slip > 0.1;
                say(
                  (slower ? 'Slowed to ' + candidate.duration.toFixed(2) + ' s. ' : '') +
                    'Largest pose correction ' +
                    (change * 1000).toFixed(1) +
                    ' mm' +
                    (name ? ' at ' + name : '') +
                    '. Peak sampled solver error ' +
                    (peak * 1000).toFixed(1) +
                    ' mm · slip ' +
                    (slip * 1000).toFixed(1) +
                    ' mm/s.' +
                    (warning ? ' High error or slip. Try less influence.' : ''),
                  warning ? 'warn' : 'ok',
                );
                finish();
              };
              simulate();
            }),
        );
  function location(event) {
    const rect = canvas.getBoundingClientRect();
    const k = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const x = (event.clientX - rect.left - rect.width / 2) / k + canvas.width / 2;
    const y = (event.clientY - rect.top - rect.height / 2) / k + canvas.height / 2;
    return { x, y, k };
  }
  canvas.onpointerdown = (e) => {
    if (job || !sourceUrl || !validRange() || video.seeking || e.button !== 0) return;
    stopVideo();
    const { x, y, k } = location(e);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    if (!frames.length && marker()) {
      if (Math.abs(video.currentTime - get('In').valueAsNumber) > 0.02) {
        video.currentTime = get('In').valueAsNumber;
        say('Returned to the start. Mark the parent and tip here.');
        return;
      }
      if (seeds.length === 2) seeds = [];
      seeds.push({ x, y });
      sync();
      render();
      return;
    }
    const frame = frames[index];
    if (!frame) return;
    const ps = points(frame);
    if (e.shiftKey && tracksWeapon()) {
      const grip = ps[16];
      if (!grip || Math.hypot(grip.x - x, grip.y - y) < 8)
        return say('Choose a visible weapon tip farther from the right wrist.', 'warn');
      const edit = once() ? (frames[index] = picker.edit(frame)) : frame;
      edit.weaponAngle = (Math.atan2(grip.y - y, x - grip.x) * 180) / Math.PI;
      render();
      sync();
      say('Weapon direction marked for this sample. Play video motion to check it.', 'ok');
      return;
    }
    let dist = 18;
    for (const [i, p] of ps.entries()) {
      if (!p) continue;
      const d = k * Math.hypot(x - p.x, y - p.y);
      if (d < dist) {
        drag = { i, frame };
        dist = d;
      }
    }
    if (drag) {
      if (once()) drag.frame = frames[index] = picker.edit(frame);
      canvas.setPointerCapture(e.pointerId);
    }
  };
  canvas.onpointermove = (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId) || job) return;
    const { x, y } = location(e);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    const { frame, i } = drag;
    if (frame.pair) frame.pair[i] = { x, y };
    else if (!correctLandmark(frame, i, x / canvas.width, y / canvas.height, canvas.width / canvas.height)) {
      say('Too few visible anchors to correct this sample.', 'error');
      return;
    }
    if (once() && !drag.edited) picker.clearTuning();
    drag.edited = true;
    if (frames.length < 2000) rebuild();
    else {
      solved = undefined;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      overlay(frame);
    }
  };
  canvas.onlostpointercapture = () => {
    if (drag?.edited && !job && source) {
      if (once()) picker.refresh(frames);
      if (timeline() && !manualJumps && !marker()) {
        core.load(source);
        findJumps();
      }
      rebuild();
    }
    drag = undefined;
  };
  get('MotionSmooth').oninput = sync;
  get('Grip').onchange = () => {
    sync();
    render();
  };
  get('LoadAim').onclick = () => get('AimFile').click();
  get('AimFile').onchange = () => {
    const file = get('AimFile').files[0];
    get('AimFile').value = '';
    if (job || !file || !tracksWeapon() || !frames.length) return;
    run(async (signal) => {
      const takeFrames = frames;
      const changes = await readAim(file, takeFrames, video, videoBytes);
      signal.throwIfAborted();
      if (frames !== takeFrames || !tracksWeapon()) return;
      if (!changes.length) return say('No new marks in this take. Existing directions were kept.');
      for (const [i, angle] of changes) {
        if (once()) frames[i] = picker.edit(frames[i]);
        frames[i].weaponAngle = angle;
      }
      video.currentTime = frames[changes[0][0]].time;
      say('Loaded ' + changes.length + ' weapon marks. Use Next mark to review.', 'ok');
    });
  };
  get('SaveAim').onclick = () => {
    if (job || !tracksWeapon()) return;
    try {
      download('Weapon.afaim.json', saveAim(frames, video, videoBytes));
    } catch (error) {
      say(error.message, 'warn');
    }
  };
  get('NextAim').onclick = () => {
    if (job || !tracksWeapon()) return;
    stopVideo();
    for (let step = 1; step <= frames.length; step++) {
      const f = frames[(index + step) % frames.length];
      if (Number.isFinite(f?.weaponAngle)) {
        video.currentTime = f.time;
        return;
      }
    }
    say('No weapon marks in this take. Shift-click a tip to add one.');
  };
  get('UndoAim').onclick = () => {
    if (job || !frames[index] || !tracksWeapon()) return;
    const frame = once() ? (frames[index] = picker.edit(frames[index])) : frames[index];
    delete frame.weaponAngle;
    sync();
    render();
    say('Restored automatic weapon tracking for this sample.');
  };
  get('Trim').onchange = rebuild;
  get('Motion').onclick = () => {
    if (job || !frames.length || !following()) return;
    run(async (signal) => {
      const range = get('Trim').checked ? trimRange() : undefined;
      const selected = range ? frames.slice(range.first, range.last + 1) : frames;
      if (tracksWeapon()) {
        await scanWeapon({
          video,
          canvas,
          frames: selected,
          profile: get('Weapon').value,
          signal,
          progress: (i) => say('Tracking weapon direction ' + (i + 1) + ' of ' + selected.length + '…'),
        });
      }
      say('Matching the rig to the video…');
      const sequence = await reconstructVideo(
        bytes,
        source,
        selected,
        {
          aspect: video.videoWidth / video.videoHeight,
          seconds: range ? Math.max(0.2, range.end - range.start) : seconds(),
          smoothing: get('MotionSmooth').valueAsNumber / 100,
          mode: mode(),
          joint: Number(get('Bone').value),
          markerHeight: canvas.height,
          relative: get('MarkerRelative').checked,
          partialTravel: get('PartialTravel').checked,
          loop: !once(),
          grip: marker() ? (shaft() ? 'marker' : 'rig') : get('Grip').value,
          forelegs: get('Forelegs').value,
          depth: get('Depth').checked,
          camera: get('Camera').value,
          easeTurns: get('EaseTurns').checked,
          profileWalk: mode() === 'body' && get('ProfileWalk').checked,
          physics: get('Correct').checked,
          jumps: range ? range.jumps : manualJumps ? jumps : undefined,
        },
        signal,
      );
      if (signal.aborted) return;
      if (range)
        sequence.quality.message +=
          ' · Video ' + range.start.toFixed(2) + '–' + range.end.toFixed(2) + ' s · Ends trimmed';
      say(sequence.quality.message, sequence.quality.warning ? 'warn' : 'ok');
      showRecording({ name: once() ? picker.title() : 'Walk cycle' }, null, {
        sequence,
        video,
        start: range?.start ?? get('In').valueAsNumber,
      });
    });
  };
  get('PreviewTake').onclick = () => {
    if (job || !candidate || !once()) return;
    stopVideo();
    showRecording({ ...candidate, name: picker.title(), preview: true });
  };
  get('Apply').onclick = () => {
    if (job || !candidate) return;
    if (take() !== source) {
      say('The take changed. Reopen video capture.', 'error');
      return;
    }
    if (once()) {
      stopVideo();
      if (solved) showRecording({ ...candidate, name: picker.title() }, solved);
      return;
    }
    if (apply({ ...source, ...candidate.take }, candidate.channels[0], solved)) dialog.close();
    else say('Cannot apply these keys. Check the current take and protected poses.', 'error');
  };
  let suspended = null;
  function discard() {
    suspended = null;
    release();
    source = core = undefined;
  }
  get('Close').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!suspended && !dialog.open) discard();
  };
  el('videoCapture').onclick = () => {
    if (dialog.open) return;
    pause();
    if (suspended && source === take()) {
      suspended = null;
      dialog.showModal();
      render();
      return;
    }
    if (source) discard();
    source = take();
    core = new Core(bytes);
    core.load(source);
    const rig = core.sample(0);
    const target = source.design?.name ?? rigs[source.species][0];
    get('Target').textContent = target;
    // Keep the method visible even when a long custom name is truncated.
    for (const option of get('Mode').options) {
      if (option.value === 'body') option.textContent = 'Full body → ' + target;
      if (option.value === 'upper') option.textContent = 'Upper body → ' + target;
    }
    get('Bone').replaceChildren(...rig.joints.slice(1).map((j, i) => new Option(j.name, i + 1)));
    get('Bone').selectedIndex = 1;
    get('Mode').value = once() ? 'body' : source.species === 0 ? 'upper' : 'side';
    get('Workflow').value = 'video';
    get('Correct').checked = true;
    get('Trim').checked = true;
    get('Camera').value = 'auto';
    get('EaseTurns').checked = true;
    get('ProfileWalk').checked = true;
    get('MarkerRelative').checked = false;
    get('PartialTravel').checked = false;
    get('MarkerTarget').value = 'rig';
    get('Grip').value = 'rig';
    get('Weapon').value = 'standard';
    get('Forelegs').value = 'steps';
    if (once() && source.species !== 0) get('Blend').value = 40;
    get('Feet').checked = true;
    get('AutoTune').checked = true;
    get('Fit').checked = true;
    get('Relative').checked = once() || source.species !== 0;
    front = mode() !== 'side';
    dialog.showModal();
    say(
      once()
        ? 'Open a video to track its full length. Set In and Out to focus on a shorter section.'
        : 'Video poses become editable keys in one walk cycle.',
    );
    sync();
    render();
  };
  return {
    suspend() {
      if (!dialog.open) return false;
      // Keep the local movie, its split points and per-take adjustments
      // available while editing. A changed rig requires a fresh capture.
      stopVideo();
      suspended = Symbol();
      dialog.close();
      return suspended;
    },
    canResume: (session) => session === suspended && source === take(),
    discard,
  };
}
