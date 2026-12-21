// Workspace rail of the tab editor (appended to PreConfig.js after activity.js; runtime only, vendor/drawio is untouched).
// A 48px rail, full height left of the whole editor: the Pairdraw logo (moved here from drawio's header), Diagrams and
// New. Diagrams opens a flyout over the canvas (the canvas keeps its width): the diagrams open in any tab and the recent
// ones; a click opens one in this tab, the arrow in a new tab. New opens a dialog that creates a diagram from a template
// (the daemon writes it, see "create" in apps/daemon/src/sync-hub.ts). Everything right of the rail belongs to the open
// diagram. Lists come from the daemon (sync.js S.diagrams). Paths are user data: everything is set with textContent.
(function () {
  if (!window.pairdrawSync) return;
  var S = window.pairdrawSync;
  var RAIL = 48;
  var MUTED = 'light-dark(var(--secondary-text-color), var(--dark-secondary-text-color))';
  var BORDER = 'light-dark(var(--border-color), var(--dark-border-color))';
  var HOVER = 'light-dark(var(--soft-hover-color), var(--dark-soft-hover-color))';
  var CARD = 'light-dark(var(--card-color), var(--dark-card-color))';
  var TEXT = 'light-dark(var(--text-color), var(--dark-text-color))';
  var FOCUS = 'outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px;';
  var SELECTED = 'light-dark(#e8f0fe, #1f3a66)';
  var ACCENT = 'light-dark(#0b57d0, #a8c7fa)';

  var CSS = [
    // The editor (body.geEditor, drawio's grid) starts right of the rail. drawio's header logo moves to the rail.
    'body.geEditor { padding-left: ' + RAIL + 'px; box-sizing: border-box; }',
    '.geEditor .geAppIcon { display: none !important; }',
    '.geEditor > .geMenubarContainer .geFilenameContainer { left: 12px; }',
    '.geEditor > .geMenubarContainer > .geMenubar { padding-left: 10px; }',
    '.dg-rail { position: fixed; left: 0; top: 0; bottom: 0; width: ' + RAIL + 'px; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 6px; padding-top: 12px; border-right: 1px solid ' + BORDER + '; background: light-dark(#e8eaed, #1b1d21); z-index: 1501; }',
    '.dg-rail-logo { display: flex; width: 32px; height: 32px; align-items: center; justify-content: center; border-radius: 6px; }',
    '.dg-rail-logo img { width: 26px; height: 26px; }',
    '.dg-rail-logo .dg-dark, .geDarkMode .dg-rail-logo .dg-light { display: none; }',
    '.geDarkMode .dg-rail-logo .dg-dark { display: block; }',
    '.dg-rail-sep { width: 24px; height: 1px; margin: 6px 0 2px; background: ' + BORDER + '; }',
    '.dg-rail-btn { position: relative; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 6px; background: transparent; color: ' + MUTED + '; cursor: pointer; padding: 0; }',
    '.dg-rail-btn:hover { background: ' + HOVER + '; }',
    '.dg-rail-btn[aria-expanded="true"] { background: ' + CARD + '; color: ' + ACCENT + '; }',
    '.dg-rail-dot { position: absolute; top: 5px; right: 5px; width: 8px; height: 8px; border-radius: 50%; box-sizing: border-box; border: 1.5px solid light-dark(#e8eaed, #1b1d21); background: #2BD48F; }',
    '.dg-rail-dot[hidden] { display: none; }',
    '.dg-rail-btn:focus-visible, .dg-rail-logo:focus-visible, .dg-fly button:focus-visible, .dg-fly input:focus-visible, .dg-new button:focus-visible, .dg-new input:focus-visible { ' + FOCUS + ' }',
    // Flyout over the canvas; a transparent layer under it closes it on a click outside
    '.dg-scrim { position: fixed; left: ' + RAIL + 'px; top: 0; right: 0; bottom: 0; z-index: 1499; }',
    '.dg-scrim[hidden], .dg-fly[hidden], .dg-new-scrim[hidden] { display: none; }',
    '.dg-fly { position: fixed; left: ' + RAIL + 'px; top: 0; bottom: 0; width: 288px; box-sizing: border-box; overflow-y: auto; padding: 14px 10px 10px; background: ' + CARD + '; border-right: 1px solid ' + BORDER + '; box-shadow: 6px 0 24px rgba(0, 0, 0, 0.14); z-index: 1500; white-space: normal; font-size: 12px; color: ' + TEXT + '; }',
    '.dg-fly-head { display: flex; align-items: center; justify-content: space-between; padding: 0 2px 8px 6px; }',
    '.dg-fly-title { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: ' + MUTED + '; }',
    '.dg-btn { height: 26px; padding: 0 10px; border: 1px solid ' + BORDER + '; border-radius: 4px; background: transparent; color: inherit; font: inherit; font-weight: 500; cursor: pointer; }',
    '.dg-btn:hover { background: ' + HOVER + '; }',
    // drawio styles every button; the primary one must win
    '.dg-new button.dg-btn-primary { border-color: transparent !important; background: #0b57d0 !important; color: #ffffff !important; }',
    '.dg-new button.dg-btn-primary:hover:not([disabled]) { background: #08419c !important; }',
    '.dg-new button.dg-btn-primary[disabled] { opacity: 0.6; }',
    '.dg-input { display: block; width: 100%; height: 28px; box-sizing: border-box; padding: 0 8px; border: 1px solid ' + BORDER + '; border-radius: 4px; background: ' + CARD + '; color: inherit; font: inherit; }',
    '.dg-fly-group { padding: 10px 6px 4px; font-weight: 600; }',
    '.dg-fly-item { display: flex; align-items: center; gap: 2px; border-radius: 4px; }',
    '.dg-fly-item[data-current="true"] { background: ' + SELECTED + '; }',
    '.dg-fly-item:not([data-current="true"]):hover { background: ' + HOVER + '; }',
    '.dg-fly-row { display: flex; align-items: flex-start; gap: 8px; flex: 1; min-width: 0; padding: 6px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }',
    '.dg-fly-item[data-current="true"] .dg-fly-row { cursor: default; }',
    '.dg-fly-item[data-current="true"] .dg-fly-name { font-weight: 600; }',
    '.dg-fly-dot { width: 8px; height: 8px; margin-top: 4px; border-radius: 50%; flex: none; background: #9aa0a6; }',
    '.dg-fly-dot[data-state="agent"] { background: #2BD48F; animation: dg-pulse 1.1s ease-out infinite; }',
    '.dg-fly-dot[data-state="request"] { background: light-dark(#c98a00, #e0a526); }',
    '.dg-fly-dot[data-state="none"] { visibility: hidden; }',
    '@media (prefers-reduced-motion: reduce) { .dg-fly-dot[data-state="agent"] { animation: none; } }',
    '.dg-fly-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }',
    '.dg-fly-name, .dg-fly-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.dg-fly-sub { color: ' + MUTED + '; font-size: 11px; }',
    '.dg-fly-sub[data-state="request"] { color: light-dark(#8a5a00, #f0c36d); }',
    '.dg-fly-badge { flex: none; padding: 0 5px; border-radius: 4px; font-size: 11px; font-weight: 600; line-height: 16px; background: light-dark(#e6f8ef, #123d2b); color: light-dark(#0d6b43, #7ee2b8); }',
    '.dg-fly-ext { flex: none; width: 28px; height: 28px; margin-right: 4px; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 4px; background: transparent; color: ' + MUTED + '; cursor: pointer; padding: 0; }',
    '.dg-fly-ext:hover { background: ' + HOVER + '; color: ' + TEXT + '; }',
    '.dg-fly-empty { padding: 6px; color: ' + MUTED + '; }',
    '.dg-fly-hint { margin-top: 10px; padding: 8px; border-radius: 4px; background: ' + HOVER + '; color: ' + MUTED + '; font-size: 11px; line-height: 1.45; }',
    // New dialog
    '.dg-new-scrim { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(15, 17, 22, 0.36); z-index: 1502; }',
    '.dg-new { width: 640px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow-y: auto; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px; padding: 22px 24px; border-radius: 8px; background: ' + CARD + '; color: ' + TEXT + '; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.24); font-size: 12px; white-space: normal; }',
    '.dg-new-head { display: flex; align-items: center; justify-content: space-between; font-size: 16px; font-weight: 600; }',
    '.dg-new-close { width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 4px; background: transparent; color: ' + MUTED + '; cursor: pointer; padding: 0; }',
    '.dg-new-close:hover { background: ' + HOVER + '; }',
    '.dg-new-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }',
    '.dg-tpl { display: flex; flex-direction: column; gap: 6px; padding: 6px; border: 1px solid ' + BORDER + '; border-radius: 6px; background: ' + CARD + '; color: inherit; font: inherit; text-align: left; cursor: pointer; }',
    '.dg-tpl[aria-checked="true"] { border: 2px solid #0b57d0; padding: 5px; font-weight: 600; }',
    '.dg-tpl-img { height: 64px; border-radius: 3px; background: #ffffff center / contain no-repeat; border: 1px solid light-dark(#eceef1, transparent); }',
    '.dg-new-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }',
    '.dg-new-fields label { display: flex; flex-direction: column; gap: 4px; font-weight: 500; }',
    '.dg-new-fields .dg-input { height: 32px; font-weight: 400; }',
    '.dg-new-note { color: ' + MUTED + '; }',
    '.dg-new-error { color: light-dark(#d13438, #f1707b); }',
    '.dg-new-error:empty { display: none; }',
    '.dg-new-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }',
    '.dg-new-foot label { display: flex; align-items: center; gap: 6px; margin-right: auto; }',
    '.dg-new-foot .dg-btn { height: 34px; padding: 0 16px; }'
  ].join('\n');

  var SVG = function (body, size, width) {
    return '<svg width="' + (size || 20) + '" height="' + (size || 20) + '" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="' + (width || 1.6) + '" aria-hidden="true">' + body + '</svg>';
  };
  var ICON_DIAGRAMS = SVG('<rect x="3" y="2.5" width="11" height="14" rx="1.5"/><path d="M6 17.5h10V5.5"/>');
  var ICON_NEW = SVG('<path d="M10 4v12M4 10h12"/>', 20, 1.8);
  var ICON_EXT = SVG('<path d="M11 2.5h6.5V9M17.5 2.5L9.5 10.5M15 12v5.5H2.5V5H8"/>', 14, 1.7);
  var ICON_CLOSE = SVG('<path d="M4 4l12 12M16 4L4 16"/>', 14, 1.8);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(cls, label, html) {
    var b = el('button', cls);
    b.type = 'button';
    if (label) { b.setAttribute('aria-label', label); b.setAttribute('title', label); }
    if (html) b.innerHTML = html; // static icons only
    return b;
  }
  var base = function (f) { return f.split('/').pop(); };
  var dirOf = function (f) { return f.slice(0, f.lastIndexOf('/')) || '/'; };
  var folderName = function (f) { return f.split('/').slice(-2, -1)[0] || '/'; };
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  function when(at) {
    var d = new Date(at), now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (at >= start) return two(d.getHours()) + ':' + two(d.getMinutes());
    if (at >= start - 86400000) return 'yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
  function urlFor(file) {
    var url = new URL(location.href);
    url.searchParams.set('file', file);
    return url.toString();
  }

  window.pairdrawOnUi(function (ui) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    // Rail
    var rail = el('nav', 'dg-rail');
    rail.setAttribute('aria-label', 'Workspace');
    var logo = el('a', 'dg-rail-logo');
    logo.href = window.DRAWIO_APP_ICON_URL || '/about.html';
    logo.target = '_blank';
    logo.rel = 'noopener';
    logo.setAttribute('aria-label', 'About Pairdraw');
    logo.setAttribute('title', 'Pairdraw');
    [['dg-light', '/brand/svg/mark.svg'], ['dg-dark', '/brand/svg/mark-white.svg']].forEach(function (m) {
      var img = el('img', m[0]);
      img.src = m[1];
      img.alt = '';
      logo.appendChild(img);
    });
    rail.appendChild(logo);
    rail.appendChild(el('div', 'dg-rail-sep'));
    var listBtn = button('dg-rail-btn', 'Diagrams', ICON_DIAGRAMS);
    listBtn.setAttribute('aria-expanded', 'false');
    listBtn.setAttribute('aria-controls', 'dg-fly');
    var railDot = el('span', 'dg-rail-dot');
    railDot.hidden = true;
    listBtn.appendChild(railDot);
    var newBtn = button('dg-rail-btn', 'New diagram', ICON_NEW);
    newBtn.setAttribute('aria-haspopup', 'dialog');
    rail.appendChild(listBtn);
    rail.appendChild(newBtn);
    document.body.appendChild(rail);

    // Flyout
    var scrim = el('div', 'dg-scrim');
    scrim.hidden = true;
    var fly = el('aside', 'dg-fly');
    fly.id = 'dg-fly';
    fly.hidden = true;
    fly.setAttribute('aria-label', 'Diagrams');
    var head = el('div', 'dg-fly-head');
    head.appendChild(el('span', 'dg-fly-title', 'Diagrams'));
    var flyNew = button('dg-btn', null);
    flyNew.textContent = '+ New';
    head.appendChild(flyNew);
    var filterInput = el('input', 'dg-input');
    filterInput.type = 'search';
    filterInput.placeholder = 'Filter diagrams';
    filterInput.setAttribute('aria-label', 'Filter diagrams');
    filterInput.style.marginBottom = '6px';
    var list = el('div', 'dg-fly-list');
    fly.appendChild(head);
    fly.appendChild(filterInput);
    fly.appendChild(list);
    fly.appendChild(el('div', 'dg-fly-hint', 'Click a diagram to open it in this tab. Use the arrow to keep this one open and open the other in a new tab.'));
    document.body.appendChild(scrim);
    document.body.appendChild(fly);

    var filter = '';
    function setList(open) {
      var was = !fly.hidden;
      fly.hidden = scrim.hidden = !open;
      listBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { render(); filterInput.focus(); }
      else if (was && fly.contains(document.activeElement)) listBtn.focus();
    }
    listBtn.addEventListener('click', function () { setList(fly.hidden); });
    scrim.addEventListener('mousedown', function () { setList(false); });
    // Keys typed in the panel are not drawio shortcuts
    [fly].forEach(function (n) {
      n.addEventListener('keydown', function (evt) {
        evt.stopPropagation();
      });
    });

    function go(file) {
      if (file === S.file) { setList(false); return; }
      var tries = 0;
      (function wait() {
        // an edit not yet confirmed by the daemon would be lost on leaving: wait for it, then ask
        if (S.busy() && tries++ < 30) return setTimeout(wait, 100);
        if (S.busy() && !confirm('Edits in this tab are not saved yet and may be lost. Open ' + base(file) + ' anyway?')) return;
        S.leaving = true; // already confirmed above: no second prompt from onbeforeunload
        location.assign(urlFor(file));
      })();
    }
    function openNewTab(file) { window.open(urlFor(file), '_blank', 'noopener'); }

    function item(file, sub, state, current, notes) {
      var it = el('div', 'dg-fly-item');
      it.setAttribute('data-current', current ? 'true' : 'false');
      var r = el('button', 'dg-fly-row');
      r.type = 'button';
      r.setAttribute('title', current ? file : 'Open here: ' + file);
      if (current) r.setAttribute('aria-current', 'page');
      r.addEventListener('click', function () { go(file); });
      var dot = el('span', 'dg-fly-dot');
      dot.setAttribute('data-state', state);
      r.appendChild(dot);
      var text = el('span', 'dg-fly-text');
      text.appendChild(el('span', 'dg-fly-name', base(file)));
      var s = el('span', 'dg-fly-sub', sub);
      s.setAttribute('data-state', state);
      text.appendChild(s);
      r.appendChild(text);
      if (notes) {
        var b = el('span', 'dg-fly-badge', String(notes));
        b.setAttribute('title', plural(notes, 'note'));
        r.appendChild(b);
      }
      it.appendChild(r);
      if (!current) {
        var ext = button('dg-fly-ext', 'Open ' + base(file) + ' in a new tab', ICON_EXT);
        ext.addEventListener('click', function () { openNewTab(file); });
        it.appendChild(ext);
      }
      return it;
    }
    var match = function (file) { return !filter || file.toLowerCase().indexOf(filter) >= 0; };

    function openFiles() {
      var open = S.diagrams.open.slice();
      if (!open.some(function (o) { return o.file === S.file; })) open.unshift({ file: S.file, notes: S.notes.length, requests: 0, applying: false });
      return open;
    }
    function render() {
      var open = openFiles();
      railDot.hidden = !open.some(function (o) { return o.applying; });
      if (fly.hidden) return;
      list.textContent = '';
      var openSet = {};
      open.forEach(function (o) { openSet[o.file] = true; });
      var shown = open.filter(function (o) { return match(o.file); });
      list.appendChild(el('div', 'dg-fly-group', 'Open in tabs (' + shown.length + ')'));
      shown.forEach(function (o) {
        var cur = o.file === S.file;
        var state = o.applying ? 'agent' : o.requests ? 'request' : 'idle';
        var sub = o.applying ? 'Agent is editing' : o.requests ? plural(o.requests, 'request') + ' waiting' : cur ? 'This tab' : 'Open in another tab';
        list.appendChild(item(o.file, sub, state, cur, o.notes));
      });
      var recent = S.diagrams.recent.filter(function (h) { return !openSet[h.file] && match(h.file); });
      list.appendChild(el('div', 'dg-fly-group', 'Recent'));
      if (!recent.length) list.appendChild(el('div', 'dg-fly-empty', filter ? 'No match' : 'Diagrams you open or an agent changes show here.'));
      recent.forEach(function (h) { list.appendChild(item(h.file, folderName(h.file) + ', ' + when(h.changed), 'none', false, 0)); });
    }
    filterInput.addEventListener('input', function () { filter = filterInput.value.trim().toLowerCase(); render(); });

    // New dialog
    var nscrim = el('div', 'dg-new-scrim');
    nscrim.hidden = true;
    var dlg = el('div', 'dg-new');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'dg-new-title');
    var dhead = el('div', 'dg-new-head');
    var dtitle = el('span', null, 'New diagram');
    dtitle.id = 'dg-new-title';
    var dclose = button('dg-new-close', 'Close', ICON_CLOSE);
    dhead.appendChild(dtitle);
    dhead.appendChild(dclose);
    var grid = el('div', 'dg-new-grid');
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', 'Template');
    var fields = el('div', 'dg-new-fields');
    var nameLabel = el('label', null, 'File name');
    var nameInput = el('input', 'dg-input');
    nameInput.spellcheck = false;
    nameLabel.appendChild(nameInput);
    var folderLabel = el('label', null, 'Folder');
    var folderInput = el('input', 'dg-input');
    folderInput.spellcheck = false;
    folderInput.setAttribute('list', 'dg-new-folders');
    var folders = el('datalist');
    folders.id = 'dg-new-folders';
    folderLabel.appendChild(folderInput);
    folderLabel.appendChild(folders);
    fields.appendChild(nameLabel);
    fields.appendChild(folderLabel);
    var note = el('div', 'dg-new-note', 'The folder of the diagram you have open is the default. Agents can open the new file right away.');
    var err = el('div', 'dg-new-error');
    err.setAttribute('role', 'alert');
    var foot = el('div', 'dg-new-foot');
    var tabLabel = el('label');
    var tabBox = el('input');
    tabBox.type = 'checkbox';
    tabLabel.appendChild(tabBox);
    tabLabel.appendChild(document.createTextNode('Open in a new tab'));
    var cancel = button('dg-btn', null);
    cancel.textContent = 'Cancel';
    var create = button('dg-btn dg-btn-primary', null);
    create.textContent = 'Create';
    foot.appendChild(tabLabel);
    foot.appendChild(cancel);
    foot.appendChild(create);
    [dhead, grid, fields, note, err, foot].forEach(function (n) { dlg.appendChild(n); });
    nscrim.appendChild(dlg);
    document.body.appendChild(nscrim);

    var picked = 'blank', nameEdited = false, pending = null, seq = 0, opener = null;
    function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
    function suggestName() {
      var t = S.diagrams.templates.filter(function (x) { return x.id === picked; })[0];
      var stem = picked === 'blank' || !t ? 'untitled' : slug(t.name);
      var taken = {};
      openFiles().concat(S.diagrams.recent).forEach(function (f) { taken[f.file] = true; });
      var dir = folderInput.value.replace(/\/+$/, ''), n = stem + '.drawio', i = 2;
      while (taken[dir + '/' + n]) n = stem + '-' + i++ + '.drawio';
      return n;
    }
    function renderTemplates() {
      grid.textContent = '';
      S.diagrams.templates.forEach(function (t) {
        var b = el('button', 'dg-tpl');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', t.id === picked ? 'true' : 'false');
        b.setAttribute('data-template', t.id);
        var img = el('span', 'dg-tpl-img');
        if (t.thumb) img.style.backgroundImage = 'url("' + t.thumb + '")';
        b.appendChild(img);
        b.appendChild(el('span', null, t.name));
        b.addEventListener('click', function () {
          picked = t.id;
          renderTemplates();
          if (!nameEdited) nameInput.value = suggestName();
        });
        grid.appendChild(b);
      });
    }
    function setNew(open) {
      nscrim.hidden = !open;
      if (!open) { pending = null; if (opener) opener.focus(); return; }
      opener = document.activeElement;
      setList(false);
      err.textContent = '';
      var dirs = [dirOf(S.file)];
      openFiles().concat(S.diagrams.recent).forEach(function (f) { var d = dirOf(f.file); if (dirs.indexOf(d) < 0) dirs.push(d); });
      folders.textContent = '';
      dirs.forEach(function (d) { var o = el('option'); o.value = d; folders.appendChild(o); });
      folderInput.value = dirs[0];
      nameEdited = false;
      renderTemplates();
      nameInput.value = suggestName();
      var first = grid.querySelector('[aria-checked="true"]') || nameInput;
      first.focus();
    }
    newBtn.addEventListener('click', function () { setNew(true); });
    flyNew.addEventListener('click', function () { setNew(true); });
    dclose.addEventListener('click', function () { setNew(false); });
    cancel.addEventListener('click', function () { setNew(false); });
    nscrim.addEventListener('mousedown', function (evt) { if (evt.target === nscrim) setNew(false); });
    nameInput.addEventListener('input', function () { nameEdited = true; });
    dlg.addEventListener('keydown', function (evt) {
      evt.stopPropagation();
      if (evt.key === 'Enter' && evt.target.tagName === 'INPUT' && evt.target.type !== 'checkbox') create.click();
    });
    create.addEventListener('click', function () {
      var name = nameInput.value.trim();
      if (!/\.drawio$/i.test(name)) name += '.drawio';
      pending = 'n' + (++seq);
      err.textContent = '';
      create.disabled = true;
      if (!S.post({ t: 'create', id: pending, template: picked, folder: folderInput.value.trim(), name: name })) {
        create.disabled = false;
        pending = null;
        err.textContent = 'Not connected to Pairdraw. Try again in a moment.';
      }
    });
    S.on('created', function (msg) {
      if (!pending || msg.id !== pending) return;
      pending = null;
      create.disabled = false;
      if (msg.error) { err.textContent = msg.error; return; }
      var file = msg.file, newTab = tabBox.checked;
      setNew(false);
      if (newTab) openNewTab(file);
      else go(file);
    });

    // Escape closes the dialog or the flyout wherever the focus is (a disabled Create button drops it to the body)
    document.addEventListener('keydown', function (evt) {
      if (evt.key !== 'Escape') return;
      if (!nscrim.hidden) { evt.stopPropagation(); setNew(false); }
      else if (!fly.hidden) { evt.stopPropagation(); setList(false); }
    }, true);

    S.on('diagrams', function () { render(); if (!nscrim.hidden && !grid.firstChild) renderTemplates(); });
    S.on('notes', render);
    render();
    ui.refresh(true); // the editor is 48px narrower
  });
})();
