import { Core, plantedJoint, rigs, steps } from './core.js';
import { sameSkeleton } from './rig.js';

const validStep = (value) => Number.isInteger(value) && value >= 0 && value < steps;
const contains = (lock, step) => !!lock && step >= lock.start && step <= lock.end;
const span = ({ start, end }) => (start === end ? 'Step ' + start : 'Steps ' + start + '–' + end);
const authored = ['stride', 'lift', 'action', 'speed', 'acting', 'travel'];
const mm = (length) => (length * 1000).toFixed(1) + ' mm';

// Membership and the keys inside a protected span must be preserved, even
// when rotating a nearly invisible end marker would leave the mesh unchanged.
function channel(take, joint) {
  return take.keys.filter((key) => key.joint === joint).sort((a, b) => a.step - b.step);
}

function poseDiffers(a, b, dx, tolerance) {
  return (
    a.prop?.kind !== b.prop?.kind ||
    (a.prop && a.prop.axis.distanceTo(b.prop.axis) > tolerance) ||
    a.joints.some((j, index) => {
      const k = b.joints[index];
      return (
        j.planted !== k.planted || Math.hypot(j.p.x + dx - k.p.x, j.p.y - k.p.y, j.p.z - k.p.z) > tolerance
      );
    })
  );
}

function preserve(old, next, active, candidate) {
  const lock = old.review?.lock;
  if (!lock) return next;
  if (authored.some((name) => next[name] !== old[name]) || !!old.plantFeet !== !!next.plantFeet)
    throw new Error(span(lock) + ' protected. Unlock before changing the whole motion.');
  if (next.keys === old.keys) return next;
  // Adding or removing even a zero-valued leg key changes IK membership
  // across the entire cycle. Comparing just the angle curves would miss it.
  if (old.plantFeet || [...old.keys, ...next.keys].some((k) => k.joint && k.offset)) {
    const { joints } = active.sample(0);
    if (joints.some((j, i) => j.foot && plantedJoint(old, joints, i) !== plantedJoint(next, joints, i)))
      throw new Error(span(lock) + ' protected. Unlock before changing foot placement.');
  }
  const joints = new Set([...old.keys, ...next.keys].map((key) => key.joint));
  const edited = [];
  const inside = (key) => contains(lock, key.step);
  for (const joint of joints) {
    const before = channel(old, joint);
    const after = channel(next, joint);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    if (JSON.stringify(before.filter(inside)) !== JSON.stringify(after.filter(inside)))
      throw new Error(span(lock) + ' protected. Unlock before replacing these keys.');
    edited.push(joint);
  }
  if (!edited.length) return next;

  // Take::angles is a piecewise cubic with knots on integer steps. Matching
  // four samples per unit interval also checks the motion between steps.
  const translated = new Set([...old.keys, ...next.keys].filter((k) => k.offset).map((k) => k.joint));
  function changes(joint) {
    for (let i = 3 * lock.start; i <= 3 * lock.end; ++i) {
      const phase = i / (3 * steps);
      const a = active.angles(joint, phase);
      const b = candidate.angles(joint, phase);
      if (a.some((x, axis) => Math.abs(x - b[axis]) > 1e-9)) return true;
      if (translated.has(joint)) {
        const start = active.offset(joint, phase);
        const end = candidate.offset(joint, phase);
        if (start.some((x, axis) => Math.abs(x - end[axis]) > 1e-9)) return true;
      }
    }
    return false;
  }
  // Tucked jumps also compensate for the gait between their endpoints.
  // Retiming the jump or inserting a boundary pin can therefore displace
  // the entire pose even when the local channels agree at a locked step.
  function verified(result) {
    if (!edited.some((joint) => translated.has(joint))) return result;
    for (let i = 3 * lock.start; i <= 3 * lock.end; ++i) {
      const phase = i / (3 * steps);
      if (poseDiffers(active.sample(phase), candidate.sample(phase), 0, 1e-9))
        throw new Error('This edit would move protected ' + span(lock).toLowerCase() + '. Try another key.');
    }
    return result;
  }
  candidate.load(next);
  const affected = edited.filter(changes);
  if (!affected.length) return verified(next);
  // Revert must be exact. A modified copy of A would misrepresent the
  // original performance even if a few extra keys could preserve the lock.
  if (next.keys === old.review.reference?.keys)
    throw new Error('Reverting to A would move protected ' + span(lock).toLowerCase() + '.');

  // A first key would otherwise rotate the whole loop. Pin unchanged boundary
  // angles where possible. Never flatten an existing transition to make it fit.
  const keys = [...next.keys];
  for (const joint of affected) {
    for (const step of new Set([lock.start, lock.end])) {
      if (!keys.some((key) => key.joint === joint && key.step === step)) {
        const key = { joint, step, degrees: active.angles(joint, step / steps) };
        if (translated.has(joint)) key.offset = active.offset(joint, step / steps);
        keys.push(key);
      }
    }
  }
  const pinned = { ...next, keys };
  candidate.load(pinned);
  if (affected.some(changes))
    throw new Error('This edit would move protected ' + span(lock).toLowerCase() + '. Try another key.');
  return verified(pinned);
}

// Review is project data. No simulated samples or viewport state enter the
// snapshots, the physics solver or the skeletal export.
export function createReview({ el, bytes, core, take, step, commit, redraw, notify, motion, seek }) {
  const checker = new Core(bytes);
  let cached;
  let referenceFrames;
  let comparing = true;
  let inPhysics = false;
  let previousLock;
  let previousRig;

  function read(data) {
    if (data?.review === undefined) return core.load(data);
    // Validate both revisions before touching the active core. A nested
    // reference or a reference to a different skeleton cannot be compared.
    const raw = data.review;
    const invalid = () => {
      throw new Error('Invalid take review. The current take is unchanged.');
    };
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      Object.keys(raw).some((k) => !['reference', 'lock', 'accepted'].includes(k))
    )
      invalid();
    const review = {};
    if (raw.reference !== undefined) {
      const a = raw.reference;
      if (!a || !sameSkeleton(a, data) || a.review !== undefined || a.preview !== undefined) invalid();
      cached = undefined;
      review.reference = checker.load(a);
    }
    if (raw.lock !== undefined) {
      const { start, end } = raw.lock ?? {};
      if (!validStep(start) || !validStep(end) || end < start) invalid();
      review.lock = { start, end };
    }
    if (raw.accepted !== undefined) {
      if (!review.reference || typeof raw.accepted !== 'boolean') invalid();
      if (raw.accepted) review.accepted = true;
    }
    if (!review.reference && !review.lock) invalid();
    return { ...core.load(data), review };
  }

  // Undo restores both the lock and its original curves in one operation.
  function load(data, old) {
    let review = data.review;
    if (old) {
      if (review?.reference && !sameSkeleton(data, review.reference))
        throw new Error('Remove reference A before changing the skeleton.');
      if (old.review?.lock && JSON.stringify(data.design) !== JSON.stringify(old.design))
        throw new Error('Unlock protected poses before editing the rig.');
      if (old.review?.accepted && review === old.review) {
        review = { ...review };
        delete review.accepted;
      }
      if (old.review?.lock && old.keys !== data.keys) cached = undefined;
      const guarded = preserve(old, data, core, checker);
      if (guarded !== data)
        notify('Added boundary keys to preserve ' + span(old.review.lock).toLowerCase() + '.');
      data = guarded;
    }
    const loaded = core.load(data);
    return review ? { ...loaded, review } : loaded;
  }

  function update(patch) {
    const data = { ...take() };
    const review = { ...data.review, ...patch };
    if (!review.reference) delete review.reference;
    if (!review.accepted) delete review.accepted;
    if (!review.lock) delete review.lock;
    if (review.reference || review.lock) data.review = review;
    else delete data.review;
    return commit(data);
  }

  function open(value) {
    if (value && document.body.classList.contains('focus')) el('expand').click();
    if (value && !take().review?.lock) el('lockStart').value = Math.min(step(), steps - 1);
    el('reviewPane').hidden = !value;
    el('library').hidden = value;
    el('reviewTab').setAttribute('aria-pressed', value);
    redraw();
  }
  el('reviewTab').onclick = () => open(el('reviewPane').hidden);
  el('closeReview').onclick = () => open(false);
  el('lockNotice').onclick = () => open(true);
  el('reviewMotion').onclick = motion;
  el('snapshot').onclick = () => {
    const reference = { ...take() };
    delete reference.review;
    comparing = true;
    update({ reference: structuredClone(reference), accepted: false });
  };
  el('compare').onchange = () => {
    comparing = el('compare').checked;
    redraw();
  };
  el('acceptTake').onclick = () => {
    comparing = false;
    update({ accepted: true });
  };
  el('revertTake').onclick = () => {
    const { reference, lock } = take().review;
    if (commit({ ...reference, review: { reference, ...(lock && { lock }) } }))
      notify('Restored A and its trial settings. Undo brings B back.');
  };
  el('clearReference').onclick = () => update({ reference: null, accepted: false });
  el('protectPose').onclick = () => {
    seek(step());
    update({ lock: { start: step(), end: step() } });
  };
  el('protectRange').onclick = () => {
    const start = el('lockStart').valueAsNumber;
    const end = el('lockEnd').valueAsNumber;
    if (!validStep(start) || !validStep(end) || end < start)
      return notify('Choose an ordered range of whole steps from 0 to 119.');
    update({ lock: { start, end } });
  };
  el('unlock').onclick = () => update({ lock: null });

  function refresh(physics, frames) {
    inPhysics = physics;
    const t = take();
    const { reference, accepted, lock } = t.review ?? {};
    if (t.species !== previousRig || lock !== previousLock) {
      previousRig = t.species;
      previousLock = lock;
      el('lockStart').value = lock?.start ?? step();
      el('lockEnd').value = lock?.end ?? steps - 1;
    }
    el('reviewAuthored').hidden = physics;
    el('reviewTrial').hidden = !physics;
    el('comparison').hidden = !reference;
    el('snapshot').textContent = reference ? 'Replace A' : 'Capture reference A';
    el('clearReference').hidden = !reference;
    el('compare').checked = comparing;
    el('acceptTake').disabled = !!accepted;
    el('acceptTake').textContent = accepted ? 'Accepted' : 'Accept B';
    el('lockNotice').hidden = !lock;
    el('lockedSteps').hidden = !lock || physics;
    el('protectControls').hidden = !!lock;
    el('unlock').hidden = !lock;
    if (lock) {
      el('unlock').textContent = 'Unlock ' + span(lock).toLowerCase();
      el('lockNotice').textContent = 'Protected · ' + span(lock);
      el('lockedSteps').style.left = (100 * lock.start) / steps + '%';
      el('lockedSteps').style.width = (100 * (lock.end - lock.start)) / steps + '%';
    }
    for (const id of [
      'stride',
      'lift',
      'speed',
      'travel',
      'trialTravel',
      'acting',
      'act',
      'walk',
      'loaded',
      'reset',
    ])
      el(id).disabled = !!lock;
    el('action').disabled = !!lock || !t.acting;

    const enabled = !!reference && !physics && !el('reviewPane').hidden;
    el('changedSteps').toggleAttribute('hidden', !enabled);
    if (!enabled) {
      referenceFrames = undefined;
      return;
    }
    if (cached !== reference) {
      checker.load(reference);
      cached = reference;
    }
    if (referenceFrames?.take !== reference)
      referenceFrames = {
        take: reference,
        frames: Array.from({ length: steps + 1 }, (_, i) => checker.sample(i / steps)),
      };
    let bars = '';
    let count = 0;
    for (let i = 0; i < steps; ++i) {
      const a = referenceFrames.frames[i];
      const b = frames[i];
      const dx = ((reference.travel ? a.travel : 0) - (t.travel ? b.travel : 0)) * (i / steps);
      if (poseDiffers(a, b, dx, 1e-6)) {
        bars += 'M' + i + ' 0.5h1';
        count++;
      }
    }
    el('changedSteps').firstElementChild.setAttribute('d', bars);
    el('changedCount').textContent = count + ' / ' + steps + ' poses differ';
    return referenceFrames;
  }

  // Synchronized by cycle phase. Report distances in the same space as the
  // viewport, including each take's own optional forward root translation.
  function show(pose, phase, selected) {
    const t = take();
    const reference = t.review?.reference;
    if (inPhysics || !reference || el('reviewPane').hidden) return null;
    if (cached !== reference) {
      checker.load(reference);
      cached = reference;
    }
    const original = checker.sample(phase);
    const x = reference.travel ? original.travel * phase : 0;
    const offset = x - (t.travel ? pose.travel * phase : 0);
    const delta = (i) => {
      const a = original.joints[i].p;
      const b = pose.joints[i].p;
      return Math.hypot(a.x + offset - b.x, a.y - b.y, a.z - b.z);
    };
    let peak = 0;
    for (let i = 1; i < pose.joints.length; i++) if (delta(i) > delta(peak)) peak = i;
    const time = (p, data) => (p.duration / data.speed).toFixed(2) + ' s';
    const action = (data) => (data.acting ? rigs[data.species][2] : 'Walk');
    el('takeA').textContent = 'A · ' + action(reference) + ' · ' + time(original, reference);
    el('takeB').textContent = 'B · ' + action(t) + ' · ' + time(pose, t);
    el('peakJoint').textContent = delta(peak) < 1e-9 ? 'No shift' : pose.joints[peak].name;
    el('peakDelta').textContent = mm(delta(peak));
    el('selectedJoint').textContent = pose.joints[selected].name;
    el('jointDelta').textContent = mm(delta(selected));
    return comparing ? { pose: original, x } : null;
  }

  return { read, load, refresh, show, protectedAt: (step) => contains(take().review?.lock, step) };
}
