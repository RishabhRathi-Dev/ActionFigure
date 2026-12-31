import { MocapCorrectionError } from './core.js';
import { planTargetContacts } from './video-contacts.js';
import { refinePawSupports } from './video-paw-support.js';
import { settleTurnSupports } from './video-pivot.js';
import { recoverTurnSteps } from './video-transfer.js';
import { clearTrackedTip } from './video-weapon.js';

// Prepare the complete shot from its original poses on each attempt.
// Both the step planner and the prop clearance pass edit those poses.
export function correctVideoShot(core, input, before, dt) {
  const { positions, stride, start, end, rig, rate, mode, grip, landmarks } = input;
  const shot = positions.subarray(start * stride, end * stride);
  function prepare(distal, pivot) {
    const adjusted =
      rig.prop && (grip.startsWith('track') || grip === 'marker') && clearTrackedTip(input, mode === 'front');
    const plantEdges =
      mode === 'body' ? new Uint8Array(rig.joints.filter((b) => b.foot).length * (end - start)) : undefined;
    const contacts = planTargetContacts({ ...input, plantEdges });
    const stepping = mode === 'body' && landmarks && recoverTurnSteps(input, contacts);
    let plants = 0;
    for (let i = 4; i < contacts.length; i += 5) if (contacts[i] === 1) ++plants;
    const weights = pivot && stepping && contacts.slice();
    const refined =
      plantEdges && refinePawSupports(core, rig, rate, shot, contacts, plantEdges, stepping, distal);
    return { contacts, plants, adjusted, refined, weights, stepping, plantEdges };
  }

  // The native corrector starts fresh each time. If a reachable pose
  // exhausts its substeps, retry the previous fit from the original shot.
  // Never suppress an unrelated error or retry a rejected baseline.
  let distal = true,
    pivot = true;
  for (;;) {
    const plan = prepare(distal, pivot);
    let pivoted = !!plan.weights;
    try {
      // The optional second guide may itself reject a distal pose.
      if (pivoted)
        pivoted = settleTurnSupports(
          core,
          rig,
          rate,
          shot,
          plan.contacts,
          plan.weights,
          plan.stepping,
          plan.plantEdges,
        );
      const result = core.correctMocap(shot, plan.contacts, dt);
      return {
        result,
        plants: plan.plants,
        adjusted: plan.adjusted,
        fallback: !distal,
        pivotFallback: !pivot,
      };
    } catch (error) {
      if (!(error instanceof MocapCorrectionError)) throw error;
      if (pivoted) pivot = false;
      else if (plan.refined && distal) {
        distal = false;
        pivot = false;
      } else throw error;
      shot.set(before.subarray(start * stride, end * stride));
    }
  }
}
