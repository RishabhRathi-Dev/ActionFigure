import { Core, fresh, rigs } from './core.js';
import { miniature } from './icons.js';
import { createBoneSelection } from './bone-selection.js';

// Driver indices keep their identity when optional branches are stripped.
// Runtime indices are dense. Remap every dependent channel in one transaction.
export function prune(take, remove) {
  const { design } = take;
  const map = [];
  const bones = [];
  design.bones.forEach((bone, i) => {
    map[i] = -1;
    if (remove(bone, i) || (bone.parent >= 0 && map[bone.parent] < 0)) return;
    map[i] = bones.length;
    bones.push({ ...bone, parent: bone.parent < 0 ? -1 : map[bone.parent] });
  });
  const remap = (id) => {
    if (id === -1) return id;
    if (map[id] === -1 || map[id] === undefined)
      throw new Error('Remove keys, drive settings or muscle attachments on this branch first.');
    return map[id];
  };
  const result = {
    ...take,
    keys: take.keys.map((k) => ({ ...k, joint: remap(k.joint) })),
    design: { ...design, bones, grip: map[design.grip] < 0 ? 2 : map[design.grip] },
  };
  if (take.muscles)
    result.muscles = take.muscles.map((m) => {
      const copy = { ...m };
      for (const key of ['origin', 'insertion', 'guide'])
        copy[key] = { ...m[key], joint: remap(m[key].joint) };
      return copy;
    });
  const local = take.physics?.condition;
  if (local) {
    const point = local.point === map.length ? bones.length : remap(local.point);
    result.physics = { ...take.physics, condition: { ...local, point } };
  }
  return result;
}

// The optional payload always occupies the last particle after all bones.
export function afterAppend(take, design) {
  const result = { ...take, design };
  const local = take.physics?.condition;
  if (take.acting && local && local.point === take.design.bones.length) {
    result.physics = { ...take.physics, condition: { ...local, point: design.bones.length } };
  }
  return result;
}

export function newSkeleton(core, species, name, bare) {
  const design = { ...core.rigTemplate(species), name };
  const take = { ...fresh(species), design };
  return bare ? prune(take, (b) => !core.sourceRole(species, b.source)) : take;
}

export function createDesigner({
  modifiers = (e) => e,
  el,
  core,
  bytes,
  states,
  active,
  choose,
  commit,
  notify,
  exitPanel,
  redraw,
  pose,
}) {
  const selection = createBoneSelection();
  let selected = selection.reset(2);
  let topology, editing;
  const preview = new Core(bytes);
  const take = () => active().take;
  const open = () => !el('designer').hidden;
  const role = (b) => core.sourceRole(take().species, b.source);
  const list = el('boneList');
  const nameError = 'Use a unique, short name without quotes, commas or leading punctuation.';
  const labelOK = (name) =>
    name &&
    !/^[=+@ -]|[,"\x00-\x1f\x7f]/.test(name) &&
    !/^(Prop centre|Prop Sword|Prop Fish|Prop Stone|Prop Grass|Prop Tree)$/.test(name) &&
    new TextEncoder().encode(name).length <= 48;
  const select = (id, i) => {
    el(id).value = String(i);
  };
  function pick(i, scroll = true, event) {
    if (!open()) return false;
    const { bones } = take().design;
    if (!bones[i]) return false;
    const next = selection.pick(bones, i, event);
    if (next >= 0) selected = next;
    showSelection(scroll);
    return true;
  }
  function showSelection(scroll) {
    const { bones } = take().design;
    const i = selected;
    const indices = selection.indices;
    const empty = indices.length === 0;
    const group = indices.length > 1;
    for (const [k, button] of Array.from(list.children).entries()) {
      button.setAttribute('aria-pressed', selection.has(k));
      if (k === selection.active) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    if (scroll && !empty) list.children[i]?.scrollIntoView({ block: 'nearest' });
    const bone = bones[i],
      free = bone.source < 0,
      required = !!role(bone);
    const heading = free ? 'Custom bone' : required ? 'Locomotion frame' : 'Animated branch';
    const hint =
      role(bone) === 2
        ? 'This chain places the feet. Choose the hip, shoulder or torso to attach a branch.'
        : required
          ? 'The template keeps this joint connected for balance. You can extend it and edit its mass.'
          : free
            ? 'The offset sets the rest direction. Add pose keys to animate the branch.'
            : 'Length changes move all the children with this bone. The template drives its swing.';
    el('boneRole').textContent = empty
      ? 'No bones selected'
      : group
        ? indices.length + ' bones selected'
        : heading;
    el('boneNote').textContent = empty
      ? 'Pick a bone in the figure or the structure list.'
      : group
        ? 'Mass and radius apply to each selected bone. Select one bone to edit its structure.'
        : hint;
    select('boneName', empty ? '' : bone.name);
    el('boneName').disabled = empty || group;
    for (const [id, key] of [
      ['boneMass', 'mass'],
      ['boneRadius', 'radius'],
    ]) {
      const mixed = indices.some((k) => bones[k][key] !== bone[key]);
      const field = el(id);
      field.value = empty || mixed ? '' : bone[key];
      field.placeholder = mixed ? 'Mixed' : '';
      field.disabled = empty;
    }
    select('boneLength', bone.scale);
    el('boneLengthRow').hidden = empty || group || required || free;
    el('boneOffset').hidden = empty || group || !free;
    ['boneX', 'boneY', 'boneZ'].forEach((id, k) => select(id, bone.offset[k]));
    const parent = el('boneParent');
    parent.replaceChildren(
      ...bones.flatMap((b, k) => (k < i && (!free || role(b) !== 2) ? [new Option(b.name, k)] : [])),
    );
    if (!i) parent.add(new Option('World', -1));
    parent.value = empty ? '' : bone.parent;
    parent.disabled = empty || group || !free;
    el('addBone').disabled = empty || group || role(bone) === 2 || bones.length >= 80;
    el('removeBone').disabled = empty || group || required;
    el('mirrorBone').disabled = empty || group || !free || bones.length >= 80;
    el('poseBone').disabled = empty;
    el('poseBone').textContent = group ? 'Pose ' + indices.length + ' bones →' : 'Pose this bone →';
    el('designError').textContent = '';
    redraw();
  }
  function refresh() {
    const t = take(),
      d = t.design;
    const options = states.slice(rigs.length).map((s, i) => new Option(s.take.design.name, i + rigs.length));
    el('rigCount').textContent = String(states.length).padStart(2, '0');
    el('myRigs').hidden = !options.length;
    el('myRig').replaceChildren(new Option('My rigs', ''), ...options);
    el('myRig').firstChild.disabled = true;
    el('myRig').value = d ? states.indexOf(active()) : '';
    el('editRig').hidden = !d;
    if (!open() || !d) return;
    const { bones } = d;
    // Names, sizes and masses are editable without changing joint IDs.
    // A reparent, removal or undo can invalidate a path or renumber it.
    const nextTopology = JSON.stringify(bones.map(({ parent, source }) => [parent, source]));
    if (topology !== nextTopology) {
      // Direct edits choose the new child or surviving parent. On undo
      // the old index may now refer to an entirely different branch.
      selected = selection.reset(editing && bones[selected] ? selected : 2);
      topology = nextTopology;
    }
    select('designName', d.name);
    select('designSize', d.size);
    el('boneCount').textContent = bones.length + ' / 80';
    el('rigSummary').textContent = rigs[t.species][0] + ' gait · ' + rigs[t.species][1];
    el('designMass').textContent = bones.reduce((kg, b) => kg + b.mass, 0).toFixed(2) + ' kg';
    el('designGrip').replaceChildren(
      ...bones.flatMap((b, i) => (role(b) === 2 ? [] : [new Option(b.name, i)])),
    );
    select('designGrip', d.grip);
    const depth = [];
    list.replaceChildren(
      ...bones.map((b, i) => {
        const button = document.createElement('button');
        button.textContent = b.name;
        button.title = b.name + (b.source === -1 ? ' · Custom' : '');
        button.className = b.source === -1 ? 'free' : '';
        depth[i] = i === 0 ? 0 : depth[b.parent] + 1;
        button.style.paddingLeft = Math.min(8, depth[i]) * 9 + 6 + 'px';
        button.onclick = (event) => pick(i, false, modifiers(event));
        return button;
      }),
    );
    showSelection(true);
  }
  function toggle(show, render = true) {
    if (show === open()) return;
    if (show) {
      if (!take().design) return;
      if (!el('reviewPane').hidden) el('closeReview').click();
      exitPanel();
    }
    el('boneTree').hidden = el('designer').hidden = !show;
    el('library').hidden = el('inspector').hidden = show;
    el('reviewTab').disabled = show;
    el('viewfoot').firstElementChild.lastChild.textContent = show
      ? 'Click to select · Shift toggles bones · Ctrl or ⌘ selects a chain'
      : 'Drag a bone to pose  ·  Drag empty space to orbit  ·  Scroll to zoom';
    if (show) refresh();
    else if (render) redraw();
  }
  function edit(mutator) {
    const d = structuredClone(take().design);
    const previous = selected;
    try {
      const next = mutator(d, d.bones[selected]) ?? { ...take(), design: d };
      if (JSON.stringify(next) === JSON.stringify(take())) {
        refresh();
        return;
      }
      editing = true;
      if (!commit(next))
        throw new Error(
          'Could not apply this change. Check the rig limits and any protected poses or reference.',
        );
    } catch (error) {
      selected = previous;
      refresh();
      el('designError').textContent = error.message;
    } finally {
      editing = false;
    }
  }
  function input(id, apply) {
    const field = el(id);
    field.onchange = () =>
      edit((d, b) => {
        if (!field.checkValidity() || !field.value.trim())
          throw new Error('Enter a value in the allowed range.');
        apply(d, b, field.type === 'text' ? field.value.trim() : Number(field.value));
      });
  }
  input('designName', (d, b, v) => {
    if (!labelOK(v)) throw new Error(nameError);
    d.name = v;
  });
  input('designSize', (d, b, v) => {
    d.size = v;
  });
  input('designGrip', (d, b, v) => {
    d.grip = v;
  });
  input('boneName', (d, b, v) => {
    if (!labelOK(v) || d.bones.some((other) => other !== b && other.name === v)) throw new Error(nameError);
    b.name = v;
  });
  for (const [id, key] of [
    ['boneMass', 'mass'],
    ['boneRadius', 'radius'],
    ['boneParent', 'parent'],
    ['boneLength', 'scale'],
  ])
    input(id, (d, b, v) => {
      if (key === 'mass' || key === 'radius') {
        for (const index of selection.indices) d.bones[index][key] = v;
      } else b[key] = v;
    });
  ['boneX', 'boneY', 'boneZ'].forEach((id, k) =>
    input(id, (_, b, v) => {
      b.offset[k] = v;
      const length = Math.hypot(...b.offset);
      if (length < 0.005 || length > 5)
        throw new Error('Choose an offset with a length of 0.005 to 5 metres.');
    }),
  );
  function append(mirror) {
    edit((d, b) => {
      const parent = mirror ? b.parent : selected;
      let id = 1;
      const label = mirror ? 'Mirror ' : 'Bone ';
      while (d.bones.some((b) => b.name === label + id)) ++id;
      const [x, y, z] = b.offset;
      if (mirror && y === 0)
        throw new Error('Change the Left offset first so the mirrored bone is distinct.');
      selected = d.bones.length;
      d.bones.push(
        mirror
          ? { ...b, name: label + id, offset: [x, -y, z] }
          : {
              name: label + id,
              parent,
              source: -1,
              offset: [0, 0, Math.min(1, Math.max(0.1, b.radius * 2))],
              radius: Math.max(0.005, b.radius * 0.4),
              mass: Math.max(0.005, b.mass * 0.04),
              scale: 1,
            },
      );
      return afterAppend(take(), d);
    });
  }
  el('addBone').onclick = () => append(false);
  el('mirrorBone').onclick = () => append(true);
  el('removeBone').onclick = () =>
    edit((d, b) => {
      const cut = selected;
      const next = prune(take(), (_, i) => i === cut);
      selected = b.parent;
      if (next.design.bones.length < d.bones.length - 1)
        notify('Branch removed. Undo restores all its children.');
      if (d.bones[d.grip].name !== next.design.bones[next.design.grip].name)
        notify('The removed grip moved to the chest.');
      return next;
    });
  el('poseBone').onclick = () => {
    toggle(false);
    pose(selected, selection.indices);
  };
  el('editRig').onclick = () => {
    selected = selection.reset(2);
    toggle(true);
  };
  el('finishRig').onclick = () => toggle(false);
  el('myRig').onchange = () => choose(Number(el('myRig').value));
  const modal = el('newRig');
  const base = el('newRigBase');
  base.replaceChildren(...rigs.map(([name, prop], i) => new Option(name + ' · ' + prop, i)));
  function createTake(name) {
    if (el('rigStart').value === 'copy') {
      const clone = structuredClone(take());
      delete clone.review;
      clone.design ??= core.rigTemplate(clone.species);
      clone.design.name = name;
      return clone;
    }
    return newSkeleton(core, Number(base.value), name, el('rigStart').value === 'frame');
  }
  function sketch() {
    const bare = el('rigStart').value === 'frame';
    const copy = el('rigStart').value === 'copy';
    base.disabled = copy;
    if (copy) base.value = take().species;
    const t = createTake('Preview');
    preview.load(t);
    el('rigSketch').innerHTML = miniature(preview.sample(0.05));
    el('rigStartHint').textContent =
      t.design.bones.length +
      ' joints · ' +
      (copy
        ? 'Copies your current structure, keys, muscles and trial settings. The original keeps its review history.'
        : bare
          ? 'The legs and torso supply the gait. Add branches and choose where the prop attaches.'
          : 'Keep the animated branches, adjust proportions or add your own bones.');
  }
  el('createRig').onclick = () => {
    el('newRigName').value = 'My rig ' + (states.length - rigs.length + 1);
    el('createError').textContent = '';
    base.value = take().species;
    el('rigStart').value = 'full';
    sketch();
    modal.showModal();
    el('newRigName').select();
  };
  el('cancelRig').onclick = () => modal.close();
  base.onchange = el('rigStart').onchange = sketch;
  el('newRigForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const t = createTake(el('newRigName').value.trim());
      if (!labelOK(t.design.name)) throw new Error(nameError);
      preview.load(t);
      choose(t.species, t, 'new');
      modal.close();
      selected = selection.reset(2);
      toggle(true);
    } catch (error) {
      el('createError').textContent = error.message;
    }
  };
  return {
    refresh,
    pick,
    stepChain(grow) {
      if (selection.step(take().design.bones, grow)) {
        selected = selection.active;
        showSelection(true);
      }
    },
    open,
    selected: () => selected,
    indices: () => selection.indices,
    close: (render) => toggle(false, render),
  };
}
