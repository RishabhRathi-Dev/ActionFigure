import assert from 'node:assert/strict';
import test from 'node:test';
import { tuneTake, tuningSummary } from '../apps/studio/take-tuning.js';

const initial = { blend: 65, smooth: 0 };
function sample(error, slip, supportedLandings = 1, support = true) {
  return {
    width: 8,
    count: 1,
    rig: { joints: [] },
    samples: [0, 0, 0, 700, Number(support), error, slip, 0],
    peaks: [error, slip],
    supportedLandings,
  };
}
const fit = (evaluate, options) =>
  tuneTake({
    initial,
    seconds: 3,
    jumps: [{ apex: 1 }],
    auto: true,
    evaluate,
    ...options,
  });

test('Manual settings and already supported takes are not edited', async () => {
  for (const auto of [false, true]) {
    const sequence = sample(auto ? 0.05 : 0.5, 0.1);
    const result = await fit(() => sequence, { auto });
    assert.equal(result.attempts, 1);
    assert.equal(result.settings, initial);
    assert.equal(result.sequence, sequence);
    assert.equal(result.score.report.warning, !auto);
    assert.equal(tuningSummary(initial, result).start, undefined);
  }
});

test('Auto preserves amplitude through smoothing and never stores poses in the take menu', async () => {
  const trials = [];
  const result = await fit(({ blend, smooth }) => {
    trials.push([blend, smooth]);
    return blend === 65 ? sample(0.3, 0.4) : sample(0.04, 0.01);
  });
  assert.deepEqual(trials, [
    [65, 0],
    [65, 15],
    [65, 30],
    [65, 60],
    [65, 80],
    [65, 100],
    [50, 100],
  ]);
  assert.equal(result.score.report.warning, false);
  const saved = tuningSummary(initial, result);
  assert.deepEqual(saved.start, initial);
  assert.equal(saved.badge, 'Tuned');
  assert.match(saved.text, /300\.0 → 40\.0 mm error/);
  assert.doesNotMatch(JSON.stringify(saved), /samples|sequence|rotations/);
});

test('If all results warn, preserve support and minimize the larger normalized error', async () => {
  const alternatives = [
    sample(0.4, 0),
    sample(0, 0, 0),
    sample(0, 0, 1, false),
    sample(0.1, 0),
    sample(0, 0.18),
    sample(0.05, 0.18),
    sample(0.11, 0.03),
    sample(0.1, 0.15),
  ];
  const result = await fit((_, i) => alternatives[i - 1]);
  assert.equal(result.sequence, alternatives[4]);
  assert.equal(result.settings.smooth, 80);
  assert.equal(tuningSummary(initial, result).badge, 'Review');
  assert.ok(result.score.report.warning);
});

test('Physical failures can be rescued while invalid timing, worker failure and cancellation stop immediately', async () => {
  const failure = Object.assign(new Error('balance'), { retryable: true });
  const result = await fit((_, i) => {
    if (i === 1) throw failure;
    return sample(0, 0);
  });
  assert.equal(result.attempts, 2);
  assert.match(tuningSummary(initial, result).text, /Initial solve failed/);
  for (const auto of [false, true]) {
    let calls = 0;
    await assert.rejects(
      fit(
        () => {
          calls++;
          throw auto ? new Error('timing') : failure;
        },
        { auto },
      ),
      /balance|timing/,
    );
    assert.equal(calls, 1);
  }
  const stop = new AbortController();
  await assert.rejects(
    fit(
      () => {
        stop.abort();
        return sample(0, 0);
      },
      { signal: stop.signal },
    ),
    { name: 'AbortError' },
  );
  await assert.rejects(
    fit(() => {
      throw failure;
    }),
    /balance/,
  );
  await assert.rejects(
    fit(() => sample(NaN, 0)),
    /measurements/,
  );
  await assert.rejects(
    fit(() => sample(0, 0), { initial: { blend: 0, smooth: NaN } }),
    /settings/,
  );
});

test('Long clips release large trial buffers and regenerate the winning playback only when necessary', async () => {
  const calls = [];
  const result = await fit(
    (settings) => {
      calls.push(settings);
      const seq = sample(settings.smooth ? 0.3 : 0.2, 0);
      Object.defineProperty(seq.samples, 'byteLength', { value: 50 * 1024 * 1024 });
      return seq;
    },
    { seconds: 7200 },
  );
  assert.equal(result.attempts, 3);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], calls[3]);
  assert.equal(result.sequence.peaks[0], 0.2);
  assert.equal(result.settings, initial);
});
