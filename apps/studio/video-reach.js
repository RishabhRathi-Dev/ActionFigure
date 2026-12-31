import { MathUtils, Quaternion, Vector3 } from 'three';
import { swingLines } from './video-swing.js';
import { landmark } from './retarget.js';

// Measure in torso lengths, positive across the body toward the other shoulder.
// Require a visible, separate free hand throughout a single rear reach.
function observation(frame, aspect, id) {
  if (!frame?.image || !frame.world || frame.poseEdited || frame.cut) return;
  const [wrist, free, shoulder, other, left, right] = [id, 31 - id, id - 4, 27 - id, 23, 24].map((j) =>
    landmark(frame.image, j),
  );
  const [root, tip, elbow] = [id - 4, id, id - 2].map((j) => landmark(frame.world, j));
  if (
    [wrist, free, shoulder, other, left, right, root, tip, elbow].some(
      (j) => !j || j.visibility < 0.25 || !Number.isFinite(j.x + j.y + j.z),
    )
  )
    return;
  const height =
    Math.hypot((shoulder.x + other.x - left.x - right.x) * aspect, shoulder.y + other.y - left.y - right.y) /
    2;
  if (!(height > 0.04)) return;
  const sign = Math.sign(other.x - shoulder.x);
  const across = (sign * aspect) / height;
  return {
    sign,
    confidence: wrist.visibility,
    x: across * (wrist.x - shoulder.x),
    y: (wrist.y - shoulder.y) / height,
    span: across * (other.x - shoulder.x),
    free: across * (free.x - other.x),
    rear: tip.z > root.z && elbow.z > root.z,
    targetX: (aspect * (other.x - (left.x + right.x) / 2)) / height,
    targetY: ((left.y + right.y) / 2 - other.y) / height,
  };
}

function between(a, b, t) {
  const rotation = new Quaternion().setFromUnitVectors(a, b);
  return a.clone().applyQuaternion(new Quaternion().slerp(rotation, t));
}

// Resolve an abrupt exterior-to-torso collapse only if the hand stays hidden,
// loses confidence behind the shoulder and reappears on the original side.
// Never write into the detector bank. The normal smoothing pass follows.
export function recoverRearReach({ frames, aspect, rate, axisData, stride, start, end, length, valid }) {
  const reaches = [];
  if (!(rate >= 15 && rate <= 30)) return reaches;
  const index = (i, j) => i * stride + 3 * j;
  const axis = (i, j) => new Vector3().fromArray(axisData, index(i, j));
  const lead = Math.round(rate * 0.1);
  for (const id of [16, 15]) {
    const first = id === 16 ? 18 : 9;
    const samples = Array.from({ length: end - start }, (_, i) =>
      valid && !valid[start + i] ? undefined : observation(frames[start + i], aspect, id),
    );
    for (let i = lead + 1; i < samples.length; i++) {
      const f = samples[i],
        prior = samples[i - 1];
      if (!f || !prior || prior.confidence < 0.6 || prior.x > -0.48 || f.x - prior.x < 0.55) continue;
      let apex = i,
        exit = i,
        low = f.confidence,
        behind = 0;
      while (exit < Math.min(i + rate * 0.85, samples.length)) {
        const r = samples[exit];
        if (
          !r ||
          r.sign !== f.sign ||
          r.free < 0.13 ||
          r.span < 0.2 ||
          r.x < -0.12 ||
          r.x > r.span + 0.18 ||
          r.y < -0.25 ||
          r.y > 1.3
        )
          break;
        low = Math.min(low, r.confidence);
        if (r.x > samples[apex].x) apex = exit;
        if (r.rear) behind++;
        exit++;
      }
      if (
        !(samples[exit]?.x < -0.12) ||
        exit - i < 0.32 * rate ||
        apex - i < 0.1 * rate ||
        exit - apex < 0.1 * rate ||
        behind < (exit - i) / 2 ||
        low > prior.confidence - 0.15 ||
        samples[apex].x < 0.65 * samples[apex].span ||
        samples.slice(i - 1 - lead, exit + 1).some((r) => !r || r.sign !== f.sign)
      )
        continue;
      const a = i + start - 1,
        b = exit + start,
        peak = apex + start;
      const height = length[1] + length[2],
        upper = length[first],
        lower = length[first + 1];
      const shoulder = axis(peak, 1)
        .multiplyScalar(height)
        .addScaledVector(axis(peak, 8), (id === 16 ? -1 : 1) * length[first - 1]);
      // Aim just outside the opposite shoulder. Infer the negative depth
      // branch of a bent arm, then solve the elbow triangle with a rear pole.
      const reach = (upper + lower) * 0.9;
      if (!(upper > 0 && lower > 0 && reach > Math.abs(upper - lower))) continue;
      const x = (samples[apex].targetX + 0.15 * f.sign) * height - shoulder.x;
      const y = (samples[apex].targetY - 0.08) * height - shoulder.y;
      const z2 = reach * reach - x * x - y * y;
      if (!(z2 > (0.4 * reach) ** 2)) continue;
      const aim = new Vector3(x, y, -Math.sqrt(z2)).normalize();
      const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
      const pole = new Vector3(0, -0.6, -1);
      pole.addScaledVector(aim, -pole.dot(aim));
      if (pole.lengthSq() < 1e-6 || Math.abs(along) >= upper) continue;
      const elbow = aim
        .clone()
        .multiplyScalar(along)
        .addScaledVector(pole.normalize(), Math.sqrt(upper * upper - along * along));
      const goals = [
        elbow.clone().normalize(),
        aim.multiplyScalar(reach).sub(elbow).normalize(),
        new Vector3(f.sign, 0, -0.4).normalize(),
      ];
      // The elbow leads the hand into the turn. Pass behind the body
      // deliberately, since interpolating almost opposite axes can cut through it.
      for (const [k, goal] of goals.entries()) {
        const j = first + k,
          initial = a - (k ? Math.round(rate * 0.067) : lead);
        const from = axis(initial, j),
          to = axis(b, j);
        const pass = new Vector3(k ? 0 : f.sign * 0.18, k ? -0.09 : -0.44, -1).normalize();
        const turn = a + (k ? rate * 0.06 : 0);
        for (let t = initial + 1; t < b; t++) {
          let next;
          if (t < turn) next = between(from, pass, (t - initial) / (turn - initial));
          else if (t < peak) next = between(pass, goal, (t - turn) / (peak - turn));
          else if (!k) next = between(goal, to, ((t - peak) / (b - peak)) ** 2);
          else {
            const out = b - rate * 0.08;
            const rear = new Vector3(-f.sign * 0.15, -0.07, -1).normalize();
            next =
              t < out
                ? between(goal, rear, ((t - peak) / (out - peak)) ** 2)
                : between(rear, to, (t - out) / (b - out));
          }
          next.toArray(axisData, index(t, j));
        }
      }
      reaches.push({ a, b, peak, sign: f.sign, first });
      i = exit;
    }
  }
  return reaches;
}

// The old rays were measured from the collapsed wrist. For a one-hand
// rear reach use independent light/dark shaft lines emerging clear of the
// far shoulder. Never promote an inferred angle to a manual pin.
export function aimRearReach({ frames, reaches, positions, stride, rate, reverse, start, end }) {
  const read = (i) => new Vector3().fromArray(positions, i * stride + 72);
  const flip = reverse ? -1 : 1;
  for (const { a, b, peak, sign, first: arm } of reaches) {
    if (arm !== 18) continue;
    if (frames.slice(a, b + 1).some((f) => Number.isFinite(f?.weaponAngle))) continue;
    const spread = Math.round(0.1 * rate);
    let x = 0,
      y = 0,
      n = 0,
      first,
      last;
    for (let i = Math.max(a + 1, peak - spread); i <= Math.min(b - 1, peak + spread); i++) {
      const rays = swingLines(frames, i, start, end);
      if (!Array.isArray(rays)) continue;
      const good = rays.find((r) => {
        const angle = MathUtils.degToRad(r.angle);
        return r.score >= 0.55 && Math.cos(angle) * sign > 0.5 && Math.sin(angle) > 0.12;
      });
      if (!good) continue;
      const angle = MathUtils.degToRad(good.angle);
      x += Math.cos(angle);
      y += Math.sin(angle);
      n++;
      first ??= i;
      last = i;
    }
    if (n < Math.max(2, spread) || Math.hypot(x, y) < 0.94 * n || first > peak || last < peak) continue;
    // The upper arm supplies the small change of heading through
    // the crossing. Keep palm depth and enter and leave on different
    // sides of the camera axis so the projected direction stays defined.
    const axis = (i, j) =>
      new Vector3()
        .fromArray(positions, i * stride + 3 * j)
        .sub(new Vector3().fromArray(positions, i * stride + 3 * j - 3))
        .normalize();
    const middle = axis(peak, 18);
    const infer = (i) => {
      const arm = axis(i, 18);
      const yaw = Math.atan2(middle.x * arm.y - middle.y * arm.x, middle.x * arm.x + middle.y * arm.y);
      const z = MathUtils.clamp(axis(i, 20).z, -0.8, 0);
      const angle = Math.atan2(y, x) + MathUtils.clamp(yaw, -0.18, 0.18);
      const span = Math.sqrt(1 - z * z);
      return new Vector3(Math.cos(angle) * span, Math.sin(angle) * span, z).multiplyScalar(flip);
    };
    const rear = new Vector3(0, 0.22 * flip, -flip).normalize(),
      back = new Vector3(0, -0.32 * flip, -flip).normalize();
    const before = read(a),
      after = read(b);
    const approach = Math.floor((a + first) / 2),
      release = Math.ceil((last + b) / 2);
    for (let i = a + 1; i < b; i++) {
      let v;
      if (i < approach) v = between(before, rear, (i - a) / (approach - a));
      else if (i < first) v = between(rear, infer(first), (i - approach) / (first - approach));
      else if (i <= last) v = infer(i);
      else if (i < release) v = between(infer(last), back, (i - last) / (release - last));
      else v = between(back, after, (i - release) / (b - release));
      v.toArray(positions, i * stride + 72);
    }
  }
}
