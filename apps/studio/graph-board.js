import { svg, thumbnail } from './graph-preview.js';
import { routeGraph } from './state-graph.js';
import { rigName } from './graph-targets.js';

const seconds = (t) => t.toFixed(2) + ' s';
function element(tag, cls, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function card({ name, source }, first = 0, last = source.count - 1) {
  const button = element('button', '');
  const info = element('span', 'graphInfo');
  info.append(
    element('b', '', name),
    element('small', '', seconds(source.times[last] - source.times[first]) + ' · ' + rigName(source.take)),
  );
  button.append(thumbnail(source, Math.round((first + last) / 2)), info);
  button.title = name + ' · ' + rigName(source.take);
  return button;
}

export function layout(i) {
  const y = Math.floor(i / 3),
    x = y % 2 === 0 ? i % 3 : 2 - (i % 3);
  return { x: 28 + x * 244, y: 54 + y * 136 };
}
export function createBoard(el, actions) {
  const area = el('graphCanvas'),
    shelf = el('graphCards');
  let highlighted;
  function highlight(section) {
    highlighted?.classList.remove('playing');
    highlighted = null;
    if (!section) return;
    const tag = section.edge ? 'data-edge' : 'data-state';
    const item = area.querySelector('[' + tag + '="' + section.id + '"]');
    highlighted = section.edge ? item : item?.parentElement;
    highlighted?.classList.add('playing');
  }

  function draw(graph, selection, link) {
    const { clips, nodes, edges } = graph;
    const asset = (id) => clips.find((c) => c.id === id);
    const title = (id) => asset(nodes.find((n) => n.id === id).clip).name;
    shelf.replaceChildren();
    el('graphCount').textContent = String(clips.length).padStart(2, '0');
    for (const clip of clips) {
      const wrap = element('div', 'graphCard'),
        button = card(clip);
      button.dataset.clipId = clip.id;
      button.title = 'Add another state using ' + button.title;
      button.onclick = () => actions.reuse(clip);
      wrap.append(button);
      if (!nodes.some((n) => n.clip === clip.id)) {
        const remove = element('button', 'graphDelete', '×');
        remove.title = 'Remove unused clip';
        remove.onclick = () => actions.remove(clip.id);
        wrap.append(remove);
      }
      shelf.append(wrap);
    }
    area.replaceChildren();
    area.style.width = Math.max(0, ...nodes.map((n) => n.x + 208)) + 'px';
    area.style.height = Math.max(0, ...nodes.map((n) => n.y + 127)) + 'px';
    if (!nodes.length) {
      const empty = element('div', 'graphEmpty', 'Add a motion to create the first state');
      if (!clips.length && actions.starters()) {
        const demo = element('button', 'secondary', 'Try Idle → Walk → Jump');
        demo.id = 'graphExample';
        demo.onclick = () => actions.example(false);
        const mixed = element('button', 'secondary', 'Try mixed rigs');
        mixed.id = 'graphMixed';
        mixed.onclick = () => actions.example(true);
        empty.append(demo, mixed);
      }
      area.append(empty);
      return;
    }
    const active = new Set(routeGraph(graph).map((p) => p.edge));
    const links = svg('svg');
    links.classList.add('graphLinks');
    area.append(links);
    const controls = [];
    for (const edge of edges) {
      const a = nodes.find((n) => n.id === edge.from),
        b = nodes.find((n) => n.id === edge.to);
      const path = svg('path'),
        button = element('button', '', seconds(edge.seconds));
      if (active.has(edge)) {
        button.classList.add('primaryEdge');
        path.classList.add('primaryEdge');
      } else path.setAttribute('stroke-dasharray', '5 5');
      if (selection.edge === edge.id) path.classList.add('active');
      button.setAttribute('aria-pressed', selection.edge === edge.id);
      button.dataset.edge = edge.id;
      button.title = title(a.id) + ' → ' + title(b.id);
      button.onclick = () => actions.select({ edge: edge.id });
      links.append(path);
      area.append(button);
      controls.push({ path, button, a, b, edge });
    }
    const moveLinks = (moving, position) => {
      for (const { path, button, a, b, edge } of controls) {
        const p = a === moving ? position : a,
          q = b === moving ? position : b;
        const dx = q.x - p.x,
          dy = q.y - p.y;
        const reverse = edges.some((e) => e.from === b.id && e.to === a.id);
        const sign = dx >= 0 ? 1 : -1;
        const arrow =
          a === b ? '↻' : Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? '↓' : '↑') : sign > 0 ? '→' : '←';
        button.textContent = seconds(edge.seconds) + ' ' + arrow;
        const x = p.x + 78,
          y = p.y + 35,
          z = q.x + 78,
          w = q.y + 35;
        const curve = (x1, y1, x2, y2) => `M${x} ${y} C${x1} ${y1} ${x2} ${y2} ${z} ${w}`;
        let d;
        if (a === b) d = 'M' + (x + 76) + ' ' + y + ' c76 0 40 112 -76 35';
        else if (
          (Math.abs(dx) > 300 &&
            nodes.some((n) => n !== a && n !== b && n.x > Math.min(p.x, q.x) && n.x < Math.max(p.x, q.x))) ||
          (reverse && sign < 0)
        ) {
          const top = sign > 0 ? Math.max(18, Math.min(y, w) - 92) : Math.max(y, w) + 90;
          d = curve(x, top, z, top);
        } else if (Math.abs(dx) < 165 && Math.abs(dy) > 75) {
          d = curve(x, y + dy / 2, z, w - dy / 2);
        } else {
          d = curve(x + dx * 0.65, y, z - dx * 0.65, w);
        }
        path.setAttribute('d', d);
        const mid = path.getPointAtLength(path.getTotalLength() / 2);
        button.style.left = mid.x + 'px';
        button.style.top = mid.y + 'px';
      }
    };
    moveLinks();
    for (const n of nodes) {
      const wrap = element('div', 'graphNode');
      if (selection.node === n.id) wrap.classList.add('selected');
      if (link === n.id) wrap.classList.add('connecting');
      if (graph.start === n.id) wrap.append(element('span', 'graphEntry', 'START'));
      const place = (p) => {
        wrap.style.left = p.x + 'px';
        wrap.style.top = p.y + 'px';
      };
      place(n);
      const body = card(asset(n.clip), n.first, n.last);
      body.dataset.state = n.id;
      let origin, position;
      body.onpointerdown = (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        origin = { x: e.clientX, y: e.clientY };
        position = null;
        body.setPointerCapture(e.pointerId);
      };
      body.onpointermove = (e) => {
        if (!origin || !body.hasPointerCapture(e.pointerId)) return;
        const dx = e.clientX - origin.x,
          dy = e.clientY - origin.y;
        if (!position && Math.hypot(dx, dy) < 4) return;
        position = {
          x: Math.min(10000, Math.max(10, Math.round(n.x + dx))),
          y: Math.min(10000, Math.max(24, Math.round(n.y + dy))),
        };
        place(position);
        moveLinks(n, position);
      };
      body.onpointerup = () => {
        origin = null;
        if (position) actions.move(n, position);
      };
      body.onpointercancel = () => {
        origin = position = null;
        place(n);
        moveLinks();
      };
      body.onclick = () => {
        if (!position) actions.select({ node: n.id });
      };
      const port = element('button', '', '＋');
      port.dataset.link = n.id;
      port.title = 'Connect from ' + title(n.id);
      port.setAttribute('aria-label', port.title);
      port.onclick = () => actions.link(n.id);
      wrap.append(body, port);
      area.append(wrap);
    }
  }
  return { draw, highlight };
}
