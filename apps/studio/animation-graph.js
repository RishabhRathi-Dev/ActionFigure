import { Core, fresh, restoreVectors, steps } from './core.js';
import { newMotion, trialMotion, motionRig } from './custom-motion.js';
import { remapSecondary } from './secondary-settings.js';
import { openVideoMotion } from './video-file.js';
import { compileClipKeys } from './clip-keys.js';
import { runWorker } from './recording-job.js';
import { emptyGraph, connect, targetTake, validateGraph, nextId, routeGraph } from './state-graph.js';
import { openGraph, saveGraph } from './graph-file.js';
import { createGraphPreview } from './graph-preview.js';
import { createBoard, layout } from './graph-board.js';
import { createTargets, rigName } from './graph-targets.js';

// Keep long fits cancellable and off the UI thread. Clone only the
// selected route and omit the comparison banks of any recorded clips.
async function buildRoute(bytes, graph, signal) {
  const path = routeGraph(graph);
  const clips = [...new Set(path.map((p) => p.clip))].map(({ id, name, source }) => ({
    id,
    name,
    source: {
      ...source,
      before: undefined,
      // Do not copy an unneeded second large bank to the worker. A
      // resolved clip contributes its displayed poses and original pins.
      track:
        source.resolved && !(graph.secondary && source.resolved.secondary)
          ? { positions: source.resolved.positions }
          : source.track,
    },
  }));
  const route = {
    ...graph,
    clips,
    nodes: path.map((p) => p.node),
    edges: path.flatMap((p) => (p.edge ? [p.edge] : [])),
  };
  const result = await runWorker({ bytes, graph: route }, signal);
  restoreVectors({ frames: [result.source.rig] });
  return result;
}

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
    pending,
    previewing;
  const dirty = () => graph !== saved;
  const node = (id) => graph.nodes.find((n) => n.id === id);
  const asset = (id) => graph.clips.find((c) => c.id === node(id)?.clip);
  const selected = () => graph.edges.find((e) => e.id === selection.edge);
  const label = (e) => asset(e.from).name + ' → ' + asset(e.to).name;
  const outputTake = () => graph.target ?? asset(graph.start)?.source.take;
  const needsFit = (source) =>
    outputTake() && JSON.stringify(targetTake(source.take)) !== JSON.stringify(targetTake(outputTake()));
  const targets = createTargets(el, (target) => {
    changePlayback((g) => {
      if (target) g.target = target;
      else delete g.target;
    });
  });
  function status(message, warning = false) {
    get('Status').textContent = message;
    get('Status').toggleAttribute('data-warning', warning);
  }
  const fail = (error) => status(error.message, true);
  let showing;
  function poseInStudio({ source, step, joint, keys, selection: bones, timing, live }) {
    const name = previewing ? graph.name : (asset(selection.node)?.name ?? get('Now').textContent);
    if (edit(source, name, step, { generated: true, keys, joint, selection: bones, timing, live }))
      dialog.close();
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
  preview.secondary.bind(
    (profile) =>
      changePlayback((g) => {
        if (profile) g.secondary = profile;
        else delete g.secondary;
      }),
    () => graph.secondary,
  );
  get('AutoPhysics').title = 'Apply Auto physics to the active path when previewing or editing it.';
  const board = createBoard(el, {
    starters: () => !!snapshot,
    example(mixed) {
      const current = snapshot.source.take;
      change(
        (g) => {
          for (const name of ['Idle', 'Walk', 'Jump']) {
            let take = current;
            if (mixed && name === 'Walk') take = fresh(current.species === 3 ? 4 : 3);
            if (mixed && name === 'Jump') take = fresh(current.species === 0 ? 1 : 0);
            const clip = { ...starterClip(name, take), id: nextId(g.clips, 'c') };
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
    pending = null;
    dialog.removeAttribute('aria-busy');
    get('Scrub').disabled = get('Keep').disabled = false;
    get('Build').disabled = get('Preview').disabled = !graph.nodes.length;
  }
  function changePlayback(update) {
    // Several quick target clicks can arrive while the first request
    // is still running. Carry the same playhead through the last choice.
    const resume =
      pending ?? (previewing && { start: get('Scrub').valueAsNumber, play: preview.isPlaying() });
    change(update, selection, resume ? undefined : get('Scrub').valueAsNumber);
    if (resume) output(false, resume.start, resume.play);
  }
  function reset(next, sel = {}, sample) {
    cancel();
    cache = null;
    graph = next;
    selection = sel;
    link = null;
    render(sample);
  }
  function change(update, sel = selection, sample) {
    // Only metadata is copied. A clip is a read-only snapshot shared by
    // all instances, history entries and the solver until replaced.
    const next = { ...graph };
    for (const key of ['clips', 'nodes', 'edges']) next[key] = graph[key].map((v) => ({ ...v }));
    try {
      update(next);
      if (next.secondary?.bones.length && next.secondary === graph.secondary) {
        const output = (g) => {
          const start = g.nodes.find((n) => n.id === g.start);
          return g.target ?? g.clips.find((c) => c.id === start?.clip)?.source.take ?? snapshot?.source.take;
        };
        const before = output(graph),
          after = output(next);
        if (before !== after && before && after)
          next.secondary = remapSecondary(graph.secondary, motionRig(core, before), motionRig(core, after));
      }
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
    reset(next, sel, sample);
  }
  function history(from, to) {
    if (!from.length) return;
    to.push({ graph, selection });
    const prior = from.pop();
    reset(prior.graph, prior.selection);
  }
  async function previewRoute(route, name, sample) {
    const signal = begin();
    try {
      // A branch change may immediately request full path playback.
      await Promise.resolve();
      if (signal.aborted) return;
      const { source, step } = await buildRoute(bytes, route, signal);
      if (!signal.aborted) preview.show(source, name, sample ?? step);
    } catch (error) {
      if (!signal.aborted) {
        preview.close();
        get('Now').textContent = 'Preview unavailable';
        fail(error);
      }
    } finally {
      if (!signal.aborted) cancel();
    }
  }
  function showClip(clip, sample = 0) {
    const { source, name } = clip;
    const take = outputTake() ?? source.take;
    if (!needsFit(source) && !graph.secondary) {
      preview.show(source, name, sample);
      return;
    }
    const single = {
      ...emptyGraph(),
      auto: false,
      secondary: graph.secondary,
      target: targetTake(take),
      clips: [{ id: 'clip', name, source }],
      nodes: [{ id: 'state', clip: 'clip', x: 0, y: 0, first: 0, last: source.count - 1 }],
      start: 'state',
    };
    previewRoute(single, needsFit(source) ? name + ' → ' + rigName(take) : name, sample);
  }
  function statePanel(n, sample) {
    const { source, name } = asset(n.id);
    get('Keep').hidden = !needsFit(source);
    get('Edit').textContent = needsFit(source) ? 'Edit original' : 'Edit clip';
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
    showClip(asset(n.id), sample ?? Math.round((n.first + n.last) / 2));
  }
  function edgePanel(e, sample) {
    get('Pair').textContent = label(e);
    const slider = get('Seconds');
    slider.value = e.seconds;
    slider.oninput();
    const primary = graph.edges.find((v) => v.from === e.from) === e;
    get('Primary').disabled = primary;
    get('Primary').textContent = primary ? 'Active branch' : 'Make active';
    // Preview the transition as the user edits it, independently of
    // whichever branch is chosen for playback of the complete graph.
    const pair = { ...graph, target: targetTake(outputTake()), start: e.from, edges: [e] };
    previewRoute(pair, label(e), sample);
  }
  function render(sample) {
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
    targets(core, graph, asset(graph.start)?.source, snapshot?.source);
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
      if (e) edgePanel(e, sample);
      else if (n) statePanel(n, sample);
      else {
        const clip = asset(graph.start) ?? snapshot;
        if (clip) showClip(clip, sample);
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
      if (prior) connect(g, prior, sel.node);
    }, sel);
    get('Canvas')
      .querySelector('[data-state="' + sel.node + '"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function starterClip(name, take = snapshot.source.take) {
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
    get('Keep').disabled = get('Scrub').disabled = get('Build').disabled = get('Preview').disabled = true;
    return job.signal;
  }
  async function output(build, start = 0, play = true) {
    if (!build && previewing) {
      preview.toggle();
      return;
    }
    const signal = begin();
    if (!build) pending = { start, play };
    try {
      if (!cache) {
        status('Fitting ' + rigName(outputTake()) + ' and planting feet…');
        const result = await buildRoute(bytes, graph, signal);
        if (signal.aborted) return;
        cache = result;
      }
      const { source, sections, step } = cache;
      if (build) {
        if (
          edit(source, graph.name, step, {
            generated: true,
            stats: cache.stats,
            selection: preview.selection(source),
          })
        )
          dialog.close();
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
    } else if (e.key === 'Escape' && preview.dismiss()) e.preventDefault();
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
  get('Keep').onclick = async () => {
    const n = node(selection.node);
    const name = (asset(n.id).name + ' · ' + rigName(outputTake())).slice(0, 80);
    const signal = begin();
    try {
      const single = { ...graph, start: n.id, target: targetTake(outputTake()), edges: [] };
      const { source } = await buildRoute(bytes, single, signal);
      if (signal.aborted) return;
      const id = nextId(graph.clips, 'c');
      change((g) => g.clips.push({ id, name, source }));
      const card = get('Cards').querySelector('[data-clip-id="' + id + '"]');
      if (card) {
        card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        status('Added ' + name + ' to the library. The original clip is unchanged.');
      }
    } catch (error) {
      if (!signal.aborted) fail(error);
    } finally {
      if (!signal.aborted) cancel();
    }
  };
  get('Edit').onclick = () => {
    const { source, name } = asset(selection.node);
    try {
      if (edit(source, name, node(selection.node).first, { selection: preview.selection(source) }))
        dialog.close();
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
    changePlayback((g) => {
      g.auto = e.target.checked;
    });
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
