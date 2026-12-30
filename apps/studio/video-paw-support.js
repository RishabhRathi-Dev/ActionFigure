import { MathUtils, Vector3 } from 'three';
import { movePaw } from './video-transfer.js';

// The two hind legs provide a heading even if a custom rig has removed
// the tail or renamed the spine. Keep an approach and a release window.
function turnWeights(positions, stride, pads, count, rate) {
  const across = (i) => {
    const p = i * stride + 3 * (pads[0] - 3);
    const q = i * stride + 3 * (pads[2] - 3);
    return new Vector3(positions[p] - positions[q], 0, positions[p + 2] - positions[q + 2]);
  };
  const strength = new Float32Array(count);
  const radius = Math.round(0.12 * rate);
  let prev = across(0);
  for (let i = 1; i < count; i++) {
    const next = across(i);
    if (Math.min(prev.lengthSq(), next.lengthSq()) > 1e-10) {
      const turn = MathUtils.smoothstep(next.angleTo(prev) * rate, 0.4, 1.5);
      for (let j = Math.max(0, i - 1 - radius); j <= Math.min(count - 1, i + radius); j++)
        strength[j] = Math.max(strength[j], turn);
    }
    prev = next;
  }
  return strength;
}

// A front contact planned before a recovery step can point back to the
// previous stance. Fit small offsets to the reachable IK guide, after
// selecting the steps but before integrating the native contact forces.
export function refinePawSupports(core, rig, rate, positions, contacts, plantEdges, stepping) {
  const stride = (rig.joints.length + Number(!!rig.prop)) * 3;
  const pads = rig.joints.flatMap((b, i) => (b.foot ? [i] : []));
  const n = positions.length / stride;
  if (pads.length !== 4 || n < 2 || !plantEdges.some(Boolean)) return;
  const turns = turnWeights(positions, stride, pads, n, rate);
  if (!turns.some(Boolean)) return;
  const guide = core.guideMocap(positions, contacts);
  const link = (j) => rig.joints[j].p.distanceTo(rig.joints[j - 1].p);
  const edge = new Uint8Array(n + 1);
  const dx = new Float64Array(n),
    dz = new Float64Array(n);
  const limit = new Float64Array(n),
    radius = new Float64Array(n);
  const budget = new Float64Array(n);
  const change = new Vector3();
  for (const slot of [1, 3]) {
    const pad = pads[slot],
      upper = link(pad - 2),
      lower = link(pad - 1),
      span = upper + lower;
    const at = (j) => j * stride + 3 * pad;
    const weight = (j) => 5 * (4 * j + slot) + 4;
    const segment = (a) => new Vector3().fromArray(guide, a).sub(new Vector3().fromArray(guide, a - 3));
    dx.fill(0);
    dz.fill(0);
    limit.fill(0);
    budget.fill(0.24);
    let prevUpper = segment(at(0) - 6),
      prevLower = segment(at(0) - 3);
    for (let j = 0; j < n; j++) {
      const a = at(j);
      const height = guide[a - 2] - guide[a - 8];
      const flat = Math.hypot(guide[a - 3] - guide[a - 9], guide[a - 1] - guide[a - 7]);
      // Keep the current guide feasible when a wrist is nearly straight.
      radius[j] = Math.max(flat, Math.sqrt(Math.max(0, (0.998 * span) ** 2 - height ** 2)));
      edge[j] = plantEdges[4 * j + slot] && contacts[weight(j)] === 1 && contacts[weight(j - 1)] === 1;
      // Only an inferred recovery step may carry the offset through
      // lift. An observed swing, dropout or flight is never rewritten.
      if (stepping[j] === slot || contacts[weight(j)] === 1) {
        const extension = Math.hypot(flat, height) / span;
        limit[j] = 0.19 * span * turns[j] * MathUtils.smoothstep(extension, 0.4, 0.66);
      }
      // A folded elbow can rotate quickly for a small pad displacement.
      // Protect both ends of a fast interval before touching the guide.
      if (j) {
        const nextUpper = segment(a - 6),
          nextLower = segment(a - 3);
        const rotation = Math.max(prevUpper.angleTo(nextUpper), prevLower.angleTo(nextLower));
        // Share the remaining angular margin equally between both keys.
        // At sparse rates preserve an already large inter-frame swing.
        const scale = Math.min(0.24, 0.5 * Math.max(0, 0.6 - rotation));
        budget[j - 1] = Math.min(budget[j - 1], scale);
        budget[j] = scale;
        prevUpper = nextUpper;
        prevLower = nextLower;
      }
    }

    // The two link chords bound the wrist displacement by the triangle
    // inequality. Include this bound in the fit so neighbouring keys can
    // absorb any displacement a fast elbow cannot safely make.
    for (let j = 0; j < n; j++) limit[j] = Math.min(limit[j], 2 * span * Math.sin(0.5 * budget[j]));

    // Minimize horizontal pad velocity inside holds and the change in
    // offset elsewhere. A positive diagonal prior keeps a unique fit.
    // Alternate sweep direction and bound work independently of clip length.
    const release = 0.35;
    for (let pass = 0; pass < 12; pass++)
      for (let k = 0; k < n; k++) {
        const j = pass % 2 ? k : n - 1 - k;
        if (!limit[j]) continue;
        const a = at(j);
        const l = edge[j],
          r = edge[j + 1];
        const left = l ? 1 : j ? release : 0,
          right = r ? 1 : j + 1 < n ? release : 0;
        const prior = (l || r ? 0.025 : 0.24) * (30 / rate) ** 2;
        function solve(d, i) {
          const prev = j ? left * d[j - 1] + (l ? guide[i - stride] - guide[i] : 0) : 0;
          const next = j + 1 < n ? right * d[j + 1] + (r ? guide[i + stride] - guide[i] : 0) : 0;
          return (prev + next) / (prior + left + right);
        }
        // First project the proposed wrist onto the reachable disc at
        // fixed height. Scaling back toward the guide stays inside it.
        const x = guide[a - 3] - guide[a - 9],
          z = guide[a - 1] - guide[a - 7];
        const tx = x + solve(dx, a),
          tz = z + solve(dz, a + 2);
        const f = Math.min(1, radius[j] / Math.max(1e-10, Math.hypot(tx, tz)));
        const u = f * tx - x,
          v = f * tz - z;
        const g = Math.min(1, limit[j] / Math.max(1e-10, Math.hypot(u, v)));
        dx[j] = g * u;
        dz[j] = g * v;
      }
    for (let j = 0; j < n; j++) {
      const a = at(j);
      change.set(dx[j], 0, dz[j]);
      if (change.lengthSq() < 1e-12 || !movePaw(guide, a, upper, lower, change, budget[j])) continue;
      positions.set(guide.subarray(a - 6, a + 6), a - 6);
      // IK already fitted this contact, including the toe pitch. Leave
      // friction and the final link/floor checks to the integration pass.
      contacts[weight(j)] = 0;
    }
  }
}
