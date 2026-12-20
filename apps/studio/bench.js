import { steps } from './core.js';

const scenarios = [
  {
    title: 'Catch',
    parameter: 'Left palm gap',
    input: [0, 5, 0.05, 3],
    unit: 'mm',
    cursor: 30,
    note: 'A 3 kg bar falls onto two palms. Lower the left palm to see how each impact changes the load split and bar spin.',
    traces: [
      ['Left impulse', 'N·s'],
      ['Right impulse', 'N·s'],
      ['Bar spin', 'rad/s'],
    ],
  },
  {
    title: 'Door',
    parameter: 'Capacity retained',
    input: [0, 100, 1, 50],
    unit: '%',
    cursor: 72,
    note: 'A hand presses a latched door. Its capacity changes at 1.4 s. The second hand starts to help at 1.6 s.',
    traces: [
      ['First hand', 'N'],
      ['Second hand', 'N'],
      ['Requested force', 'N'],
    ],
  },
  {
    title: 'Reach',
    parameter: 'Payload',
    input: [0, 3, 0.05, 1],
    unit: 'kg',
    cursor: 96,
    note: 'A loaded arm reaches and holds. The shoulder limit drops at 1.2 s. Compare the joint demand with the available torque.',
    traces: [
      ['Shoulder demand', 'N·m'],
      ['Shoulder limit', 'N·m'],
      ['Elbow demand', 'N·m'],
    ],
  },
  {
    title: 'Strap',
    parameter: 'Peak extension',
    input: [10, 60, 0.5, 25],
    unit: 'mm',
    cursor: 60,
    note: 'Stretch and unload a yielding strap. Permanent deformation changes the return path. Pull to 45 mm to break the strap.',
    traces: [
      ['Tension', 'N'],
      ['Permanent set', 'mm'],
      ['Extension', 'mm'],
    ],
  },
  {
    title: 'Cape',
    parameter: 'Wind speed',
    input: [0, 10, 0.1, 4],
    unit: 'm/s',
    cursor: 60,
    note: 'A hanging panel swings about its top edge. The wind stops after half a second. The moving panel still feels air resistance.',
    traces: [
      ['Swing angle', '°'],
      ['Air force · X', 'N'],
      ['Angular velocity', 'rad/s'],
    ],
  },
];

export function createBench(core, el, download, pause) {
  const dial = el('parameter'),
    scrub = el('moment'),
    plots = el('graphs');
  let selected = 0,
    trace,
    graphs;
  const fill = (input) =>
    input.style.setProperty('--value', (100 * (input.value - input.min)) / (input.max - input.min) + '%');
  function scrubTo(index) {
    scrub.value = index;
    fill(scrub);
    const t = (trace.seconds * index) / steps;
    el('instant').textContent = trace.seconds < 0.01 ? (1000 * t).toFixed(3) + ' ms' : t.toFixed(3) + ' s';
    for (const [i, graph] of graphs.entries()) {
      const value = trace.columns[i][index];
      graph.result.textContent = value.toFixed(3) + ' ' + scenarios[selected].traces[i][1];
      graph.cursor.style.left = (100 * index) / steps + '%';
      graph.dot.style.top = graph.height(value) + '%';
    }
  }
  function update() {
    const s = scenarios[selected];
    fill(dial);
    el('parameterValue').textContent = dial.value + ' ' + s.unit;
    trace = core.experiment(selected, Number(dial.value));
    graphs = trace.columns.map((values, i) => {
      const low = Math.min(0, ...values);
      const span = Math.max(0, ...values) - low || 1;
      const height = (v) => 92 - ((v - low) / span) * 84;
      const path = values.map((v, k) => (k ? 'L' : 'M') + k * 5 + ' ' + height(v).toFixed(4)).join(' ');
      const box = document.createElement('div');
      box.className = 'trace';
      const zero = height(0);
      const color = ['var(--mint)', 'var(--gold)', 'var(--violet)'][i];
      box.style.setProperty('--curve', color);
      box.innerHTML =
        '<div><span></span><strong></strong></div><div class="plot"><svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M0 ' +
        zero +
        ' H600" stroke="#646878" stroke-dasharray="4 5"/>' +
        '<path d="' +
        path +
        '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><i><b></b></i></div>';
      box.querySelector('span').textContent = s.traces[i][0];
      return {
        box,
        height,
        result: box.querySelector('strong'),
        cursor: box.querySelector('i'),
        dot: box.querySelector('b'),
      };
    });
    plots.replaceChildren(...graphs.map((g) => g.box));
    scrubTo(Number(scrub.value));
  }
  function select(i) {
    selected = i;
    const s = scenarios[i];
    for (const [k, button] of [...el('cases').children].entries())
      button.setAttribute('aria-pressed', k === i);
    const [min, max, step, value] = s.input;
    Object.assign(dial, { min, max, step, value });
    scrub.value = s.cursor;
    el('parameterName').textContent = s.parameter;
    el('caseNote').textContent = s.note;
    update();
  }
  scenarios.forEach((s, i) => {
    const b = document.createElement('button');
    b.textContent = s.title;
    b.onclick = () => select(i);
    el('cases').append(b);
  });
  el('experiments').onclick = () => {
    pause();
    select(selected);
    el('bench').showModal();
  };
  el('dismissBench').onclick = () => el('bench').close();
  el('caseReset').onclick = () => select(selected);
  dial.oninput = update;
  scrub.oninput = () => scrubTo(Number(scrub.value));
  plots.onpointerdown = (e) => {
    const plot = e.target.closest('.plot');
    if (!plot) return;
    const { left, width } = plot.getBoundingClientRect();
    scrubTo(Math.max(0, Math.min(steps, Math.round(((e.clientX - left) / width) * steps))));
  };
  el('traceExport').onclick = () => {
    const s = scenarios[selected];
    const rows = [
      [
        'seconds',
        s.parameter + ' (' + s.unit + ')',
        ...s.traces.map(([label, unit]) => label + ' (' + unit + ')'),
      ],
    ];
    for (let i = 0; i <= steps; i++)
      rows.push([(trace.seconds * i) / steps, dial.value, ...trace.columns.map((col) => col[i])]);
    download(
      s.title.toLowerCase() + '-trace.csv',
      new Blob([rows.map((row) => row.join(',')).join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }),
    );
  };
}
