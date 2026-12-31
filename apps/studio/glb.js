import { Vector3, Quaternion, Matrix4 } from 'three';
import { rigs, steps, movements, validCycles } from './core.js';
import { maxRecordingSamples, maxRecordingSeconds } from './recording-limits.js';
import { trackedPose } from './tracked-preview.js';

// Keep a single roll reference over the whole clip. Choosing it per frame
// can flip a bone as it crosses a principal axis.
const poles = [
  [0, 0, 1],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, -1],
].map((v) => new Vector3(...v).normalize());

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
  return encode(loaded, frames[0], frames.length, trial, (i, parent, t, v) => {
    const frame = frames[t];
    if (i === frame.joints.length) return v.copy(frame.prop.axis);
    v.copy(frame.joints[i].p);
    if (parent >= 0) v.sub(frame.joints[parent].p);
    else if (loaded.travel) v.x += (frame.travel * t) / (frames.length - 1);
    return v;
  });
}

export function checkRecording({ take, rig, count, times }) {
  const nodes = rig.joints.length + Number(!!rig.prop);
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > maxRecordingSamples ||
    !Number.isFinite(rig.duration) ||
    !(rig.duration > 0 && rig.duration <= maxRecordingSeconds) ||
    nodes < 2 ||
    nodes > 81 ||
    take.speed !== 1 ||
    take.travel
  )
    throw new Error('Invalid recording length or layout.');

  // Check the clock at glTF precision. Saving two distinct double times
  // at the same float32 instant would drop a key during host playback.
  if (
    times !== undefined &&
    (times.length !== count || times[0] !== 0 || Math.fround(times[count - 1]) !== Math.fround(rig.duration))
  )
    throw new Error('Invalid recording timeline.');
  let previous = -1;
  for (let i = 0; i < count; ++i) {
    const t = times === undefined ? (i * rig.duration) / (count - 1) : times[i];
    if (!Number.isFinite(t) || Math.fround(t) - previous < 0.0001)
      throw new Error('Recording keys need distinct increasing times.');
    previous = Math.fround(t);
  }
}

// Both AFVM and GLB keep the same bounded, zero-based support keys. World
// coordinates are metres. Only the five measured fields may leave Studio.
export function checkedLanding(value, count) {
  if (value === undefined) return;
  const { first, last, height, edge, direction } = value ?? {};
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    !(first >= 0 && first < last && last < count) ||
    !Number.isFinite(height) ||
    height < 0 ||
    height > 0.4 ||
    !Number.isFinite(edge) ||
    Math.abs(edge) > 1000 ||
    (direction !== 1 && direction !== -1)
  )
    throw new Error('Invalid video landing level.');
  return { first, last, height, edge, direction };
}

export function bakeRecording(sequence) {
  checkRecording(sequence);
  const { take, rig, count, width, samples, times } = sequence;
  const nodes = rig.joints.length + Number(!!rig.prop);
  if (width !== 8 + 7 * nodes || samples?.length !== count * width)
    throw new Error('Invalid recording length or layout.');

  // The solver owns a packed frame-major array. Read just the solved
  // positions, including the prop centre, without materializing poses.
  const origin = new Vector3();
  return encode(
    take,
    rig,
    count,
    null,
    (i, parent, t, v) => {
      const start = t * width + 8;
      v.fromArray(samples, start + i * 7);
      if (parent >= 0) v.sub(origin.fromArray(samples, start + parent * 7));
      return v;
    },
    { times },
  );
}

// The encoder visits all bones of a frame together. Reuse that one pose
// rather than allocating a second, solver-sized buffer for tracked clips.
export function bakeTracked(sequence) {
  if (!sequence?.tracked) throw new Error('Expected tracked poses.');
  checkRecording(sequence);
  const { take, rig, count, times } = sequence;
  const landing = sequence.sourceMotion ? checkedLanding(sequence.landing, count) : undefined;
  let pose,
    last = -1;
  return encode(
    take,
    rig,
    count,
    null,
    (i, parent, t, v) => {
      if (t !== last) {
        pose = trackedPose(sequence, t);
        last = t;
      }
      if (i === pose.joints.length) return v.copy(pose.prop.axis);
      v.copy(pose.joints[i].p);
      if (parent >= 0) v.sub(pose.joints[parent].p);
      return v;
    },
    { times, tracked: true, sourceMotion: sequence.sourceMotion, landing },
  );
}

function encode(take, rig, count, trial, offset, recording = null) {
  const intervals = count - 1;
  const seconds = trial ? rig.duration : rig.duration / take.speed;
  const nodes = rig.joints.map((j) => ({ name: j.name }));
  if (rig.prop) nodes.push({ name: 'Prop ' + rigs[take.species][1], extras: { length: rig.prop.length } });
  const bufferViews = [],
    accessors = [],
    samplers = [],
    channels = [];
  let byteLength = 0;
  function reserve(type, width, bounds = {}) {
    const size = count * width * 4;
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: size });
    byteLength += size;
    const id = accessors.length;
    accessors.push({ bufferView: id, count, componentType: 5126, type, ...bounds });
    return id;
  }
  const times = reserve('SCALAR', 1, { min: [0], max: [Math.fround(seconds)] });
  const tracks = nodes.map((node, i) => {
    const prop = i === rig.joints.length;
    const parent = prop ? rig.prop.joint : rig.joints[i].parent;
    if (!Number.isInteger(parent) || (i === 0 ? parent !== -1 : parent < 0 || parent >= i))
      throw new Error('Invalid animation hierarchy.');
    if (parent >= 0) (nodes[parent].children ??= []).push(i);
    node.translation = [];
    node.rotation = [];
    const position = byteLength / 4;
    for (const [path, type, width] of [
      ['translation', 'VEC3', 3],
      ['rotation', 'VEC4', 4],
    ]) {
      channels.push({ sampler: samplers.length, target: { node: i, path } });
      samplers.push({ input: times, output: reserve(type, width), interpolation: 'LINEAR' });
    }
    return {
      parent,
      prop,
      position,
      rotation: position + count * 3,
      world: new Quaternion(),
      previous: new Quaternion(),
      scores: poles.map(() => 1),
      pole: 0,
    };
  });

  // Two linear passes use scratch space proportional to the number of
  // joints. No per-key objects, flattened arrays or variadic reductions.
  const v = new Vector3(),
    x = new Vector3(),
    y = new Vector3(),
    z = new Vector3();
  const basis = new Matrix4(),
    inverse = new Quaternion();
  for (let t = 0; t < count; ++t) {
    for (let i = 1; i < tracks.length; ++i) {
      const { parent, prop, scores } = tracks[i];
      offset(i, parent, t, y);
      if (!prop || recording) y.normalize();
      for (let k = 0; k < poles.length; ++k) scores[k] = Math.min(scores[k], 1 - Math.abs(y.dot(poles[k])));
    }
  }
  for (const track of tracks)
    for (let k = 1; k < poles.length; ++k) if (track.scores[k] > track.scores[track.pole]) track.pole = k;

  function writeFrame(t, output) {
    for (let i = 0; i < tracks.length; ++i) {
      const track = tracks[i];
      const { parent, prop, world, previous } = track;
      offset(i, parent, t, v);
      if (parent < 0) {
        inverse.identity();
      } else {
        y.copy(v);
        if (!prop || recording) y.normalize();
        x.crossVectors(y, poles[track.pole]);
        if (!(x.lengthSq() > 1e-20)) throw new Error('Invalid animation bone direction.');
        x.normalize();
        z.crossVectors(x, y);
        world.setFromRotationMatrix(basis.makeBasis(x, y, z)).normalize();
        inverse.copy(tracks[parent].world).invert();
        if (prop) v.set(0, 0, 0);
        else v.applyQuaternion(inverse);
      }
      const q = inverse.multiply(world).normalize();
      if (t && previous.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      if (output) {
        v.toArray(output, track.position + 3 * t);
        q.toArray(output, track.rotation + 4 * t);
        previous.copy(q);
      } else {
        v.toArray(nodes[i].translation);
        q.toArray(nodes[i].rotation);
      }
    }
  }
  // Serialize defaults before allocating the one final, aligned GLB.
  writeFrame(0, null);
  const label = recording
    ? recording.sourceMotion
      ? 'Video motion'
      : recording.tracked
        ? 'Tracked poses'
        : 'Capture · Physics'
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
  // Godot and Blender require exactly two fields on the capture marker.
  // The baked root already includes the world height, so export no mesh.
  if (recording?.landing) json.asset.extras.actionFigureLanding = recording.landing;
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
  const output = new Float32Array(result.buffer, 28 + padded);
  for (let t = 0; t < count; ++t) {
    output[t] = recording?.times?.[t] ?? (t * seconds) / intervals;
    writeFrame(t, output);
  }
  if (!output.every(Number.isFinite)) throw new Error('Non-finite animation sample.');
  return result;
}
