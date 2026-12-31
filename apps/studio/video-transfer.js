import { planBodyTurns } from './video-turn.js';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { planTargetContacts } from './video-contacts.js';

// These are roles on the fixed performer, never indices into the output.
const actorRoles = new Map([
  ['Spine', 1],
  ['Chest', 2],
  ['Left hip', 3],
  ['Left knee', 4],
  ['Left ankle', 5],
  ['Left foot', 6],
  ['Left toe', 7],
  ['Left shoulder', 8],
  ['Left elbow', 9],
  ['Left wrist', 10],
  ['Left hand', 11],
  ['Right hip', 12],
  ['Right knee', 13],
  ['Right ankle', 14],
  ['Right foot', 15],
  ['Right toe', 16],
  ['Right shoulder', 17],
  ['Right elbow', 18],
  ['Right wrist', 19],
  ['Right hand', 20],
  ['Neck', 21],
  ['Head', 22],
  ['Face', 23],
]);
const up = new Vector3(0, 1, 0);
const clamp = MathUtils.clamp;
const vector = () => new Vector3();
const quaternion = () => new Quaternion();

// Keep the target's joint lengths and hinge side. A shortening horizontal
// stride is preferable to a hyperextended link or a knee branch change.
function reach(hip, knee, ankle, upper, lower, pole, maxSpan = (upper + lower) * 0.998) {
  const axis = ankle.clone().sub(hip);
  const span = clamp(axis.length(), Math.abs(upper - lower) + 1e-5, maxSpan);
  if (axis.lengthSq() < 1e-10) axis.set(0, -1, 0);
  axis.normalize();
  ankle.copy(hip).addScaledVector(axis, span);
  const along = (upper * upper - lower * lower + span * span) / (2 * span);
  pole.projectOnPlane(axis);
  if (pole.lengthSq() < 1e-10) pole.set(1, 0, 0).projectOnPlane(axis);
  if (pole.lengthSq() < 1e-10) pole.set(0, 0, 1).projectOnPlane(axis);
  const radius = Math.sqrt(Math.max(0, upper * upper - along * along));
  const center = hip.clone().addScaledVector(axis, along);
  knee.copy(center).addScaledVector(pole.normalize(), radius);
  // A splayed elbow can approach the floor in a deep crouch. Stay
  // on the intersection circle so neither link length changes.
  if (knee.y < 0) {
    const high = up.clone().projectOnPlane(axis);
    if (high.lengthSq() < 1e-10) return;
    const y = clamp(-center.y / high.length(), -radius, radius);
    high.normalize();
    const across = vector().crossVectors(high, axis);
    const x = Math.sqrt(Math.max(0, radius * radius - y * y));
    knee
      .copy(center)
      .addScaledVector(high, y)
      .addScaledVector(across, across.dot(pole) < 0 ? -x : x);
  }
}

function limb(pad, rest, names) {
  const fore = names[pad].endsWith(' paw');
  const left = names[pad].startsWith('Left ');
  const hip = rest[pad - 3].p;
  const ankle = rest[pad - 1].p;
  return {
    pad,
    fore,
    left,
    offset: ankle.clone().sub(hip),
    pole: rest[pad - 2].p.clone().sub(hip).projectOnPlane(ankle.clone().sub(hip)),
    toe: rest[pad + 1].p.clone().sub(rest[pad].p),
    sole: rest[pad].p.clone().sub(ankle),
  };
}

// A human step is measured relative to its hip. Preserve each animal's
// actual ankle-to-pad offset, including a digitigrade or splayed stance.
// Front paws can follow the opposite step or the corresponding arm.
function placeLeg(leg, out, length, yaw, actor, flight, forelegs, spans, anchor) {
  const { pad, fore, left } = leg;
  const arms = fore && forelegs === 'arms';
  const driver = arms ? (left ? 10 : 19) : left !== fore ? 5 : 14;
  const hip = out[pad - 3],
    knee = out[pad - 2],
    ankle = out[pad - 1];
  const upper = length[pad - 2],
    lower = length[pad - 1];
  const scale = (upper + lower) / (arms ? spans.arm : spans.leg);
  const motion = actor[driver].clone().sub(actor[driver - 2]);
  const lift = arms
    ? clamp(motion.y + 0.44, 0, 0.72)
    : Math.max(0, Math.min(actor[driver + 1].y, actor[driver + 2].y) - flight);
  const sole = leg.sole.clone().applyQuaternion(yaw);
  ankle.copy(hip).add(leg.offset.clone().applyQuaternion(yaw));
  ankle.addScaledVector(motion.setY(0), scale);
  if (anchor && !arms) {
    if (!anchor.point) anchor.point = ankle.clone();
    ankle.copy(anchor.point);
  }
  const available = Math.max(0, hip.y + sole.y - (arms ? 0.35 : 0.12) * (upper + lower));
  ankle.y = -sole.y + Math.min(scale * lift, available);
  const rise = ankle.y - hip.y;
  const lateral = ankle.sub(hip).setY(0);
  lateral.clampLength(0, Math.sqrt(Math.max(0, ((upper + lower) * 0.998) ** 2 - rise * rise)));
  ankle.add(hip).y += rise;
  const swing = quaternion().setFromUnitVectors(
    leg.offset.clone().applyQuaternion(yaw).normalize(),
    ankle.clone().sub(hip).normalize(),
  );
  reach(hip, knee, ankle, upper, lower, leg.pole.clone().applyQuaternion(yaw).applyQuaternion(swing));
  out[pad].copy(ankle).add(sole);
  out[pad + 1].copy(out[pad]).add(leg.toe.clone().applyQuaternion(yaw));
}

// A turning quadruped's shoulders sweep a far wider arc than the
// performer's hips. Let an inferred forepaw absorb part of that sweep
// while its opposite ankle is visibly planted. Preserve the source turn,
// travel and vertical lift. Arm-driven paws have their own measured paths.
function settleForepaws(input, legs, length) {
  const { positions, stride, start, end, rate } = input;
  const contacts = planTargetContacts({ ...input, landmarks: [27, 28, 28, 27] });
  const radius = Math.round(rate * 0.07);
  for (const [slot, { pad, fore }] of legs.entries()) {
    if (!fore) continue;
    const upper = length[pad - 2],
      lower = length[pad - 1],
      span = upper + lower;
    const at = (i) => 5 * ((i - start) * legs.length + slot);
    const change = vector();
    // Reuse the temporary target's XZ fields for the bounded displacement.
    // Compute every offset before modifying this paw's trajectory.
    for (let i = start; i < end; i++) {
      const k = at(i),
        p = i * stride + pad * 3;
      change
        .set(contacts[k] - positions[p], 0, contacts[k + 1] - positions[p + 2])
        .multiplyScalar(contacts[k + 4])
        .clampLength(0, 0.4 * span);
      contacts[k] = change.x;
      contacts[k + 1] = change.z;
    }
    for (let i = start; i < end; i++) {
      if (!contacts[at(i) + 4]) continue;
      // A short symmetric taper avoids a lateral elbow pop on release.
      change.set(0, 0, 0);
      let sum = 0;
      for (let j = Math.max(start, i - radius); j <= Math.min(end - 1, i + radius); j++) {
        const w = radius + 1 - Math.abs(i - j);
        change.x += contacts[at(j)] * w;
        change.z += contacts[at(j) + 1] * w;
        sum += w;
      }
      change.divideScalar(sum);
      if (change.lengthSq() < 1e-12) continue;
      const row = i * stride + pad * 3;
      movePaw(positions, row, upper, lower, change);
    }
  }
}

export function movePaw(positions, row, upper, lower, change, maxAngle) {
  const span = upper + lower;
  const hip = vector().fromArray(positions, row - 9);
  const knee = vector().fromArray(positions, row - 6);
  const ankle = vector().fromArray(positions, row - 3);
  const axis = ankle.clone().sub(hip);
  const pole = knee.clone().sub(hip).projectOnPlane(axis);
  const maxSpan =
    maxAngle === undefined ? span * 0.998 : Math.min(span, Math.max(span * 0.998, axis.length()));
  if (pole.lengthSq() < 1e-10 || Math.abs(axis.y) > maxSpan) return false;

  const direction = axis.clone().normalize(),
    swing = quaternion(),
    goal = vector(),
    bend = vector();
  const chord = maxAngle === undefined ? Infinity : 2 * Math.sin(0.5 * maxAngle);
  const lowerAxis = ankle.clone().sub(knee),
    candidate = vector();
  function fit(fraction) {
    goal.copy(axis).addScaledVector(change, fraction);
    const height = goal.y;
    if (Math.abs(height) > maxSpan) return false;
    const limit = Math.sqrt(Math.max(0, maxSpan ** 2 - height * height));
    goal.setY(0).clampLength(0, limit).setY(height);
    if (goal.length() < Math.abs(upper - lower) + 1e-5) return false;
    swing.setFromUnitVectors(direction, goal.clone().normalize());
    goal.add(hip);
    reach(hip, bend, goal, upper, lower, pole.clone().applyQuaternion(swing), maxSpan);
    return (
      bend.distanceTo(knee) <= Math.min(0.3 * span, chord * upper) &&
      (maxAngle === undefined || candidate.subVectors(goal, bend).distanceTo(lowerAxis) <= chord * lower) &&
      Math.abs(goal.y - ankle.y - fraction * change.y) <= 1e-6
    );
  }
  // Dropping the entire correction for one overextended sample
  // snaps the planted paw back. Retain a feasible partial move.
  let accepted = 1;
  if (!fit(1)) {
    let low = 0,
      high = 1;
    for (let attempt = 0; attempt < 8; ++attempt) {
      const mid = (low + high) / 2;
      if (fit(mid)) low = mid;
      else high = mid;
    }
    if (!low || !fit(low)) return false;
    accepted = low;
  }
  bend.toArray(positions, row - 6);
  // The compiler reserves the four distal links, including on
  // edited rigs. No optional branches can descend from these joints.
  for (let p = row - 3; p <= row + 3; p += 3) {
    positions[p] += goal.x - ankle.x;
    positions[p + 1] += change.y * accepted;
    positions[p + 2] += goal.z - ankle.z;
  }
  return true;
}

// The human driver has no second pair of feet. During a fast pivot the
// shoulders of a long animal can sweep beyond the planted paw's reach.
// Pick short, non-overlapping steps only for inferred forepaws. The hind
// feet retain the actor's timing and at least one must remain on the floor.
// Called once per shot, after storing the uncorrected motion for comparison.
export function recoverTurnSteps({ positions, stride, start, end, rate, rig }, contacts) {
  const radius = Math.round(rate * 0.1);
  // Short or sparsely sampled holds still benefit from contact fitting.
  // Only synthesize a lift when there are enough keys to describe it.
  const stepping = new Uint8Array(end - start);
  if (radius < 2 || end - start <= 2 * radius) return stepping;
  const bones = rig.joints;
  const pads = bones.flatMap((b, j) => (b.foot ? [j] : []));
  if (pads.length !== 4) return;
  const offset = (i, j) => i * stride + 3 * j;
  const index = (i, slot) => 5 * ((i - start) * pads.length + slot);
  const pos = (i, j) => vector().fromArray(positions, offset(i, j));
  const low = (i, pad) => {
    const p = offset(i, pad);
    return Math.min(positions[p + 1], positions[p + 4]);
  };
  const across = (i) =>
    pos(i, pads[0] - 3)
      .sub(pos(i, pads[2] - 3))
      .setY(0);
  const link = (j) => bones[j].p.distanceTo(bones[j - 1].p);
  const legs = [1, 3].map((slot) => {
    const pad = pads[slot],
      upper = link(pad - 2),
      lower = link(pad - 1);
    return { slot, pad, upper, lower, span: upper + lower };
  });
  // Do not let a newly unreachable plant exchange one large lateral
  // correction for the opposite one in a single frame. Filter the change
  // to the pad, never the shoulder path or the underlying performance.
  const dx = new Float64Array(end - start);
  const dz = new Float64Array(end - start);
  for (const { slot, pad, span } of legs) {
    const scale = Math.max(0.25, span / 0.927);
    for (let i = start; i < end; ++i) {
      const c = index(i, slot),
        p = offset(i, pad);
      const x = contacts[c] - positions[p],
        z = contacts[c + 1] - positions[p + 2];
      const weight = Math.min(1, 3 * contacts[c + 4]);
      const f = Math.min(weight, (0.25 * scale) / Math.max(1e-9, Math.hypot(x, z)));
      dx[i - start] = x * f;
      dz[i - start] = z * f;
    }
    for (let i = start; i < end; ++i) {
      const c = index(i, slot),
        p = offset(i, pad),
        j = i - start;
      const weight = Math.min(1, 3 * contacts[c + 4]);
      if (!weight) continue;
      let x = dx[j],
        z = dz[j];
      if (i > start && i + 1 < end) {
        const speed = Math.hypot(dx[j + 1] - dx[j - 1], dz[j + 1] - dz[j - 1]) / scale;
        const extension = pos(i, pad - 3).distanceTo(pos(i, pad - 1)) / span;
        // Scale by the local weight before dividing back out below.
        // A near-zero fade must never inherit a full adjacent impulse.
        const blend =
          weight *
          clamp((speed - 0.04) * 3, 0, 0.5) *
          (1 - 0.85 * MathUtils.smoothstep(extension, 0.7, 0.92));
        x += blend * (0.5 * (dx[j + 1] + dx[j - 1]) - x);
        z += blend * (0.5 * (dz[j + 1] + dz[j - 1]) - z);
      }
      contacts[c] = positions[p] + x / weight;
      contacts[c + 1] = positions[p + 2] + z / weight;
    }
  }

  function target(i, { slot, pad }) {
    const c = index(i, slot);
    const point = pos(i, pad).setY(0);
    if (!contacts[c + 4]) return point;
    const delta = new Vector3(contacts[c], 0, contacts[c + 1]).sub(point);
    return point.addScaledVector(delta, Math.min(1, 3 * contacts[c + 4]));
  }
  function candidate(center, leg) {
    const { slot, pad, span } = leg;
    const a = center - radius,
      b = center + radius;
    let support = false;
    for (let i = a; i <= b; ++i) {
      if (low(i, pad) > 0.02 * span || Math.min(low(i, pads[0]), low(i, pads[2])) > 1e-5) return;
      if (contacts[index(i, slot) + 4] === 1) support = true;
    }
    if (!support) return;
    const sweep =
      pos(a, pad - 3)
        .sub(pos(b, pad - 3))
        .setY(0)
        .length() / span;
    if (sweep < 0.4) return;
    const from = target(a, leg),
      to = target(b, leg);
    const travel = from.distanceTo(to) / span;
    if (travel < 0.38) return;
    return { a, b, leg, travel };
  }
  function step({ a, b, leg, travel }) {
    const { slot, pad, upper, lower, span } = leg;
    const height = Math.min(0.11, travel * 0.16) * span;
    const path = Array.from({ length: b - a + 1 }, (_, j) => target(a + j, leg));
    for (let i = a + 1; i < b; ++i) {
      const j = i - a;
      const t = j / (b - a);
      const desired = path[j]
        .clone()
        .lerp(path[j - 1].clone().lerp(path[j + 1], 0.5), 0.2)
        .lerp(path[0].clone().lerp(path.at(-1), t), 0.1);
      const shift = desired
        .sub(path[j])
        .clampLength(0, 0.04 * span)
        .add(path[j])
        .sub(pos(i, pad));
      // A deeply folded elbow has very little angular margin left.
      const extension = pos(i, pad - 3).distanceTo(pos(i, pad - 1)) / span;
      shift.multiplyScalar(
        1 - MathUtils.smoothstep(travel, 1, 2) * (1 - MathUtils.smoothstep(extension, 0.5, 0.72)),
      );
      shift.y = height * Math.sin(Math.PI * t) ** 2;
      if (!movePaw(positions, offset(i, pad), upper, lower, shift)) continue;
      stepping[i - start] = slot;
      // Carry the fitted toe heading through release while preserving its pitch.
      const c = index(i, slot);
      if (!contacts[c + 4]) continue;
      const point = pos(i, pad);
      const toe = pos(i, pad + 1).sub(point);
      const heading = vector().set(contacts[c + 2], 0, contacts[c + 3]);
      const radius = Math.hypot(toe.x, toe.z);
      const aim = toe
        .clone()
        .normalize()
        .lerp(heading, contacts[c + 4])
        .setY(0);
      if (aim.lengthSq() > 1e-10)
        aim
          .setLength(radius)
          .setY(toe.y)
          .add(point)
          .toArray(positions, offset(i, pad + 1));
      contacts[c + 4] = 0;
    }
  }

  // Prefer the largest pending relocation within a half-step window.
  let pending;
  for (let i = start + radius; i < end - radius; ++i) {
    if (pending && i >= pending.b) {
      step(pending);
      i = pending.b + radius - 1;
      pending = undefined;
      continue;
    }
    const left = across(i - radius),
      right = across(i + radius);
    if (Math.min(left.lengthSq(), right.lengthSq()) < 1e-10 || left.angleTo(right) < 0.14) continue;
    for (const leg of legs) {
      const next = candidate(i, leg);
      if (next && (!pending || next.travel > pending.travel)) pending = next;
    }
  }
  if (pending) step(pending);
  return stepping;
}

// Use the original template bindings. A designed rig can drop optional
// drivers, rename the remaining ones or add arbitrary rigid branches.
export function transferPerformance({
  rig,
  take,
  template,
  performer,
  measured,
  edges,
  grip,
  forelegs,
  fixedBase = false,
  smoothing = 0,
  rate,
  frames,
  aspect,
}) {
  const rest = rig.joints,
    human = performer.joints;
  const bindings = take.design?.bones ?? template.bones;
  if (bindings.length !== rest.length) throw new Error('The video target does not match the selected rig.');
  const names = bindings.map((b) => template.bones[b.source]?.name);
  const length = rest.map(({ p, parent }) => (parent < 0 ? 0 : p.distanceTo(rest[parent].p)));
  const offsets = rest.map(({ p, parent }) => (parent < 0 ? vector() : p.clone().sub(rest[parent].p)));
  const legs = [];
  const refitted = new Set();
  for (const [j, b] of rest.entries())
    if (b.foot) {
      legs.push(limb(j, rest, names));
      for (let i = j - 2; i <= j + 1; ++i) refitted.add(i);
    }
  if (!legs.length) throw new Error('The video target needs a support chain.');
  // For upper-only footage, a quadruped shoulder cannot turn the
  // forepaws through the ground. Keep the support chain's link vectors
  // from the opening pose while allowing its other children to turn.
  const fixedLinks = new Set();
  if (fixedBase && forelegs === 'steps' && take.species >= 2)
    for (const { pad, fore } of legs)
      if (fore) for (let j = pad - 3; j > 0; j = rest[j].parent) fixedLinks.add(j);
  const fixedRotations = new Map();
  for (const j of fixedLinks) fixedRotations.set(j, quaternion());
  const hind = legs[0].pad;
  const span = (j) => human[j].p.distanceTo(human[j + 1].p) + human[j + 1].p.distanceTo(human[j + 2].p);
  const spans = { arm: span(8), leg: span(3) };
  const size = (length[hind - 2] + length[hind - 1]) / spans.leg;
  const stride = 3 * (rest.length + Number(!!rig.prop));
  const from = 3 * (human.length + Number(!!performer.prop));
  const positions = new Float32Array(edges.at(-1) * stride);
  const actor = human.map(vector),
    out = rest.map(vector),
    rotations = rest.map(quaternion);
  const direct = take.species === 0;
  const line = vector(),
    liftAxis = vector(),
    aim = vector();
  const twist = quaternion(),
    target = quaternion(),
    identity = quaternion();
  // The same angular velocity sweeps a long tail or trunk over a much
  // larger distance. Use the target's horizontal reach, not its species
  // or prop, to ease turns before fitting the legs. The nominal 18 m/s
  // tangential budget is a retargeting heuristic, not a speed guarantee.
  // Allow at least two thirds of the original turn rate to retain quick spins.
  const radius =
    direct || fixedBase
      ? 0
      : Math.max(...rest.map(({ p }) => Math.hypot(p.x - rest[0].p.x, p.z - rest[0].p.z)));
  const budget = MathUtils.lerp(
    12,
    Math.max(8, Math.min(12, 18 / Math.max(0.01, radius))),
    Math.min(1, smoothing / 0.35),
  );
  for (let shot = 1; shot < edges.length; shot++) {
    const anchors = fixedBase ? legs.map(() => ({})) : null;
    const { yaw, chest, step } = planBodyTurns(measured, from, edges[shot - 1], edges[shot], rate, budget);
    for (let i = edges[shot - 1]; i < edges[shot]; ++i) {
      for (let j = 0; j < human.length; ++j) actor[j].fromArray(measured, i * from + 3 * j);
      const flight = Math.max(0, Math.min(actor[6].y, actor[7].y, actor[15].y, actor[16].y));
      step(i);
      // A vertical actor spine controls lean, not the resting slope of
      // the animal's spine. Limit the pitch on four-legged bodies.
      liftAxis.subVectors(actor[2], actor[0]).normalize();
      twist.setFromUnitVectors(up, liftAxis);
      twist.slerp(identity, take.species >= 2 ? 0.97 : 0.45);
      rotations[0].copy(yaw);
      out[0].set(0, rest[0].p.y * clamp((actor[0].y - flight) / human[0].p.y, 0.6, 1), 0);
      for (let j = 1; j < rest.length; j++) {
        const parent = rest[j].parent,
          role = names[j],
          id = actorRoles.get(role);
        const q = rotations[j].copy(rotations[parent]);
        if (!direct && refitted.has(j)) continue;
        if (id !== undefined && (direct || (id >= 9 && id <= 11) || (id >= 18 && id <= 20))) {
          line.subVectors(actor[id], actor[human[id].parent]).normalize();
          if (line.lengthSq() > 0) {
            aim.copy(offsets[j]).normalize().applyQuaternion(q);
            q.premultiply(target.setFromUnitVectors(aim, line));
          }
        } else if (role === 'Spine' || role === 'Chest') {
          q.copy(yaw)
            .slerp(chest, role === 'Spine' ? 0.2 : 0.45)
            .premultiply(twist);
        } else if (role?.endsWith(' shoulder')) {
          q.copy(yaw).slerp(chest, take.species >= 2 ? 0.5 : 1);
        } else if (role === 'Neck' || role === 'Head' || role === 'Neck base') {
          line.subVectors(actor[22], actor[2]).normalize();
          if (line.lengthSq() > 0)
            q.copy(chest).premultiply(target.setFromUnitVectors(up, line).slerp(identity, 0.65));
        } else if (role === 'Snout') {
          line.subVectors(actor[23], actor[22]).normalize();
          if (line.lengthSq() > 0) {
            aim.copy(offsets[j]).normalize().applyQuaternion(q);
            q.premultiply(target.setFromUnitVectors(aim, line).slerp(identity, 0.65));
          }
        }
        const held = fixedRotations.get(j);
        if (held && i === edges[shot - 1]) held.copy(q);
        out[j]
          .copy(offsets[j])
          .applyQuaternion(held ?? q)
          .add(out[parent]);
      }
      if (!direct)
        for (const [slot, leg] of legs.entries())
          placeLeg(leg, out, length, yaw, actor, flight, forelegs, spans, anchors?.[slot]);
      let floor = Infinity;
      for (const { pad } of legs) floor = Math.min(floor, out[pad].y, out[pad + 1].y);
      // Raising a custom support chain after moving its hip alone
      // changes the limb length. Keep the entire parent chain clear.
      let delta = flight - floor;
      for (const { pad } of legs)
        for (let j = pad - 3; j >= 0; j = rest[j].parent) delta = Math.max(delta, -out[j].y);
      for (const [j, p] of out.entries()) {
        const parent = rest[j].parent;
        if (parent < 0 || refitted.has(j)) {
          p.x += actor[0].x * size;
          p.y += delta;
          p.z += actor[0].z * size;
        } else {
          // Long necks, tips of tails and free branches must clear the
          // floor even while their measured driver crouches. Compose
          // from the corrected parent to avoid stretching descendants.
          line.copy(offsets[j]).applyQuaternion(fixedRotations.get(j) ?? rotations[j]);
          if (out[parent].y + line.y < 0) {
            const y = -out[parent].y;
            line.y = 0;
            if (line.lengthSq() < 1e-12) line.set(1, 0, 0).applyQuaternion(yaw);
            line.setLength(Math.sqrt(Math.max(0, length[j] ** 2 - y * y))).y = y;
          }
          p.copy(out[parent]).add(line);
        }
        p.toArray(positions, i * stride + 3 * j);
      }
      if (rig.prop) {
        const socket = rig.prop.joint;
        if (grip === 'rig' && !(take.species === 0 && names[socket] === 'Right hand'))
          aim.copy(rig.prop.axis).applyQuaternion(rotations[socket]).normalize();
        else aim.fromArray(measured, (i + 1) * from - 3);
        aim.toArray(positions, (i + 1) * stride - 3);
      }
    }
  }
  if (frames && !fixedBase && take.species >= 2 && forelegs === 'steps')
    for (let shot = 1; shot < edges.length; shot++) {
      const start = edges[shot - 1],
        end = edges[shot];
      settleForepaws({ frames, aspect, rig, positions, stride, rate, start, end }, legs, length);
    }
  return positions;
}
