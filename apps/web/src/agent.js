// Agent workflow in the tab editor (appended to PreConfig.js after activity.js; vendor/drawio is untouched).
//   Ask (Cmd/Ctrl+K, keys.js pairdrawAsk): a request for the agent about the selection, or the whole diagram.
//     It goes to the daemon's queue; the agent reads it with get_requests and answers with add_note.
//   Review: every agent patch stays highlighted until the user accepts it (Alt+Enter: all) or rejects it
//     (Alt+Backspace: the one in focus and every later one, undone like a local edit, so the engine and the file follow). ] and [ move the
//     focus between pending patches and select their cells.
// Needs window.pairdrawSync from sync.js. Request and note texts are user or agent text: set with textContent only.
(function () {
  if (!window.pairdrawSync) return;
  var S = window.pairdrawSync;

  var CSS = [
    '.dg-ask-back { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.18); z-index: 3000; }',
    '.dg-ask { position: fixed; left: 50%; top: 96px; transform: translateX(-50%); width: min(560px, calc(100vw - 32px)); box-sizing: border-box; padding: 12px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 8px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25); font-size: 13px; z-index: 3001; }',
    '.dg-ask-scope { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 8px; padding: 2px 8px; border-radius: 10px; background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); font-size: 12px; }',
    '.dg-ask textarea { display: block; width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; padding: 8px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 6px; background: transparent; color: inherit; font: inherit; }',
    '.dg-ask textarea:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 0; }',
    '.dg-ask-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); font-size: 12px; }',
    '.dg-ask-list { margin-top: 10px; border-top: 1px solid light-dark(var(--border-color), var(--dark-border-color)); padding-top: 6px; max-height: 180px; overflow-y: auto; }',
    '.dg-ask-item { display: flex; gap: 8px; padding: 3px 0; font-size: 12px; }',
    '.dg-ask-status { flex: none; width: 44px; color: light-dark(var(--secondary-text-color), var(--dark-secondary-text-color)); }',
    '.dg-ask-text { white-space: pre-wrap; word-break: break-word; }',
    '.dg-btn { height: 26px; padding: 0 10px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 6px; background: light-dark(var(--card-color), var(--dark-card-color)); color: inherit; font: inherit; font-size: 12px; cursor: pointer; }',
    '.dg-btn:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-btn:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-toast { position: fixed; left: 50%; bottom: 72px; transform: translateX(-50%); padding: 6px 12px; border-radius: 6px; background: #1f2328; color: #fff; font-size: 12px; z-index: 3002; }',
    // top right of the canvas, in the row of the floating tool group (keys.js, header.js), 10px from the scrollbar gutter.
    // The canvas color, set off from it by the agent green: border, halo and main button.
    '.dg-review { grid-column: 3; grid-row: 3; align-self: start; justify-self: end; margin: 10px 20px 0 0; display: flex; align-items: center; gap: 8px; box-sizing: border-box; height: 40px; padding: 0 6px 0 11px; border: 2px solid #2BD48F; border-radius: 9px; background: light-dark(var(--card-color), var(--dark-card-color)); color: light-dark(var(--text-color), var(--dark-text-color)); box-shadow: 0 0 0 4px rgba(43, 212, 143, 0.22), 0 6px 18px rgba(0, 0, 0, 0.18); font-size: 12px; z-index: 2; white-space: nowrap; }',
    '.geEditor.dg-float-tools:has(> .geDiagramContainer:not(.geRulerContainer)) > .dg-review { margin-top: 20px; }',
    '.geEditor.dg-float-tools > .dg-review.dg-review-below { transform: translateY(50px); }',
    '.dg-review .dg-btn.dg-btn-main { border-color: #2BD48F; background: #2BD48F; color: #1f2328; font-weight: 600; }',
    '.dg-review .dg-btn.dg-btn-main:hover { background: #5fe0ad; }',
    '.dg-review[hidden], .dg-ask-back[hidden], .dg-ask[hidden], .dg-toast[hidden] { display: none; }',
    '.dg-review .dg-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #2BD48F; }'
  ].join('\n');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(text, title, fn) {
    var b = el('button', 'dg-btn', text);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', fn);
    return b;
  }

  window.pairdrawOnUi(function (ui) {
    var graph = ui.editor.graph, model = graph.model;
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    var A = window.pairdrawAgent = {};

    // ---- toast ----
    var toast = el('div', 'dg-toast');
    toast.hidden = true;
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
    var toastTimer = null;
    function say(text) {
      toast.textContent = text;
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.hidden = true; }, 2200);
    }

    // ---- ask dialog ----
    var back = el('div', 'dg-ask-back');
    var box = el('div', 'dg-ask');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Ask the agent');
    var scope = el('div', 'dg-ask-scope');
    var input = el('textarea');
    input.placeholder = 'What should the agent do?';
    input.setAttribute('aria-label', 'Request for the agent');
    var hint = el('span', null, 'Enter to send, Shift+Enter for a new line, Esc to close');
    var list = el('div', 'dg-ask-list');
    var foot = el('div', 'dg-ask-foot');
    var sendBtn = button('Send', null, send);
    foot.appendChild(hint);
    foot.appendChild(sendBtn);
    box.appendChild(scope);
    box.appendChild(input);
    box.appendChild(foot);
    box.appendChild(list);
    back.hidden = box.hidden = true;
    document.body.appendChild(back);
    document.body.appendChild(box);
    var askIds = [];

    function labelOf(cell) {
      var v = graph.convertValueToString(cell) || '';
      var d = document.createElement('div');
      d.innerHTML = v;
      return (d.textContent || '').trim() || cell.id;
    }
    function renderRequests() {
      list.textContent = '';
      var recent = (S.requests || []).slice(-5).reverse();
      list.hidden = recent.length === 0;
      recent.forEach(function (r) {
        var row = el('div', 'dg-ask-item');
        row.appendChild(el('span', 'dg-ask-status', r.status === 'done' ? 'Done' : r.status === 'taken' ? 'Taken' : 'Open'));
        row.appendChild(el('span', 'dg-ask-text', r.text));
        list.appendChild(row);
      });
    }
    function openAsk() {
      var cells = graph.getSelectionCells();
      askIds = cells.map(function (c) { return c.id; });
      scope.textContent = cells.length === 0 ? 'Whole diagram'
        : cells.length + ' selected: ' + cells.slice(0, 4).map(labelOf).join(', ') + (cells.length > 4 ? ', ...' : '');
      renderRequests();
      back.hidden = box.hidden = false;
      input.value = '';
      input.focus();
    }
    function closeAsk() {
      back.hidden = box.hidden = true;
      graph.container.focus();
    }
    function send() {
      var text = input.value.trim();
      if (!text) return;
      var ok = S.post({ t: 'request', text: text, ids: askIds, page: ui.currentPage ? ui.currentPage.getId() : null });
      closeAsk();
      say(ok ? 'Sent to the agent' : 'Offline: the request was not sent');
    }
    input.addEventListener('keydown', function (e) {
      e.stopPropagation(); // drawio's own keys must not fire while typing
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeAsk(); }
    });
    back.addEventListener('mousedown', closeAsk);
    window.addEventListener('pairdraw:ask', openAsk);
    S.on('requests', function () { if (!box.hidden) renderRequests(); });

    // ---- review of agent patches ----
    var bar = el('div', 'dg-review');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Agent changes to review');
    var text = el('span');
    bar.appendChild(el('span', 'dg-dot'));
    bar.appendChild(text);
    bar.appendChild(button('[', 'Previous change ([)', function () { focus(-1); }));
    bar.appendChild(button(']', 'Next change (])', function () { focus(1); }));
    bar.appendChild(button('Reject', 'Reject this change and the later ones (Alt+Backspace)', reject));
    var acceptBtn = button('Accept all', 'Accept all changes (Alt+Enter)', accept);
    acceptBtn.classList.add('dg-btn-main');
    bar.appendChild(acceptBtn);
    bar.hidden = true;
    var editor = ui.diagramContainer.parentNode; // the CSS grid: same cell as the canvas
    editor.appendChild(bar);
    // A narrow canvas has no room beside the tool group: the bar goes below it.
    var fit = new ResizeObserver(function () {
      if (bar.hidden) return;
      var tools = editor.querySelector('.dg-tools-float .dg-tools');
      bar.classList.toggle('dg-review-below', tools != null && bar.getBoundingClientRect().left < tools.getBoundingClientRect().right + 10);
    });
    fit.observe(ui.diagramContainer);
    fit.observe(bar);
    var current = -1;
    var marks = [];

    function clearMarks() {
      marks.forEach(function (h) { h.destroy(); });
      marks = [];
    }
    function cellsOf(r) {
      return r.ids.map(function (id) { return model.getCell(id); }).filter(function (c) { return c != null; });
    }
    function render() {
      clearMarks();
      var n = S.reviews.length;
      bar.hidden = n === 0;
      if (n === 0) { current = -1; return; }
      if (current < 0 || current >= n) current = n - 1;
      var r = S.reviews[current];
      var cells = cellsOf(r);
      var what = r.ids.length + ' cell' + (r.ids.length === 1 ? '' : 's'); // also those on another page
      if (r.pages) what = r.pages + ' page' + (r.pages === 1 ? '' : 's') + (r.ids.length ? ', ' + what : '');
      text.textContent = 'Agent change ' + (current + 1) + ' of ' + n + ': ' + what;
      cells.forEach(function (c) {
        var h = new mxCellHighlight(graph, '#2BD48F', 3);
        h.highlight(graph.view.getState(c));
        if (h.shape) h.shape.node.classList.add('dg-review-mark'); // hidden while activity.js shows an entry
        marks.push(h);
      });
    }
    function focus(step) {
      if (!S.reviews.length) return;
      current = (current + step + S.reviews.length) % S.reviews.length;
      // The change may be on another page: show that page first. Quiet, so the switch is no undo step.
      var on = S.reviews[current].page;
      if (on != null && ui.currentPage && ui.currentPage.getId() !== on) {
        var target = (ui.pages || []).filter(function (p) { return p.getId() === on; })[0];
        if (target) ui.selectPage(target, true);
      }
      render();
      var cells = cellsOf(S.reviews[current]);
      graph.setSelectionCells(cells);
      if (cells.length) graph.scrollCellToVisible(cells[0], true);
    }
    function accept() {
      S.reviews.length = 0;
      render();
      say('Agent changes accepted');
    }
    // Undoes the focused agent patch like a local edit: the model change goes to the daemon and the file, and the patch
    // leaves the undo history. Later pending patches may build on it (an edge to a node it added), so they are undone
    // first, newest first. Later edits of the same cells by the user are undone too where they overlap.
    function reject() {
      if (!S.reviews.length) return;
      var from = current < 0 ? S.reviews.length - 1 : current;
      var gone = S.reviews.splice(from, S.reviews.length - from);
      var um = ui.editor.undoManager;
      graph.clearSelection();
      model.beginUpdate();
      try {
        for (var i = gone.length - 1; i >= 0; i--) {
          var at = um.history.indexOf(gone[i].edit);
          gone[i].edit.undo();
          if (at >= 0) {
            um.history.splice(at, 1);
            if (at < um.indexOfNextAdd) um.indexOfNextAdd--;
          }
        }
      } finally {
        model.endUpdate();
      }
      current = S.reviews.length - 1;
      render();
      say(gone.length === 1 ? 'Agent change rejected' : gone.length + ' agent changes rejected');
    }
    A.accept = accept;
    A.reject = reject;
    window.addEventListener('pairdraw:accept', accept);
    window.addEventListener('pairdraw:reject', reject);
    window.addEventListener('pairdraw:nextChange', function () { focus(1); });
    window.addEventListener('pairdraw:prevChange', function () { focus(-1); });
    S.on('reviews', function () { current = S.reviews.length - 1; render(); });
    graph.view.addListener(mxEvent.SCALE_AND_TRANSLATE, render);
    graph.view.addListener(mxEvent.SCALE, render);
    graph.view.addListener(mxEvent.TRANSLATE, render);
    model.addListener(mxEvent.CHANGE, function () { if (marks.length) render(); });
  });
})();
