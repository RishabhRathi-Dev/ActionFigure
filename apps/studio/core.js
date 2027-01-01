import { Vector3 } from 'three';
import { template, stageDesign } from './rig.js';
import { maxRecordingSeconds, maxRecordingSamples, maxRecordingJumps } from './recording-limits.js';

// Only native sample rejection may retry an optional contact fit.
export class MocapCorrectionError extends Error {}

export class PoseFitError extends Error {
  constructor(floor = false) {
    super(
      floor
        ? 'A joint would pass through the floor.'
        : 'A foot cannot reach safely. Reduce the pose or stride, or turn off Plant feet.',
    );
    this.floor = floor;
  }
}

export const rigs = [
  ['Human', 'Sword', 'Sword slash'],
  ['Dinosaur', 'Stone', 'Stone lift'],
  ['Crocodile', 'Fish', 'Fish shake'],
  ['Cheetah', 'Fish', 'Fish snatch'],
  ['Giraffe', 'Grass', 'Grass pluck'],
  ['Elephant', 'Tree', 'Tree lift'],
];
export const steps = 120; // authored keys and physical samples per cycle
export const maxWalkCycles = 5;
export const movements = ['Walk', 'Jump', 'Turning leap'];
export const healthyDrive = Object.freeze({ point: 0, channel: -1, scale: 1, responseMs: 2 });
export const defaults = {
  movement: 0,
  friction: 0.8,
  gravity: 9.81,
  load: 1,
  strength: 1,
  assisted: true,
  kick: 0,
  muscleOnly: false,
  capacity: 1,
};

// Worker messages carry plain coordinates. Restore only the vector methods
// used by rendering and baking, on the receiving side of that boundary.
export function restoreVectors(trial) {
  for (const frame of trial.frames) {
    for (const joint of frame.joints) joint.p = new Vector3().copy(joint.p);
    if (frame.prop) frame.prop.axis = new Vector3().copy(frame.prop.axis);
  }
  return trial;
}
export const fresh = (species = 0) => ({
  version: 1,
  species,
  stride: 1,
  lift: 1,
  action: 1,
  acting: false,
  speed: 1,
  travel: false,
  keys: [],
});

// Both stock and custom rigs keep each support chain contiguous. Match
// preserveFeet in take.cpp: an explicit knee, ankle or pad key releases that
// limb for the whole cycle. A toe key still pivots about the fitted pad.
export function plantedJoint(take, joints, joint) {
  return joints.some(
    (j, pad) =>
      j.foot &&
      joint >= pad - 2 &&
      joint <= pad + 1 &&
      (take.keys.some((k) => k.joint === pad && k.offset) ||
        (take.plantFeet && !take.keys.some((k) => k.joint >= pad - 2 && k.joint <= pad))),
  );
}

const integer = (x, max) => Number.isInteger(x) && x >= 0 && x < max;

// Keep in the order written by adapters/studio/bridge.cpp physicalFrame.
const statNames = [
  'mass',
  'propMass',
  'x',
  'y',
  'z',
  'force',
  'guide',
  'error',
  'slip',
  'stretch',
  'ticks',
  'peakTension',
  'peakActivation',
  'motorWork',
  'locomotorWork',
  'saturated',
  'routes',
];

function anchors(m) {
  const values = [];
  for (const a of [m?.origin, m?.insertion, m?.guide]) {
    if ((!integer(a?.joint, 80) && a?.joint !== -1) || !Number.isFinite(a?.fraction))
      throw new Error('Invalid muscle attachment.');
    values.push(a.joint, a.fraction);
  }
  return values;
}

function decodeMuscle(name, d) {
  const anchor = (i) => ({ joint: d[i], fraction: d[i + 1] });
  return {
    name,
    origin: anchor(0),
    insertion: anchor(2),
    guide: anchor(4),
    capacity: d[6],
    excitation: d[7],
    restLength: d[8],
    stiffness: d[9],
    damping: d[10],
    activationTime: d[11],
    onset: d[12],
    release: d[13],
  };
}

export function validateTiming(take, movement = take.physics?.movement) {
  if (movement && (take.keys.length || take.speed !== 1))
    throw new Error('Jumps need 1× speed and a take without pose keys.');
}

export function validCycles(cycles, movement, muscleOnly) {
  return (
    cycles === 1 ||
    (integer(cycles, maxWalkCycles + 1) && cycles > 1 && movement === 0 && muscleOnly === true)
  );
}

export function trialOptions(data) {
  if (data == null || typeof data !== 'object' || Array.isArray(data))
    throw new Error('Invalid physics options.');
  // Projects saved before the muscle drive used the motor controller.
  const {
    movement,
    friction,
    load,
    strength,
    assisted,
    kick,
    muscleOnly = false,
    capacity = 1,
    cycles = 1,
    gravity = defaults.gravity,
  } = data;
  if (
    !integer(movement, movements.length) ||
    !validCycles(cycles, movement, muscleOnly) ||
    typeof assisted !== 'boolean' ||
    typeof muscleOnly !== 'boolean' ||
    (assisted && muscleOnly) ||
    (!muscleOnly && capacity !== 1) ||
    ![friction, load, strength, kick, capacity, gravity].every(Number.isFinite) ||
    gravity < 0 ||
    gravity > 30 ||
    (movement !== 0 && gravity !== defaults.gravity) ||
    capacity < 0 ||
    capacity > 2 ||
    friction < 0 ||
    friction > 2 ||
    load < 0.1 ||
    load > 5 ||
    strength < 0 ||
    strength > 2 ||
    kick < -0.3 ||
    kick > 0.3
  )
    throw new Error('Invalid physics options.');
  const options = { movement, friction, load, strength, assisted, kick, muscleOnly, capacity, gravity };
  if (cycles > 1) options.cycles = cycles;
  if (data.condition !== undefined) {
    const { point, channel, scale, responseMs } = data.condition ?? {};
    if (
      !muscleOnly ||
      !integer(point, 81) ||
      !(channel === -1 || integer(channel, 6)) ||
      !Number.isFinite(scale) ||
      scale < 0 ||
      scale > 1 ||
      !Number.isFinite(responseMs) ||
      responseMs < 1 ||
      responseMs > 50 ||
      (point === 0 && (channel !== -1 || scale !== 1))
    )
      throw new Error('Invalid muscle drive condition.');
    options.condition = { point, channel, scale, responseMs };
  }
  return options;
}

// The reactor returns the negated af::RecordingStatus on failure. A new
// pose fit can change reach, balance or contact, but cannot repair the
// input format or the scheduling of a jump.
export class RecordingError extends Error {
  constructor(status) {
    super(
      [
        '',
        'Check the rig, muscle routes and recording channels.',
        'Leave space for takeoff and landing. Move jumps apart or lower their lift.',
        'A limb cannot reach its target. Reduce video influence or correct the pose.',
        'Could not balance this motion. Reduce influence, increase smoothing or check the jump marks.',
        'Simulation lost contact or exceeded its limits. Reduce influence or check the drive.',
      ][status] ?? 'Simulation interrupted.',
    );
    this.retryable = status === 3 || status === 4 || status === 5;
  }
}

export class Core {
  #active;
  #api;
  #labels = new Map();
  #decoder = new TextDecoder('utf-8', { fatal: true });

  constructor(bytes) {
    this.#api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    this.#api._initialize();
  }

  get activeDesign() {
    return JSON.stringify(this.#active?.design);
  }

  sourceRole(species, source) {
    return this.#api.sourceRole(species, source);
  }

  rigTemplate(species) {
    if (!integer(species, rigs.length)) throw new Error('Invalid skeleton.');
    return template(this.#api, species);
  }

  musclePresets(species) {
    return this.#presetProfile(species, false).muscles;
  }

  anatomy(species) {
    return this.#presetProfile(species, true);
  }

  #presetProfile(species, anatomical) {
    if (!integer(species, rigs.length)) throw new Error('Invalid skeleton.');
    const api = this.#api;
    const muscles = [],
      inputs = [];
    for (let slot = 0; slot < 32; slot++) {
      const ptr = api.presetMuscle(species, slot, Number(anatomical));
      if (!ptr) break;
      const buffer = api.memory.buffer;
      const d = new Float64Array(buffer, ptr, 20);
      muscles.push(decodeMuscle(this.#decoder.decode(new Uint8Array(buffer, d[14], d[15])), d));
      if (anatomical) inputs.push({ massKg: d[16], fibreM: d[17], pennationDeg: d[18], stressPa: d[19] });
    }
    if (!muscles.length) throw new Error('Muscle presets unavailable.');
    return { muscles, inputs };
  }

  estimateMuscle({ massKg, fibreM, pennationDeg, stressPa }) {
    if (![massKg, fibreM, pennationDeg, stressPa].every(Number.isFinite)) return null;
    const ptr = this.#api.estimateMuscle(massKg, fibreM, pennationDeg, stressPa);
    if (!ptr) return null;
    const [areaM2, forceN] = new Float64Array(this.#api.memory.buffer, ptr, 2);
    return { areaM2, forceN };
  }

  fitMuscle(species, muscle) {
    if (!integer(species, rigs.length)) throw new Error('Invalid skeleton.');
    const length = this.#api.fitRoute(species, ...anchors(muscle));
    if (!length) throw new Error('Choose distinct attachment points on the skeleton.');
    return length;
  }

  // Only commit a whole, validated revision. Returning a clean copy keeps
  // unknown fields and mutable references out of the document and undo stack.
  load(data) {
    return this.#load(data, -1);
  }

  // An isolated reactor can evaluate one iteration of the pose solver.
  // Only load() validates the entire clip for publication in the editor.
  probe(data, phase) {
    if (!Number.isFinite(phase) || phase < 0 || phase > 1) throw new Error('Invalid probe phase.');
    this.#load(data, phase);
    return this.sample(phase);
  }

  checkAutoPose(data) {
    this.#load(data, -1, true);
  }

  #load(data, probePhase, checkFloor = false) {
    const reject = () => {
      throw new Error('Invalid take, unsupported version or key limit exceeded.');
    };
    if (
      !data ||
      data.version !== 1 ||
      !integer(data.species, rigs.length) ||
      ![data.stride, data.lift, data.action, data.speed].every(Number.isFinite) ||
      data.speed < 0.25 ||
      data.speed > 2 ||
      typeof data.acting !== 'boolean' ||
      typeof data.travel !== 'boolean' ||
      (data.plantFeet !== undefined && typeof data.plantFeet !== 'boolean') ||
      !Array.isArray(data.keys) ||
      data.keys.length > 256
    )
      reject();

    const { species, stride, lift, action, speed, acting, travel } = data;
    const physics = data.physics === undefined ? undefined : trialOptions(data.physics);
    if (data.preview !== undefined) {
      if (!['physics', 'muscles'].includes(data.preview)) reject();
      validateTiming(data);
    }
    const api = this.#api;
    api.beginEdit();
    const design = data.design === undefined ? undefined : stageDesign(api, data.design);
    const keys = Array.from(data.keys, (k) => {
      if (
        !k ||
        !integer(k.joint, 80) ||
        !integer(k.step, steps) ||
        !Array.isArray(k.degrees) ||
        k.degrees.length !== 3 ||
        !k.degrees.every(Number.isFinite) ||
        (k.offset !== undefined &&
          (!Array.isArray(k.offset) ||
            k.offset.length !== 3 ||
            !k.offset.every((v) => Number.isFinite(v) && Math.abs(v) <= 2)))
      )
        reject();
      const [x, y, z] = k.offset ?? [0, 0, 0];
      if (!api.appendKey(k.joint, k.step, ...k.degrees, x, -z, y, Number(!!k.offset))) reject();
      const key = { joint: k.joint, step: k.step, degrees: [...k.degrees] };
      if (k.offset) key.offset = [...k.offset];
      if (k.falloff !== undefined) {
        if (!['smooth', 'focused', 'broad'].includes(k.falloff)) reject();
        key.falloff = k.falloff;
      }
      if (integer(k.pathCenter, steps) && k.pathCenter !== k.step) key.pathCenter = k.pathCenter;
      return key;
    });
    let muscles;
    if (data.muscles !== undefined) {
      if (!Array.isArray(data.muscles) || data.muscles.length > 32) reject();
      muscles = Array.from(data.muscles, (m) => {
        const endpoints = anchors(m);
        const params = [
          m.capacity,
          m.excitation,
          m.restLength,
          m.stiffness,
          m.damping,
          m.activationTime,
          m.onset === undefined ? 0 : m.onset,
          m.release === undefined ? 1 : m.release,
        ];
        if (
          typeof m.name !== 'string' ||
          !m.name.trim() ||
          m.name.length > 64 ||
          /[\x00-\x1f\x7f\ud800-\udfff]/u.test(m.name) ||
          !params.every(Number.isFinite) ||
          !api.appendMuscle(...endpoints, ...params)
        )
          reject();
        return decodeMuscle(m.name, [...endpoints, ...params]);
      });
    }
    const committed = api.commitEdit(
      species,
      stride,
      lift,
      action,
      Number(acting),
      physics?.condition?.point ?? 0,
      Number(!!data.plantFeet),
      probePhase,
      Number(checkFloor),
    );
    if (committed < 0) throw new PoseFitError(committed === -2);
    if (!committed) reject();
    // A freed design's text addresses can be reused by the next revision.
    if (design || this.#active?.design) this.#labels.clear();
    const take = { version: 1, species, stride, lift, action, speed, acting, travel, keys };
    if (data.plantFeet) take.plantFeet = true;
    if (design) take.design = design;
    if (physics) take.physics = physics;
    if (muscles) take.muscles = muscles;
    this.#active = structuredClone(take);
    return take;
  }

  angles(joint, phase) {
    const ptr = this.#api.angles(joint, phase);
    return [...new Float64Array(this.#api.memory.buffer, ptr, 3)];
  }

  offset(joint, phase) {
    const ptr = this.#api.offset(joint, phase);
    const [x, y, z] = new Float64Array(this.#api.memory.buffer, ptr, 3);
    return [x, z, -y || 0];
  }

  // Convert the core's (forward, left, up) to glTF's right-handed Y-up.
  sample(phase) {
    return this.#unpack(this.#api.evaluate(phase));
  }

  stance(load = 1) {
    return this.#unpack(this.#api.recordStance(load));
  }

  mocapMasses() {
    const address = this.#active && this.#api.mocapMasses(this.#active.physics?.load ?? 1);
    if (!address) throw new Error('Cannot read the active body masses.');
    const { buffer } = this.#api.memory;
    const [count] = new Float64Array(buffer, address, 1);
    if (!Number.isInteger(count) || count < 1 || count > 81) throw new Error('Invalid body point count.');
    // Do not retain a view into a reactor that can grow on the next call.
    const masses = new Float64Array(buffer, address + 8, count).slice();
    if (!masses.every((m) => Number.isFinite(m) && m > 0)) throw new Error('Invalid body mass.');
    return masses;
  }

  correctMocap(positions, anchors, seconds) {
    const { solved, ticks, normalImpulse, maxCorrection } = this.#mocap(positions, anchors, seconds, false);
    positions.set(solved);
    return { ticks, normalImpulse, maxCorrection };
  }

  guideMocap(positions, anchors) {
    return this.#mocap(positions, anchors, 0, true).solved;
  }

  #mocap(positions, anchors, seconds, guideOnly) {
    if (
      !this.#active ||
      !(positions instanceof Float32Array) ||
      !(anchors instanceof Float64Array) ||
      !Number.isFinite(seconds) ||
      (!guideOnly && seconds < 0.001) ||
      seconds > 1
    )
      throw new Error('Invalid mocap correction data.');
    const api = this.#api,
      physics = this.#active.physics ?? defaults;
    const address = api.beginMocap(physics.load, physics.friction);
    if (!address) throw new Error('Cannot prepare this rig for physics correction.');
    const [stride, contacts] = new Float64Array(api.memory.buffer, address, 2);
    const count = positions.length / stride;
    if (
      !Number.isInteger(count) ||
      count < 2 ||
      count > maxRecordingSamples ||
      anchors.length !== contacts * count
    )
      throw new Error('Invalid mocap correction data.');
    // Borrow one fixed reactor row. Only replace the input after the
    // entire shot succeeds. Reacquire the view if WASM memory grows.
    const solved = new Float32Array(positions.length);
    const stats = stride + contacts;
    let ticks = 0,
      normalImpulse = 0,
      maxCorrection = 0;
    for (let i = 0; i < count; i++) {
      let row = new Float64Array(api.memory.buffer, address, stats + 3);
      row.set(positions.subarray(i * stride, (i + 1) * stride));
      row.set(anchors.subarray(i * contacts, (i + 1) * contacts), stride);
      const ok = guideOnly ? api.guideMocap(stride, contacts) : api.stepMocap(seconds, stride, contacts);
      if (!ok)
        throw new MocapCorrectionError(
          'Physics could not correct sample ' + (i + 1) + '. Review the pose or switch off correction.',
        );
      row = new Float64Array(api.memory.buffer, address, stats + 3);
      solved.set(row.subarray(0, stride), i * stride);
      ticks += row[stats];
      normalImpulse += row[stats + 1];
      maxCorrection = Math.max(maxCorrection, row[stats + 2]);
    }
    return { solved, ticks, normalImpulse, maxCorrection };
  }

  solveRecording(data, track, onProgress) {
    const take = this.load(data);
    const fail = () => {
      throw new Error('Invalid recording data or unsupported timing.');
    };
    if (
      !track ||
      !take.physics ||
      take.keys.length ||
      take.speed !== 1 ||
      take.physics.movement !== 1 ||
      take.travel
    )
      fail();
    const { seconds, joints, rotations, jumps } = track;
    if (
      !Number.isFinite(seconds) ||
      seconds < 0.2 ||
      seconds > maxRecordingSeconds ||
      !Array.isArray(joints) ||
      !joints.length ||
      joints.length > 16 ||
      !Array.isArray(rotations) ||
      rotations.length < joints.length * 8 ||
      rotations.length % (4 * joints.length) ||
      rotations.length > maxRecordingSamples * 4 * joints.length ||
      !Array.isArray(jumps) ||
      jumps.length > maxRecordingJumps
    )
      fail();
    const api = this.#api;
    api.beginRecording(seconds);
    for (const j of joints) if (!integer(j, 80) || !api.recordJoint(j)) fail();
    for (let i = 0; i < rotations.length; i += 4) {
      const q = rotations.slice(i, i + 4);
      if (!q.every(Number.isFinite) || !api.recordRotation(...q)) fail();
    }
    for (const j of jumps) {
      if (!Number.isFinite(j?.apex) || !Number.isFinite(j?.lift) || !api.recordJump(j.apex, j.lift)) fail();
    }
    const {
      friction,
      load,
      strength,
      assisted,
      kick,
      muscleOnly,
      capacity,
      condition = healthyDrive,
    } = take.physics;
    const rig = this.stance(load);
    rig.duration = seconds;
    const count = api.solveRecording(
      friction,
      load,
      strength,
      Number(assisted),
      kick,
      Number(muscleOnly),
      capacity,
      condition.point,
      condition.channel,
      condition.scale,
      condition.responseMs,
    );
    const check = (result) => {
      if (result < 0) throw new RecordingError(-result);
    };
    check(count);
    if (count !== Math.min(maxRecordingSamples, Math.ceil(seconds * 60) + 1)) fail();
    const points = rig.joints.length + Number(!!rig.prop);
    const width = 8 + 7 * points;
    // Keep only one planning window in the reactor. Long recordings
    // retain packed display samples at single precision on the host.
    const samples = seconds > 1800 ? new Float32Array(width * count) : new Float64Array(width * count);
    const times = new Float64Array(count);
    let offset = 0;
    while (offset < count) {
      const n = api.nextWindow();
      check(n);
      if (!n || offset + n > count) fail();
      for (let i = 0; i < n; ++i) {
        const ptr = api.recordFrame(i, points);
        if (!ptr) fail();
        const frame = new Float64Array(api.memory.buffer, ptr, width + 1);
        samples.set(frame.subarray(0, width), (offset + i) * width);
        times[offset + i] = frame[width];
      }
      offset += n;
      onProgress?.(offset / count);
    }
    const peaks = Array.from(new Float64Array(api.memory.buffer, api.recordPeaks(), 8));
    const supportedLandings = peaks.pop();
    // Older reactors expose the magnitudes but only time the peak floor force.
    let trackingPeak, slipTime;
    if (api.recordPeakDetails) {
      const ptr = api.recordPeakDetails();
      if (!ptr) fail();
      const [time, point, slip] = new Float64Array(api.memory.buffer, ptr, 3);
      if (!(time >= 0 && time <= seconds && slip >= 0 && slip <= seconds && integer(point, points))) fail();
      trackingPeak = { seconds: time, point };
      slipTime = slip;
    }
    const template = take.design && this.rigTemplate(take.species);
    const roles = take.design?.bones.map((b) => template.bones[b.source]?.name ?? 'Custom');
    return {
      rig,
      count,
      width,
      samples,
      times,
      peaks,
      take,
      roles,
      supportedLandings,
      trackingPeak,
      slipTime,
    };
  }

  simulate(data, options = data?.physics ?? {}) {
    const previous = this.#active;
    try {
      return this.#trial(data, trialOptions({ ...defaults, ...options }));
    } finally {
      if (previous && previous !== this.#active) this.load(previous);
    }
  }

  #trial(
    data,
    {
      movement,
      friction,
      load,
      strength,
      assisted,
      kick,
      muscleOnly,
      capacity,
      gravity,
      condition = healthyDrive,
      cycles = 1,
    },
  ) {
    const take = this.load(data);
    validateTiming(take, movement);
    const api = this.#api;
    if (
      !api.simulateBody(
        movement,
        friction,
        load,
        strength,
        Number(assisted),
        kick,
        take.speed,
        Number(muscleOnly),
        capacity,
        condition.point,
        condition.channel,
        condition.scale,
        condition.responseMs,
        cycles,
        gravity,
      )
    )
      throw new Error(
        take.design && take.acting
          ? 'Trial rejected. Try a heavier grip branch, a lighter prop or a smaller movement.'
          : 'Trial rejected. Try a smaller adjustment or reset physics.',
      );
    const peakPtr = api.physicalFloorPeak();
    if (!peakPtr) throw new Error('Missing floor reaction peak.');
    const [forceN, tick, seconds] = new Float64Array(api.memory.buffer, peakPtr, 3);
    const floorPeak = { forceN, tick, seconds };
    let firstLimit;
    const frames = Array.from({ length: steps * cycles + 1 }, (_, i) => {
      const frame = this.#unpack(api.physicalFrame(i));
      const values = new Float64Array(api.memory.buffer, api.physicalStats(), statNames.length);
      frame.stats = {};
      for (let j = 0; j < statNames.length; j++) frame.stats[statNames[j]] = values[j];
      if (muscleOnly && i) {
        const ptr = api.physicalDrive(i);
        if (!ptr) throw new Error('Missing muscle drive sample.');
        const sample = new Float64Array(api.memory.buffer, ptr, 8 + 2 * frame.stats.routes);
        const [tick, point, channel, reason, requested, available, missed, pads] = sample;
        if (tick && !firstLimit)
          firstLimit = { tick, point, channel, reason, requested, available, missed, pads };
        // Copy off the reactor heap before the next export can allocate or reuse it.
        frame.drive = sample.slice(8);
      }
      if (take.muscles?.length) {
        const ptr = api.physicalMuscles(i);
        const samples = new Float64Array(api.memory.buffer, ptr, 1 + 6 * take.muscles.length);
        frame.muscleScale = samples[0];
        frame.muscles = take.muscles.map((_, j) => {
          const [length, rate, tension, activation, work, momentArm] = samples.subarray(1 + 6 * j, 7 + 6 * j);
          return { length, rate, tension, activation, work, momentArm };
        });
      }
      return frame;
    });
    return { frames, movement, muscleOnly, take, firstLimit, cycles, floorPeak };
  }

  experiment(kind, value) {
    if (!integer(kind, 5) || !Number.isFinite(value)) throw new Error('Invalid experiment.');
    const api = this.#api;
    const ptr = api.experimentTrace(kind, value);
    if (!ptr) throw new Error('Sample outside experiment bounds.');
    const output = new Float64Array(api.memory.buffer, ptr, 1 + 3 * (steps + 1));
    const columns = [0, 1, 2].map((j) => Array.from({ length: steps + 1 }, (_, i) => output[1 + 3 * i + j]));
    return { seconds: output[0], columns };
  }

  #unpack(ptr) {
    const api = this.#api;
    if (!ptr) throw new Error('The requested pose is outside the rig limits.');
    const mem = api.memory.buffer;
    const d = new Float64Array(mem, ptr, 9 * 81);
    const vector = (i) => new Vector3(d[i], d[i + 2], -d[i + 1]);
    const joints = [];
    for (let i = 0; i < d[0]; ++i) {
      const n = 9 * (i + 1);
      const label = d[n + 7];
      if (!this.#labels.has(label)) {
        this.#labels.set(label, this.#decoder.decode(new Uint8Array(mem, label, d[n + 8])));
      }
      joints.push({
        name: this.#labels.get(label),
        parent: d[n],
        p: vector(n + 1),
        radius: d[n + 4],
        foot: Boolean(d[n + 5]),
        planted: Boolean(d[n + 6]),
      });
    }
    const prop = d[3] ? { kind: d[3], joint: d[4], axis: vector(5), length: d[8] } : null;
    return { joints, travel: d[1], duration: d[2], prop };
  }
}
