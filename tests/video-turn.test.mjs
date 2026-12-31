import assert from 'node:assert/strict';
import test from 'node:test';
import { planBodyTurns, limitTurn } from '../apps/studio/video-turn.js';

function project(samples, budget) {
  const angles = Float64Array.from(samples);
  limitTurn(angles, budget, new Float64Array(angles.length), new Float64Array(angles.length));
  return [...angles];
}

test('a full turn keeps its winding and feasible samples outside an excessive burst', () => {
  const path = Array.from({ length: 180 }, (_, i) => i * 0.08 + (i > 85 ? 1.4 : 0));
  const fit = project(path, 0.2);
  const reverse = project([...path].reverse(), 0.2).reverse();
  const mirror = project(
    path.map((v) => -v),
    0.2,
  );
  for (const [i, t] of fit.entries()) {
    if (i < 76 || i > 95) assert.equal(t, path[i]);
    if (i) assert.ok(Math.abs(t - fit[i - 1]) <= 0.200000001);
    assert.ok(Math.abs(t - reverse[i]) < 1e-7);
    assert.ok(Math.abs(t + mirror[i]) < 1e-7);
  }
  assert.deepEqual(
    project(fit, 0.2).map((x) => x.toFixed(5)),
    fit.map((x) => x.toFixed(5)),
  );
});

function sample(start, end, rate, hip, shoulder, budget = 8) {
  const stride = 75;
  const measured = new Float32Array(end * stride).fill(NaN);
  for (let i = start; i < end; i++) {
    measured.fill(0, i * stride, (i + 1) * stride);
    for (const [id, angle] of [
      [3, hip(i - start)],
      [8, shoulder(i - start)],
    ]) {
      const k = i * stride + 3 * id;
      measured[k] = -0.4 * Math.sin(angle);
      measured[k + 2] = -0.4 * Math.cos(angle);
    }
  }
  const turn = planBodyTurns(measured, stride, start, end, rate, budget);
  return Array.from({ length: end - start }, (_, i) => {
    turn.step(i + start);
    const { yaw, chest } = turn;
    assert.ok(yaw.angleTo(chest) <= Math.PI / 2 + 1e-5);
    const spine = yaw.clone().slerp(chest, 0.45);
    return [yaw.clone(), chest.clone(), spine];
  });
}

test('reversed shoulder observations cannot spin the spine across the pelvis', () => {
  for (const rate of [8, 12, 24, 30]) {
    const rows = sample(
      19,
      96,
      rate,
      (i) => (6 * i) / rate,
      () => -3.04,
    );
    rows.slice(1).forEach((axes, i) =>
      axes.forEach((q, j) => {
        const speed = rate * q.angleTo(rows[i][j]);
        assert.ok(speed <= 8.00001, speed);
      }),
    );
  }
});

test('ordinary turns and opening pose after a cut agree with the short-rig fit', () => {
  const motion = (i) => Math.PI + 0.1 * i;
  const before = sample(0, 45, 30, motion, motion, 12);
  const after = sample(100, 145, 30, motion, motion);
  for (const [i, axes] of before.entries())
    for (const [j, q] of axes.entries()) assert.ok(q.angleTo(after[i][j]) < 1e-6);
});

test('sparse footage cannot cross the chest antipode between two observations', () => {
  const hip = [2.75, -0.97, 0.97],
    chest = [-1.8, 2.53, 2.93];
  const rows = sample(
    0,
    3,
    7,
    (i) => hip[i],
    (i) => chest[i],
  );
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i][2].angleTo(rows[i - 1][2]) < Math.PI / 2);
});
