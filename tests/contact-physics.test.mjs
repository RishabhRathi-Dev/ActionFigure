import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { stabilizePlants } from '../apps/studio/auto-plants.js';
import { contactSource, markClipContacts } from '../apps/studio/clip-contacts.js';
import { compileClipKeys } from '../apps/studio/clip-keys.js';
import { withCorrection } from '../apps/studio/clip-results.js';
import { solveEditedClip } from '../apps/studio/clip-solve.js';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { newMotionFrames, trialMotion } from '../apps/studio/custom-motion.js';
import { newSkeleton } from '../apps/studio/designer.js';
import { beginFootContact, footContacts, moveFootContact } from '../apps/studio/foot-contact-edit.js';
import { pathAnchors, retimePath } from '../apps/studio/path-retime.js';
import { pathTiming } from '../apps/studio/path-timing.js';
import { defaultSecondary } from '../apps/studio/secondary-settings.js';
import { openVideoMotion, saveVideoMotion } from '../apps/studio/video-file.js';

const bytes = readFileSync(new URL('../build/studio.wasm', import.meta.url));
const core = new Core(bytes);
const settings = {
  autoPhysics: true,
  strength: 1,
  friction: 0.8,
  influence: 0,
  secondary: defaultSecondary(),
};
const solve = (source, keys) => solveEditedClip(core, { source, keys, settings });

function walk(species) {
  const draft = newSkeleton(core, species, 'Performer', false);
  draft.design.size = 1.1;
  draft.design.bones[6].name = 'Support';
  const take = core.load({ ...draft, acting: true, travel: true });
  const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return trialMotion(core, { take, frames }, 0, () => false);
}

function planted(source, keys, joint, step, resolved) {
  const evaluator = withCorrection(source, compileClipKeys(source, keys), resolved);
  const contacts = contactSource({ source, keys, resolved, evaluator });
  return markClipContacts(contacts, step, evaluator.pose(step)).joints[joint].planted;
}

test('New touchdown and later lift carry real support through the edited swing on loaded custom rigs', () => {
  for (const species of rigs.keys()) {
    const source = walk(species);
    const spans = footContacts(source);
    const feet = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
    const stride = source.track.positions.length / source.count;
    const point = (p, i, j) => new Vector3().fromArray(p, i * stride + 3 * j);
    for (const [edge, span, direction] of [
      ['plant', spans.find((s) => s.first === 60), -1],
      ['lift', spans[0], 1],
    ]) {
      const { joint } = span;
      const start = direction < 0 ? span.first : span.last;
      const { keys, step } = moveFootContact({ source }, span, edge, start + 4 * direction);
      assert.equal(step, start + 4 * direction);
      const authored = compileClipKeys(source, keys).bake().track.positions;
      const { positions } = solve(source, keys);
      const resolved = { ...settings, positions };
      // A normal offset alone must never invent support from a captured swing.
      const regular = keys.map(({ contact, ...k }) => k);
      assert.equal(planted(source, regular, joint, step, resolved), false);
      for (const correction of [undefined, resolved]) {
        assert.equal(planted(source, keys, joint, step, correction), true);
        assert.equal(planted(source, keys, joint, step + direction, correction), false);
      }
      const { stance } = stabilizePlants(source, authored, keys);
      const bit = 1 << feet.indexOf(joint);
      assert.equal(stance[step] & bit, bit);
      assert.equal(stance[step + direction] & bit, 0);
      // The captured heel can sit up to 0.5 mm above its floor plane.
      // The extension may settle vertically, but cannot slide.
      for (const j of [joint, joint + 1])
        for (let i = start; i !== step + direction; i += direction) {
          const offset = point(positions, i, j).sub(point(authored, start, j));
          assert.ok(Math.abs(offset.y) <= 0.0005);
          assert.ok(Math.hypot(offset.x, offset.z) < 1e-5);
        }
      // Dense generated samples pin only their own heel and toe.
      for (const k of keys) {
        const cursor = k.step * stride + 3 * joint;
        assert.deepEqual(positions.subarray(cursor, cursor + 6), authored.subarray(cursor, cursor + 6));
      }
      assert.ok(keys.some((k) => point(positions, k.step, 0).distanceTo(point(authored, k.step, 0)) > 0.001));
    }
  }
});

test('Lifting out of a still hold loads the opposite leg before release and sustains the shift', async () => {
  const source = newMotionFrames(core, { ...fresh(), acting: true }, 121);
  source.pinSteps = [31];
  const edit = moveFootContact({ source }, footContacts(source)[0], 'lift', 65);
  const { keys, step } = edit;
  const { positions, stats } = solve(source, keys);
  const stride = positions.length / source.count;
  const shift = (i) => positions[i * stride + 2] - source.track.positions[i * stride + 2];
  assert.equal(stats.slipAfter, 0);
  assert.equal(shift(31), 0);
  assert.ok(shift(step - 4) > 0.001);
  assert.ok(shift(step + 4) > shift(step - 4));
  assert.ok(shift(step + 32) > 0.01);
  const pads = source.rig.joints.flatMap((j, i) => (j.foot ? [i] : []));
  for (const [index, pad] of pads.entries())
    for (let i = 0; i <= (index ? source.count - 1 : step); ++i) {
      const k = i * stride + 3 * pad;
      assert.deepEqual(positions.subarray(k, k + 6), source.track.positions.subarray(k, k + 6));
    }
  const file = saveVideoMotion({ ...source, editorKeys: keys, resolved: { ...settings, positions } }, 'Step');
  const { sequence } = await openVideoMotion(core, file);
  assert.deepEqual(solve(sequence, sequence.editorKeys).positions, positions);
});

test('Contact edits cannot relax a body key, review pin or either side of a playback cut', async () => {
  const raw = walk(0);
  raw.pinSteps = [51];
  for (let i = 45; i < raw.count; i++) raw.times[i] += 0.12;
  raw.rig.duration = raw.times.at(-1);
  raw.variableTime = true;
  const source = retimePath(
    raw,
    pathTiming({ times: raw.times, stops: pathAnchors(raw), step: 66, target: 69 }),
  );
  const keys = [20, 40, 100].map((step) => ({ joint: 19, step, degrees: [0, 0, step - 50] }));
  const span = footContacts(source).find((s) => s.first === 60);
  const edit = moveFootContact({ source, keys }, span, 'plant', 58);
  assert.equal(edit.step, 58);
  // The same sample can carry a generated foot target and a hand pose.
  edit.keys.push({ joint: 10, step: 58, degrees: [5, 0, 0] });
  const { positions } = solve(source, edit.keys);
  const authored = compileClipKeys(source, edit.keys).bake().track.positions;
  const stride = positions.length / source.count;
  for (const i of [20, 40, 44, 45, 51, 58, 100]) {
    const row = (p) => p.subarray(i * stride, (i + 1) * stride);
    assert.deepEqual(row(positions), row(authored));
  }
  const file = saveVideoMotion(
    { ...source, editorKeys: edit.keys, resolved: { ...settings, positions } },
    'Timed contacts',
  );
  const { sequence } = await openVideoMotion(core, file);
  assert.deepEqual(sequence.times, source.times);
  assert.deepEqual(sequence.poseTimes, source.poseTimes);
  assert.deepEqual(sequence.editorKeys, edit.keys);
  assert.deepEqual(solve(sequence, sequence.editorKeys).positions, positions);
});

test('Only a foot placement can be marked as a contact and a saved solve must respect its anchor', () => {
  const source = walk(0);
  const span = footContacts(source).find((s) => s.first === 60);
  const { keys } = moveFootContact({ source }, span, 'plant', 56);
  const k = keys[0];
  for (const change of [{ joint: 0 }, { joint: 1 }, { contact: 1 }, { offset: undefined }])
    assert.throws(() => compileClipKeys(source, [{ ...k, ...change }]));
  const { positions } = solve(source, keys);
  const stride = positions.length / source.count;
  // Translating a full frame preserves every bone length but violates
  // the authored target for the new touchdown.
  for (let i = 0; i < source.rig.joints.length; i++) positions[56 * stride + 3 * i] += 0.01;
  assert.throws(() =>
    saveVideoMotion({ ...source, editorKeys: keys, resolved: { ...settings, positions } }, 'Moved foot'),
  );
});

test('The contact worker reuses its source while a retimed, windowed preview matches the final solve', async (t) => {
  globalThis.self = {};
  t.after(() => delete globalThis.self);
  await import('../apps/studio/worker.js');
  function request(data) {
    let response;
    self.postMessage = (reply, transfer) => (response = structuredClone(reply, { transfer }));
    self.onmessage({ data: structuredClone(data) });
    assert.ok(response.recording, response.error);
    return response.recording;
  }
  for (const count of [121, 921]) {
    const original = newMotionFrames(core, { ...fresh(), acting: true }, count);
    const center = (count - 1) / 2;
    original.pinSteps = [center - 32];
    const source = retimePath(
      original,
      pathTiming({ times: original.times, stops: pathAnchors(original), step: center, target: center + 4 }),
    );
    const before = structuredClone(source);
    const drag = beginFootContact({ source }, footContacts(source)[0], 'lift');
    const first = drag(center + 3);
    request({ bytes, clip: { source, settings }, keys: first.keys, step: first.step });
    const { keys, step } = drag(center);
    const preview = request({ keys, step });
    const full = solve(source, keys);
    if (count === 121) assert.deepEqual(preview, full);
    else {
      assert.equal(preview.first, center - 270);
      const stride = full.positions.length / count;
      for (let k = (center - 90) * stride; k < (center + 91) * stride; ++k)
        assert.ok(Math.abs(preview.positions[k - preview.first * stride] - full.positions[k]) < 0.0005);
    }
    assert.deepEqual(structuredClone(source), before);
  }
});
