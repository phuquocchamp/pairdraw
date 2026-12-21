// Header of the tab editor (appended to PreConfig.js after sync.js; runtime only, vendor/drawio is untouched).
//   Title spot: real file name (full path on hover), hidden: the header stays collapsed and drawio's ^ is removed.
//   Right of the menubar row, before drawio's format button: save state, agent status pill and the agent notes badge
//   with its panel.
// Needs window.pairdrawSync from sync.js, so it does nothing in the standalone editor (no ?file=).
// Brand: the Agent green is used for the agent dot only, never for text. Fonts and sizes follow drawio.
(function () {
  if (!window.pairdrawSync) return;
  var S = window.pairdrawSync;
  var HOLD_MS = 700; // a pulse stays visible at least this long, however short the patch

  var CSS = [
    // drawio's own "Unsaved changes" status: the daemon saves, our state replaces it
    '.geStatus { display: none !important; }',
    '.geFilename { cursor: default !important; }',
    '.dg-save { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; box-sizing: border-box; background: currentColor; }',
    '.dg-save[data-state="saved"] .dg-dot { background: light-dark(#8a8f98, #6b7280); }',
    '.dg-save[data-state="saving"] .dg-dot { background: light-dark(#c98a00, #e0a526); }',
    '.dg-save[data-state="changed-on-disk"] .dg-dot { background: light-dark(#0b57d0, #52a5f6); }',
    '.dg-save[data-state="offline"] .dg-dot { background: transparent; border: 1.5px solid light-dark(#d13438, #f1707b); }',
    '.geMenubarContainer { position: relative; }',
    // with the tool group floating on the canvas (keys.js) the toolbar row is empty: drop the row
    '.geEditor.dg-float-tools > .geToolbarContainer { display: none !important; }',
    // the hidden toolbar row drew the line above the canvas: the menubar draws it instead
    '.geEditor.dg-float-tools > .geMenubarContainer { box-sizing: border-box; border-bottom: 1px solid light-dark(var(--border-color), var(--dark-border-color)); }',
    // 10px workspace strip above and left of the canvas, as wide as the scrollbar gutters right and below it.
    // Margins as for drawio's rulers, so mouse coordinates stay right; the shadows paint the strips.
    '.geEditor.dg-float-tools > .geDiagramContainer:not(.geRulerContainer) { --dg-gutter: light-dark(var(--workspace-color), var(--ge-dark-panel-color)); margin: 10px 0 0 0; box-shadow: 0 -10px 0 0 var(--dg-gutter), -10px 0 0 0 var(--dg-gutter), -10px -10px 0 0 var(--dg-gutter); }',
    // keeps the floating tool group 10px below the canvas edge and centered on it: keys.js centers it on columns
    // 2 to 4 for a canvas that reaches 10px into column 2, this canvas starts at column 3
    '.geEditor.dg-float-tools:has(> .geDiagramContainer:not(.geRulerContainer)) > .dg-tools-wrap.dg-tools-float { grid-column: 3; margin-top: 20px; }',
    '.geMenubarContainer > .geToolbarEnd { position: absolute; right: 4px; top: 0; bottom: 0; margin: 0; display: flex; align-items: center; }',
    '.dg-right { display: flex; align-items: center; gap: 8px; margin-right: 8px; font-size: 12px; white-space: nowrap; }',
    '.dg-pill, .dg-notes { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; box-sizing: border-box; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 4px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); font: inherit; font-size: 12px; line-height: 20px; white-space: nowrap; }',
    '.dg-pill .dg-dot { background: #9aa0a6; }',
    '.dg-pill[data-online="true"] .dg-dot { background: #2BD48F; }',
    '.dg-pill[data-state="pulsing"] .dg-dot { animation: dg-pulse 1.1s ease-out infinite; }',
    '@keyframes dg-pulse { 0% { box-shadow: 0 0 0 0 rgba(43, 212, 143, 0.65); } 100% { box-shadow: 0 0 0 7px rgba(43, 212, 143, 0); } }',
    '@media (prefers-reduced-motion: reduce) { .dg-pill[data-state="pulsing"] .dg-dot { animation: none; box-shadow: 0 0 0 3px rgba(43, 212, 143, 0.4); } }',
    '.dg-notes { cursor: pointer; }',
    '.dg-notes .dg-dot { background: #9aa0a6; }',
    '.dg-notes[data-count]:not([data-count="0"]) .dg-dot { background: #2BD48F; }',
    '.dg-notes:hover, .dg-notes[aria-expanded="true"] { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-notes:focus-visible, .dg-note:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-panel { position: fixed; width: 380px; max-height: min(60vh, 480px); overflow-y: auto; box-sizing: border-box; padding: 4px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 6px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18); font-size: 12px; z-index: 2000; white-space: normal; }',
    '.dg-panel[hidden] { display: none; }',
    '.dg-empty { padding: 10px 8px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-note { display: block; width: 100%; text-align: left; padding: 6px 8px; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: pointer; }',
    '.dg-note:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-note-head { display: flex; gap: 8px; align-items: baseline; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-note[data-level="warning"] .dg-note-level { color: light-dark(#8a5a00, #f0c36d); font-weight: 600; }',
    '.dg-note-text { margin-top: 2px; white-space: pre-wrap; word-break: break-word; }'
  ].join('\n');

  var LABELS = { saved: 'Saved', saving: 'Saving', 'changed-on-disk': 'Changed on disk', offline: 'Offline' };
  var H = window.pairdrawHeader = { pillHistory: [], pillState: null };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };

  window.pairdrawOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var name = S.file.split('/').pop();

    // ---- title spot: file name, path on hover; save state (shown in the toolbar row) ----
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

    // The toolbar's panels menu (Toolbar.init adds it first, then a separator) repeats the View menu: drop both.
    var tbFirst = ui.toolbarContainer.querySelector('.geToolbar > .geButton:first-child');
    if (tbFirst && tbFirst.nextElementSibling && tbFirst.nextElementSibling.className === 'geSeparator') {
      tbFirst.parentNode.removeChild(tbFirst.nextElementSibling);
      tbFirst.parentNode.removeChild(tbFirst);
    }

    // With the Excalidraw tool group, drawio's other buttons repeat the Shapes panel, the Format panel, the
    // menus or a tool (Freehand is Draw, Delete is Eraser): keep only undo and redo. The classic preset has
    // no tool group, so it keeps them. Fullscreen (hide both panels) stays in the View menu.
    if (urlParams['keys'] !== 'classic') {
      var DUP_ACTIONS = ['delete', 'toFront', 'toBack', 'fillColor', 'strokeColor', 'shadow', 'insertFreehand'];
      var DUP_IMAGES = [Editor.plusImage, Editor.shapesImage, Editor.tableImage, Editor.layoutImage];
      var tb = ui.toolbar.container;
      Array.prototype.slice.call(tb.children).forEach(function (b) {
        var bg = b.style.backgroundImage || '';
        if (DUP_ACTIONS.indexOf(b.omniboxAction) >= 0 || b === ui.toolbar.edgeShapeMenu || b === ui.toolbar.edgeStyleMenu ||
            DUP_IMAGES.some(function (img) { return bg.indexOf(img) >= 0; })) tb.removeChild(b);
      });
      // separators left at an end or next to another separator
      Array.prototype.slice.call(tb.children).forEach(function (b) {
        var prev = b.previousElementSibling;
        if (b.className === 'geSeparator' && (!prev || prev.className === 'geSeparator' || !b.nextElementSibling)) tb.removeChild(b);
      });
      if (tb.lastElementChild && tb.lastElementChild.className === 'geSeparator') tb.removeChild(tb.lastElementChild);
      if (ui.fullscreenElement && ui.fullscreenElement.parentNode) ui.fullscreenElement.parentNode.removeChild(ui.fullscreenElement);
    }

    // The header stays collapsed (the rail and the tab title already name the file): drop drawio's collapse chevron.
    // Also forced on setCompactMode, as drawio expands from a stored setting and on leaving fullscreen.
    var endGroup = ui.toolbarContainer.querySelector('.geToolbarEnd');
    if (endGroup) Array.prototype.slice.call(endGroup.querySelectorAll('a.geButton')).forEach(function (b) {
      var bg = b.style.backgroundImage;
      if (bg.indexOf(Editor.chevronUpImage) >= 0 || bg.indexOf(Editor.chevronDownImage) >= 0) b.parentNode.removeChild(b);
    });
    var setCompactMode = ui.setCompactMode;
    ui.setCompactMode = function (active, remember, delay) {
      return setCompactMode.call(this, true, remember, delay);
    };
    if (!ui.compactMode) ui.setCompactMode(true, true);

    // ---- right side of the menubar row ----
    var right = el('div', 'dg-right');
    var pill = el('span', 'dg-pill');
    pill.setAttribute('role', 'status');
    var agentDot = el('i', 'dg-dot');
    var pillText = el('span');
    pill.appendChild(agentDot);
    pill.appendChild(pillText);
    var badge = el('button', 'dg-notes');
    badge.type = 'button';
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.setAttribute('aria-expanded', 'false');
    badge.appendChild(el('i', 'dg-dot'));
    var badgeText = el('span');
    badge.appendChild(badgeText);
    var panel = el('div', 'dg-panel');
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Agent notes');
    right.appendChild(saveEl);
    right.appendChild(pill);
    right.appendChild(badge);
    // drawio adds its end group (format) to the toolbar and may rebuild the toolbar: the end group, with our state
    // in front of it, moves to the right of the menubar row, so the toolbar row holds only the tool group.
    function place() {
      var end = ui.toolbarContainer.querySelector('.geToolbarEnd') || ui.menubarContainer.querySelector('.geToolbarEnd');
      if (!end) return;
      if (right.parentNode !== end) end.insertBefore(right, end.firstChild);
      if (end.parentNode !== ui.menubarContainer) ui.menubarContainer.appendChild(end);
    }
    place();
    if (ui.pairdrawPlaceTools) {
      ui.pairdrawToolsFloat = true;
      ui.pairdrawPlaceTools();
      ui.diagramContainer.parentNode.classList.add('dg-float-tools');
    }
    new MutationObserver(place).observe(ui.toolbarContainer, { childList: true, subtree: true });
    H.right = right;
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

    function select(note) {
      var g = ui.editor.graph, m = g.model;
      var cells = (note.ids || []).map(function (id) { return m.getCell(id); }).filter(function (c) { return c != null; });
      g.setSelectionCells(cells);
      if (cells.length) g.scrollCellToVisible(cells[0], true);
    }

    function clock(at) {
      var d = new Date(at);
      var two = function (n) { return (n < 10 ? '0' : '') + n; };
      return two(d.getHours()) + ':' + two(d.getMinutes());
    }

    // Notes are agent supplied: always set with textContent, never as HTML.
    function renderPanel() {
      panel.textContent = '';
      if (!S.notes.length) {
        panel.appendChild(el('div', 'dg-empty', 'No notes from the agent'));
        return;
      }
      S.notes.slice().reverse().forEach(function (note) {
        var row = el('button', 'dg-note');
        row.type = 'button';
        row.setAttribute('data-level', note.level);
        var head = el('div', 'dg-note-head');
        head.appendChild(el('span', 'dg-note-time', clock(note.at)));
        head.appendChild(el('span', 'dg-note-level', note.level === 'warning' ? 'Warning' : 'Note'));
        row.appendChild(head);
        row.appendChild(el('div', 'dg-note-text', note.text));
        row.addEventListener('click', function () { select(note); });
        panel.appendChild(row);
      });
    }

    function renderBadge() {
      var n = S.notes.length;
      badgeText.textContent = plural(n, 'note');
      badge.setAttribute('data-count', String(n));
      if (!panel.hidden) renderPanel();
    }
    function togglePanel(open) {
      if (open) { // under the badge, right aligned to it
        var b = badge.getBoundingClientRect();
        panel.style.top = (b.bottom + 6) + 'px';
        panel.style.right = Math.max(8, window.innerWidth - b.right) + 'px';
      }
      panel.hidden = !open;
      badge.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) renderPanel();
    }
    badge.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePanel(panel.hidden);
    });
    document.addEventListener('mousedown', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && !badge.contains(e.target)) togglePanel(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) togglePanel(false);
    });
    // Cmd/Ctrl+Shift+L (keys.js pairdrawNotes) toggles the notes panel.
    window.addEventListener('pairdraw:notes', function () { togglePanel(panel.hidden); });
    S.on('notes', renderBadge);
    renderBadge();
  });
})();
