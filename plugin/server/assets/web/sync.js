// Tab side of the live sync with the daemon (appended to PreConfig.js; no vendor file is edited).
//
// The daemon's engine page is the authority. This tab keeps a shadow copy of its pages as last synced, diffs against it
// on every local model change (ui.diffPages) and sends the diff to the daemon. The daemon answers with the engine's
// resulting diff, which is also what every other tab receives (see apps/daemon/src/sync-hub.ts for the protocol).
// Incoming diffs are applied with DrawioFile.patch: agent diffs undoable (one undo step per agent patch), everything
// else not undoable. Does nothing without ?file= (standalone editor).
(function () {
  var file = new URLSearchParams(location.search).get('file');
  if (!file) return;

  var listeners = {};
  var S = window.pairdrawSync = {
    file: file,
    status: 'offline', // saved | saving | changed-on-disk | offline
    notes: [], // agent notes, oldest first
    requests: [], // canvas requests for the agent, oldest first
    reviews: [], // agent patches not yet accepted or rejected: {id, edit, ids, page, pages, at}, oldest first (agent.js)
    activity: [], // activity entries, oldest first, at most 200 (see apps/daemon/src/activity.ts)
    diagrams: { open: [], recent: [], templates: [] }, // files open in any tab, files with a history, New templates (sidebar.js)
    agent: { online: false, applying: false },
    stats: { sent: 0, applied: 0, skipped: 0, resyncs: 0, fulls: 0, queued: 0, rebased: 0, errors: [] },
    on: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    emit: function (type, value) { (listeners[type] || []).forEach(function (fn) { fn(value); }); }
  };

  function setStatus(s) {
    if (S.status === s) return;
    S.status = s;
    S.emit('status', s);
  }

  window.pairdrawOnUi(function (ui) {
    var graph = ui.editor.graph;
    var model = graph.model;
    var ws = null;
    var clientId = null;
    var shadow = null;
    var base = null; // pages as the daemon last confirmed them: offline edits are diff(base, local)
    var remote = false;
    var seq = 0;
    var sent = {}; // id -> JSON of the diff sent, until the engine's answer arrives
    var pending = 0;
    var resyncing = false;
    var diskTimer = null;
    var diskHold = false; // "Changed on disk" after a reload is shown for a moment, whatever else arrives

    S.ui = ui;
    S.hash = function () { return ui.getHashValueForPages(ui.pages); };
    S.undoSize = function () { var m = ui.editor.undoManager; return { size: m.history.length, next: m.indexOfNextAdd }; };

    function snap() { return ui.clonePages(ui.pages); }

    // The user's selection lives only in tabs (the engine page never has one): report it for get_selection.
    var selTimer = null;
    function sendSelection() {
      clearTimeout(selTimer);
      selTimer = setTimeout(function () {
        var ids = graph.getSelectionCells().map(function (c) { return c.id; }).slice(0, 500);
        post({ t: 'selection', page: ui.currentPage ? ui.currentPage.getId() : null, ids: ids });
      }, 100);
    }
    // True while an edit of this tab is not yet confirmed by the daemon: leaving now could lose it.
    S.busy = function () { return pending > 0 || ws == null || ws.readyState !== 1; };
    function post(msg) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(msg)); return true; } return false; }
    S.post = post;

    // The daemon saves the file. Without this drawio shows "Unsaved changes", asks before leaving and Ctrl+S downloads.
    function quiet() {
      var f = ui.getCurrentFile();
      if (!f) return;
      f.isModified = function () { return false; };
      f.isRenamable = function () { return false; };
      f.isAutosave = function () { return false; };
      f.title = file.split('/').pop();
    }

    function onLocalChange() {
      if (remote || shadow == null) return;
      var current = snap();
      var diff = ui.diffPages(shadow, current);
      shadow = current;
      if (mxUtils.isEmptyObject(diff)) return;
      if (!ws || ws.readyState !== 1) { S.stats.queued++; return; } // offline: kept in diff(base, local), sent on reconnect
      var id = clientId + ':' + (++seq);
      sent[id] = JSON.stringify(diff);
      pending++;
      S.stats.sent++;
      setStatus('saving');
      post({ t: 'change', id: id, diff: diff });
    }

    // Ids an agent diff inserts or updates, and the first page they are on, for the review highlight.
    function touched(diff) {
      var ids = [], page = null, u = diff[EditorUi.DIFF_UPDATE] || {};
      Object.keys(u).forEach(function (pid) {
        var c = (u[pid] && u[pid].cells) || {}, n = ids.length;
        (c[EditorUi.DIFF_INSERT] || []).forEach(function (x) { if (x && x.id) ids.push(x.id); });
        Object.keys(c[EditorUi.DIFF_UPDATE] || {}).forEach(function (id) { ids.push(id); });
        if (page == null && ids.length > n) page = pid;
      });
      return { ids: ids, page: page };
    }

    // Pages an agent diff adds, removes or renames (edit_pages), for the review bar. An insert or a move also marks
    // the pages after it as moved, so a move counts once and only when nothing else changed.
    function pageChanges(diff) {
      var n = (diff[EditorUi.DIFF_INSERT] || []).length + (diff[EditorUi.DIFF_REMOVE] || []).length, u = diff[EditorUi.DIFF_UPDATE] || {}, moved = false;
      Object.keys(u).forEach(function (pid) {
        if (u[pid] && u[pid].name != null) n++;
        if (u[pid] && u[pid].previous != null) moved = true;
      });
      return n === 0 && moved ? 1 : n;
    }

    function patch(diff, undoable) {
      remote = true;
      try {
        var um = ui.editor.undoManager, before = um.indexOfNextAdd;
        ui.getCurrentFile().patch([diff], null, undoable);
        if (undoable && um.indexOfNextAdd > before) {
          // An agent patch: kept for review until the user accepts or rejects it (agent.js).
          var t = touched(diff);
          S.reviews.push({ id: 'r' + (++seq), edit: um.history[um.indexOfNextAdd - 1], ids: t.ids, page: t.page, pages: pageChanges(diff), at: Date.now() });
          S.emit('reviews', S.reviews);
        }
        S.stats.applied++;
      } catch (e) {
        S.stats.errors.push(String((e && e.stack) || e));
      } finally {
        remote = false;
      }
      shadow = snap();
    }

    function onDiff(msg) {
      var own = msg.from === clientId && msg.id != null && Object.prototype.hasOwnProperty.call(sent, msg.id);
      var mine = own ? sent[msg.id] : null;
      if (own) { delete sent[msg.id]; pending--; }
      if (msg.diff != null) {
        if (own && mine === JSON.stringify(msg.diff)) S.stats.skipped++; // engine agreed with my edit, nothing to apply
        else patch(msg.diff, msg.source === 'agent');
      }
      if (pending === 0) {
        if (S.hash() === msg.hash) base = snap();
        // Only compare when nothing of mine is in flight, otherwise back-to-back edits would look like a mismatch.
        else if (!resyncing) {
          resyncing = true;
          S.stats.resyncs++;
          post({ t: 'resync' });
        }
      }
    }

    // Ids of every cell on every page, to drop inserts the daemon already has (an edit sent just before the link broke).
    function cellIds() {
      var ids = {};
      (ui.pages || []).forEach(function (p) {
        var root = p === ui.currentPage ? model.getRoot() : (ui.updatePageRoot(p), p.root);
        (function walk(c) { if (c == null) return; ids[c.id] = true; for (var i = 0; i < c.getChildCount(); i++) walk(c.getChildAt(i)); })(root);
      });
      return ids;
    }
    function dropKnownInserts(diff) {
      var ids = cellIds(), pages = {};
      (ui.pages || []).forEach(function (p) { pages[p.getId()] = true; });
      if (Array.isArray(diff[EditorUi.DIFF_INSERT])) diff[EditorUi.DIFF_INSERT] = diff[EditorUi.DIFF_INSERT].filter(function (p) { return !pages[p.id]; });
      var u = diff[EditorUi.DIFF_UPDATE] || {};
      Object.keys(u).forEach(function (pid) {
        var cells = u[pid] && u[pid].cells;
        if (cells && Array.isArray(cells[EditorUi.DIFF_INSERT])) cells[EditorUi.DIFF_INSERT] = cells[EditorUi.DIFF_INSERT].filter(function (c) { return !ids[c.id]; });
      });
      return diff;
    }

    function onFull(msg) {
      // Reconnected after the link broke (daemon restart, sleep): what changed here since the daemon last confirmed it is
      // put back on top of the daemon's content and sent as an ordinary change. The engine still wins same-property conflicts.
      var offline = msg.reason === 'hello' && clientId != null && base != null ? ui.diffPages(base, snap()) : null;
      remote = true;
      try {
        var cur = ui.currentPage && ui.currentPage.getId();
        quiet();
        ui.setFileData(msg.xml);
        ui.editor.undoManager.clear();
        var keep = cur && (ui.pages || []).filter(function (p) { return p.getId() === cur; })[0];
        if (keep) ui.selectPage(keep);
        ui.editor.graph.clearSelection();
        quiet();
      } catch (e) {
        S.stats.errors.push(String((e && e.stack) || e));
      } finally {
        remote = false;
      }
      shadow = snap();
      base = shadow;
      clientId = msg.client;
      sent = {};
      pending = 0;
      resyncing = false;
      S.stats.fulls++;
      sendSelection();
      S.stats.lastFullHash = S.hash() === msg.hash;
      S.notes = msg.notes || [];
      S.requests = msg.requests || [];
      S.reviews = []; // the undo history is gone, so nothing is left to reject
      S.emit('reviews', S.reviews);
      S.emit('requests', S.requests);
      S.agent = msg.agent || S.agent;
      S.activity = msg.activity || [];
      S.emit('activity', S.activity);
      S.emit('notes', S.notes);
      S.emit('agent', S.agent);
      clearTimeout(diskTimer);
      diskHold = false;
      if (msg.reason === 'external') {
        setStatus('changed-on-disk');
        diskHold = true;
        diskTimer = setTimeout(function () { diskHold = false; if (S.status === 'changed-on-disk') setStatus('saved'); }, 3000);
      } else {
        setStatus(msg.status || 'saved');
      }
      if (offline != null && !mxUtils.isEmptyObject(offline)) {
        try {
          ui.getCurrentFile().patch([dropKnownInserts(offline)], null, false); // not remote: onLocalChange sends it
          S.stats.rebased++;
        } catch (e) {
          S.stats.errors.push(String((e && e.stack) || e));
        }
      }
    }

    // An entry arrives when it starts and again when it finishes (same id): replace it.
    function onActivity(entry) {
      if (!entry || typeof entry.id !== 'string') return;
      var i = S.activity.findIndex(function (x) { return x.id === entry.id; });
      if (i >= 0) S.activity[i] = entry;
      else S.activity.push(entry);
      if (S.activity.length > 200) S.activity.splice(0, S.activity.length - 200);
      S.emit('activity', S.activity);
    }

    function onMessage(e) {
      var msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'full') onFull(msg);
      else if (msg.t === 'diff') onDiff(msg);
      else if (msg.t === 'notes') { S.notes = msg.notes; S.emit('notes', S.notes); }
      else if (msg.t === 'requests') { S.requests = msg.requests || []; S.emit('requests', S.requests); }
      else if (msg.t === 'activity') onActivity(msg.entry);
      else if (msg.t === 'diagrams') { S.diagrams = { open: msg.open || [], recent: msg.recent || [], templates: msg.templates || [] }; S.emit('diagrams', S.diagrams); }
      else if (msg.t === 'created') S.emit('created', msg);
      else if (msg.t === 'agent') { S.agent = { online: msg.online, applying: msg.applying }; S.emit('agent', S.agent); }
      else if (msg.t === 'status') {
        if (msg.state === 'saved' && (pending > 0 || diskHold)) return; // waiting for the engine's answer, or showing a reload
        clearTimeout(diskTimer);
        diskHold = false;
        setStatus(msg.state);
      }
    }

    function connect() {
      ws = new WebSocket('ws://' + location.host + '/sync?file=' + encodeURIComponent(file));
      ws.onopen = function () { post({ t: 'hello' }); };
      ws.onmessage = onMessage;
      ws.onclose = function () {
        ws = null;
        setStatus('offline');
        setTimeout(connect, 1500);
      };
      ws.onerror = function () {};
    }

    // The blank local file exists only after the UI finished loading.
    var wait = setInterval(function () {
      if (!ui.getCurrentFile()) return;
      clearInterval(wait);
      quiet();
      // The daemon saves every edit: warn on leaving only while one is unconfirmed (drawio warns for any unsaved local file).
      ui.onBeforeUnload = function () {
        if (!S.leaving && S.busy()) return mxResources.get('allChangesLost');
      };
      var save = ui.actions.get('save');
      if (save) save.funct = function () {};
      model.addListener(mxEvent.CHANGE, onLocalChange);
      // Page view and grid are saved in the file (page="0", grid="0"), but drawio's diff sync leaves them out as
      // per-user view settings, and toggles them outside the model. The engine adds them too (engine-sync.js).
      ui.viewStateProperties = Object.assign({}, ui.viewStateProperties, { pageVisible: true, gridEnabled: true });
      ui.addListener('pageViewChanged', onLocalChange);
      ui.addListener('gridEnabledChanged', onLocalChange);
      graph.getSelectionModel().addListener(mxEvent.CHANGE, sendSelection);
      ui.editor.addListener('pageSelected', sendSelection);
      connect();
    }, 50);
  });
})();
