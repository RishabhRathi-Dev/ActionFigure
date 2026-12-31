import assert from 'node:assert/strict';
import test from 'node:test';
import { packLandmarks } from '../apps/studio/retarget.js';
import { fitExchange } from '../apps/studio/video-exchange-fit.js';
import { supportExchange } from '../apps/studio/video-transfer-flight.js';

// Hold on one foot, exchange in the air, then hold on the other. A steady
// upper body supplies no conventional jump cue. Left and right have
// independent floor levels to mimic the perspective of a frontal camera.
function exchange({ rate = 30, side = 0, scale = 1, reflected = false, cause } = {}) {
  const count = Math.round(1.5 * rate);
  const first = Math.round(0.55 * rate),
    last = Math.round(0.9 * rate);
  const frames = Array.from({ length: count }, (_, i) => {
    const t = Math.min(1, Math.max(0, (i - first) / (last - first)));
    const image = [];
    const zoom = cause === 'dolly' ? 1 - 0.24 * Math.sin(t * Math.PI) : scale;
    const middle = i === Math.floor((first + last) / 2);
    function put(j, x, y) {
      image[j] = {
        x: 0.5 + (reflected ? -1 : 1) * zoom * (x - 0.5),
        y: 0.5 + zoom * (y - 0.5),
        z: 0,
        visibility: 1,
      };
    }
    for (const k of [0, 1]) {
      const x = k ? 0.4 : 0.6;
      put(11 + k, x, 0.24);
      put(23 + k, 0.5 + 0.5 * (x - 0.5), 0.46);
      const phase = k === side ? t : 1 - t;
      let height = 0.13 * phase;
      // Small residual lift just below the stationary toe tolerance.
      if (cause === 'edge' && phase < 0.15 && phase > 0) height = k === side ? 0.006 : 0.009;
      if (cause === 'shuffle') height = 0.13 * Math.max(0, 2 * phase - 1);
      if (cause === 'low') height *= 0.3;
      if (cause === 'hop') height = 0.14 * Math.sin(Math.PI * t);
      const floor = 0.88 - 0.014 * k;
      put(27 + k, x, floor - 0.06 - height);
      put(29 + k, x, floor - 0.03 - (cause === 'heel' ? 0 : height));
      put(
        31 + k,
        x + (cause === 'slide' ? 0.004 * i : 0),
        floor - (cause === 'touch' && middle ? 0 : height),
      );
    }
    if (cause === 'hidden' && middle) image[27].visibility = 0.02;
    const frame = { image: packLandmarks(image), pan: cause === 'pan' ? 0.008 : 0 };
    if (middle) {
      if (cause === 'cut') frame.cut = true;
      if (cause === 'edit') frame.poseEdited = true;
      if (cause === 'weapon') frame.weaponAngle = 0;
      if (cause === 'missing') frame.image = undefined;
    }
    return frame;
  });
  // Invalid neighbours must stay outside the half-open shot.
  const start = 2,
    end = start + count;
  return {
    input: { frames: [{}, {}, ...frames, {}], aspect: 1, start, end, rate },
    first: first + start,
    last: last + start,
  };
}

test('support exchange reports absolute contacts under reflection, scale and time reversal', () => {
  for (const rate of [15, 20, 24, 30, 36])
    for (const side of [0, 1])
      for (const scale of [0.7, 1, 1.2])
        for (const reflected of [false, true]) {
          const { input, first, last } = exchange({ rate, side, scale, reflected });
          const { frames, start, end } = input;
          const pair = supportExchange(input);
          assert.ok(pair, JSON.stringify({ rate, side, scale, reflected }));
          assert.ok(Math.abs(pair.first - first) <= 1 && Math.abs(pair.last - last) <= 1);
          const reversed = [
            ...frames.slice(0, start),
            ...frames.slice(start, end).reverse(),
            ...frames.slice(end),
          ];
          const reverse = supportExchange({ ...input, frames: reversed });
          const flip = (i) => start + end - 1 - i;
          assert.equal(reverse?.first, flip(pair.last));
          assert.equal(reverse?.last, flip(pair.first));
        }
});

test('an exchange needs uninterrupted bilateral clearance and opposite stationary supports', () => {
  for (const cause of [
    'shuffle',
    'low',
    'hop',
    'touch',
    'heel',
    'slide',
    'dolly',
    'pan',
    'cut',
    'edit',
    'weapon',
    'hidden',
    'missing',
  ]) {
    const { input } = exchange({ cause });
    assert.equal(supportExchange(input), undefined, cause);
  }
});

test('ambiguous exchanges and invalid shot bounds leave the input alone', () => {
  const { input } = exchange();
  const { frames, start, end } = input;
  const shot = frames.slice(start, end);
  const twice = [...shot, ...shot.slice().reverse()];
  assert.equal(supportExchange({ ...input, frames: twice, start: 0, end: twice.length }), undefined);
  const original = structuredClone(frames);
  for (const patch of [
    { start: -1 },
    { start: 1.5 },
    { end: frames.length + 1 },
    { end: start + 4 },
    { rate: 0 },
    { aspect: NaN },
  ])
    assert.equal(supportExchange({ ...input, ...patch }), undefined);
  assert.deepEqual(frames, original);
});
// A point-mass model isolates contact timing from the preceding IK. The
// measured centre clears most of the short arc at its apex, leaving less
// than the required 5 mm for the sole. Either adjacent support restores it.
function ambiguous(tie = false) {
  const { input } = exchange({ cause: 'edge' });
  const window = supportExchange(input);
  const { first, last } = window;
  assert.equal(window.alternatives.length, 2);
  const middle = (first + last) / 2;
  const apex = (9.81 * ((last - first) / input.rate) ** 2) / 8;
  const rig = {
    joints: [false, true, false, true, false].map((foot) => ({ foot, p: { y: foot ? 0 : 1.2 } })),
  };
  const stride = 15,
    positions = new Float32Array(input.frames.length * stride);
  const masses = new Float64Array([16, 1, 1, 1, 1]);
  for (let i = 0; i < input.frames.length; i++) {
    const a = 0.1 * Math.min(1, Math.max(0, (i - middle) / 4)),
      b = 0.1 * Math.min(1, Math.max(0, (middle - i) / 4));
    const lift = i === middle ? apex - 0.003 : !tie && i === middle - 1 ? 0.003 : 0;
    const root = (20 * (0.85 + lift) - 2 * a - 2 * b) / 16;
    positions.set([0, root, 0, 0.1, a, 0, 0.1, a, 0.1, -0.1, b, 0, -0.1, b, 0.1], i * stride);
  }
  return { fit: { ...input, positions, rig, stride, masses, mode: 'body' }, window };
}

test('alternative support timing minimizes peak loaded displacement regardless of order or playback direction', () => {
  const { fit, window } = ambiguous();
  const { positions: p, stride: s, frames, start, end } = fit;
  const apply = (arc) => {
    const q = p.slice();
    if (fitExchange({ ...fit, positions: q }, arc)) return q;
    assert.deepEqual(q, p);
  };
  // All motion in this model is vertical.
  const peak = (q) => Math.max(...q.map((v, k) => Math.abs(v - p[k])));
  const { first, last, alternatives } = window;
  assert.equal(apply({ first, last }), undefined);
  const both = alternatives.map(apply);
  assert.ok(both.every(Boolean));
  assert.ok(Math.abs(peak(both[0]) - peak(both[1])) > 0.001);
  const expected = both.sort((a, b) => peak(a) - peak(b))[0];
  assert.deepEqual(apply(window), expected);
  assert.deepEqual(apply({ ...window, alternatives: [...alternatives].reverse() }), expected);
  const reverse = (q) =>
    q.map((v, k) => {
      const i = Math.floor(k / s);
      return i >= start && i < end ? q[(start + end - 1 - i) * s + (k % s)] : v;
    });
  const reversed = {
    ...fit,
    positions: reverse(p),
    frames: [...frames.slice(0, start), ...frames.slice(start, end).reverse(), ...frames.slice(end)],
  };
  assert.ok(fitExchange(reversed, supportExchange(reversed)));
  assert.deepEqual(reverse(reversed.positions), expected);
});

test('an exact tie between admissible adjacent supports keeps the original poses', () => {
  const { fit, window } = ambiguous(true),
    before = fit.positions.slice();
  for (const option of window.alternatives)
    assert.ok(fitExchange({ ...fit, positions: before.slice() }, option));
  assert.equal(fitExchange(fit, window), false);
  assert.deepEqual(fit.positions, before);
});
