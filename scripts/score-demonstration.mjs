import { readFile } from 'node:fs/promises';

const delta = ([x, y], [u, v]) => [x - u, y - v];
const distance = (a, b) => Math.hypot(...delta(a, b));
const torso = ([hip, left, right]) => distance(hip, [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]);

// Landmark slots follow the order of the corresponding annotation file.
// These indices are specific to the unarmed, unedited Human skeleton.
const layouts = new Map([
  [
    'dance',
    {
      joints: [0, 8, 17, 10, 19, 5, 14],
      sites: [3, 4, 5, 6],
      rays: [
        [1, 3],
        [2, 4],
        [0, 5],
        [0, 6],
      ],
      supports: [
        [6, 0, 19],
        [5, 18, 30],
      ],
      scale: (row) => torso(row) + Math.max(distance(row[0], row[5]), distance(row[0], row[6])),
      sensitivity: torso,
    },
  ],
  [
    'flip',
    {
      joints: [3, 8, 10, 4, 5],
      sites: [1, 2, 3, 4],
      rays: [[0, 1]],
      scale: ([hip, shoulder, , knee, ankle]) =>
        distance(shoulder, hip) + distance(hip, knee) + distance(knee, ankle),
    },
  ],
]);

for (const [tag, layout] of layouts) {
  const file = new URL('../fixtures/video/' + tag + '.json', import.meta.url);
  const { hz, frames } = JSON.parse(await readFile(file, 'utf8'));
  layout.hz = hz;
  layout.rows = frames.map((row) =>
    row.map((points) =>
      layout.joints.map((_, j) => {
        const x = points[2 * j],
          y = points[2 * j + 1];
        if (x === null && y === null) return null;
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid demonstration point');
        return [x, y];
      }),
    ),
  );
}

function project({ hz, rows, joints }, sequence) {
  const { count, track, times, rig, take } = sequence;
  const positions = track?.positions;
  const duration = times?.[count - 1];
  const stride = 24 * 3;
  if (
    !Number.isInteger(count) ||
    count <= rows.length ||
    times?.length !== count ||
    !Number.isFinite(duration) ||
    Math.abs(duration - rows.length / hz) > 0.001 ||
    count !== Math.ceil((30 * rows.length) / hz) + 1 ||
    positions?.length !== count * stride ||
    (take && (take.species !== 0 || take.design || take.acting)) ||
    rig?.prop ||
    (rig && rig.joints?.length !== 24)
  )
    throw Error('Expected a complete 30 Hz unarmed Human capture');
  const dt = duration / (count - 1);
  for (let i = 0; i < count; i++)
    if (!(Math.abs(times[i] - i * dt) < 1e-6)) throw Error('Non-uniform demonstration clock');
  for (const value of positions) if (!Number.isFinite(value)) throw Error('Invalid demonstration pose');
  // The flip is captured once per exposure. For the oversampled GIF,
  // select the nearest pose to each exposure centre. Never use the
  // extra end sample, shift a sequence to reduce error, or time-warp it.
  const phase = hz === 30 ? 0 : 0.5;
  return rows.map((_, i) => {
    const sample = Math.round((i + phase) / (hz * dt));
    if (sample >= count - 1) throw Error('Missing demonstration exposure');
    return joints.map((j) => {
      const k = sample * stride + 3 * j;
      return [positions[k], -positions[k + 1]];
    });
  });
}

function mean(values) {
  const v = values.reduce((acc, x) => acc + x, 0) / values.length;
  if (!Number.isFinite(v)) throw Error('No valid demonstration measurements');
  return v;
}

function normalize(frames, scale, visible) {
  const sizes = frames
    .filter((_, i) => visible[i])
    .map(scale)
    .sort((a, b) => a - b);
  const n = sizes.length;
  const median = (sizes[(n - 1) >> 1] + sizes[n >> 1]) / 2;
  if (!(median > 0 && Number.isFinite(median))) throw Error('Invalid demonstration scale');
  return frames.map((row) => row.map((point) => point && point.map((x) => x / median)));
}

function heading([x, y], [u, v]) {
  if (!(Math.hypot(x, y) > 0 && Math.hypot(u, v) > 0)) throw Error('Undefined projected heading');
  // Directed circular distance, including the ±180 degree seam.
  return (Math.atan2(Math.abs(x * v - y * u), x * u + y * v) * 180) / Math.PI;
}

function plant(frames, [joint, first, last]) {
  const hold = frames.slice(first, last + 1).map((row) => row[joint]);
  const centre = [0, 1].map((k) => mean(hold.map((p) => p[k])));
  return Math.sqrt(mean(hold.map((p) => distance(p, centre) ** 2)));
}

function compare({ sites, rays, supports }, source, seq, visible) {
  const pose = [],
    global = [],
    travel = [],
    change = [],
    angle = [];
  for (let i = 0; i < source.length; i++) {
    const a = source[i],
      b = seq[i],
      seen = visible[i];
    const relative = (joint, pa, pb) => distance(delta(a[joint], pa), delta(b[joint], pb));
    if (seen[0]) travel.push(relative(0, source[0][0], seq[0][0]));
    for (const j of sites) {
      if (!seen[j]) continue;
      if (seen[0]) pose.push(relative(j, a[0], b[0]));
      global.push(relative(j, source[0][0], seq[0][0]));
      if (i && visible[i - 1][j]) change.push(relative(j, source[i - 1][j], seq[i - 1][j]));
    }
    for (const [j, k] of rays)
      if (seen[j] && seen[k]) angle.push(heading(delta(a[k], a[j]), delta(b[k], b[j])));
  }
  const result = {
    pose: mean(pose),
    global: mean(global),
    travel: mean(travel),
    change: mean(change),
    angle: mean(angle),
  };
  // Fixed exposure windows in the annotated flip. Use the very same
  // whole-shot length and starting hip as the overall error, including
  // the repeated image. Never align the tuck separately.
  if (!supports) {
    const window = (a, b) => mean(global.slice(a * sites.length, (b + 1) * sites.length));
    result.air = window(18, 33);
    result.tuck = window(25, 31);
    const knee = ([hip, , , knee, ankle]) => heading(delta(hip, knee), delta(ankle, knee));
    result.flexion = mean(source.slice(25, 32).map((row, j) => Math.abs(knee(row) - knee(seq[j + 25]))));
  }
  if (supports) result.plant = mean(supports.map((hold) => plant(seq, hold)));
  return {
    result,
    counts: {
      pose: pose.length,
      global: global.length,
      travel: travel.length,
      change: change.length,
      angle: angle.length,
    },
  };
}

// Pixel-space trajectories, each normalized once over the entire clip.
// Pose removes instantaneous pelvis travel. Global removes just the
// initial translation. Change compares displacements over one exposure.
export function scoreDemonstration(tag, sequence) {
  const layout = layouts.get(tag);
  if (!layout) throw Error('Unknown demonstration');
  const { rows, scale, sensitivity } = layout;
  const measured = project(layout, sequence);
  // Mask by annotation, never by model confidence or fit quality.
  const visible = rows.map(([human, result]) => human.map((p, j) => !!(p && result[j])));
  const complete = visible.map((row) => row.every(Boolean));
  const banks = [rows.map(([a]) => a), rows.map(([, b]) => b), measured];
  function score(length) {
    const [source, reference, studio] = banks.map((seq) => normalize(seq, length, complete));
    const { result: cascadeur, counts } = compare(layout, source, reference, visible);
    return { cascadeur, studio: compare(layout, source, studio, visible).result, counts };
  }
  const result = score(scale);
  if (sensitivity) {
    const alternate = score(sensitivity);
    for (const key of ['cascadeur', 'studio']) {
      const { pose, global, travel } = alternate[key];
      result[key].sensitivity = { pose, global, travel };
    }
  }
  return result;
}
