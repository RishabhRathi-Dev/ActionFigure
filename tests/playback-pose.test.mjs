import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Core, fresh, rigs, steps } from '../apps/studio/core.js';
import { trialMotion } from '../apps/studio/custom-motion.js';
import { trackedPose } from '../apps/studio/tracked-preview.js';
import { playbackPose } from '../apps/studio/playback-pose.js';

const core = new Core(readFileSync(new URL('../build/studio.wasm', import.meta.url)));
test('Display clock follows the gait continuously between unequal sample intervals without stretching links', () => {
  for (const species of rigs.keys()) {
    const take = core.load({ ...fresh(species), acting: true, travel: true });
    const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
    const source = trialMotion(core, { take, frames }, 0);
    const sample = (i) => trackedPose(source, i);
    const { times } = source;
    const raw = source.track.positions.slice();
    let plants = 0;
    for (let i = 1; i < source.count; i++) {
      if (i % 2) times[i] += 0.001;
      const a = sample(i - 1),
        b = sample(i);
      const t = times[i - 1] + (times[i] - times[i - 1]) * 0.39;
      const pose = playbackPose(source, sample, i - 1, t);
      const reverse = playbackPose(source, sample, i, t);
      assert.ok(pose.joints[0].p.distanceTo(a.joints[0].p.clone().lerp(b.joints[0].p, 0.39)) < 1e-7);
      assert.ok(Math.abs(pose.prop.axis.length() - 1) < 1e-6);
      for (const [j, { p, parent, foot }] of pose.joints.entries()) {
        if (parent < 0) continue;
        const length = (state) => state.joints[j].p.distanceTo(state.joints[parent].p);
        assert.ok(Math.abs(length(pose) - length(a)) < 2e-6);
        assert.ok(p.distanceTo(reverse.joints[j].p) < 0.00001);
        if (foot && a.joints[j].p.equals(b.joints[j].p) && a.joints[j + 1].p.equals(b.joints[j + 1].p)) {
          assert.ok(p.distanceTo(a.joints[j].p) < 0.000002);
          plants++;
        }
      }
    }
    assert.ok(plants > 0);
    assert.deepEqual(raw, source.track.positions);
    const start = sample(0);
    const at = () => start;
    assert.equal(playbackPose(source, at, 0, 0), start);
    assert.equal(playbackPose(source, at, 0), start);
    times[1] = 0.25;
    assert.equal(playbackPose(source, at, 0, 0.12), start);
  }
});
