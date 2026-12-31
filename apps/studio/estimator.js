// Estimates are transient. Only Apply enters the same undo history as a capacity edit.
const example = { massKg: 0.106, fibreM: 0.1, pennationDeg: 0, stressPa: 300000 };
const display = (value) => (value > 0 && value < 0.01 ? value.toExponential(2) : value.toFixed(2));

export function createEstimator({ el, getCore, apply }) {
  const fields = [
    ['estimateMass', 'massKg', 1],
    ['estimateFibre', 'fibreM', 1000],
    ['estimatePennation', 'pennationDeg', 1],
    ['estimateStress', 'stressPa', 0.001],
  ];
  let cached, selected, source, draft;
  let applying = false;

  function profile(species) {
    // A rebuild can change the available landmarks without changing species.
    // Retain only the current design, including a missing example set.
    if (cached?.species !== species || cached.design !== getCore().activeDesign) {
      let data;
      try {
        data = getCore().anatomy(species);
      } catch (error) {
        if (!getCore().activeDesign) throw error;
      }
      cached = { species, design: getCore().activeDesign, data };
    }
    return cached.data;
  }

  function evaluate() {
    const result = getCore().estimateMuscle(draft);
    el('estimateArea').textContent = result ? display(result.areaM2 * 1e4) + ' cm²' : '—';
    el('estimateForce').textContent = result ? display(result.forceN) + ' N' : '—';
    el('estimateApply').disabled = !result;
    el('estimateError').hidden = !!result;
    if (!result) {
      const invalid = fields.find(([id]) => !el(id).validity.valid);
      el('estimateError').textContent = invalid
        ? el(invalid[0]).validationMessage
        : draft.pennationDeg >= 90
          ? 'Pennation must be below 90°.'
          : draft.massKg <= 0 || draft.stressPa <= 0
            ? 'Mass and stress must be positive.'
            : 'Choose inputs that produce a force above 0 and up to 100,000 N.';
    }
    return result;
  }

  function reset() {
    // Preserve full precision for untouched fields even when the input displays rounded values.
    draft = { ...source };
    for (const [id, key, factor] of fields) el(id).value = Number((draft[key] * factor).toPrecision(8));
    evaluate();
  }

  function bind(species, muscle) {
    if (!muscle || muscle === selected) return;
    selected = muscle;
    el('estimateCurrent').textContent = display(muscle.capacity) + ' N';
    if (applying) return;
    const { muscles, inputs } = profile(species) ?? { muscles: [], inputs: [] };
    const region = muscles.findIndex((item) => item.name === muscle.name);
    source = inputs[region] ?? example;
    el('estimateSource').textContent =
      region < 0 ? 'Generic example for a custom pull' : 'Example for ' + muscle.name;
    reset();
  }

  for (const [id, key, factor] of fields) {
    const field = el(id);
    field.oninput = () => {
      draft[key] = field.valueAsNumber / factor;
      evaluate();
    };
    field.onkeydown = (event) => {
      if (event.key === 'Escape') reset();
    };
  }
  el('estimateReset').onclick = reset;
  el('estimateApply').onclick = () => {
    const result = evaluate();
    if (!result || result.forceN === selected.capacity) return;
    applying = true;
    try {
      apply(result.forceN);
    } finally {
      applying = false;
    }
  };
  return { profile, bind };
}
