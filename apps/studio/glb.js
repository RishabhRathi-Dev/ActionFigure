import { Vector3, Quaternion, Matrix4 } from 'three';
import { rigs, steps, movements, validCycles } from './core.js';
import { recordingPose } from './recording.js';

// Pick a single roll reference over the whole clip. A per-frame choice can
// flip a bone as it crosses a principal axis, even if its tip moves smoothly.
function orientations(directions) {
  const candidates = [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 1],
    [1, -1, 1],
    [-1, 1, 1],
    [1, 1, -1],
  ];
  let best = -1,
    pole;
  for (const basis of candidates) {
    const v = new Vector3(...basis).normalize();
    const score = Math.min(...directions.map((d) => 1 - Math.abs(d.dot(v))));
    if (score > best) {
      best = score;
      pole = v;
    }
  }
  return directions.map((y) => {
    const x = new Vector3().crossVectors(y, pole).normalize();
    const z = new Vector3().crossVectors(x, y);
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)).normalize();
  });
}

export function bake(core, take, trial = null) {
  const loaded = core.load(take);
  if (
    trial &&
    (JSON.stringify(loaded) !== JSON.stringify(trial.take) ||
      !validCycles(trial.cycles, trial.movement, trial.muscleOnly) ||
      (loaded.physics && trial.cycles !== (loaded.physics.cycles ?? 1)) ||
      trial.frames.length !== steps * trial.cycles + 1)
  )
    throw new Error('Run physics again after editing the take.');
  const frames = trial?.frames ?? Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
  return encode(loaded, frames, trial, false);
}

export function bakeRecording(sequence) {
  const frames = Array.from({ length: sequence.count }, (_, i) => recordingPose(sequence, i));
  return encode(sequence.take, frames, null, true);
}

function encode(take, frames, trial, recording) {
  const intervals = frames.length - 1;
  const rig = frames[0];
  const seconds = trial ? rig.duration : rig.duration / take.speed;
  const nodes = rig.joints.map((j) => ({ name: j.name }));
  if (rig.prop) nodes.push({ name: 'Prop ' + rigs[take.species][1], extras: { length: rig.prop.length } });
  const blocks = [],
    bufferViews = [],
    accessors = [];
  let byteLength = 0;
  function store(samples, type, bounds = {}) {
    const values = new Float32Array(samples.flat());
    if (!values.every(Number.isFinite)) throw new Error('Non-finite animation sample.');
    blocks.push(new Uint8Array(values.buffer));
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: values.byteLength });
    byteLength += values.byteLength;
    const id = accessors.length;
    accessors.push({ bufferView: id, count: samples.length, componentType: 5126, type, ...bounds });
    return id;
  }

  const times = store(
    frames.map((_, i) => (i * seconds) / intervals),
    'SCALAR',
    { min: [0], max: [Math.fround(seconds)] },
  );
  const samplers = [],
    channels = [],
    world = [];
  nodes.forEach((node, index) => {
    const prop = index === rig.joints.length;
    const parent = prop ? rig.prop.joint : rig.joints[index].parent;
    if (parent >= 0) (nodes[parent].children ??= []).push(index);
    const offsets = frames.map((frame, t) => {
      if (prop) return new Vector3();
      const p = frame.joints[index].p.clone();
      if (parent >= 0) p.sub(frame.joints[parent].p);
      else if (take.travel) p.x += (frame.travel * t) / intervals;
      return p;
    });
    world[index] =
      parent < 0
        ? frames.map(() => new Quaternion())
        : orientations(prop ? frames.map((f) => f.prop.axis) : offsets.map((p) => p.clone().normalize()));
    const positions = [],
      rotations = [];
    let previous;
    frames.forEach((_, t) => {
      const inverse = parent < 0 ? new Quaternion() : world[parent][t].clone().invert();
      positions.push(offsets[t].applyQuaternion(inverse).toArray());
      const q = inverse.multiply(world[index][t]).normalize();
      if (previous && previous.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      rotations.push(q.toArray());
      previous = q;
    });
    node.translation = positions[0];
    node.rotation = rotations[0];
    for (const [path, samples, type] of [
      ['translation', positions, 'VEC3'],
      ['rotation', rotations, 'VEC4'],
    ]) {
      channels.push({ sampler: samplers.length, target: { node: index, path } });
      samplers.push({ input: times, output: store(samples, type), interpolation: 'LINEAR' });
    }
  });

  const label = recording
    ? 'Capture · Physics'
    : trial
      ? movements[trial.movement] + ' · Physics'
      : take.acting
        ? rigs[take.species][2]
        : 'Walk';
  const name = (take.design?.name ?? rigs[take.species][0]) + ' · ' + label;
  const json = {
    asset: { version: '2.0', generator: 'ActionFigure Studio' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    buffers: [{ byteLength }],
    bufferViews,
    accessors,
    animations: [{ name, channels, samplers }],
  };
  if (take.design) {
    const { size, grip, bones } = take.design;
    json.asset.extras = {
      actionFigureRig: {
        species: take.species,
        size,
        grip,
        radii: bones.map((b) => b.radius),
        sources: bones.map((b) => b.source),
      },
    };
  }
  if (recording) (json.asset.extras ??= {}).actionFigureCapture = { version: 1, loop: false };
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(encoded.length / 4) * 4;
  const result = new Uint8Array(28 + padded + byteLength);
  const view = new DataView(result.buffer);
  const put = (at, value) => view.setUint32(at, value, true);
  put(0, 0x46546c67);
  put(4, 2);
  put(8, result.length);
  put(12, padded);
  put(16, 0x4e4f534a);
  result.fill(32, 20, 20 + padded);
  result.set(encoded, 20);
  put(20 + padded, byteLength);
  put(24 + padded, 0x004e4942);
  let cursor = 28 + padded;
  for (const block of blocks) {
    result.set(block, cursor);
    cursor += block.length;
  }
  return result;
}
