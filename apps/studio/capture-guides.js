import { steps } from './core.js';
import { preferences } from './motion-guides.js';
import { createPoseBalance, supportHull } from './pose-balance.js';
import { rawPose, recordingIndex, recordingPose } from './recording.js';

const mint = '#61deca';
const amber = '#ffb278';
const gold = '#ffd976';

export function setupPreviewData(get, render) {
  const button = get('DataTab');
  const panel = get('DataPanel');
  function show(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', open);
  }
  button.onclick = () => {
    show(panel.hidden);
    render?.();
  };
  get('').addEventListener('close', () => show(false));
}

// Sample just the neighbourhood of the current frame, even for a day-long
// recording. Only an authored walk wraps around the ends of its timeline.
function nearby({ core, candidate, solved, index, count, step, time }, offset) {
  if (step !== undefined) {
    const i = step + offset * 6;
    if (solved) return solved.frames[i];
    return core.sample(((i + steps) % steps) / steps);
  }
  if (solved) {
    const t = time + offset * 0.05;
    if (t >= 0 && t <= solved.rig.duration) return recordingPose(solved, recordingIndex(solved, t));
  } else if (candidate) {
    const i = index + Math.round((offset * 0.05 * (count - 1)) / candidate.duration);
    if (i >= 0 && i < count && i !== index) return rawPose(candidate, i);
  }
}

export function createCapturePreview(get, render) {
  setupPreviewData(get, render);
  const canvas = get('Rig');
  const ctx = canvas.getContext('2d');
  const buttons = ['Paths', 'Weight', 'Onions'].map(get);
  const on = (key) => get(key).getAttribute('aria-pressed') === 'true';
  for (const button of buttons) {
    const id = button.dataset.tool;
    const icon = document.getElementById(id)?.querySelector('svg');
    if (icon) button.prepend(icon.cloneNode(true));
    button.onclick = () => {
      const pressed = String(button.getAttribute('aria-pressed') !== 'true');
      button.setAttribute('aria-pressed', pressed);
      preferences.set(id, pressed);
      render();
    };
  }
  return (state) => {
    for (const button of buttons) {
      const value = preferences.get(button.dataset.tool);
      if (value !== undefined && value !== button.getAttribute('aria-pressed'))
        button.setAttribute('aria-pressed', value);
    }
    const { core, front, candidate, solved, step, index, load, time } = state;
    const cycle = step !== undefined;
    const target = cycle
      ? core.sample(step / steps)
      : candidate
        ? rawPose(candidate, index)
        : core.stance(load);
    const result =
      solved && (cycle ? solved.frames[step] : recordingPose(solved, recordingIndex(solved, time)));
    const pose = result ?? target;
    const motion = cycle || !!candidate;
    get('Paths').disabled = get('Onions').disabled = !motion;
    const paths = motion && on('Paths');
    const onions = motion && on('Onions');
    const samples = new Map([[0, pose]]);
    for (let i = -4; i <= 4; i++) {
      if (!i || !(paths || (onions && Math.abs(i) === 2))) continue;
      const frame = nearby(state, i);
      if (frame) samples.set(i, frame);
    }
    // Workers return plain points. Get the rig masses from the local target,
    // then measure the displayed result including its rotated prop.
    const data = !get('DataPanel').hidden;
    const mass = (data || on('Weight')) && createPoseBalance(core, target)?.measure(pose);
    if (data) get('MassHeight').textContent = mass ? mass.y.toFixed(3) + ' m' : 'Unavailable';
    const center = on('Weight') && mass;
    const foot = center && center.clone().setY(0);
    const project = (p) => [front ? -p.z : p.x, -p.y];
    const points = [target, ...samples.values()].flatMap((p) => p.joints.map((j) => project(j.p)));
    if (center) points.push(project(center), project(foot));
    const bounds = [0, 1].map((i) => [
      Math.min(...points.map((p) => p[i])),
      Math.max(...points.map((p) => p[i])),
    ]);
    const scale = Math.min(...bounds.map(([a, b], i) => (i ? 232 : 405) / Math.max(0.01, b - a)));
    const pixel = (p) =>
      project(p).map((v, i) => (i ? 138 : 250) + scale * (v - (bounds[i][0] + bounds[i][1]) / 2));

    function stroke(color, width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    function rig(frame, color, width) {
      if (!frame) return;
      ctx.beginPath();
      for (const joint of frame.joints) {
        if (joint.parent < 0) continue;
        ctx.moveTo(...pixel(frame.joints[joint.parent].p));
        ctx.lineTo(...pixel(joint.p));
      }
      stroke(color, width);
    }
    function line(points, color, width) {
      if (!points.length) return;
      ctx.beginPath();
      ctx.moveTo(...pixel(points[0]));
      for (const p of points) ctx.lineTo(...pixel(p));
      stroke(color, width);
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.lineCap = 'round';
    if (onions) {
      rig(samples.get(-2), amber + '77', 4);
      rig(samples.get(2), mint + '77', 4);
    }
    if (paths) {
      const order = [...samples.keys()].sort((a, b) => a - b);
      pose.joints.forEach((joint, i) => {
        if (joint.foot || joint.name.endsWith(' hand'))
          line(
            order.map((k) => samples.get(k).joints[i].p),
            joint.name.startsWith('Left') ? mint : amber,
            3,
          );
      });
    }
    rig(target, '#b39aff', 5);
    rig(result, mint, 3);
    if (center) {
      // A raw one-shot pose inherits the base stance's nominal flags.
      // Only gait samples and solved frames have planned contact data.
      if (result || cycle) line(supportHull(pose), mint, 11);
      ctx.setLineDash([5, 7]);
      line([center, foot], gold, 3);
      ctx.setLineDash([]);
      line([foot], gold, 10);
      line([center], gold, 21);
      line([center], '#332f20', 10);
    }
    ctx.restore();
  };
}
