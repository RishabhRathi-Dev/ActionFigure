import { inversionWindows, inversion } from './video-inversion.js';
import { captureStep, landmark, packLandmarks, setLandmark } from './retarget.js';
import { maxRecordingSeconds, maxRecordingSamples } from './recording-limits.js';
import { followPatch, markPatch } from './point-track.js';
import { openDetector } from './pose-detector.js';
import { panTracker } from './video-pan.js';
import { videoCuts } from './video-cuts.js';
import { weaponTracker } from './video-weapon.js';

export function until(video, event, signal, action) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const fail = () =>
      finish(new Error('Could not decode the video. Try an MP4 or WebM with a finite duration.'));
    const done = () => finish();
    const abort = () => finish(signal.reason);
    const timeout = setTimeout(fail, 10000);
    function finish(reason) {
      clearTimeout(timeout);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      signal.removeEventListener('abort', abort);
      if (reason) reject(reason);
      else resolve();
    }
    video.addEventListener(event, done);
    video.addEventListener('error', fail);
    signal.addEventListener('abort', abort);
    try {
      action();
    } catch (error) {
      finish(error);
    }
  });
}

export function seekVideo(video, t, signal) {
  if (!video.seeking && video.readyState >= 2 && Math.abs(t - video.currentTime) < 1e-5)
    return Promise.resolve();
  return until(video, 'seeked', signal, () => {
    video.currentTime = t;
  });
}

export function recordingSampling(seconds, rate) {
  if (
    !Number.isFinite(seconds) ||
    !(seconds >= 0.2 && seconds <= maxRecordingSeconds) ||
    !Number.isFinite(rate) ||
    rate < 1 ||
    rate > 30
  )
    throw new Error('Choose a valid recording range and sample rate.');
  const requested = Math.ceil(seconds * rate) + 1;
  const count = Math.min(maxRecordingSamples, requested);
  return { count, effectiveRate: (count - 1) / seconds, reduced: count < requested };
}

export async function trackVideo({
  video,
  canvas,
  signal,
  start,
  end,
  count,
  pair,
  progress,
  recording = false,
  detectCuts = recording,
  weapon = false,
}) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end > video.duration + 1e-6 ||
    end - start < 0.2 - 1e-9 ||
    end - start > (recording ? maxRecordingSeconds : 12) ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > (recording ? maxRecordingSamples : 24)
  )
    throw new Error(
      recording
        ? 'Choose 0.2 seconds to 24 hours within this video.'
        : 'Select between 0.2 and 12 seconds of the video.',
    );
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const source = document.createElement('canvas');
  source.width = canvas.width;
  source.height = canvas.height;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  const frames = [];
  const cuts = recording && detectCuts ? videoCuts() : null;
  let patches;
  const detector = pair ? null : await openDetector(signal);
  const profile = weapon === true ? 'standard' : weapon;
  const pan = recording && detector ? panTracker() : null;
  const trackWeapon =
    profile && recording && detector ? weaponTracker(ctx, profile, (count - 1) / (end - start)) : null;
  let previous = start;
  for (let i = 0; i < count; i++) {
    const t = recording
      ? i === count - 1
        ? end
        : start + (i * (end - start)) / (count - 1)
      : start + (captureStep(i, count) * (end - start)) / 120;
    // Track intermediate frames to avoid jumping between similar features
    // when the requested key rate is low. Only retain the actual samples.
    const sub = pair ? Math.max(1, Math.ceil((t - previous) * 30)) : 1;
    for (let s = 1; s <= sub; s++) {
      await seekVideo(video, previous + ((t - previous) * s) / sub, signal);
      signal.throwIfAborted();
      ctx.drawImage(video, 0, 0, source.width, source.height);
      if (pair) {
        const img = ctx.getImageData(0, 0, source.width, source.height);
        patches = patches ? patches.map((p) => followPatch(img, p)) : pair.map((p) => markPatch(img, p));
      }
    }
    previous = t;
    if (cuts) {
      const cut = cuts(source, t);
      if (cut >= 0) frames[cut].cut = true;
    }
    const sample = detector
      ? await detector(source, Math.round((t - start) * 1000))
      : { pair: patches.map(({ x, y, confidence }) => ({ x, y, confidence })) };
    signal.throwIfAborted();
    if (recording && detector) {
      const frame = { image: packLandmarks(sample.image), world: packLandmarks(sample.world), time: t };
      const drift = pan?.(source, sample.image);
      if (Number.isFinite(drift)) frame.pan = drift;
      if (trackWeapon) {
        frame.weapon = trackWeapon(sample.image, frame);
        frame.weaponProfile = profile;
      }
      frames.push(frame);
    } else frames.push({ ...sample, time: t });
    context.drawImage(source, 0, 0);
    progress(frames.at(-1), i);
  }
  if (recording && detector) {
    const aspect = source.width / source.height;
    const rate = (count - 1) / (end - start);
    for (const window of inversionWindows(frames, aspect, rate)) {
      const retry = [];
      const rescan = trackWeapon && weaponTracker(ctx, profile, rate);
      for (let i = window.start; i < window.end; i++) {
        const time = frames[i].time;
        // A seek right on a frame boundary may decode its predecessor.
        // Stay inside the exposure without changing the sample clock.
        await seekVideo(video, Math.min(end, time + 0.001), signal);
        ctx.drawImage(video, 0, 0, source.width, source.height);
        const sample = await detector(source, 0, true);
        const frame = {
          ...frames[i],
          image: packLandmarks(sample.image),
          world: packLandmarks(sample.world),
        };
        if (rescan) frame.weapon = rescan(sample.image, frame);
        retry.push(frame);
      }
      if (inversion(retry, aspect, 0, retry.length, rate)) {
        for (const [i, frame] of retry.entries()) frames[window.start + i] = frame;
      }
    }
  }
  return frames;
}

// Scan just this take when tracking is enabled after pose capture or
// when the user changes the search length. Leave edited landmarks intact.
export async function scanWeapon({ video, canvas, frames, profile, signal, progress }) {
  if (!frames.some((f) => f.image && f.weaponProfile !== profile)) return;
  const temp = document.createElement('canvas');
  temp.width = canvas.width;
  temp.height = canvas.height;
  const ctx = temp.getContext('2d', { willReadFrequently: true });
  const scan = weaponTracker(ctx, profile, (frames.length - 1) / (frames.at(-1).time - frames[0].time));
  const original = video.currentTime;
  try {
    for (const [i, frame] of frames.entries()) {
      if (!frame.image || frame.weaponProfile === profile) continue;
      await seekVideo(video, frame.time, signal);
      signal.throwIfAborted();
      ctx.drawImage(video, 0, 0, temp.width, temp.height);
      frame.weapon = scan(frame.image, frame);
      frame.weaponProfile = profile;
      progress(i);
    }
  } finally {
    if (!signal.aborted) await seekVideo(video, original, signal);
    else if (video.hasAttribute('src') && video.readyState >= 1) video.currentTime = original;
    temp.width = temp.height = 0;
  }
}

export function correctLandmark(frame, index, x, y, aspect) {
  // Keep the estimated depth. Estimate the 2D-to-metre scale from the
  // visible bones of this subject, independent of pixel aspect ratio.
  const scales = [];
  for (const [a, b] of [
    [11, 12],
    [11, 23],
    [12, 24],
    [23, 24],
    [23, 25],
    [24, 26],
  ]) {
    const p = landmark(frame.image, a),
      q = landmark(frame.image, b),
      r = landmark(frame.world, a),
      s = landmark(frame.world, b);
    if ([p, q, r, s].some((v) => !v || v.visibility < 0.45)) continue;
    const span = Math.hypot((p.x - q.x) * aspect, p.y - q.y);
    if (span > 0.025) scales.push(Math.hypot(r.x - s.x, r.y - s.y) / span);
  }
  if (!scales.length) return false;
  const m = scales.sort((a, b) => a - b)[Math.floor(scales.length / 2)];
  if (!(m > 0 && m < 100)) return false;
  const p = landmark(frame.image, index),
    v = landmark(frame.world, index);
  if (!p || !v) return false;
  v.x += (x - p.x) * aspect * m;
  v.y += (y - p.y) * m;
  v.visibility = p.visibility = 1;
  p.x = x;
  p.y = y;
  setLandmark(frame.image, index, p);
  setLandmark(frame.world, index, v);
  // Protect the adjustment and its smoothing neighbourhood during gait recovery.
  frame.poseEdited = true;
  delete frame.otherPalm;
  // Moving the grip invalidates lines measured at the old position.
  if ([11, 12, 14, 16, 18, 20, 23, 24].includes(index)) {
    delete frame.weapon;
    delete frame.swing;
    delete frame.accent;
    delete frame.weaponProfile;
  }
  return true;
}
