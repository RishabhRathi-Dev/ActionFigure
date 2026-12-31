import { shotCuts } from './video-cuts.js';
import { canTrackTake, sampleTime, splitTake, trackedRange, trimTake, visibleRange } from './video-takes.js';

// The picker lives for one video. Keep settings, measurements and manual
// corrections here. Only the active take holds a compiled recording.
export function createTakePicker(get, video, read, activate, say) {
  const list = get('Take'),
    name = get('Name');
  const settings = [
    'Mode',
    'Bone',
    'Rate',
    'Smooth',
    'Blend',
    'Lift',
    'MotionSmooth',
    'Grip',
    'Weapon',
    'Forelegs',
    'MarkerTarget',
  ];
  let takes = [],
    current,
    serial = 0,
    cuts = [];
  const nextName = () => 'Take ' + String(++serial).padStart(2, '0');
  function label(take) {
    const badge = take.auto === false ? 'Manual' : take.problem ? 'Review' : take.tuning?.badge;
    return (
      take.name +
      ' · ' +
      take.start.toFixed(2) +
      '–' +
      take.end.toFixed(2) +
      ' s' +
      (badge ? ' · ' + badge : '')
    );
  }
  function menu() {
    list.replaceChildren(...takes.map((t, i) => new Option(label(t), i)));
    list.selectedIndex = takes.indexOf(current);
    name.value = current?.name ?? '';
    get('Remove').disabled = takes.length < 2;
    get('TuneAll').hidden = takes.length < 2;
  }
  function refresh(frames) {
    cuts = shotCuts(frames);
    get('Cuts').disabled = !cuts.length;
    get('Cuts').textContent = 'Split at cuts' + (frames.length ? ' (' + cuts.length + ')' : '');
  }
  function clear() {
    takes = [];
    current = undefined;
    serial = 0;
    refresh([]);
    menu();
  }
  function start() {
    clear();
    current = { name: nextName(), start: 0, end: video.duration, edits: new Map() };
    takes.push(current);
    menu();
  }
  function save() {
    if (!current) return;
    const { jumps, seeds } = read();
    current.settings = Object.fromEntries(settings.map((k) => [k, get(k).value]));
    current.partialTravel = get('PartialTravel').checked;
    current.markerRelative = get('MarkerRelative').checked;
    current.relative = get('Relative').checked;
    current.depth = get('Depth').checked;
    current.easeTurns = get('EaseTurns').checked;
    current.camera = get('Camera').value;
    current.profileWalk = get('ProfileWalk').checked;
    current.correct = get('Correct').checked;
    current.trim = get('Trim').checked;
    current.auto = get('AutoTune').checked;
    current.jumps = jumps;
    current.seeds = seeds;
  }
  function choose(take) {
    current = take;
    menu();
    if (take.settings) {
      for (const k of settings) get(k).value = take.settings[k];
      get('PartialTravel').checked = take.partialTravel;
      get('MarkerRelative').checked = take.markerRelative;
      get('Relative').checked = take.relative;
      get('Depth').checked = take.depth;
      get('EaseTurns').checked = take.easeTurns ?? true;
      get('Camera').value = take.camera ?? 'auto';
      get('ProfileWalk').checked = take.profileWalk ?? true;
      get('Correct').checked = take.correct;
      get('Trim').checked = take.trim ?? true;
      get('AutoTune').checked = take.auto;
    }
    get('In').value = take.start;
    get('Out').value = take.end;
    const frames = trackedRange(take);
    refresh(frames);
    activate(take, frames);
  }
  // A new range may need a different fit. Start siblings from the same
  // artist settings, never from a correction for the whole compilation.
  function newRange(take) {
    if (take.auto && take.tuning?.start) {
      const { blend, smooth } = take.tuning.start;
      take.settings = { ...take.settings, Blend: String(blend), Smooth: String(smooth) };
    }
    take.tuning = undefined;
    take.problem = undefined;
    return take;
  }
  function range(start, end) {
    if (!current) return;
    save();
    const a = sampleTime(current, start),
      b = sampleTime(current, end);
    if (a < 0 || b > video.duration || b - a < 0.2 - 1e-9) {
      get('In').value = current.start;
      get('Out').value = current.end;
      return say('Choose at least 0.2 seconds between sample boundaries.', 'warn');
    }
    const trimmed = newRange(trimTake(current, a, b));
    if (a !== current.start) trimmed.seeds = [];
    takes[takes.indexOf(current)] = trimmed;
    choose(trimmed);
  }
  function split(automatic) {
    if (!current) return;
    save();
    const { frames } = read();
    if (automatic && (!frames.length || cuts.some((i) => i <= 0 || i >= frames.length))) return;
    const at = sampleTime(current, video.currentTime);
    const bounds = automatic ? cuts.map((i) => [frames[i - 1].time, frames[i].time]) : [[at, at]];
    if (!bounds.length || bounds.length + takes.length > 256)
      return say('Select a shorter range. The take list holds up to 256 entries.', 'warn');
    if (!automatic && Math.min(at - current.start, current.end - at) < 0.2 - 1e-9)
      return say('Scrub inside the take. Leave at least 0.2 seconds on both sides.', 'warn');
    const parts = splitTake(current, bounds).map(newRange);
    for (const part of parts.slice(1)) {
      part.name = nextName();
      part.seeds = [];
    }
    takes.splice(takes.indexOf(current), 1, ...parts);
    choose(parts[automatic ? 0 : 1]);
  }
  get('Split').onclick = () => split(false);
  get('Cuts').onclick = () => split(true);
  get('SetIn').onclick = () => range(video.currentTime, current.end);
  get('SetOut').onclick = () => range(current.start, video.currentTime);
  get('Add').onclick = () => {
    if (takes.length >= 256) return say('Remove a take before adding another. Limit 256.', 'warn');
    save();
    const start = video.duration - current.end >= 0.2 ? current.end : 0;
    const take = {
      ...current,
      start,
      end: video.duration,
      name: nextName(),
      jumps: undefined,
      edits: new Map(),
      seeds: [],
    };
    takes.push(newRange(take));
    choose(take);
  };
  get('Remove').onclick = () => {
    if (takes.length <= 1) return;
    const i = takes.indexOf(current);
    takes.splice(i, 1);
    choose(takes[Math.min(i, takes.length - 1)]);
  };
  name.onchange = () => {
    current.name = name.value.trim() || current.name;
    name.value = current.name;
    list.options[list.selectedIndex].text = label(current);
  };
  list.onchange = () => {
    const next = takes[list.selectedIndex];
    if (next) {
      save();
      choose(next);
    }
  };
  return {
    clear,
    start,
    range,
    save,
    restore: () => current && choose(current),
    refresh,
    tuning: () => (current?.problem ? { ...current.tuning, text: current.problem } : current?.tuning),
    clearTuning() {
      if (!current) return false;
      current.auto = get('AutoTune').checked;
      // Corrections invalidate the fit, not the original slider values.
      // Never compound an automatic influence reduction on each edit.
      const start = current.auto && current.tuning?.start;
      if (start) {
        get('Blend').value = start.blend;
        get('Smooth').value = start.smooth;
      }
      current.tuning = undefined;
      current.problem = undefined;
      list.options[list.selectedIndex].text = label(current);
      return !!start;
    },
    queue(all) {
      save();
      // Process the current take last. Only its result is kept for playback.
      return all ? [...takes.filter((t) => t !== current), current] : [current];
    },
    markForReview(take, message) {
      take.problem = message;
      list.options[takes.indexOf(take)].text = label(take);
    },
    applyTuning(take, summary) {
      take.problem = undefined;
      take.tuning = summary;
      if (summary.settings) {
        take.settings = {
          ...take.settings,
          Blend: String(summary.settings.blend),
          Smooth: String(summary.settings.smooth),
        };
        if (take === current) {
          get('Blend').value = take.settings.Blend;
          get('Smooth').value = take.settings.Smooth;
        }
      }
      list.options[takes.indexOf(take)].text = label(take);
    },
    restoreRange() {
      get('In').value = current.start;
      get('Out').value = current.end;
    },
    title: () => current?.name,
    visibleRange: (frames, jumps) => visibleRange(frames, jumps, cuts),
    fits: (count) => canTrackTake(takes, current, count),
    track(frames) {
      if (!current) return;
      current.bank = frames.length ? frames.slice() : undefined;
      current.edits.clear();
      refresh(frames);
    },
    edit(frame) {
      // A split can share an already-corrected boundary. Each drag must
      // start from a private copy, including on subsequent edits.
      current.edits.set(frame.time, structuredClone(frame));
      return current.edits.get(frame.time);
    },
  };
}
