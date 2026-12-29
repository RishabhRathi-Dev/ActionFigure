import { assess, slipLimit, trackingLimit } from './recording.js';

// Use the same integer percentages as the controls. Keep the original
// motion amplitude until smoothing alone has been tried. Avoid reducing
// influence below half of the artist's choice to get a pass.
function trials(initial, seconds) {
  const { blend, smooth } = initial;
  const choices = [initial];
  const levels = seconds > 120 ? [100] : seconds > 30 ? [55, 85, 100] : [15, 30, 60, 80, 100];
  for (const level of levels) {
    if (level > smooth) choices.push({ blend, smooth: level });
  }
  const min = Math.ceil(blend / 10) * 5;
  for (const ratio of seconds > 120 ? [0.75] : [0.75, 0.5]) {
    const reduced = Math.max(min, 5 * Math.round((blend * ratio) / 5));
    if (reduced < choices.at(-1).blend || choices.at(-1).smooth < 100)
      choices.push({ blend: reduced, smooth: 100 });
  }
  return choices;
}

function measure(sequence, jumps) {
  const [error, slip] = sequence.peaks;
  if (![error, slip].every((x) => Number.isFinite(x) && x >= 0))
    throw new Error('Invalid physics measurements.');
  const report = assess(sequence, jumps);
  return {
    report,
    error,
    slip,
    severity: Math.max(1, error / trackingLimit, slip / slipLimit),
  };
}

// End support, then supported landings, then the worst normalized error.
// A tie keeps the earlier, less edited motion. Never reward flattening
// the animation to reduce errors below the acceptance thresholds.
function improves(a, b) {
  if (a.report.endSupported !== b.report.endSupported) return a.report.endSupported;
  if (a.report.landed !== b.report.landed) return a.report.landed > b.report.landed;
  return a.severity < b.severity;
}

export async function tuneTake({ initial, seconds, jumps = [], auto, signal, evaluate }) {
  const valid = (x, min) => Number.isInteger(x) && x >= min && x <= 100 && x % 5 === 0;
  if (!valid(initial?.blend, 5) || !valid(initial?.smooth, 0) || !Number.isFinite(seconds) || seconds <= 0)
    throw new Error('Invalid take settings.');
  const choices = auto ? trials(initial, seconds) : [initial];
  let best,
    baseline,
    failure,
    attempts = 0;
  for (const settings of choices) {
    signal?.throwIfAborted();
    // Large takes can consume hundreds of MiB. Drop the previous display
    // buffer before another trial and replay only if it was the winner.
    if (best?.sequence?.samples.byteLength > 24 * 1024 * 1024) best.sequence = undefined;
    let sequence;
    try {
      sequence = await evaluate(settings, ++attempts);
    } catch (error) {
      signal?.throwIfAborted();
      if (!auto || error?.retryable !== true) throw error;
      failure ??= error;
      continue;
    }
    signal?.throwIfAborted();
    const score = measure(sequence, jumps);
    if (attempts === 1) baseline = score;
    if (!best || improves(score, best.score)) best = { settings, sequence, score };
    if (!score.report.warning) break;
  }
  if (!best) throw failure;
  if (!best.sequence) {
    best.sequence = await evaluate(best.settings, attempts);
    signal?.throwIfAborted();
    best.score = measure(best.sequence, jumps);
  }
  return { ...best, attempts, baseline };
}

// Store only the controls and a short report per take. No poses, samples
// or worker buffers should be reachable from the list of saved settings.
export function tuningSummary(initial, result) {
  const { settings, score, baseline, attempts } = result;
  const changed = settings.blend !== initial.blend || settings.smooth !== initial.smooth;
  const format = (x) => (1000 * x).toFixed(1);
  const comparison = (key) => (changed && baseline ? format(baseline[key]) + ' → ' : '') + format(score[key]);
  return {
    settings,
    start: changed ? initial : undefined,
    badge: score.report.warning ? 'Review' : changed ? 'Tuned' : 'Ready',
    text:
      (attempts > 1 ? attempts + ' trials. ' : 'Settings kept. ') +
      (baseline ? '' : 'Initial solve failed. ') +
      comparison('error') +
      ' mm error · ' +
      comparison('slip') +
      ' mm/s slip.' +
      (score.report.warning ? ' Check motion and contacts.' : ''),
  };
}
