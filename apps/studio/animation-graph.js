import { Core, defaults, fresh, steps } from './core.js';
import { newMotion, trialMotion } from './custom-motion.js';
import { openVideoMotion } from './video-file.js';
import { compileClipKeys } from './clip-keys.js';
import { runWorker } from './recording-job.js';
import {
  emptyGraph,
  connect,
  compatible,
  composeGraph,
  validateGraph,
  nextId,
  routeGraph,
} from './state-graph.js';
import { openGraph, saveGraph } from './graph-file.js';
import { createGraphPreview } from './graph-preview.js';
import { createBoard, layout } from './graph-board.js';

export function createAnimationGraph({ el, bytes, pause, current, edit, download }) {
  const dialog = el('stateGraph');
  const get = (id) => el('graph' + id);
  const undo = [],
    redo = [];
  let graph = emptyGraph(),
    saved = graph,
    selection = {},
    link,
    core,
    snapshot,
    job,
    cache,
    previewing;
  const dirty = () => graph !== saved;
  const node = (id) => graph.nodes.find((n) => n.id === id);
  const asset = (id) => graph.clips.find((c) => c.id === node(id)?.clip);
  const selected = () => graph.edges.find((e) => e.id === selection.edge);
  const label = (e) => asset(e.from).name + ' → ' + asset(e.to).name;
  function status(message, warning = false) {
    get('Status').textContent = message;
    get('Status').toggleAttribute('data-warning', warning);
  }
  const fail = (error) => status(error.message, true);
  let showing;
  function poseInStudio({ source, step, joint, keys }) {
    const name = previewing ? graph.name : (asset(selection.node)?.name ?? get('Now').textContent);
    if (edit(source, name, step, { generated: true, keys, joint })) dialog.close();
  }
  const preview = createGraphPreview(
    el,
    bytes,
    poseInStudio,
    (message) => status(message, true),
    (section) => {
      if (section === showing) return;
      showing = section;
      board.highlight(section);
      const edge = section.edge && graph.edges.find((e) => e.id === section.id);
      get('Now').textContent = edge ? label(edge) : asset(section.id).name;
      const choices = edge ? [] : graph.edges.filter((item) => item.from === section.id);
      const buttons = get('Branches');
      buttons.replaceChildren();
      if (choices.length > 1)
        for (const [index, choice] of choices.entries()) {
          const button = document.createElement('button');
          button.textContent = '→ ' + asset(choice.to).name;
          button.setAttribute('aria-pressed', index === 0);
          button.title = 'Continue to ' + asset(choice.to).name;
          if (index)
            button.onclick = () => {
              const start = get('Scrub').valueAsNumber,
                playing = preview.isPlaying();
              activate(choice.id);
              output(false, start, playing);
            };
          buttons.append(button);
        }
    },
  );
  get('AutoPhysics').onclick = () => get('Auto').click();
  get('AutoPhysics').title = 'Apply Auto physics to the active path when previewing or editing it.';
  const board = createBoard(el, {
    starters: () => !!snapshot,
    example() {
      change(
        (g) => {
          for (const name of ['Idle', 'Walk', 'Jump']) {
            const clip = { ...starterClip(name), id: nextId(g.clips, 'c') };
            g.clips.push(clip);
            const n = {
              id: nextId(g.nodes, 's'),
              clip: clip.id,
              ...layout(g.nodes.length),
              first: 0,
              last: clip.source.count - 1,
            };
            g.nodes.push(n);
            g.start ??= n.id;
            if (g.nodes.length > 1) connect(g, g.nodes.at(-2).id, n.id);
          }
          connect(g, g.start, g.nodes.at(-1).id);
          connect(g, g.nodes.at(-1).id, g.start);
        },
        { node: 's1' },
      );
      if (graph.nodes.length) output(false);
    },
    reuse: (clip) => add(clip, true),
    remove: (id) =>
      change((g) => {
        g.clips = g.clips.filter((c) => c.id !== id);
      }),
    move: (n, p) =>
      change(
        (g) =>
          Object.assign(
            g.nodes.find((v) => v.id === n.id),
            p,
          ),
        { node: n.id },
      ),
    link(id) {
      link = link === id ? null : id;
      render();
    },
    select(next) {
      if (link && next.node) {
        const from = link;
        change((g) => {
          next.edge = connect(g, from, next.node).id;
          delete next.node;
        }, next);
      } else {
        link = null;
        selection = next;
        render();
      }
    },
  });
  function cancel() {
    job?.abort();
    job = null;
    dialog.removeAttribute('aria-busy');
    get('Scrub').disabled = false;
    get('Build').disabled = get('Preview').disabled = !graph.nodes.length;
  }
  function reset(next, sel = {}) {
    cancel();
    cache = null;
    graph = next;
    selection = sel;
    link = null;
    render();
  }
  function change(update, sel = selection) {
    // Only metadata is copied. A clip is a read-only snapshot shared by
    // all instances, history entries and the solver until replaced.
    const next = { ...graph };
    for (const key of ['clips', 'nodes', 'edges']) next[key] = graph[key].map((v) => ({ ...v }));
    try {
      update(next);
      validateGraph(next);
    } catch (error) {
      link = null;
      render();
      fail(error);
      return;
    }
    undo.push({ graph, selection });
    if (undo.length > 40) undo.shift();
    redo.length = 0;
    reset(next, sel);
  }
  function history(from, to) {
    if (!from.length) return;
    to.push({ graph, selection });
    const prior = from.pop();
    reset(prior.graph, prior.selection);
  }
  function statePanel(n) {
    const { source, name } = asset(n.id);
    get('Update').disabled = !snapshot;
    get('ClipName').value = name;
    get('Start').disabled = n.id === graph.start;
    get('Start').textContent = n.id === graph.start ? 'Start state' : 'Set as start';
    for (const [key, value, min, max] of [
      ['First', n.first, 0, n.last - 1],
      ['Last', n.last, n.first + 1, source.count - 1],
    ]) {
      const input = get(key);
      Object.assign(input, { min, max, value });
      input.oninput = () => {
        input.previousElementSibling.lastElementChild.textContent =
          source.times[input.valueAsNumber].toFixed(2) + ' s';
        input.style.setProperty(
          '--value',
          (100 * (input.valueAsNumber - min)) / Math.max(1, max - min) + '%',
        );
      };
      input.oninput();
      input.onchange = () =>
        change((g) => {
          g.nodes.find((v) => v.id === n.id)[key.toLowerCase()] = input.valueAsNumber;
        });
    }
    preview.show(source, name, Math.round((n.first + n.last) / 2));
  }
  function edgePanel(e) {
    get('Pair').textContent = label(e);
    const slider = get('Seconds');
    slider.value = e.seconds;
    slider.oninput();
    const primary = graph.edges.find((v) => v.from === e.from) === e;
    get('Primary').disabled = primary;
    get('Primary').textContent = primary ? 'Active branch' : 'Make active';
    // Preview the transition as the user edits it, independently of
    // whichever branch is chosen for playback of the complete graph.
    const pair = { ...graph, start: e.from, edges: [e] };
    const { source, step } = composeGraph(core, pair);
    preview.show(source, label(e), step);
  }
  function render() {
    cancel();
    showing = null;
    get('Branches').replaceChildren();
    previewing = false;
    preview.play(false);
    const n = node(selection.node),
      e = selected();
    get('Undo').disabled = !undo.length;
    get('Redo').disabled = !redo.length;
    get('Arrange').disabled = !graph.nodes.length;
    get('Save').disabled = !graph.clips.length;
    get('Auto').checked = graph.auto;
    get('Name').value = graph.name;
    get('State').hidden = !n;
    get('Transition').hidden = !e;
    get('Intro').hidden = !!n || !!e;
    get('Tip').textContent = link ? 'Choose a destination state' : 'Click ＋ on a state to connect it';
    board.draw(graph, selection, link);
    const path = routeGraph(graph);
    const duration = path.reduce(
      (t, { node, clip, edge }) =>
        t + clip.source.times[node.last] - clip.source.times[node.first] + (edge?.seconds ?? 0),
      0,
    );
    status(
      link
        ? 'Choose where ' + asset(link).name + ' goes next.'
        : path.length
          ? 'Active path · ' +
            path.length +
            (path.length === 1 ? ' state' : ' states') +
            ' · ' +
            duration.toFixed(2) +
            ' s' +
            (path.at(-1).edge ? ' · one cycle' : '')
          : 'Add a motion or import an .afvideo clip.',
    );
    try {
      if (e) edgePanel(e);
      else if (n) statePanel(n);
      else {
        const clip = asset(graph.start) ?? snapshot;
        if (clip) preview.show(clip.source, clip.name);
      }
    } catch (error) {
      fail(error);
    }
  }
  function add(clip, reuse = false) {
    const sel = { node: nextId(graph.nodes, 's') };
    const prior = selection.node ?? selected()?.to ?? graph.nodes.at(-1)?.id;
    change((g) => {
      const id = reuse ? clip.id : nextId(g.clips, 'c');
      if (!reuse) g.clips.push({ id, name: clip.name.slice(0, 80), source: clip.source });
      const at = layout(g.nodes.length);
      while (g.nodes.some((n) => Math.abs(n.x - at.x) < 170 && Math.abs(n.y - at.y) < 82)) at.y += 136;
      g.nodes.push({ id: sel.node, clip: id, ...at, first: 0, last: clip.source.count - 1 });
      if (!g.start) g.start = sel.node;
      if (prior && compatible(asset(prior).source, clip.source)) connect(g, prior, sel.node);
    }, sel);
    get('Canvas')
      .querySelector('[data-state="' + sel.node + '"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (prior && !compatible(asset(prior).source, clip.source))
      status('Different rig. Set this state as start to preview its own path.');
  }
  function starterClip(name) {
    const { take } = snapshot.source;
    const config = { ...fresh(take.species), acting: take.acting, design: take.design, travel: true };
    let source;
    if (name === 'Idle') source = newMotion(core, config, 1);
    else if (name === 'Jump') source = trialMotion(core, core.simulate(config, { movement: 1 }), 0);
    else {
      const take = core.load(config);
      const frames = Array.from({ length: steps + 1 }, (_, i) => core.sample(i / steps));
      source = trialMotion(core, { take, frames }, 0);
    }
    return { name, source };
  }
  function starter(name) {
    try {
      add(starterClip(name));
    } catch (error) {
      fail(error);
    }
  }
  function begin() {
    cancel();
    job = new AbortController();
    dialog.setAttribute('aria-busy', 'true');
    get('Scrub').disabled = get('Build').disabled = get('Preview').disabled = true;
    return job.signal;
  }
  async function output(build, start = 0, play = true) {
    if (!build && previewing) {
      preview.toggle();
      return;
    }
    const signal = begin();
    try {
      if (!cache) {
        status('Aligning states and planting feet…');
        const result = composeGraph(core, graph);
        const { source } = result;
        if (graph.auto) {
          const settings = {
            autoPhysics: true,
            strength: 1,
            friction: source.take.physics?.friction ?? defaults.friction,
            influence: 1,
          };
          const solved = await runWorker({ bytes, clip: { source, keys: [], settings } }, signal);
          if (signal.aborted) return;
          source.resolved = { ...settings, positions: solved.positions };
          result.stats = solved.stats;
        }
        cache = result;
      }
      const { source, sections, step } = cache;
      if (build) {
        if (edit(source, graph.name, step, { generated: true, stats: cache.stats })) dialog.close();
        return;
      }
      preview.show(source, graph.name, start, sections);
      previewing = true;
      preview.play(play);
      const last = routeGraph(graph).at(-1);
      status(
        last.edge && !source.loop
          ? 'One cycle · ends with world travel or a different pose'
          : 'Active path · ' + graph.name + (graph.auto ? ' · Auto physics' : ''),
      );
    } catch (error) {
      if (!signal.aborted) fail(error);
    } finally {
      if (!signal.aborted) cancel();
    }
  }
  const confirmNew = () => !dirty() || confirm('Replace the unsaved animation graph?');
  function replace(g) {
    undo.length = redo.length = 0;
    saved = g;
    reset(g, g.start ? { node: g.start } : {});
    get('Scroll').scrollTo(0, 0);
  }
  async function read(files, project) {
    if (!files.length) return;
    const signal = begin();
    try {
      if (project) {
        const loaded = await openGraph(core, files[0]);
        if (!signal.aborted && confirmNew()) replace(loaded);
      } else {
        if (files.length + graph.clips.length > 64) throw new Error('A library holds up to 64 clips.');
        const clips = [];
        for (const file of files) {
          const { name, sequence } = await openVideoMotion(core, file);
          if (signal.aborted) return;
          compileClipKeys(sequence, sequence.editorKeys ?? []).validate?.();
          clips.push({ name, source: sequence });
        }
        change((g) => {
          for (const c of clips) g.clips.push({ ...c, id: nextId(g.clips, 'c') });
        });
      }
    } catch (error) {
      if (!signal.aborted) fail(error);
    } finally {
      if (!signal.aborted) cancel();
    }
  }
  function open(file) {
    pause();
    core ??= new Core(bytes);
    dialog.showModal();
    let warning;
    try {
      snapshot = current(core);
    } catch (error) {
      snapshot = null;
      warning = error;
    }
    for (const id of ['Add', 'Walk', 'Jump', 'Idle']) get(id).disabled = !snapshot;
    render();
    if (warning) fail(warning);
    if (file) return read([file], true);
  }
  el('animationLibrary').onclick = () => open();
  dialog.onclose = () => {
    cancel();
    preview.close();
    snapshot = cache = null;
  };
  dialog.onkeydown = (e) => {
    if (e.key === 'Escape' && link) {
      e.preventDefault();
      link = null;
      render();
    }
    if (!e.ctrlKey && !e.metaKey) return;
    const key = e.key.toLowerCase();
    if (['z', 'y'].includes(key) && e.target.matches('input:not([type])')) return;
    const action = { z: e.shiftKey ? 'Redo' : 'Undo', y: 'Redo', s: 'Save', o: 'Open' }[key];
    if (action) {
      e.preventDefault();
      get(action).click();
    }
  };
  get('Close').onclick = () => dialog.close();
  get('Undo').onclick = () => history(undo, redo);
  get('Redo').onclick = () => history(redo, undo);
  get('Name').onchange = (e) =>
    change((g) => {
      g.name = e.target.value.trim() || g.name;
    });
  get('ClipName').onchange = (e) =>
    change((g) => {
      const clip = g.clips.find((c) => c.id === asset(selection.node).id);
      clip.name = e.target.value.trim() || clip.name;
    });
  get('New').onclick = () => {
    if (confirmNew()) replace(emptyGraph());
  };
  get('Open').onclick = () => get('File').click();
  get('Import').onclick = () => get('Motions').click();
  for (const id of ['File', 'Motions'])
    get(id).onchange = (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      read(files, id === 'File');
    };
  get('Add').onclick = () => add(snapshot);
  get('Edit').onclick = () => {
    const { source, name } = asset(selection.node);
    try {
      if (edit(source, name, node(selection.node).first, {})) dialog.close();
    } catch (error) {
      fail(error);
    }
  };
  get('Update').onclick = () =>
    change((g) => {
      const clip = g.clips.find((c) => c.id === asset(selection.node).id);
      const ratio = (snapshot.source.count - 1) / (clip.source.count - 1);
      for (const n of g.nodes)
        if (n.clip === clip.id) {
          n.first = Math.min(snapshot.source.count - 2, Math.round(n.first * ratio));
          n.last = Math.max(n.first + 1, Math.round(n.last * ratio));
        }
      clip.source = snapshot.source;
    });
  for (const name of ['Idle', 'Walk', 'Jump']) get(name).onclick = () => starter(name);
  get('Auto').onchange = (e) => {
    const resume = previewing,
      playing = preview.isPlaying(),
      step = get('Scrub').valueAsNumber;
    change((g) => {
      g.auto = e.target.checked;
    });
    if (resume) output(false, step, playing);
  };
  get('Arrange').onclick = () => change((g) => g.nodes.forEach((n, i) => Object.assign(n, layout(i))));
  get('Start').onclick = () =>
    change((g) => {
      g.start = selection.node;
    });
  get('Remove').onclick = () =>
    change((g) => {
      const id = selection.node;
      g.nodes = g.nodes.filter((n) => n.id !== id);
      g.edges = g.edges.filter((e) => e.from !== id && e.to !== id);
      if (id === g.start) g.start = g.nodes[0]?.id ?? null;
    }, {});
  get('Seconds').oninput = () => {
    const input = get('Seconds');
    input.previousElementSibling.lastElementChild.textContent = input.valueAsNumber.toFixed(2) + ' s';
    input.style.setProperty('--value', (100 * (input.valueAsNumber - 0.1)) / 1.4 + '%');
  };
  get('Seconds').onchange = () =>
    change((g) => {
      g.edges.find((e) => e.id === selection.edge).seconds = get('Seconds').valueAsNumber;
    });
  function activate(id) {
    change(
      (g) => {
        const [edge] = g.edges.splice(
          g.edges.findIndex((e) => e.id === id),
          1,
        );
        g.edges.unshift(edge);
      },
      { edge: id },
    );
  }
  get('Primary').onclick = () => activate(selection.edge);
  get('Unlink').onclick = () =>
    change((g) => {
      g.edges = g.edges.filter((e) => e.id !== selection.edge);
    }, {});
  get('Preview').onclick = () => output(false);
  get('Build').onclick = () => output(true);
  get('Save').onclick = () => {
    try {
      download(graph.name.replace(/[^\p{L}\p{N}_-]/gu, '-') + '.afgraph', saveGraph(graph));
      saved = graph;
      status('Saved the graph and its animation library.');
    } catch (error) {
      fail(error);
    }
  };
  return { open, dirty };
}
