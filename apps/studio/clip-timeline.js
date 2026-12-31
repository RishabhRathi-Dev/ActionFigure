// This timeline is indexed by recorded samples, including the final one.
// Do not allocate a frame, a DOM node or a tick per recorded sample.
export function createClipTimeline(el, { select, move, seek }) {
  const ticks = el('ticks');
  const tracks = el('tracks');
  const scrub = el('scrub');
  const lane = document.createElement('div');
  lane.className = 'lane';
  lane.innerHTML = '<span><b></b>Pose keys</span><div></div>';
  const bar = lane.lastChild;
  let end, drag;
  const left = (i) => (100 * i) / end + '%';
  function open(last) {
    end = last;
    scrub.dataset.clipSteps = last;
    scrub.setAttribute('aria-valuemax', last);
    delete ticks.dataset.span;
    ticks.replaceChildren();
    el('timelineLabel').textContent = 'Sample';
    el('intervalCount').textContent = last + 1;
    const divisions = Math.min(last, last < 1000 ? 8 : 5);
    for (let i = 0; i <= divisions; ++i) {
      const tick = document.createElement('span');
      const step = Math.round((i * last) / divisions);
      tick.textContent = step + 1;
      tick.style.left = left(step);
      ticks.append(tick);
    }
    tracks.replaceChildren(lane);
  }
  function draw(keys, joints, selected, selection) {
    const ordered = keys.slice().sort((a, b) => Number(a.joint === selected) - Number(b.joint === selected));
    bar.replaceChildren(
      ...ordered.map((key) => {
        const button = document.createElement('button');
        button.className = 'clipPoint';
        button.style.left = left(key.step);
        button.setAttribute('aria-pressed', String(selection.has(key.joint)));
        if (selected === key.joint) button.setAttribute('aria-current', 'true');
        button.title = joints[key.joint].name + ' · sample ' + (key.step + 1) + ' · Drag to move';
        button.setAttribute('aria-label', button.title);
        button.onclick = (event) => {
          if (!event.detail) select(key);
        };
        button.onpointerdown = (event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          bar.setPointerCapture(event.pointerId);
          drag = {
            key,
            id: event.pointerId,
            step: key.step,
            start: event.clientX,
            copy: event.ctrlKey || event.metaKey,
            all: event.shiftKey,
          };
          select(key);
        };
        return button;
      }),
    );
  }
  bar.onpointermove = (e) => {
    if (e.pointerId !== drag?.id) return;
    const delta = Math.round(((e.clientX - drag.start) * end) / Math.max(1, bar.clientWidth));
    const step = Math.min(end, Math.max(0, drag.key.step + delta));
    if (drag.step !== step) seek(step);
    drag.step = step;
  };
  bar.onpointerup = (e) => {
    if (e.pointerId === drag?.id && drag.step !== drag.key.step) move(drag);
  };
  bar.onlostpointercapture = () => {
    drag = null;
  };
  return {
    open,
    draw,
    close() {
      drag = null;
      delete scrub.dataset.clipSteps;
      scrub.removeAttribute('aria-valuetext');
      bar.replaceChildren();
    },
  };
}
