// Activity sidebar of the tab editor (appended to PreConfig.js after header.js; runtime only, vendor/drawio is untouched).
// A tab of drawio's format panel, after Diagram/Style (or Style/Text/Arrange). drawio rebuilds those tabs on every
// selection change, so Format.immediateRefresh is wrapped to add the tab again and re-attach the same panel node.
// Toggle: the tab itself or Cmd/Ctrl+Shift+X (keys.js pairdrawActivity). Also makes the format panel resizable.
// Entries come from the daemon (sync.js S.activity) and are agent supplied: everything is set with textContent.
(function () {
  if (!window.pairdrawSync || !window.pairdrawHeader) return;
  var S = window.pairdrawSync;
  var READS = ['get_diagram', 'screenshot', 'get_selection', 'get_requests', 'export_diagram', 'list_versions', 'diff_versions'];
  var CHANGES = ['patch_diagram', 'edit_pages', 'add_note', 'clear_notes', 'restore_version', 'edit', 'request'];
  var RED = 'light-dark(#d13438, #f1707b)';
  var MUTED = 'light-dark(var(--secondary-text-color), var(--dark-secondary-text-color))';

  var CARD = 'light-dark(var(--card-color), var(--dark-card-color))';
  var BORDER = 'light-dark(var(--border-color), var(--dark-border-color))';

  var CSS = [
    '.dg-act { white-space: normal; color: light-dark(var(--text-color), var(--dark-text-color)); font-size: 12px; }',
    '.dg-act-head { position: sticky; top: 0; z-index: 1; padding: 0 8px 8px; background: inherit; }',
    '.dg-act-filter { display: flex; gap: 2px; padding: 2px; border-radius: 7px; background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.08)); }',
    '.dg-act-filter button { flex: 1 1 auto; height: 24px; padding: 0 5px; border: 0; border-radius: 5px; background: transparent; color: ' + MUTED + '; font: inherit; font-weight: 600; cursor: pointer; }',
    '.dg-act-filter button[aria-pressed="true"] { background: light-dark(var(--card-color), rgba(255, 255, 255, 0.18)); color: inherit; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16); }',
    '.dg-act button:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-act-list { padding: 0 8px 8px; }',
    '.dg-act-minute { display: flex; align-items: center; gap: 8px; padding: 6px 6px 2px; font-weight: 600; font-variant-numeric: tabular-nums; }',
    '.dg-act-minute::after { content: ""; flex: 1; height: 1px; background: ' + BORDER + '; }',
    '.dg-act-item { border-radius: 6px; }',
    '.dg-act-item[data-open="true"] { background: ' + CARD + '; box-shadow: 0 0 0 1px ' + BORDER + '; margin: 2px 0; }',
    '.dg-act-row { display: flex; align-items: flex-start; gap: 8px; width: 100%; box-sizing: border-box; text-align: left; padding: 6px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; line-height: 16px; cursor: pointer; }',
    '.dg-act-row:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-dot { flex: none; box-sizing: border-box; width: 8px; height: 8px; margin-top: 4px; border-radius: 50%; background: #2BD48F; }',
    '.dg-act-row[data-read="true"] .dg-act-dot { background: rgba(43, 212, 143, 0.4); }',
    '.dg-act-row[data-source="tab"] .dg-act-dot { background: transparent; border: 2px solid ' + MUTED + '; }',
    '.dg-act-row[data-ok="false"] .dg-act-dot { background: ' + RED + '; border: 0; }',
    // the tool goes below the text when the panel is too narrow for both
    '.dg-act-line { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; column-gap: 8px; }',
    '.dg-act-did { flex: 1 1 auto; max-width: 100%; font-weight: 600; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.dg-act-row[data-read="true"] .dg-act-did { font-weight: 400; color: ' + MUTED + '; }',
    '.dg-act-row[data-ok="false"] .dg-act-did, .dg-act-error { color: ' + RED + '; }',
    '.dg-act-tool, .dg-act-label { color: ' + MUTED + '; font-size: 11px; }',
    '.dg-act-more { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 2px 10px 10px 22px; line-height: 16px; }',
    '.dg-act-meta { display: flex; flex-wrap: wrap; column-gap: 10px; color: ' + MUTED + '; font-variant-numeric: tabular-nums; }',
    '.dg-act-client, .dg-act-names, .dg-act-error { white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.dg-act-buttons { display: flex; flex-wrap: wrap; gap: 6px; }',
    '.dg-act-show, .dg-act-select, .dg-show-exit { height: 26px; padding: 0 10px; border: 1px solid ' + BORDER + '; border-radius: 6px; background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }',
    '.dg-act-show:hover, .dg-act-select:hover, .dg-show-exit:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-act-show[aria-pressed="true"], .dg-act-show[aria-pressed="true"]:hover { border-color: #7c3aed; background: #7c3aed; color: #fff; }',
    '.dg-showing .dg-review-mark { display: none; }',
    '.dg-show { grid-column: 3; grid-row: 3; align-self: end; justify-self: center; margin-bottom: 26px; max-width: calc(100% - 160px); box-sizing: border-box; display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 6px 0 12px; border: 2px solid light-dark(#7c3aed, #a78bfa); border-radius: 9px; background: ' + CARD + '; color: light-dark(var(--text-color), var(--dark-text-color)); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18); font-size: 12px; white-space: nowrap; z-index: 2; }',
    '.dg-show[hidden] { display: none; }',
    '.dg-show-text { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }',
    '.dg-show-exit { flex: none; }',
    '.dg-show-exit:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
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

  function minuteOf(at) {
    var d = new Date(at), day = d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ';
    return day + clock(at).slice(0, 5);
  }

  // Counts of a daemon summary ("addNode 8, update 16"; tab edits: "add 2, update 1") as a sentence, and by kind of change.
  var OPS = {
    addNode: ['added', 'node'], addEdge: ['added', 'edge'], group: ['added', 'group'], add: ['added', 'cell'], update: ['updated', 'cell'],
    remove: ['removed', 'cell'], pin: ['pinned', 'cell'], addPage: ['added', 'page'], renamePage: ['renamed', 'page'],
    removePage: ['removed', 'page'], duplicatePage: ['duplicated', 'page'], movePage: ['moved', 'page']
  };
  function counts(summary) {
    var out = { text: '', added: 0, updated: 0, removed: 0 }, last = null;
    out.text = summary.split(', ').map(function (part) {
      var m = /^(\w+) (\d+)$/.exec(part), op = m && OPS[m[1]];
      if (!op) return /^layout /.test(part) ? 'ran the layout' : part;
      if (out[op[0]] != null) out[op[0]] += Number(m[2]);
      var verb = op[0] === last ? '' : op[0] + ' ';
      last = op[0];
      return verb + m[2] + ' ' + op[1] + (m[2] === '1' ? '' : 's');
    }).join(', ');
    return out;
  }
  var upper = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
  function did(e) {
    var s = e.summary || '', words = e.tool.replace(/_/g, ' ');
    if (e.pending || !e.ok) return (e.pending ? 'Running: ' : 'Failed: ') + (s || words);
    switch (e.tool) {
      case 'patch_diagram': case 'edit_pages': return upper(counts(s).text) || 'No changes';
      case 'edit': return 'You ' + (s === 'page change' ? 'changed a page' : counts(s).text);
      case 'request': return 'You asked: ' + s;
      case 'screenshot': return 'Took a screenshot';
      case 'get_diagram': return 'Read ' + (s || 'the diagram');
      case 'get_selection': return 'Read the selection';
      case 'get_requests': return 'Read ' + (s || 'requests');
      case 'export_diagram': return 'Exported ' + s.split(' ')[0].toUpperCase();
      case 'list_versions': return 'Listed versions';
      case 'diff_versions': return 'Compared versions';
      case 'restore_version': return upper(s.replace('restore', 'restored'));
      case 'add_note': return 'Note: ' + s;
      case 'clear_notes': return 'Cleared all notes';
      case 'open_in_editor': return 'Opened in editor';
      default: return upper(words);
    }
  }

  window.pairdrawOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var filter = 'All';
    var expanded = null; // id of the open entry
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
    var filters = el('div', 'dg-act-filter');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filter activity');
    ['All', 'Changes', 'Reads', 'Errors'].forEach(function (name) {
      var b = el('button', null, name);
      b.type = 'button';
      b.setAttribute('aria-pressed', name === filter ? 'true' : 'false');
      b.addEventListener('click', function () {
        filter = name;
        Array.prototype.forEach.call(filters.children, function (c) { c.setAttribute('aria-pressed', c === b ? 'true' : 'false'); });
        render();
      });
      filters.appendChild(b);
    });
    head.appendChild(filters);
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

    // ---- Show on canvas: highlights the cells of an entry and dims the rest. View only: the model is not touched. ----
    var graph = ui.editor.graph;
    var DIM = 0.25, LINKED = 0.6; // LINKED: what a highlighted edge connects, and the containers of highlighted cells
    var shown = null; // the entry
    var halos = [], dimmed = [];
    var pill = el('div', 'dg-show');
    pill.setAttribute('role', 'status');
    pill.hidden = true;
    var pillText = el('span', 'dg-show-text');
    var exit = el('button', 'dg-show-exit', 'Exit (Esc)');
    exit.type = 'button';
    exit.addEventListener('click', function () { highlight(null); });
    pill.appendChild(pillText);
    pill.appendChild(exit);
    ui.diagramContainer.parentNode.appendChild(pill);

    function liveIds(e) {
      var removed = (e.changes && e.changes.removed) || [];
      return (e.ids || []).filter(function (id) { return removed.indexOf(id) < 0; });
    }
    // The table (a list or table container) a row is in.
    function tableOf(cell) {
      var table = null;
      for (var p = cell && cell.parent; p; p = p.parent) {
        if (/^(stack|table)Layout$/.test(graph.getCurrentCellStyle(p).childLayout)) table = p;
      }
      return table;
    }
    function clearShow() {
      halos.forEach(function (h) { h.destroy(); });
      dimmed.forEach(function (n) { n.style.opacity = ''; });
      halos = [];
      dimmed = [];
    }
    function halo(cell, width, opacity, markers) {
      var state = graph.view.getState(cell);
      if (!state) return;
      var h = new mxCellHighlight(graph, Editor.isDarkMode() ? '#a78bfa' : '#7c3aed', width);
      h.opacity = opacity;
      if (graph.model.isEdge(cell)) h.getStrokeWidth = function () { return width / graph.view.scale; }; // same width at every zoom
      else h.spacing = 3;
      h.highlight(state);
      if (!markers && h.shape) {
        h.shape.style = Object.assign({}, h.shape.style, { startArrow: 'none', endArrow: 'none' });
        h.shape.redraw();
      }
      halos.push(h);
    }
    function drawShow() {
      clearShow();
      graph.container.classList.toggle('dg-showing', shown != null);
      pill.hidden = shown == null;
      if (!shown) return [];
      var m = graph.model, ids = liveIds(shown);
      var cells = ids.map(function (id) { return m.getCell(id); }).filter(function (c) { return c != null; });
      pillText.textContent = cells.length === 0 ? 'None of these cells are on this page'
        : did(shown) + ' at ' + clock(shown.at) + (cells.length < ids.length ? ' (' + cells.length + ' of ' + ids.length + ' on this page)' : '');
      pillText.title = pillText.textContent;
      if (cells.length === 0) return [];
      var hit = new Set(), linked = new Set();
      cells.forEach(function (c) {
        m.getDescendants(c).forEach(function (d) { hit.add(d); });
        for (var p = c.parent; p; p = p.parent) linked.add(p);
        if (!m.isEdge(c)) return;
        [c.source, c.target].forEach(function (t) {
          if (t) m.getDescendants(tableOf(t) || t).forEach(function (d) { linked.add(d); });
        });
      });
      graph.view.states.visit(function (key, state) {
        if (hit.has(state.cell)) return;
        [state.shape, state.text].forEach(function (s) {
          if (!s || !s.node) return;
          s.node.style.opacity = linked.has(state.cell) ? LINKED : DIM;
          dimmed.push(s.node);
        });
      });
      // a cell inside a highlighted one needs no outline of its own
      var given = new Set(cells);
      cells.forEach(function (c) {
        if (!m.isEdge(c)) for (var p = c.parent; p; p = p.parent) if (given.has(p)) return;
        halo(c, 2.5, 100, true);
        halo(c, 9, 28, false);
      });
      return cells;
    }
    function highlight(entry) {
      shown = entry;
      if (entry) graph.clearSelection();
      var cells = drawShow();
      render();
      if (!cells.length) return;
      var v = graph.view, box = null;
      cells.forEach(function (c) {
        // an edge comes with what it connects
        [c].concat(c.edge ? [tableOf(c.source) || c.source, tableOf(c.target) || c.target] : []).forEach(function (part) {
          var s = part && v.getState(part);
          if (!s) return;
          if (box) box.add(s); else box = new mxRectangle(s.x, s.y, s.width, s.height);
        });
      });
      var c = graph.container;
      if (!box || (box.x >= c.scrollLeft && box.y >= c.scrollTop && box.x + box.width <= c.scrollLeft + c.clientWidth && box.y + box.height <= c.scrollTop + c.clientHeight)) return;
      // never zooms in; the border leaves room for the tool group and the pill
      graph.fitWindow(new mxRectangle(box.x / v.scale - v.translate.x, box.y / v.scale - v.translate.y, box.width / v.scale, box.height / v.scale), 160, v.scale);
    }
    var redraw = function () { if (shown) drawShow(); };
    [mxEvent.SCALE_AND_TRANSLATE, mxEvent.SCALE, mxEvent.TRANSLATE].forEach(function (n) { graph.view.addListener(n, redraw); });
    graph.model.addListener(mxEvent.CHANGE, redraw);
    graph.addListener(mxEvent.CLICK, function () { if (shown) highlight(null); });
    document.addEventListener('keydown', function (evt) {
      if (evt.key !== 'Escape' || !shown || graph.isEditing() || /^(INPUT|TEXTAREA|SELECT)$/.test(evt.target.tagName)) return;
      evt.preventDefault();
      evt.stopPropagation();
      highlight(null);
    }, true);

    function matches(e) {
      var failed = !e.pending && !e.ok;
      if (filter === 'Errors') return failed;
      if (filter === 'Reads') return READS.indexOf(e.tool) >= 0;
      return filter === 'All' || (!failed && CHANGES.indexOf(e.tool) >= 0);
    }
    function labelOf(cell) {
      var html = cell ? ui.editor.graph.convertValueToString(cell) || '' : '';
      return (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim(); // inert: runs nothing
    }
    // "orders.user_id" for the row "FK user_id: uuid" of the table "orders", else the label
    function pathOf(cell) {
      var table = labelOf(tableOf(cell));
      var own = labelOf(cell) || (table ? (cell.children || []).map(labelOf).join(' ').trim() : '');
      return table && own ? table + '.' + own.replace(/^((PK|FK|UK)\b[,\s]*)+/, '').replace(/\s*:.*$/, '') : own;
    }
    // The name of a cell of the open page, else what an edge connects, else the id.
    function nameOf(id) {
      var c = graph.model.getCell(id);
      if (!c) return id;
      var a = c.edge && c.source && pathOf(c.source), b = c.edge && c.target && pathOf(c.target);
      return pathOf(c) || (a && b ? a + ' to ' + b : id);
    }
    var MAX_NAMES = 8;
    function names(label, ids, total) {
      var box = el('div');
      total = Math.max(total, ids.length);
      box.appendChild(el('div', 'dg-act-label', label + ' ' + total));
      var first = ids.slice(0, MAX_NAMES).map(nameOf);
      if (total > first.length) first.push('+' + (total - first.length) + ' more');
      box.appendChild(el('div', 'dg-act-names', first.join(', ')));
      return box;
    }
    function details(e) {
      var more = el('div', 'dg-act-more');
      var meta = el('div', 'dg-act-meta');
      meta.appendChild(el('span', 'dg-act-time', clock(e.at)));
      meta.appendChild(el('span', 'dg-act-ms', e.pending ? 'running' : dur(e.ms)));
      meta.appendChild(el('span', 'dg-act-client', e.source === 'tab' ? 'you' : e.client));
      more.appendChild(meta);
      if (!e.pending && !e.ok) more.appendChild(el('div', 'dg-act-error', e.error || 'failed'));
      if (e.tool === 'export_diagram' || e.tool === 'diff_versions') more.appendChild(el('div', 'dg-act-names', e.summary));
      var ch = e.changes, n = counts(e.summary || '');
      if (ch) ['added', 'updated', 'removed'].forEach(function (k) {
        if (ch[k].length) more.appendChild(names(upper(k), ch[k], n[k]));
      });
      if (liveIds(e).length) {
        var on = shown != null && shown.id === e.id;
        var buttons = el('div', 'dg-act-buttons');
        var a = el('button', 'dg-act-show', on ? 'Hide highlight' : 'Show on canvas');
        a.type = 'button';
        a.setAttribute('aria-pressed', on ? 'true' : 'false');
        a.addEventListener('click', function () { highlight(on ? null : e); });
        var b = el('button', 'dg-act-select', 'Select');
        b.type = 'button';
        b.addEventListener('click', function () { highlight(null); select(e); });
        buttons.appendChild(a);
        buttons.appendChild(b);
        more.appendChild(buttons);
      }
      return more;
    }

    function render() {
      var items = S.activity.slice().sort(function (a, b) { return b.at - a.at; });
      tabDot.setAttribute('data-live', items.some(function (e) { return e.pending; }) ? 'true' : 'false');
      if (!actOpen) return;
      // the rows are rebuilt: the focused one gets its focus back
      var focused = list.contains(document.activeElement) ? document.activeElement : null;
      var focusId = focused && focused.closest('.dg-act-item').getAttribute('data-id');
      list.textContent = '';
      var minute = null;
      items.filter(matches).forEach(function (e) {
        if (minuteOf(e.at) !== minute) {
          minute = minuteOf(e.at);
          list.appendChild(el('div', 'dg-act-minute', minute));
        }
        var open = e.id === expanded;
        var item = el('div', 'dg-act-item');
        item.setAttribute('data-id', e.id);
        item.setAttribute('data-open', open ? 'true' : 'false');
        var row = el('button', 'dg-act-row');
        row.type = 'button';
        row.setAttribute('aria-expanded', open ? 'true' : 'false');
        row.setAttribute('data-read', READS.indexOf(e.tool) >= 0 ? 'true' : 'false');
        row.setAttribute('data-ok', e.pending ? 'pending' : e.ok ? 'true' : 'false');
        row.setAttribute('data-source', e.source);
        var dot = el('i', 'dg-act-dot' + (e.pending ? ' dg-act-live' : ''));
        if (e.pending) dot.setAttribute('data-live', 'true');
        row.appendChild(dot);
        var line = el('span', 'dg-act-line');
        line.appendChild(el('span', 'dg-act-did', did(e)));
        line.appendChild(el('span', 'dg-act-tool', e.tool));
        row.appendChild(line);
        row.addEventListener('click', function () {
          expanded = open ? null : e.id;
          render();
        });
        item.appendChild(row);
        if (open) item.appendChild(details(e));
        list.appendChild(item);
        if (e.id === focusId) (item.querySelector('.' + focused.className) || row).focus({ preventScroll: true });
      });
      if (minute == null) list.appendChild(el('div', 'dg-act-empty', filter === 'All' ? 'No activity yet' : 'Nothing here'));
    }

    function toggle(open) {
      actOpen = open;
      render();
      if (open && !ui.isFormatPanelVisible()) ui.toggleFormatPanel(true); // refreshes on formatWidthChanged
      else format.immediateRefresh();
    }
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
