import { icon } from './icons.js';
import { rigs } from './core.js';

const destinations = {
  motionTab: 'Motion',
  poseTab: 'Pose',
  physicsTab: 'Physics',
  muscleTab: 'Muscles',
  reviewTab: 'Review',
  experiments: 'Mechanics lab',
  videoCapture: 'Video to rig',
};

// Articles in the offline template supply both the index and the search text.
// Browsing help never selects a rig, changes the take or submits a trial.
export function createHelp(el, goToPanel) {
  const dialog = el('guide');
  const search = el('guideSearch');
  const picker = el('guidePicker');
  const body = el('guideBody');
  const go = el('guideGo');
  const download = el('offlineDownload');
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    // Pages serves the editor at index.html. A local HTTP server may
    // instead serve a small launcher there and the editor at ActionFigure.html.
    const file = new URL(location.href);
    file.search = file.hash = '';
    if (file.pathname.endsWith('/')) file.pathname += 'index.html';
    download.querySelector('a').href = file.href;
    download.hidden = false;
  } else download.remove();
  const topics = Array.from(dialog.querySelectorAll('article'), (article) => {
    const { title, icon: symbol, panel } = article.dataset;
    const button = document.createElement('button');
    button.innerHTML = icon(symbol);
    button.append(title);
    button.onclick = () => show(article);
    el('guideTopics').append(button);
    const text = [title, article.textContent].join(' ').toLowerCase();
    return { article, button, text, panel, title: title.toLowerCase() };
  });
  for (const [index, [name, prop]] of rigs.entries()) {
    const figure = document.createElement('div');
    figure.title = name + ' · ' + prop;
    figure.append(
      el('rig' + index)
        .querySelector('svg')
        .cloneNode(true),
      name,
    );
    el('guideRigs').append(figure);
  }

  let selected;
  function show(article) {
    selected = topics.find((entry) => entry.article === article);
    for (const topic of topics) {
      topic.article.hidden = topic !== selected;
      topic.button.setAttribute('aria-current', String(topic === selected));
    }
    if (selected) picker.value = selected.article.dataset.title;
    body.scrollTop = 0;
    el('guideEmpty').hidden = !!selected;
    go.hidden = !selected?.panel || el('bench').open || el('capture').open || el('recording').open;
    if (!go.hidden) go.textContent = 'Go to ' + destinations[selected.panel] + ' →';
    el('guideStatus').textContent = selected ? selected.article.dataset.title : 'No topics found';
    selected?.button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function filter(preferred) {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    for (const { text, button } of topics) button.hidden = !words.every((word) => text.includes(word));
    const matches = topics.filter(({ button }) => !button.hidden);
    picker.disabled = !matches.length;
    picker.replaceChildren(...matches.map(({ article }) => new Option(article.dataset.title)));
    if (picker.disabled) picker.add(new Option('No topics found'));
    const match = matches.find(({ panel, title }) =>
      preferred ? panel === preferred || title === preferred : words.every((word) => title.includes(word)),
    );
    show((match ?? matches[0])?.article);
  }

  function open() {
    if (dialog.open) return;
    let context;
    if (el('recording').open) context = 'recording playback';
    else if (el('capture').open) context = 'videoCapture';
    else if (el('bench').open) context = 'experiments';
    else
      context = ['reviewTab', 'muscleTab', 'physicsTab', 'poseTab', 'motionTab'].find(
        (id) => el(id).getAttribute('aria-pressed') === 'true',
      );
    search.value = '';
    dialog.showModal();
    filter(context);
  }

  for (const id of ['help', 'benchHelp', 'captureHelp', 'recordingHelp']) el(id).onclick = open;
  picker.onchange = () => show(topics.find(({ article }) => article.dataset.title === picker.value)?.article);
  search.oninput = () => filter();
  el('guideClear').onclick = () => {
    search.value = '';
    filter();
    search.focus();
  };
  el('close').onclick = () => dialog.close();
  go.onclick = () => {
    const target = selected?.panel;
    if (!target || go.hidden) return;
    dialog.close();
    goToPanel(target);
  };
  dialog.addEventListener('keydown', (event) => {
    // Escape closes synchronously. Keep that same key from switching the editor to Motion.
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      dialog.close();
    }
    if (event.target === search && event.key === 'Enter' && selected) {
      event.preventDefault();
      body.focus();
    }
  });
  return open;
}
