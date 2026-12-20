import { defaults, movements, restoreVectors, maxWalkCycles, steps } from './core.js';
import { createDriveMonitor } from './drive.js';

// One worker per request. A disposed job cannot publish into a newer take.
export class TrialPanel {
  #job;
  #change;
  #setters = {};
  #bytes;
  #publish;
  #take;
  #el;
  #monitor;
  #joints;

  constructor({ el, slider, bytes, publish, take, act, change, download, seek, joints }) {
    this.#bytes = bytes;
    this.#publish = publish;
    this.#take = take;
    this.#change = (patch, grouped = false, run = true) => {
      const options = { ...defaults, ...take().physics, ...patch };
      if (options.movement !== 0 || !options.muscleOnly) delete options.cycles;
      if (options.movement !== 0) options.gravity = defaults.gravity;
      return change(options, grouped, run);
    };
    this.#el = el;
    this.#joints = joints;
    this.#monitor = createDriveMonitor({ el, slider, download, seek, change: this.#change });
    for (const [name, label, min, max, step, unit] of [
      ['gravity', 'Gravity', 0, 30, 0.01, ' m/s²'],
      ['friction', 'Floor friction', 0, 2, 0.05, ''],
      ['load', 'Prop mass', 0.1, 5, 0.1, '×'],
      ['strength', 'Drive strength', 0, 2, 0.05, '×'],
      ['capacity', 'Tension scale', 0, 2, 0.05, '×'],
      ['kick', 'Lateral kick', -0.3, 0.3, 0.01, ' m/s'],
    ]) {
      const set = slider(
        'dynamics',
        name,
        label,
        min,
        max,
        step,
        (n) => n.toFixed(2) + unit,
        (value, grouped) => {
          set(value);
          const changed = this.#change({ [name]: value }, grouped, false);
          this.#status('Run trial to apply changes.');
          return changed;
        },
      );
      this.#setters[name] = set;
    }
    for (let cycles = 1; cycles <= maxWalkCycles; ++cycles) {
      const label = cycles === 1 ? '1 walk cycle' : cycles + ' continuous cycles';
      el('walkCycles').add(new Option(label, cycles));
    }
    el('walkCycles').onchange = () => this.#change({ cycles: Number(el('walkCycles').value) });
    el('movement').onchange = () => {
      this.#change({ movement: Number(el('movement').value) });
    };
    el('loaded').onchange = () => act(el('loaded').checked);
    el('driveMode').onchange = () => {
      const mode = el('driveMode').value;
      this.#change({
        assisted: mode === 'guided',
        muscleOnly: mode === 'muscles',
        capacity: 1,
        condition: undefined,
      });
    };
    el('runTrial').onclick = () => this.run();
    el('clearTrial').onclick = () => {
      this.#change({ ...defaults, condition: undefined });
    };
  }

  // When the take is changing, the caller rebuilds the matching scene.
  // Never render new core data into the previous rig's mesh hierarchy.
  cancel(redraw = true) {
    if (this.#job) {
      this.#job.worker.terminate();
      URL.revokeObjectURL(this.#job.url);
      this.#job = undefined;
    }
    this.#monitor.clear();
    this.#publish(null, redraw);
    this.#status('Showing the authored walk.');
    this.#el('measures').hidden = true;
    this.#el('driveReadout').hidden = true;
    this.#el('runTrial').disabled = false;
  }

  #status(text, state = 'idle') {
    const status = this.#el('trialStatus');
    status.textContent = text;
    status.dataset.state = state;
  }

  run(solved = null) {
    this.cancel();
    const el = this.#el;
    const take = this.#take();
    const options = take.physics ?? defaults;
    el('movement').value = options.movement;
    el('walkCycles').hidden = !options.muscleOnly || options.movement !== 0;
    el('walkCycles').value = options.cycles ?? 1;
    el('loaded').checked = take.acting;
    el('driveMode').value = options.muscleOnly ? 'muscles' : options.assisted ? 'guided' : 'motors';
    el('capacity').closest('label').hidden = !options.muscleOnly;
    el('load').disabled = !take.acting;
    el('gravity').disabled = options.movement !== 0;
    for (const [key, set] of Object.entries(this.#setters)) set(options[key]);
    this.#status('Simulating…', 'running');
    el('runTrial').disabled = true;
    const complete = ({ trial, error }) => {
      this.cancel();
      if (options.muscleOnly) this.#monitor.bind(take, this.#joints());
      if (!trial) {
        this.#status(error || 'Unable to run physics. Showing the authored walk.', 'failed');
        return;
      }
      if (trial.muscleOnly) this.#monitor.complete(trial);
      const { forceN, tick, seconds } = trial.floorPeak;
      el('floorPeak').textContent = forceN.toFixed(1) + ' N';
      el('floorAt').textContent = tick ? tick + ' · ' + seconds.toFixed(4) + ' s' : '—';
      this.#publish(restoreVectors(trial));
      el('measures').hidden = false;
      el('driveReadout').hidden = !trial.muscleOnly;
    };
    // A capture can hand over its already validated, unmodified trial.
    if (solved) return complete({ trial: solved });
    const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
    try {
      const worker = new Worker(url);
      this.#job = { worker, url };
      const finish = (data) => {
        if (this.#job?.worker === worker) complete(data);
      };
      worker.onmessage = (e) => finish(e.data);
      worker.onerror = worker.onmessageerror = () => finish({});
      worker.postMessage({ take, options, bytes: this.#bytes });
    } catch {
      URL.revokeObjectURL(url);
      this.cancel();
      this.#status('Physics worker unavailable in this browser.', 'failed');
    }
  }

  show(frame, movement, index) {
    const el = this.#el;
    const { mass, propMass, force, guide, error, slip } = frame.stats;
    const pads = frame.joints.filter((j) => j.planted).length;
    const contact = !index
      ? 'Initial state'
      : force === 0
        ? 'Airborne'
        : pads
          ? pads + (pads === 1 ? ' pad' : ' pads') + ' loaded'
          : 'Body contact';
    const cycles = this.#take().physics?.cycles ?? 1;
    const cycle = cycles > 1 ? ' ' + Math.min(cycles, 1 + Math.floor(index / steps)) + '/' + cycles : '';
    this.#status(movements[movement] + cycle + ' · ' + contact, 'ready');
    if (this.#take().physics?.muscleOnly) {
      this.#monitor.show(frame);
      const { peakTension, peakActivation, saturated, routes, locomotorWork, motorWork } = frame.stats;
      el('peakTension').textContent = peakTension.toFixed(1) + ' N';
      el('peakActivation').textContent = (peakActivation * 100).toFixed(1) + '%';
      el('saturation').textContent = index ? saturated + ' / ' + routes : '—';
      el('saturation').dataset.limited = saturated > 0;
      el('locomotorWork').textContent = locomotorWork.toFixed(3) + ' J';
      el('motorWork').textContent = motorWork.toFixed(3) + ' J';
    }
    el('bodyMass').textContent = mass.toFixed(1) + ' kg';
    el('bodyMass').title = 'Prop mass ' + propMass.toFixed(2) + ' kg';
    el('reaction').textContent =
      this.#take().physics?.gravity === 0
        ? force.toFixed(1) + ' N'
        : (force / (mass * (this.#take().physics?.gravity ?? 9.81))).toFixed(2) + ' × weight';
    el('guideForce').textContent = Math.round(guide).toLocaleString() + ' N';
    el('tracking').textContent = (error * 1000).toFixed(1) + ' mm';
    el('slip').textContent = (slip * 1000).toFixed(1) + ' mm/s';
    el('substeps').textContent =
      frame.stats.ticks + ' · ' + Math.round(frame.stats.ticks / frame.duration) + ' Hz';
  }
}
