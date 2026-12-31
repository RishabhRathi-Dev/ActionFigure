import { fresh, rigs } from './core.js';
import { miniature, icon } from './icons.js';
import { targetTake } from './state-graph.js';

export const rigName = (take) => take.design?.name ?? rigs[take.species][0];

// Keep a snapshot of the selected design in the project. The Studio rig
// and even the clip that supplied a custom skeleton can change later.
export function createTargets(el, select) {
  const shelf = el('graphRigs'),
    label = el('graphTargetName'),
    prop = el('graphProp');
  let stock;
  return function draw(core, graph, start, studio) {
    stock ??= rigs.map((_, i) => {
      core.load(fresh(i));
      return core.stance();
    });
    const output = graph.target ?? start?.take ?? studio?.take ?? fresh();
    const key = (take) => JSON.stringify(targetTake(take));
    const selected = graph.target && key(graph.target);
    const choices = new Set();
    const row = document.createDocumentFragment();
    const button = (id, title, rig, take, caption) => {
      const signature = take && key(take);
      if (choices.has(signature)) return;
      choices.add(signature);
      const b = document.createElement('button');
      b.dataset.rig = id;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.setAttribute('aria-pressed', selected === signature);
      b.innerHTML = miniature(rig);
      if (caption) b.append(caption);
      b.onclick = () => {
        if (signature !== selected) select(take && targetTake(take));
      };
      row.append(b);
    };
    const first = start ?? studio;
    button(
      'start',
      'Follow start state · ' + rigName(first?.take ?? fresh()),
      first?.rig ?? stock[0],
      undefined,
      'Start',
    );
    if (studio)
      button('studio', 'Use Studio rig · ' + rigName(studio.take), studio.rig, studio.take, 'Studio');
    for (const [i, [name]] of rigs.entries()) {
      // A stock tile retains the prop choice, using that animal's socket.
      const take = { ...fresh(i), acting: output.acting };
      button('stock-' + i, name, stock[i], take);
    }
    for (const { id, source, name } of graph.clips) {
      const { take, rig } = source;
      button('clip-' + id, rigName(take) + ' · ' + name, rig, take);
    }
    if (graph.target && !choices.has(selected)) {
      core.load(graph.target);
      button('saved', rigName(graph.target), core.stance(graph.target.physics?.load), graph.target);
    }
    const left = shelf.scrollLeft;
    shelf.replaceChildren(row);
    shelf.scrollLeft = left;
    const active = shelf.querySelector('[aria-pressed="true"]');
    const dx = active.getBoundingClientRect().left - shelf.getBoundingClientRect().left;
    if (dx < 0 || dx + active.offsetWidth > shelf.clientWidth) shelf.scrollLeft += dx - shelf.clientWidth / 2;
    label.textContent = rigName(output);
    label.title = label.textContent;
    const name = rigs[output.species][1];
    prop.innerHTML = icon(name.toLowerCase());
    prop.title = (output.acting ? 'Remove ' : 'Attach ') + name;
    prop.setAttribute('aria-pressed', output.acting);
    prop.onclick = () => select({ ...targetTake(output), acting: !output.acting });
  };
}
