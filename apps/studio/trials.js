import { defaults, movements, restoreVectors } from './core.js';

// One worker per request. A disposed job cannot publish into a newer take.
export class TrialPanel {
  #job;
  #change;
  #setters = {};
  #bytes;
  #publish;
  #take;
  #el;

  constructor({ el, slider, bytes, publish, take, act, change }) {
    this.#bytes = bytes;
    this.#publish = publish;
    this.#take = take;
    this.#change = (patch, grouped = false, run = true) =>
      change({ ...defaults, ...take().physics, ...patch }, grouped, run);
    this.#el = el;
    for (const [name, label, min, max, step, unit] of [
      ['friction', 'Floor friction', 0, 2, 0.05, ''],
      ['load', 'Prop mass', 0.1, 5, 0.1, '×'],
      ['strength', 'Drive strength', 0, 2, 0.05, '×'],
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
    el('movement').onchange = () => {
      this.#change({ movement: Number(el('movement').value) });
    };
    el('loaded').onchange = () => act(el('loaded').checked);
    el('assisted').onchange = () => {
      this.#change({ assisted: el('assisted').checked });
    };
    el('runTrial').onclick = () => this.run();
    el('clearTrial').onclick = () => {
      this.#change(defaults);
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
    this.#publish(null, redraw);
    this.#status('Showing the authored walk.');
    this.#el('measures').hidden = true;
    this.#el('runTrial').disabled = false;
  }

  #status(text, state = 'idle') {
    const status = this.#el('trialStatus');
    status.textContent = text;
    status.dataset.state = state;
  }

  run() {
    this.cancel();
    const el = this.#el;
    const take = this.#take();
    const options = take.physics ?? defaults;
    el('movement').value = options.movement;
    el('loaded').checked = take.acting;
    el('assisted').checked = options.assisted;
    el('load').disabled = !take.acting;
    for (const [key, set] of Object.entries(this.#setters)) set(options[key]);
    this.#status('Simulating…', 'running');
    el('runTrial').disabled = true;
    const url = URL.createObjectURL(new Blob([AF_WORKER], { type: 'text/javascript' }));
    try {
      const worker = new Worker(url);
      this.#job = { worker, url };
      const complete = ({ trial, error }) => {
        if (this.#job?.worker !== worker) return;
        this.cancel();
        if (!trial) {
          this.#status(error || 'Unable to run physics. Showing the authored walk.', 'failed');
          return;
        }
        this.#publish(restoreVectors(trial));
        el('measures').hidden = false;
      };
      worker.onmessage = (e) => complete(e.data);
      worker.onerror = worker.onmessageerror = () => complete({});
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
    this.#status(movements[movement] + ' · ' + contact, 'ready');
    el('bodyMass').textContent = mass.toFixed(1) + ' kg';
    el('bodyMass').title = 'Prop mass ' + propMass.toFixed(2) + ' kg';
    el('reaction').textContent = (force / (mass * 9.81)).toFixed(2) + ' × weight';
    el('guideForce').textContent = Math.round(guide).toLocaleString() + ' N';
    el('tracking').textContent = (error * 1000).toFixed(1) + ' mm';
    el('slip').textContent = (slip * 1000).toFixed(1) + ' mm/s';
    el('substeps').textContent =
      frame.stats.ticks + ' · ' + Math.round(frame.stats.ticks / frame.duration) + ' Hz';
  }
}
