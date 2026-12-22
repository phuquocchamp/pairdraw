// Activity sidebar of the tab editor (appended to PreConfig.js after header.js; runtime only, vendor/drawio is untouched).
// A tab of drawio's format panel, after Diagram/Style (or Style/Text/Arrange). drawio rebuilds those tabs on every
// selection change, so Format.immediateRefresh is wrapped to add the tab again and re-attach the same panel node.
// Toggle: the tab itself or Cmd/Ctrl+Shift+X (keys.js pairdrawActivity). Also makes the format panel resizable.
// Entries come from the daemon (sync.js S.activity) and are agent supplied: everything is set with textContent.
(function () {
  if (!window.pairdrawSync || !window.pairdrawHeader) return;
  var S = window.pairdrawSync;
  var READS = { get_diagram: true, screenshot: true, get_selection: true, export_diagram: true, list_versions: true, diff_versions: true };
  var RED = 'light-dark(#d13438, #f1707b)';
  var MUTED = 'light-dark(var(--secondary-text-color), var(--dark-secondary-text-color))';

  var CSS = [
    '.dg-act { white-space: normal; color: light-dark(var(--text-color), var(--dark-text-color)); font-size: 12px; }',
    '.dg-act-head { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 0 10px 8px; border-bottom: 1px solid light-dark(var(--border-color), var(--dark-border-color)); background: inherit; }',
    '.dg-act-title { font-weight: 600; flex: 1; }',
    '.dg-act-btn { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; box-sizing: border-box; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 4px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }',
    '.dg-act-btn:hover, .dg-act-btn[aria-pressed="true"], .dg-act-btn[aria-expanded="true"] { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-btn:focus-visible, .dg-act-row:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-act-list { padding: 4px; }',
    '.dg-act-row { display: block; width: 100%; text-align: left; padding: 6px 8px; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: default; }',
    '.dg-act-row[data-ids="true"] { cursor: pointer; }',
    '.dg-act-row:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-line { display: flex; flex-wrap: wrap; column-gap: 8px; align-items: baseline; }',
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
    '.dg-act-live[data-live="true"] { background: #2BD48F; animation: dg-pulse 1.1s ease-out infinite; }',
    '@media (prefers-reduced-motion: reduce) { .dg-act-live[data-live="true"] { animation: none; box-shadow: 0 0 0 3px rgba(43, 212, 143, 0.4); } }',
    '.dg-act-tab .dg-act-live { margin-right: 6px; vertical-align: 1px; }',
    '.dg-act-tab .dg-act-live:not([data-live="true"]) { display: none; }',
    // drawio fixes the format panel at 240px and has no splitter for it
    '.geEditor > div.geFormatContainer { width: var(--dg-fmt-w, 240px); }',
    '.dg-fmt-split { grid-column: 4; grid-row: 3; justify-self: start; width: 8px; margin-left: -4px; z-index: 2; cursor: ew-resize; touch-action: none; opacity: 0; transition: opacity 0.1s linear 0.1s; background: linear-gradient(light-dark(var(--dark-accent-text-color), var(--accent-text-color)), light-dark(var(--dark-accent-text-color), var(--accent-text-color))) no-repeat center/2px 100%; }',
    '.dg-fmt-split:hover, .dg-fmt-split[data-drag="true"] { opacity: 1; }',
    '.dg-fmt-split[hidden] { display: none; }',
    '.geEditor.dg-fmt-wide .geFormatContainer div:has(> .geStyleButton) { text-align: center; }'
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

  window.pairdrawOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var hideReads = false;
    var actOpen = false;


    var panel = el('div', 'geFormatContent dg-act');
    panel.id = 'dg-act';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-label', 'Activity');
    var tab = el('div', 'geFormatTitle dg-act-tab');
    var tabDot = el('i', 'dg-act-live');
    var tabText = el('div');
    tabText.appendChild(tabDot);
    tabText.appendChild(document.createTextNode('Activity'));
    tab.appendChild(tabText);
    tab.setAttribute('title', 'Activity (' + (/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl') + '+Shift+X)');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'dg-act');
    ui.initKeyboardButton(tab);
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

    // drawio's tab that was active when Activity opened: drawio still holds it as current, so a click on it is a
    // no-op there and is handled here.
    var prevLabel = null, prevPanel = null;
    var format = ui.format;
    var refresh0 = format.immediateRefresh;
    format.immediateRefresh = function () {
      var top = format.container.scrollTop;
      refresh0.apply(this, arguments);
      var titles = format.container.querySelector('.geFormatTitleContainer');
      if (!titles) return; // skipped: the panel is hidden
      titles.appendChild(tab);
      format.container.insertBefore(panel, titles.nextSibling);
      show();
      if (actOpen) format.container.scrollTop = top;
    };
    function show() {
      var titles = tab.parentNode;
      if (!titles) return;
      tab.classList.toggle('geActiveFormatTitle', actOpen);
      tab.setAttribute('aria-selected', actOpen ? 'true' : 'false');
      panel.style.display = actOpen ? '' : 'none';
      if (!actOpen) return;
      prevLabel = titles.querySelector('.geActiveFormatTitle:not(.dg-act-tab)');
      prevPanel = null;
      Array.prototype.forEach.call(format.container.children, function (c) {
        if (c !== panel && c.classList.contains('geFormatContent') && c.style.display !== 'none') {
          prevPanel = c;
          c.style.display = 'none';
        }
      });
      if (prevLabel) {
        prevLabel.classList.remove('geActiveFormatTitle');
        prevLabel.setAttribute('aria-selected', 'false');
      }
    }
    tab.addEventListener('click', function () { if (!actOpen) toggle(true); });
    // capture: runs before drawio's own handler on its tabs
    format.container.addEventListener('click', function (evt) {
      var t = evt.target.closest && evt.target.closest('.geFormatTitle');
      if (!actOpen || !t || t === tab) return;
      actOpen = false;
      show();
      if (t === prevLabel) {
        t.classList.add('geActiveFormatTitle');
        t.setAttribute('aria-selected', 'true');
        if (prevPanel) prevPanel.style.display = '';
      }
    }, true);
    ui.addListener('formatWidthChanged', function () {
      if (!ui.isFormatPanelVisible()) { actOpen = false; } // closing the format panel closes the tab
      else if (actOpen) format.refresh();
    });

    function select(entry) {
      var g = ui.editor.graph, m = g.model;
      var cells = (entry.ids || []).map(function (id) { return m.getCell(id); }).filter(function (c) { return c != null; });
      g.setSelectionCells(cells);
      if (cells.length) g.scrollCellToVisible(cells[0], true);
    }

    function render() {
      var items = S.activity.slice().sort(function (a, b) { return b.at - a.at; });
      var live = items.some(function (e) { return e.pending; });
      tabDot.setAttribute('data-live', live ? 'true' : 'false');
      liveDot.setAttribute('data-live', live ? 'true' : 'false');
      liveDot.setAttribute('aria-label', live ? 'A call is running' : 'Idle');
      if (!actOpen) return;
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
        var who = el('span', 'dg-act-client', e.source === 'mcp' ? 'agent' : e.client);
        if (e.source === 'mcp') who.title = e.client;
        line.appendChild(who);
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
      actOpen = open;
      render();
      if (open && !ui.isFormatPanelVisible()) ui.toggleFormatPanel(true); // refreshes on formatWidthChanged
      else format.immediateRefresh();
    }
    reads.addEventListener('click', function () {
      hideReads = !hideReads;
      reads.setAttribute('aria-pressed', hideReads ? 'true' : 'false');
      render();
    });
    window.addEventListener('pairdraw:activity', function () { toggle(!actOpen); });
    S.on('activity', render);

    // Format panel splitter: drag its left edge, double-click for the default 240px. The width is kept per browser.
    var grid = ui.formatContainer.parentNode; // .geEditor, the CSS grid
    var KEY = 'pairdraw.formatWidth', MIN = 240;
    var split = el('div', 'dg-fmt-split');
    split.setAttribute('role', 'separator');
    split.setAttribute('aria-orientation', 'vertical');
    split.setAttribute('title', 'Drag to resize, double-click to reset');
    grid.appendChild(split);
    function maxW() { return Math.max(MIN, Math.min(640, Math.floor(window.innerWidth / 2))); }
    function setW(w) {
      if (w == null) grid.style.removeProperty('--dg-fmt-w');
      else grid.style.setProperty('--dg-fmt-w', Math.round(Math.max(MIN, Math.min(maxW(), w))) + 'px');
      ui.refresh(true); // the canvas has a new size
      fit();
    }

    // drawio lays out Diagram/Style/Text/Arrange for 240px with fixed px lefts and widths, so a wider panel left them
    // in a 240px column. fit() measures drawio's own layout and widens it: in each row that reaches the right edge,
    // selects, text buttons and tables share the extra width and the controls after them move right; a row without
    // one keeps its group at the left edge (a label) and moves its other groups (an input with its stepper) right.
    var CONTENT = 219, RIGHT = 212; // content width and right edge of the controls at 240px
    function fit() {
      Array.prototype.forEach.call(ui.formatContainer.children, function (content) {
        if (!content.classList.contains('geFormatContent') || content === panel) return;
        Array.prototype.forEach.call(content.querySelectorAll('[data-dg-fit]'), function (e) {
          var o = JSON.parse(e.getAttribute('data-dg-fit'));
          e.style.left = o.l; e.style.width = o.w; e.style.maxWidth = o.m;
          e.removeAttribute('data-dg-fit');
        });
        if (content.style.display === 'none') return;
        var box = content.getBoundingClientRect();
        var extra = Math.floor(box.width) - CONTENT;
        grid.classList.toggle('dg-fmt-wide', extra > 0);
        if (extra <= 0) return;
        var items = [];
        (function walk(p) {
          Array.prototype.forEach.call(p.children, function (e) {
            var cs = getComputedStyle(e);
            var abs = cs.position === 'absolute' && /px$/.test(cs.left);
            var fixedW = /px$/.test(e.style.width) || e.classList.contains('geFullWidthElement') || e.classList.contains('geColorBtn');
            if (!abs && !fixedW) return walk(e);
            var r = e.getBoundingClientRect();
            if (!r.width) return; // in a collapsed section: fitted when it opens
            var stretchy = e.tagName === 'SELECT' || e.tagName === 'TABLE' || e.classList.contains('geStyleBtn') ||
              (e.tagName === 'BUTTON' && !e.classList.contains('geColorBtn') && e.textContent.trim() !== '') ||
              (e.tagName === 'DIV' && r.width >= 100);
            items.push({ e: e, p: p, abs: abs, grow: fixedW && stretchy && r.width >= 40, l: r.left - box.left, r: r.right - box.left, t: r.top, b: r.bottom });
          });
        })(content);
        var rows = [];
        items.forEach(function (it) {
          var row = rows.find(function (w) { return w.p === it.p && it.t < w.b - 2 && it.b > w.t + 2; });
          if (row) { row.list.push(it); row.t = Math.min(row.t, it.t); row.b = Math.max(row.b, it.b); }
          else rows.push({ p: it.p, t: it.t, b: it.b, list: [it] });
        });
        var changes = [];
        rows.forEach(function (w) {
          if (Math.max.apply(null, w.list.map(function (it) { return it.r; })) < RIGHT - 16) return;
          var growers = w.list.filter(function (it) { return it.grow; });
          var g = growers.length ? Math.floor(extra / growers.length) : 0;
          w.list.sort(function (a, b) { return a.l - b.l; });
          var start = 0, end = -Infinity;
          w.list.forEach(function (it) { if (it.l > end + 4) start = it.l; it.group = start; end = Math.max(end, it.r); });
          w.list.forEach(function (it) {
            var shift = growers.length ? growers.filter(function (o) { return o !== it && o.r <= it.l + 2; }).length * g : it.group < 8 ? 0 : extra;
            var cs = getComputedStyle(it.e);
            changes.push([it.e, it.abs && shift ? parseFloat(cs.left) + shift : null, it.grow ? parseFloat(cs.width) + g : null]);
          });
        });
        changes.forEach(function (c) {
          var e = c[0];
          e.setAttribute('data-dg-fit', JSON.stringify({ l: e.style.left, w: e.style.width, m: e.style.maxWidth }));
          if (c[1] != null) e.style.left = c[1] + 'px';
          if (c[2] != null) { e.style.width = c[2] + 'px'; if (e.style.maxWidth) e.style.maxWidth = 'none'; }
        });
      });
    }
    // drawio rebuilds the panels on selection changes and adds rows on edits; opening a section shows new rows
    var fitFrame = 0;
    new MutationObserver(function () {
      cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(fit);
    }).observe(ui.formatContainer, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    function showSplit() { split.hidden = !ui.isFormatPanelVisible(); }
    var saved = parseInt(localStorage.getItem(KEY), 10);
    if (saved > MIN) setW(saved);
    showSplit();
    ui.addListener('formatWidthChanged', showSplit);
    var drag = null, frame = 0, lastW = null;
    split.addEventListener('pointerdown', function (evt) {
      drag = { x: evt.clientX, w: ui.formatContainer.offsetWidth };
      split.setPointerCapture(evt.pointerId);
      split.setAttribute('data-drag', 'true');
      evt.preventDefault();
    });
    split.addEventListener('pointermove', function (evt) {
      if (!drag) return;
      lastW = drag.w + drag.x - evt.clientX;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(function () { setW(lastW); });
    });
    function end() {
      if (!drag) return;
      drag = null;
      cancelAnimationFrame(frame);
      if (lastW != null) setW(lastW);
      lastW = null;
      split.removeAttribute('data-drag');
      localStorage.setItem(KEY, String(ui.formatContainer.offsetWidth));
    }
    split.addEventListener('pointerup', end);
    split.addEventListener('pointercancel', end);
    split.addEventListener('dblclick', function () { setW(null); localStorage.removeItem(KEY); });
    render();
  });
})();
