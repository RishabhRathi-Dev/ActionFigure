import { MocapCorrectionError } from './core.js';
import { planTargetContacts } from './video-contacts.js';
import { refinePawSupports } from './video-paw-support.js';
import { recoverTurnSteps } from './video-transfer.js';
import { clearTrackedTip } from './video-weapon.js';

// Prepare the complete shot from its original poses on each attempt.
// Both the step planner and the prop clearance pass edit those poses.
export function correctVideoShot(core, input, before, dt) {
  const { positions, stride, start, end, rig, rate, mode, grip, landmarks } = input;
  const shot = positions.subarray(start * stride, end * stride);
  function prepare(distal) {
    const adjusted =
      rig.prop && (grip.startsWith('track') || grip === 'marker') && clearTrackedTip(input, mode === 'front');
    const plantEdges =
      mode === 'body' ? new Uint8Array(rig.joints.filter((b) => b.foot).length * (end - start)) : undefined;
    const contacts = planTargetContacts({ ...input, plantEdges });
    const stepping = mode === 'body' && landmarks && recoverTurnSteps(input, contacts);
    let plants = 0;
    for (let i = 4; i < contacts.length; i += 5) if (contacts[i] === 1) ++plants;
    const refined =
      plantEdges && refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping, distal);
    return { contacts, plants, adjusted, refined };
  }

  let plan = prepare(true);
  let result;
  try {
    result = core.correctMocap(shot, plan.contacts, dt);
  } catch (error) {
    // A geometrically valid distal adjustment can exhaust the native
    // contact solver's substeps. Only retry this optional refinement.
    // Each call starts a fresh native corrector. Preserve baseline errors.
    if (!plan.refined || !(error instanceof MocapCorrectionError)) throw error;
    shot.set(before.subarray(start * stride, end * stride));
    plan = prepare(false);
    result = core.correctMocap(shot, plan.contacts, dt);
    return { result, plants: plan.plants, adjusted: plan.adjusted, fallback: true };
  }
  return { result, plants: plan.plants, adjusted: plan.adjusted, fallback: false };
}
