// Studio has a single preview clock. The inspector's fine slider and
// transport presets change wall-clock playback only, independently of
// authored speed, the solver's sample interval and the export clock.
const presets = [
  [0.25, '¼×'],
  [0.5, '½×'],
  [1, '1×'],
  [2, '2×'],
];

export function bindPlaybackRate(el) {
  const slider = el('clipSpeed');
  const output = slider.closest('label').querySelector('output');
  const container = document.createElement('div');
  container.id = 'playbackRate';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Preview speed');
  const help = 'Changes playback only. Export timing stays the same.';
  const button = () => {
    const node = document.createElement('button');
    node.type = 'button';
    container.append(node);
    return node;
  };
  const buttons = presets.map(([rate, label]) => {
    const node = button();
    node.textContent = label;
    node.dataset.rate = rate;
    node.setAttribute('aria-label', 'Preview at ' + rate + '× speed');
    node.title = 'Preview at ' + rate + '× · ' + help;
    node.onclick = () => setRate(rate);
    return node;
  });
  // A single cycling control fits beside the frame counter on phones.
  const cycle = button();
  cycle.id = 'cycleRate';
  cycle.title = 'Tap to cycle preview speeds · ' + help;
  cycle.onclick = () => {
    const index = presets.findIndex(([rate]) => rate === slider.valueAsNumber);
    setRate(index < 0 ? 1 : presets[(index + presets.length - 1) % presets.length][0]);
  };
  const custom = document.createElement('span');
  container.append(custom);
  el('counter').before(container);

  function setRate(rate) {
    slider.valueAsNumber = rate;
    show();
  }
  function show() {
    const rate = slider.valueAsNumber;
    const level = (rate - Number(slider.min)) / (Number(slider.max) - Number(slider.min));
    slider.style.setProperty('--value', 100 * level + '%');
    output.textContent = rate.toFixed(2) + '×';
    const preset = presets.find(([value]) => value === rate);
    for (const node of buttons) node.setAttribute('aria-pressed', Number(node.dataset.rate) === rate);
    custom.hidden = !!preset;
    custom.textContent = cycle.textContent = preset?.[1] ?? rate + '×';
    cycle.setAttribute('aria-label', 'Preview speed ' + rate + '×. Tap to change.');
    cycle.classList.toggle('adjusted', rate !== 1);
  }
  slider.oninput = show;
  show();
  return () => slider.valueAsNumber;
}
