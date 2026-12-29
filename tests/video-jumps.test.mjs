import assert from 'node:assert/strict';
import test from 'node:test';
import { detectJumps } from '../apps/studio/recording.js';

const rate = 24;
const clip = (seconds, sample, duration = 1.5) =>
  detectJumps(
    Array.from({ length: seconds * rate + 1 }, (_, i) => sample(i / rate)),
    seconds,
    duration,
  );

function person(rise, x = 0.5) {
  const image = [];
  for (const [index, y] of [
    [11, 0.28],
    [12, 0.28],
    [23, 0.52],
    [24, 0.52],
    [27, 0.91],
    [28, 0.88],
  ])
    image[index] = { x: x + (index % 2 ? 0.05 : -0.05), y: y - rise };
  return { image };
}

const arc = (t, apex, height = 0.1, half = 0.23) => height * Math.max(0, 1 - ((t - apex) / half) ** 2);

test('An ascent and descent require both ankles and the torso in the same ground observations', () => {
  assert.deepEqual(
    clip(2, (t) => person(arc(t, 1))).map((jump) => jump.apex),
    [1],
  );
  for (const direction of [-1, 1]) {
    assert.deepEqual(
      clip(2, (t) => person(0.1 * Math.min(1, Math.max(0, 0.5 + 3 * direction * (t - 1))))),
      [],
    );
    // The leading foot is already high on takeoff, or never comes down.
    const steps = clip(2, (t) => {
      const frame = person(arc(t, 1));
      if (direction * (t - 1) > 0) frame.image[27].y = 0.79;
      return frame;
    });
    assert.deepEqual(steps, []);
  }
  // Collecting the lowest observation of each foot independently would
  // fabricate a stance that never occurred.
  const alternating = clip(2, (t) => {
    const frame = person(arc(t, 1));
    frame.image[27 + (Math.round(t * rate) % 2)].y = 0.77;
    return frame;
  });
  assert.deepEqual(alternating, []);
});

test('Cuts, missed detections and a centred zoom cannot supply false ground or flight', () => {
  for (const cut of ['lateral', 'gap', 'vertical', 'scale']) {
    const events = clip(2, (t) => {
      if (t < 0.8 || t > 1.2) return person(0);
      if (cut === 'gap' && (t < 0.85 || t > 1.15)) return {};
      const frame = person(cut === 'vertical' ? 0.22 : 0.1, cut === 'lateral' ? 0.8 : 0.5);
      if (cut === 'scale') frame.image[11].y = frame.image[12].y = 0.31;
      return frame;
    });
    assert.deepEqual(events, [], cut);
  }
  const zoom = clip(2, (t) => {
    const frame = person(0);
    const scale = 1 - arc(t, 1, 0.3, 0.4);
    // A distant subject below the optical centre moves up as the view widens.
    for (const point of frame.image.filter(Boolean)) point.y = 0.5 + ((point.y - 0.5) * 0.45 + 0.14) * scale;
    return frame;
  });
  assert.deepEqual(zoom, []);
});

test('Alternating steps toward the camera keep ground contact as the apparent size changes', () => {
  const walk = clip(4, (t) => {
    const stride = Math.sin(t * 2 * Math.PI);
    const scale = 0.45 + 0.13 * t;
    const frame = person(0.02 * Math.abs(stride));
    frame.image[27].y = 0.91 - 0.15 * Math.max(0, stride);
    frame.image[28].y = 0.88 - 0.15 * Math.max(0, -stride);
    for (const point of frame.image.filter(Boolean)) point.y = 0.5 + (point.y - 0.5) * scale;
    return frame;
  });
  assert.deepEqual(walk, []);
});

test('Overlapping launch windows keep the strongest compatible set, including recovery time', () => {
  const first = 1,
    second = 1.875,
    third = 2.75;
  const pair = (t) => arc(t, first, 0.08) + arc(t, second, 0.12);
  assert.deepEqual(
    clip(4, (t) => person(pair(t))).map((jump) => jump.apex),
    [second],
  );
  const chosen = clip(4, (t) => person(pair(t) + arc(t, third, 0.08)));
  assert.deepEqual(
    chosen.map((jump) => jump.apex),
    [first, third],
  );
  const [a, b] = chosen;
  assert.ok(a.apex + 0.75 * Math.sqrt(a.lift) <= b.apex - 0.75 * Math.sqrt(b.lift));
});

test('A planned flight needs one sixtieth of a second of support before and after it', () => {
  for (const apex of [5 / rate, 2 - 5 / rate]) {
    const jump = (t) => person(arc(t, apex, 0.1, 0.1));
    assert.equal(clip(2, jump, 1.5).length, 1);
    assert.deepEqual(clip(2, jump, 2.8), []);
  }
});
