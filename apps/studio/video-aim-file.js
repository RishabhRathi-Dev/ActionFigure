// Store absolute media times, not take indices. A mark can follow a
// split or a different rig without carrying images or detector data.
const format = 'ActionFigure weapon marks';
const limit = 20000;
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.0005;

export function saveAim(frames, video, bytes) {
  const marks = [];
  for (const f of frames)
    if (Number.isFinite(f?.weaponAngle)) {
      if (marks.length >= limit) throw new Error('Split this take to save up to 20,000 marks at once.');
      marks.push([f.time, f.weaponAngle]);
    }
  if (!marks.length) throw new Error('Shift-click the tip in the video to mark a direction first.');
  const { videoWidth: width, videoHeight: height, duration } = video;
  return new Blob([JSON.stringify({ format, version: 1, width, height, duration, bytes, marks })], {
    type: 'application/json',
  });
}

// Validate the entire file before changing any pose. Keep current edits.
// Do not move a mark to a nearby frame when the sample rate changes.
export async function readAim(file, frames, video, bytes) {
  if (file.size > 2 * 1024 * 1024) throw new Error('Weapon mark files must be under 2 MB.');
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Invalid weapon mark file.');
  }
  if (
    data?.format !== format ||
    data.version !== 1 ||
    !Array.isArray(data.marks) ||
    !data.marks.length ||
    data.marks.length > limit
  )
    throw new Error('Choose an ActionFigure weapon mark file.');
  if (
    data.bytes !== bytes ||
    data.width !== video.videoWidth ||
    data.height !== video.videoHeight ||
    !near(data.duration, video.duration)
  )
    throw new Error('These marks belong to a different video.');
  const changes = [];
  let cursor = 0,
    last = -1;
  for (const row of data.marks) {
    if (
      !Array.isArray(row) ||
      row.length !== 2 ||
      !row.every(Number.isFinite) ||
      row[0] < 0 ||
      row[0] > video.duration + 0.0005 ||
      row[0] - last < 0.001 ||
      Math.abs(row[1]) > 180
    )
      throw new Error('Invalid weapon mark or duplicate sample time.');
    const [time, angle] = row;
    last = time;
    if (!frames.length || time < frames[0].time - 0.0005 || time > frames.at(-1).time + 0.0005) continue;
    while (cursor < frames.length && frames[cursor].time < time - 0.0005) cursor++;
    const frame = frames[cursor];
    if (!near(frame?.time, time))
      throw new Error('The sample times differ. Track the same range and rate, then load the marks.');
    if (!Number.isFinite(frame.weaponAngle)) changes.push([cursor, angle]);
  }
  return changes;
}
