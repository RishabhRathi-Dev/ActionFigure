import { defaultSecondary, secondaryBones } from './secondary-settings.js';
import { createBoneSelection, modifiesSelection } from './bone-selection.js';

const svg = (name) => document.createElementNS('http://www.w3.org/2000/svg', name);

// The main editor, recording player and graph use one set of projected
// handles. Editing the stiffness does not create a rotation key.
export function secondaryControls(tools, layer, button, idFor, redraw, toolbar) {
  const panel = document.createElement('div');
  panel.className = 'secondaryPanel';
  panel.id = idFor('secondaryPanel');
  panel.hidden = true;
  panel.innerHTML = `
    <div class="springHeader">
      <button data-id="Prev" aria-label="Previous bone">‹</button>
      <strong data-id="Name"></strong>
      <button data-id="Next" aria-label="Next bone">›</button>
      <button data-id="Close" title="Hide bone controls" aria-label="Hide bone controls">×</button>
    </div>
    <div class="springMode">
      <button data-id="Hard" title="Follow the parent rigidly">Hard</button>
      <button data-id="Soft" title="Flex with momentum">Soft</button>
      <button data-id="Chain" aria-pressed="false" title="Apply hard or soft to the whole chain">Chain</button>
    </div>
    <label>Amount<input data-id="Strength" type="range" min="0" max="100"><output></output></label>
    <label>Damping<input data-id="Damping" type="range" min="0" max="100"><output></output></label>`;
  const ui = {};
  for (const el of panel.querySelectorAll('[data-id]')) {
    ui[el.dataset.id] = el;
    el.id = idFor('secondary' + el.dataset.id);
  }
  tools.after(panel);
  const group = svg('g');
  group.classList.add('secondaryBones');
  layer.append(group);
  let emit,
    read,
    profile,
    rig,
    bones = [],
    selected,
    chain = false,
    prior,
    visible = false;
  const active = () => visible && !!profile && bones.length > 0;
  const pressed = (target, state) => target.setAttribute('aria-pressed', state);
  const selection = createBoneSelection();
  let poseBones = [];
  const same = (b) =>
    selection.has(b.joint) ||
    (chain && bones.some((other) => other.root === b.root && selection.has(other.joint)));
  function refresh() {
    panel.hidden = !active();
    group.toggleAttribute('hidden', panel.hidden);
    button.setAttribute('aria-expanded', active());
    pressed(button, !!profile);
    if (!active()) return;
    const members = bones.filter(same);
    toolbar.show(
      selection.indices,
      rig.joints,
      () => {
        chain = false;
        choose(selected);
      },
      (grow) => {
        if (!selection.step(rig.joints, grow, (i) => bones.some((b) => b.joint === i))) return;
        chain = false;
        selected = bones.find((b) => b.joint === selection.active);
        refresh();
      },
    );
    ui.Name.textContent = !members.length
      ? 'Pick a bone'
      : members.length > 1
        ? members.length + ' bones'
        : selected.name;
    ui.Name.title = members.map((b) => b.name).join(', ');
    const overrides = new Map(profile.bones.map((b) => [b.joint, b.softness]));
    for (const b of bones) {
      b.soft = (overrides.get(b.joint) ?? b.softness) > 0;
      b.mark.classList.toggle('soft', b.soft);
      b.mark.classList.toggle('selected', same(b));
    }
    for (const choice of ['Hard', 'Soft']) {
      ui[choice].disabled = !members.length;
      pressed(ui[choice], !!members.length && members.every((b) => b.soft === (choice === 'Soft')));
    }
    pressed(ui.Chain, chain);
    ui.Chain.disabled = !selection.size || !bones.some((b) => b !== selected && b.root === selected.root);
    for (const key of ['Strength', 'Damping']) {
      ui[key].value = Math.round(profile[key.toLowerCase()] * 100);
      ui[key].oninput();
    }
  }
  function choose(b, event) {
    if (modifiesSelection(event)) chain = false;
    selection.pick(rig.joints, b.joint, event);
    selection.restore(
      rig.joints,
      selection.indices.filter((i) => bones.some((b) => b.joint === i)),
    );
    selected = bones.find((item) => item.joint === selection.active) ?? b;
    if (!bones.some((other) => other !== b && other.root === b.root)) chain = false;
    refresh();
  }
  function fromPose() {
    if (poseBones.length < 2) return;
    const list = poseBones.filter((i) => bones.some((b) => b.joint === i));
    if (!list.length) return;
    selection.restore(rig.joints, list);
    selected = bones.find((b) => b.joint === selection.active);
    chain = false;
  }
  function set(source, value, focus, indices) {
    poseBones = indices;
    const fresh = source.rig !== rig;
    const next = read ? read() : value;
    if (fresh) {
      const old = selected;
      const list = secondaryBones(source);
      rig = source.rig;
      if (
        !list.length ||
        list.length !== bones.length ||
        list.some(
          (b, i) =>
            b.joint !== bones[i].joint ||
            b.root !== bones[i].root ||
            b.role !== bones[i].role ||
            b.name !== bones[i].name,
        )
      ) {
        group.replaceChildren();
        chain = false;
        prior = null;
        bones = list.map((b) => {
          const mark = svg('g');
          const link = svg('path');
          const dot = svg('circle');
          dot.setAttribute('r', '5');
          dot.dataset.joint = b.joint;
          const title = svg('title');
          title.textContent = b.name;
          dot.append(title);
          mark.append(link, dot);
          group.append(mark);
          const item = { ...b, mark, link, dot };
          dot.onpointerdown = (e) => {
            e.preventDefault();
            choose(item, toolbar.modifiers(e));
          };
          return item;
        });
        selected =
          bones.find((b) => b.joint === focus) ??
          bones.find((b) => b.role === old?.role && b.name === old.name) ??
          bones.find((b) => b.role === 'Trunk 1') ??
          bones.find((b) => b.role === 'Tail 1') ??
          bones.find((b) => b.role === 'Custom') ??
          bones[0];
        selection.reset(selected?.joint);
      }
    }
    button.disabled = !bones.length && !next;
    button.title = !bones.length
      ? next
        ? 'No free secondary bones on this rig. Click to turn off follow-through.'
        : 'This rig has no free secondary bones.'
      : next
        ? 'Secondary motion on · Click to adjust or turn off'
        : 'Follow-through for tails, trunks, hands and custom bones';
    if (fresh || next !== profile) {
      if (next && !profile) fromPose();
      profile = next;
      if (profile) prior = profile;
      refresh();
    }
  }
  function open(focus) {
    visible = true;
    if (bones.length) {
      if (focus !== undefined) choose(bones.find((b) => b.joint === focus) ?? selected);
      fromPose();
      refresh();
    }
    redraw();
  }
  button.setAttribute('aria-controls', panel.id);
  button.onclick = () => {
    if (profile && !visible && bones.length) return open();
    visible = !profile;
    emit?.(profile ? null : (prior ?? defaultSecondary()), selected?.joint);
  };
  ui.Close.onclick = () => {
    visible = false;
    refresh();
    redraw();
  };
  for (const [key, step] of [
    ['Prev', -1],
    ['Next', 1],
  ])
    ui[key].onclick = () => choose(bones[(bones.indexOf(selected) + step + bones.length) % bones.length]);
  ui.Chain.onclick = () => {
    chain = !chain;
    refresh();
  };
  for (const [key, softness] of [
    ['Hard', 0],
    ['Soft', 1],
  ])
    ui[key].onclick = () => {
      const values = new Map(profile.bones.map((b) => [b.joint, b.softness]));
      for (const b of bones.filter(same)) values.set(b.joint, softness);
      emit(
        { ...profile, bones: Array.from(values, ([joint, softness]) => ({ joint, softness })) },
        selected.joint,
      );
    };
  for (const key of ['Strength', 'Damping']) {
    const input = ui[key];
    input.oninput = () => {
      input.nextElementSibling.textContent = input.value + '%';
      input.style.setProperty('--value', input.value + '%');
    };
    input.onchange = () =>
      emit({ ...profile, [key.toLowerCase()]: input.valueAsNumber / 100 }, selected.joint);
  }
  function draw(pose, project, dx) {
    if (!active()) return;
    for (const { mark, link, dot, joint } of bones) {
      const end = pose.joints[joint];
      const a = project(pose.joints[end.parent].p, dx),
        b = project(end.p, dx);
      mark.toggleAttribute('hidden', !a || !b);
      if (!a || !b) continue;
      link.setAttribute('d', 'M' + a.x + ',' + a.y + 'L' + b.x + ',' + b.y);
      dot.setAttribute('cx', b.x);
      dot.setAttribute('cy', b.y);
    }
  }
  return {
    set,
    draw,
    open,
    active,
    bind(fn, getter) {
      emit = fn;
      read = getter;
    },
    close() {
      visible = false;
      prior = null;
      profile = null;
      rig = null;
      refresh();
    },
  };
}
