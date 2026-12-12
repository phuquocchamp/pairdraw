// Activity sidebar of the tab editor (appended to PreConfig.js after header.js; runtime only, vendor/drawio is untouched).
// Docked as a fifth column of drawio's CSS grid (.geEditor), right of the format panel, so the canvas shrinks and
// grows with it and closing the panel gives the full canvas back. Toggle: the "Activity" button in the header or
// Cmd/Ctrl+Shift+X (keys.js diagentActivity).
// Entries come from the daemon (sync.js S.activity) and are agent supplied: everything is set with textContent.
(function () {
  if (!window.diagentSync || !window.diagentHeader) return;
  var S = window.diagentSync;
  var READS = { get_diagram: true, screenshot: true, get_selection: true, export_diagram: true, list_versions: true, diff_versions: true };
  var RED = 'light-dark(#d13438, #f1707b)';
  var MUTED = 'light-dark(var(--secondary-text-color), var(--dark-secondary-text-color))';

  var CSS = [
    '.geEditor.dg-act-open { grid-template-columns: min-content min-content 1fr min-content var(--dg-act-w, 340px); }',
    '.dg-act { grid-column: 5; grid-row: 3; min-height: 0; min-width: 0; display: flex; flex-direction: column; box-sizing: border-box; border-left: 1px solid light-dark(var(--border-color), var(--dark-border-color)); background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); font-size: 12px; z-index: 1; }',
    '.dg-act[hidden] { display: none; }',
    '.dg-act-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid light-dark(var(--border-color), var(--dark-border-color)); flex: none; }',
    '.dg-act-title { font-weight: 600; flex: 1; }',
    '.dg-act-btn { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; box-sizing: border-box; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 11px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }',
    '.dg-act-btn:hover, .dg-act-btn[aria-pressed="true"], .dg-act-btn[aria-expanded="true"] { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-btn:focus-visible, .dg-act-row:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-act-list { flex: 1; min-height: 0; overflow-y: auto; padding: 4px; }',
    '.dg-act-row { display: block; width: 100%; text-align: left; padding: 6px 8px; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: default; }',
    '.dg-act-row[data-ids="true"] { cursor: pointer; }',
    '.dg-act-row:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-line { display: flex; gap: 8px; align-items: baseline; }',
    '.dg-act-line > span { white-space: nowrap; }',
    '.dg-act-time, .dg-act-ms { color: ' + MUTED + '; font-variant-numeric: tabular-nums; }',
    '.dg-act-tool { font-weight: 600; }',
    '.dg-act-ms { margin-left: auto; }',
    '.dg-act-summary, .dg-act-error { margin-top: 2px; white-space: pre-wrap; word-break: break-word; }',
    '.dg-act-row[data-read="true"] { color: ' + MUTED + '; }',
    '.dg-act-row[data-read="true"] .dg-act-tool { font-weight: 400; }',
    '.dg-act-row[data-ok="false"] .dg-act-tool, .dg-act-error { color: ' + RED + '; }',
    '.dg-act-empty { padding: 10px 8px; color: ' + MUTED + '; }',
    '.dg-act-live { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; background: #9aa0a6; }',
    '.dg-act-live[data-live="true"], .dg-act-btn[data-live="true"] .dg-act-live { background: #2BD48F; animation: dg-pulse 1.1s ease-out infinite; }',
    '@media (prefers-reduced-motion: reduce) { .dg-act-live[data-live="true"], .dg-act-btn[data-live="true"] .dg-act-live { animation: none; box-shadow: 0 0 0 3px rgba(43, 212, 143, 0.4); } }'
  ].join('\n');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  function clock(at) {
    var d = new Date(at);
    return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
  }
  function dur(ms) { return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s'; }

  window.diagentOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var grid = ui.menubarContainer.parentNode; // .geEditor, the CSS grid
    var hideReads = false;

    var btn = el('button', 'dg-act-btn');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'dg-act');
    btn.setAttribute('title', 'Activity (' + (/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl') + '+Shift+X)');
    btn.appendChild(el('i', 'dg-act-live'));
    btn.appendChild(el('span', null, 'Activity'));
    window.diagentHeader.right.appendChild(btn);

    var panel = el('aside', 'dg-act');
    panel.id = 'dg-act';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Activity');
    var head = el('div', 'dg-act-head');
    var liveDot = el('i', 'dg-act-live');
    liveDot.setAttribute('role', 'status');
    head.appendChild(liveDot);
    head.appendChild(el('span', 'dg-act-title', 'Activity'));
    var reads = el('button', 'dg-act-btn', 'Hide reads');
    reads.type = 'button';
    reads.setAttribute('aria-pressed', 'false');
    head.appendChild(reads);
    var list = el('div', 'dg-act-list');
    panel.appendChild(head);
    panel.appendChild(list);
    grid.appendChild(panel);

    function select(entry) {
      var g = ui.editor.graph, m = g.model;
      var cells = (entry.ids || []).map(function (id) { return m.getCell(id); }).filter(function (c) { return c != null; });
      g.setSelectionCells(cells);
      if (cells.length) g.scrollCellToVisible(cells[0], true);
    }

    function render() {
      var items = S.activity.slice().sort(function (a, b) { return b.at - a.at; });
      var live = items.some(function (e) { return e.pending; });
      btn.setAttribute('data-live', live ? 'true' : 'false');
      liveDot.setAttribute('data-live', live ? 'true' : 'false');
      liveDot.setAttribute('aria-label', live ? 'A call is running' : 'Idle');
      if (panel.hidden) return;
      list.textContent = '';
      var shown = 0;
      items.forEach(function (e) {
        var read = !!READS[e.tool];
        if (hideReads && read) return;
        shown++;
        var row = el('button', 'dg-act-row');
        row.type = 'button';
        row.setAttribute('data-read', read ? 'true' : 'false');
        row.setAttribute('data-ok', e.pending ? 'pending' : e.ok ? 'true' : 'false');
        row.setAttribute('data-source', e.source);
        row.setAttribute('data-ids', e.ids && e.ids.length ? 'true' : 'false');
        var line = el('div', 'dg-act-line');
        line.appendChild(el('span', 'dg-act-time', clock(e.at)));
        line.appendChild(el('span', 'dg-act-client', e.client));
        line.appendChild(el('span', 'dg-act-tool', e.tool));
        line.appendChild(el('span', 'dg-act-ms', e.pending ? 'running' : dur(e.ms)));
        row.appendChild(line);
        if (e.summary) row.appendChild(el('div', 'dg-act-summary', e.summary));
        if (!e.pending && !e.ok) row.appendChild(el('div', 'dg-act-error', e.error || 'failed'));
        if (e.ids && e.ids.length) row.addEventListener('click', function () { select(e); });
        list.appendChild(row);
      });
      if (!shown) list.appendChild(el('div', 'dg-act-empty', 'No activity yet'));
    }

    function toggle(open) {
      panel.hidden = !open;
      grid.classList.toggle('dg-act-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      render();
      ui.refresh(true); // the canvas has a new size
    }
    btn.addEventListener('click', function () { toggle(panel.hidden); });
    reads.addEventListener('click', function () {
      hideReads = !hideReads;
      reads.setAttribute('aria-pressed', hideReads ? 'true' : 'false');
      render();
    });
    window.addEventListener('diagent:activity', function () { toggle(panel.hidden); });
    S.on('activity', render);
    render();
  });
})();
