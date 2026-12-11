// Header of the tab editor (appended to PreConfig.js after sync.js; runtime only, vendor/drawio is untouched).
//   Title spot: real file name (full path on hover) and the save state.
//   Right of the menubar row: agent status pill and the lint badge with its issue panel.
// Needs window.diagentSync from sync.js, so it does nothing in the standalone editor (no ?file=).
// Brand: the Agent green is used for the agent dot only, never for text. Fonts and sizes follow drawio.
(function () {
  if (!window.diagentSync) return;
  var S = window.diagentSync;
  var HOLD_MS = 700; // a pulse stays visible at least this long, however short the patch

  var CSS = [
    // drawio's own "Unsaved changes" status: the daemon saves, our state replaces it
    '.geStatus { display: none !important; }',
    '.geFilename { cursor: default !important; }',
    '.dg-save { display: inline-flex; align-items: center; gap: 6px; margin-left: 10px; font-size: 12px; vertical-align: 3px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; box-sizing: border-box; background: currentColor; }',
    '.dg-save[data-state="saved"] .dg-dot { background: light-dark(#8a8f98, #6b7280); }',
    '.dg-save[data-state="saving"] .dg-dot { background: light-dark(#c98a00, #e0a526); }',
    '.dg-save[data-state="changed-on-disk"] .dg-dot { background: light-dark(#0b57d0, #52a5f6); }',
    '.dg-save[data-state="offline"] .dg-dot { background: transparent; border: 1.5px solid light-dark(#d13438, #f1707b); }',
    '.dg-right { position: absolute; right: 12px; top: 32px; height: 30px; display: flex; align-items: center; gap: 8px; font-size: 12px; z-index: 1; }',
    '.dg-pill, .dg-lint { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; box-sizing: border-box; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 11px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); font: inherit; font-size: 12px; line-height: 20px; white-space: nowrap; }',
    '.dg-pill .dg-dot { background: #9aa0a6; }',
    '.dg-pill[data-online="true"] .dg-dot { background: #2BD48F; }',
    '.dg-pill[data-state="pulsing"] .dg-dot { animation: dg-pulse 1.1s ease-out infinite; }',
    '@keyframes dg-pulse { 0% { box-shadow: 0 0 0 0 rgba(43, 212, 143, 0.65); } 100% { box-shadow: 0 0 0 7px rgba(43, 212, 143, 0); } }',
    '@media (prefers-reduced-motion: reduce) { .dg-pill[data-state="pulsing"] .dg-dot { animation: none; box-shadow: 0 0 0 3px rgba(43, 212, 143, 0.4); } }',
    '.dg-lint { cursor: pointer; }',
    '.dg-lint:hover, .dg-lint[aria-expanded="true"] { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-lint:focus-visible, .dg-issue:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-lint[data-level="error"] { color: light-dark(#b3261e, #f2b8b5); border-color: light-dark(#e6a8a4, #8c3a35); }',
    '.dg-lint[data-level="warning"] { color: light-dark(#8a5a00, #f0c36d); border-color: light-dark(#e3c27a, #7a5c1f); }',
    '.dg-panel { position: absolute; right: 12px; top: 62px; width: 380px; max-height: min(60vh, 480px); overflow-y: auto; box-sizing: border-box; padding: 4px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 6px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18); font-size: 12px; z-index: 2000; white-space: normal; }',
    '.dg-panel[hidden] { display: none; }',
    '.dg-empty { padding: 10px 8px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-issue { display: block; width: 100%; text-align: left; padding: 6px 8px; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: pointer; }',
    '.dg-issue:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-issue-head { display: flex; gap: 6px; align-items: baseline; }',
    '.dg-sev { font-weight: 600; }',
    '.dg-issue[data-severity="error"] .dg-sev { color: light-dark(#b3261e, #f2b8b5); }',
    '.dg-issue[data-severity="warning"] .dg-sev { color: light-dark(#8a5a00, #f0c36d); }',
    '.dg-rule { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-msg { margin-top: 2px; }',
    '.dg-hint { margin-top: 2px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }'
  ].join('\n');

  var LABELS = { saved: 'Saved', saving: 'Saving', 'changed-on-disk': 'Changed on disk', offline: 'Offline' };
  var H = window.diagentHeader = { pillHistory: [], pillState: null };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };

  window.diagentOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var name = S.file.split('/').pop();

    // ---- title spot: file name, path on hover, save state ----
    var saveEl = el('span', 'dg-save');
    saveEl.setAttribute('role', 'status');
    saveEl.setAttribute('aria-live', 'polite');
    saveEl.appendChild(el('i', 'dg-dot'));
    var saveText = el('span');
    saveEl.appendChild(saveText);

    function renderName() {
      if (!ui.fname) return;
      ui.fname.textContent = name;
      ui.fname.setAttribute('title', S.file);
      if (!saveEl.parentNode) ui.fname.parentNode.appendChild(saveEl);
      document.title = name + ' - ' + ui.editor.appName;
    }
    var descriptorChanged = ui.descriptorChanged;
    ui.descriptorChanged = function () {
      var r = descriptorChanged.apply(this, arguments);
      renderName();
      return r;
    };
    var updateTitle = ui.updateDocumentTitle;
    ui.updateDocumentTitle = function () {
      var r = updateTitle.apply(this, arguments);
      document.title = name + ' - ' + ui.editor.appName;
      return r;
    };
    function renderSave() {
      saveEl.setAttribute('data-state', S.status);
      saveText.textContent = LABELS[S.status] || S.status;
    }
    S.on('status', renderSave);
    renderSave();
    renderName();

    // ---- right side of the menubar row ----
    var right = el('div', 'dg-right');
    var pill = el('span', 'dg-pill');
    pill.setAttribute('role', 'status');
    var agentDot = el('i', 'dg-dot');
    var pillText = el('span');
    pill.appendChild(agentDot);
    pill.appendChild(pillText);
    var lint = el('button', 'dg-lint');
    lint.type = 'button';
    lint.setAttribute('aria-haspopup', 'dialog');
    lint.setAttribute('aria-expanded', 'false');
    var panel = el('div', 'dg-panel');
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Lint issues');
    right.appendChild(pill);
    right.appendChild(lint);
    ui.menubarContainer.appendChild(right);
    ui.menubarContainer.parentNode.appendChild(panel); // not in the menubar: it clips its children

    var pulseUntil = 0;
    var pulseTimer = null;
    function renderPill() {
      var a = S.agent;
      var now = Date.now();
      var pulsing = a.online && (a.applying || now < pulseUntil);
      var state = !a.online ? 'offline' : pulsing ? 'pulsing' : 'online';
      pill.setAttribute('data-online', a.online ? 'true' : 'false');
      pill.setAttribute('data-state', state);
      pillText.textContent = a.online ? 'Agent connected' : 'Agent offline';
      if (H.pillState !== state) {
        H.pillState = state;
        H.pillHistory.push({ state: state, at: now });
      }
    }
    S.on('agent', function (a) {
      if (a.applying) {
        pulseUntil = Date.now() + HOLD_MS;
        clearTimeout(pulseTimer);
      }
      renderPill();
      if (!a.applying && Date.now() < pulseUntil) {
        clearTimeout(pulseTimer);
        pulseTimer = setTimeout(renderPill, pulseUntil - Date.now() + 5);
      }
    });
    renderPill();

    function counts() {
      var e = 0, w = 0;
      S.issues.forEach(function (i) { if (i.severity === 'error') e++; else if (i.severity === 'warning') w++; });
      return { e: e, w: w };
    }

    function select(issue) {
      var g = ui.editor.graph, m = g.model;
      if (issue.page && ui.pages && (!ui.currentPage || ui.currentPage.getId() !== issue.page)) {
        var p = ui.pages.filter(function (x) { return x.getId() === issue.page || x.getName() === issue.page; })[0];
        if (p) ui.selectPage(p);
        g = ui.editor.graph;
        m = g.model;
      }
      var cells = (issue.ids || []).map(function (id) { return m.getCell(id); }).filter(function (c) { return c != null; });
      g.setSelectionCells(cells);
      if (cells.length) g.scrollCellToVisible(cells[0], true);
    }

    function renderPanel() {
      panel.textContent = '';
      if (!S.issues.length) {
        panel.appendChild(el('div', 'dg-empty', 'No issues'));
        return;
      }
      S.issues.forEach(function (issue) {
        var row = el('button', 'dg-issue');
        row.type = 'button';
        row.setAttribute('data-severity', issue.severity);
        row.setAttribute('data-rule', issue.rule);
        var head = el('div', 'dg-issue-head');
        head.appendChild(el('span', 'dg-sev', issue.severity === 'error' ? 'Error' : 'Warning'));
        head.appendChild(el('span', 'dg-rule', issue.rule));
        row.appendChild(head);
        row.appendChild(el('div', 'dg-msg', issue.message));
        if (issue.hint) row.appendChild(el('div', 'dg-hint', issue.hint));
        row.addEventListener('click', function () { select(issue); });
        panel.appendChild(row);
      });
    }

    function renderLint() {
      var c = counts();
      lint.textContent = plural(c.e, 'error') + ', ' + plural(c.w, 'warning');
      lint.setAttribute('data-level', c.e ? 'error' : c.w ? 'warning' : 'neutral');
      lint.setAttribute('data-errors', String(c.e));
      lint.setAttribute('data-warnings', String(c.w));
      if (!panel.hidden) renderPanel();
    }
    function togglePanel(open) {
      panel.hidden = !open;
      lint.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) renderPanel();
    }
    lint.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePanel(panel.hidden);
    });
    document.addEventListener('mousedown', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== lint) togglePanel(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) togglePanel(false);
    });
    S.on('issues', renderLint);
    renderLint();
  });
})();
