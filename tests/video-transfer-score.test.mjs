import fs from 'node:fs';
import { scoreTransfer } from '../scripts/score-transfer.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const fixture = JSON.parse(fs.readFileSync('fixtures/video/transfer.json'));
function mock(index, delta = 0) {
  const count = 44,
    times = Float64Array.from({ length: count }, (_, i) => i / 30),
    positions = new Float64Array(72 * count).fill(999);
  for (const [i, frame] of fixture.frames.entries()) {
    const [r, l, s] = frame[index];
    for (const [j, y] of [
      [15, r],
      [16, r - 5],
      [6, l - 10],
      [7, l],
      [8, s - 7],
      [17, s + 7],
    ])
      positions[72 * i + j * 3 + 1] = delta - y / 256;
  }
  return { count, times, track: { positions } };
}
test('the support benchmark follows the original screen clock and resolves interrupted flight', () => {
  const one = scoreTransfer(mock(0)),
    two = scoreTransfer(mock(1, 10000));
  assert.deepEqual(one.studio, one.source);
  assert.deepEqual(two.studio, two.cascadeur);
  assert.equal(one.exchangeFrame, 77);
  assert.deepEqual(one.studio.air, [[74, 80]]);
  assert.deepEqual(two.studio.air, [[73, 82]]);
  const a = mock(0),
    b = structuredClone(a);
  a.track.positions[72 * 27 + 7 * 3 + 1] = -653 / 256;
  assert.deepEqual(scoreTransfer(a).studio.air, [
    [74, 76],
    [78, 80],
  ]);
  a.track.positions[72 * 27 + 6 * 3 + 1] = -653 / 256;
  assert.deepEqual(scoreTransfer(a).studio.air, [
    [74, 76],
    [78, 80],
  ]);
  for (const f of [
    (q) => q.count--,
    (q) => (q.times[26] += 0.05),
    (q) => (q.times[3] = NaN),
    (q) => q.track.positions.fill(0),
    (q) => (q.track.positions[55] = Infinity),
    (q) => (q.take = { species: 1 }),
    (q) => (q.rig = { prop: {} }),
    (q) => (q.track.positions = q.track.positions.slice(0, -1)),
    (q) => (q.times[43] += 0.01),
  ]) {
    const q = structuredClone(b);
    f(q);
    assert.throws(() => scoreTransfer(q));
  }
});
