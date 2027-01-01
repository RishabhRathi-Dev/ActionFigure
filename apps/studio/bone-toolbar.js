// Touch equivalents of Shift and Ctrl. Both switches can stay on for
// adding a path. A physical modifier takes precedence over either latch.
export function createBoneToolbar(tools, idFor) {
  const bar = document.createElement('div');
  bar.className = 'boneSelection';
  bar.hidden = true;
  bar.id = idFor('boneSelection');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Bone selection');
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  bar.append(status);
  function button(id, title, path) {
    const node = document.createElement('button');
    node.id = idFor(id);
    node.title = title;
    node.setAttribute('aria-label', title);
    node.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
    bar.append(node);
    return node;
  }
  const editPaths = button(
    'editPaths',
    'Edit motion paths · Drag a trail to pose, click to seek. Turn off to scrub.',
    'M4 16 16 4l4 4L8 20H4z M13 7l4 4 M13 20h7',
  );
  editPaths.hidden = true;
  editPaths.setAttribute('aria-pressed', 'true');
  const timePaths = button(
    'timePaths',
    'Edit timing and spacing · Slide a dot along a bone or gold weight trail. Auto physics updates balance and foot plants as you drag.',
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  );
  timePaths.hidden = true;
  timePaths.setAttribute('aria-pressed', 'false');
  const add = button(
    'boneToggle',
    'Toggle individual bones · Shift-click',
    'M4 6h10v14H4z M8 3h9v5 M14 13h8 M18 9v8',
  );
  const chain = button(
    'boneChain',
    'Ctrl-click selects a path · Ctrl + wheel grows or shrinks it · Turn on for wheel alone',
    'M6 15l4-6m5-1 3 4M3 18a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0M9 6a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0M16 15a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0',
  );
  const solo = button('boneSolo', 'Keep only the active bone', 'M6 6l12 12M18 6 6 18');
  tools.after(bar);
  let collapse,
    resize,
    count = 0,
    signature;
  const pressed = (b) => b.getAttribute('aria-pressed') === 'true';
  const latched = () => pressed(add) || pressed(chain);
  function refresh() {
    const empty = !count && !latched();
    bar.hidden = empty && timePaths.hidden;
    add.hidden = chain.hidden = empty;
    solo.hidden = count < 2 && !latched();
  }
  function release() {
    const wasOn = latched();
    for (const b of [add, chain]) b.setAttribute('aria-pressed', 'false');
    refresh();
    return wasOn;
  }
  release();
  for (const b of [add, chain])
    b.onclick = () => {
      b.setAttribute('aria-pressed', !pressed(b));
      refresh();
    };
  function dismiss() {
    const many = count > 1;
    const wasOn = release();
    if (many) collapse?.();
    return many || wasOn;
  }
  solo.onclick = dismiss;
  // Accumulate small, continuous trackpad deltas. One wheel detent should
  // always advance a single joint, regardless of browser scroll settings.
  let lastWheel = -Infinity,
    distance = 0;
  function wheel(e) {
    if (
      !count ||
      !resize ||
      !e.deltaY ||
      e.buttons ||
      e.altKey ||
      !(e.ctrlKey || e.metaKey || pressed(chain) || chain.contains(e.target))
    )
      return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.timeStamp - lastWheel > 180 || distance * e.deltaY < 0) distance = 0;
    lastWheel = e.timeStamp;
    distance += e.deltaY;
    if (e.deltaMode === 0 && Math.abs(distance) < 32) return;
    distance = 0;
    resize(e.deltaY < 0);
  }
  function bindWheel(node) {
    node.addEventListener('wheel', wheel, { capture: true, passive: false });
  }
  bindWheel(bar);
  function show(indices, joints, keep, step) {
    collapse = keep;
    resize = step;
    const names = indices.map((i) => joints[i].name);
    const next = names.join('\0');
    if (signature === next) return;
    signature = next;
    count = indices.length;
    const label = count > 1 ? count + ' selected · ' + joints[indices.at(-1)].name : '';
    if (status.textContent !== label) status.textContent = label;
    status.hidden = count < 2;
    status.dataset.count = count;
    status.title = count > 1 ? names.join(', ') : '';
    refresh();
  }
  return {
    editPaths,
    timePaths,
    // Weight can expose the clock without a bone selection. Keep the
    // selection controls tucked away until there is a bone to edit.
    showClock(visible) {
      if (timePaths.hidden === !visible) return;
      timePaths.hidden = !visible;
      refresh();
    },
    show,
    release,
    dismiss,
    bindWheel,
    clear() {
      count = 0;
      timePaths.hidden = true;
      signature = undefined;
      resize = collapse = null;
      release();
    },
    modifiers(e) {
      if (!e || e.ctrlKey || e.metaKey || e.shiftKey || !latched()) return e;
      return { shiftKey: pressed(add), ctrlKey: pressed(chain) };
    },
  };
}
