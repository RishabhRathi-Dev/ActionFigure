const paths = {
  undo: 'M9 5 3 11l6 6 M3 11h11c4 0 7 3 7 8',
  redo: 'M15 5l6 6-6 6 M21 11H10c-4 0-7 3-7 8',
  folder: 'M3 19V5h7l3 3h8v3M3 19h16l3-8H6z',
  save: 'M4 3h13l4 4v14H4z M8 3v6h8V3 M8 21v-8h9v8',
  export: 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9a3 3 0 1 1 4 3c-1 .6-1 1-1 2m0 3h.01',
  layers: 'm2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  plus: 'M5 12h14M12 5v14',
  video: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2zM16 10l6-4v12l-6-4',
  experiment: 'M9 3h6m-5 0v6l-6 9q-2 3 2 3h12q4 0 2-3l-6-9V3M7 14h10',
  chart: 'M4 3v17h17M9 15v-4m5 4V5m5 10V9',
  motion: 'M2 17Q12-6 22 17M5 20h14m-4-6 7 3-1-7',
  pose: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0M3 7l9 2 9-2m-9 2v5l-5 7m5-7 5 7',
  physics: 'M3 20h18M3 5c6 0 6 5 7 12 2-9 7-12 9-5M22 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  muscle: 'M4 20l2-4c-1-5 5-11 10-10l4-2-2 4c1 5-5 11-10 10zM4 20l-2 2M20 4l2-2M9 15l6-6',
  jump: 'M14 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 14 4 M6 3l3 5h6l3-5m-6 5v5l-5 2-3-3m8 1 4 3 4-3M5 21h14',
  turn: 'M14 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 14 4 M6 10l6-3 5 3m-5-3-1 6 5 2 2 5m-7-7-1 5-4 2M3 11c-5 9 23 6 18-1m-4 0h4v4',
  drag: 'M12 2v20M2 12h20M8 6l4-4 4 4m-8 12 4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4',
  sword: 'M8 13 17 4l4-1-1 4-9 9M5 10l9 9m-6-3-5 5m-1-2 3 3',
  stone: 'M3 13l4-8 8-2 6 8-3 8-8 2-7-4zm4-8 4 7 10-1m-10 1-1 9',
  fish: 'M22 12Q15 2 7 11l-5-4v10l5-4q8 9 15-1zM17 11h.1M14 7q-3 5 0 10',
  grass: 'M3 21 16 8M7 17Q4 4 21 3q0 16-14 14z',
  tree: 'M12 2 5 11h3l-5 7h18l-5-7h3zM12 18v4',
  walk: 'M15 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 15 4 M6 13l1-4 5-2 3 4 4 1m-7-5-2 7 5 3 1 5m-6-8-2 5-4 2',
  spark:
    'm16 3 1.5 4.5L22 9l-4.5 1.5L16 15l-1.5-4.5L10 9l4.5-1.5z M7 12l1.2 3.8L12 17l-3.8 1.2L7 22l-1.2-3.8L2 17l3.8-1.2Z',
  cube: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
  grid: 'M4 4h16v16H4zM9.3 4v16m5.4 0V4M4 9.3h16m0 5.4H4',
  bone: 'M4 16a3 3 0 1 1 3 3 3 3 0 0 1-3-3zm10-9a3 3 0 1 1 3 3 3 3 0 0 1-3-3zM9 14l6-5M7 19v3M17 4V2',
  fit: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m5-3h8m-4 4V8',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  mouse: 'M6 9a6 6 0 1 1 12 0v6a6 6 0 0 1-12 0zM12 7v3',
  sliders: 'M3 6h3m4 0h11M3 17h11m4 0h3M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  reset: 'M4 4v6h6m-6 0a8 8 0 1 1 1 7',
  key: 'm12 3 9 9-9 9-9-9z M9 12h6m-3-3v6',
  trash: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4 0v-7',
  home: 'M5 5v14m14 0L8 12l11-7z',
  prev: 'M6 6v12M17 6l-8 6 8 6',
  play: 'M7 4v16l13-8z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  next: 'M18 6v12M7 6l8 6-8 6',
  loop: 'M20 10V8a3 3 0 0 0-3-3H5m3-3L5 5l3 3M4 14v2a3 3 0 0 0 3 3h12m-3-3 3 3-3 3',
  close: 'm6 6 12 12M6 18 18 6',
};

export function icon(name) {
  const filled = name === 'play' || name === 'pause';
  return (
    '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="' +
    (filled ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}

// Miniatures use the same 3D bones as the large viewport.
export function miniature(pose) {
  const points = pose.joints.map(({ p }) => [p.x - 0.32 * p.z, -p.y + 0.16 * p.z]);
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  const w = Math.max(...x) - Math.min(...x),
    h = Math.max(...y) - Math.min(...y);
  const unit = Math.max(w / 88, h / 61);
  let markup = '';
  for (const [i, j] of pose.joints.entries()) {
    if (j.parent < 0) continue;
    const width = Math.max(2.1 * unit, j.radius * 1.3);
    const point = points[i];
    const side = j.name.startsWith('Left') ? 'left' : j.name.startsWith('Right') ? 'right' : 'center';
    markup +=
      '<g class="rig-' +
      side +
      '" opacity="' +
      (side === 'left' ? 0.6 : 1) +
      '">' +
      '<path d="M' +
      points[j.parent] +
      'L' +
      point +
      '" stroke="currentColor" stroke-width="' +
      width +
      '"/>' +
      '<circle cx="' +
      point[0] +
      '" cy="' +
      point[1] +
      '" r="' +
      Math.max(1.7 * unit, j.radius * 0.91) +
      '"/></g>';
  }
  const box = [Math.min(...x) - unit * 6, Math.min(...y) - unit * 6, w + unit * 12, h + unit * 12];
  return (
    '<svg aria-hidden="true" viewBox="' +
    box.join(' ') +
    '" fill="currentColor" stroke-linecap="round">' +
    markup +
    '</svg>'
  );
}
