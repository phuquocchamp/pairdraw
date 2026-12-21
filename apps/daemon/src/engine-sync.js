// Injected into each engine page after the bridge. Pull based: the daemon calls take() right after every
// mutation (tab diff, agent patch, reload), inside its per-file queue, so the shadow always equals the page.
// Same idea as drawio's embed diff sync (embedShadowPages): diffPages(shadow, current), patch with DrawioFile.patch.
(function () {
  // Page view and grid are saved in the file: diff them like the tab does (sync.js), not as drawio's per-user view state.
  EditorUi.prototype.viewStateProperties = Object.assign({}, EditorUi.prototype.viewStateProperties, { pageVisible: true, gridEnabled: true });
  var shadow = null;
  function ui() { return window.__pairdrawUi; }
  function snap() { return ui().clonePages(ui().pages); }
  function hash() { return ui().getHashValueForPages(ui().pages); }

  function reset() { shadow = snap(); return hash(); }

  // Diff since the last take(); null when nothing changed.
  function take() {
    var current = snap();
    var diff = ui().diffPages(shadow, current);
    shadow = current;
    return { diff: mxUtils.isEmptyObject(diff) ? null : diff, hash: hash() };
  }

  function snapshot() { return { xml: window.pairdraw.exportXml(), hash: hash() }; }

  // Applies a tab diff as a non-undoable patch, then reports the engine's resulting diff (engine wins conflicts).
  function applyDiff(diff) {
    var error = null;
    try { ui().getCurrentFile().patch([diff], null, false); }
    catch (e) { error = String(e && e.message || e); }
    var r = take(); // also reports whatever a failed patch left behind
    r.error = error;
    return r;
  }

  // Replaces the page content with xml (validated first: a half written file must not wipe the engine).
  // base is the text the engine last read or wrote. When the engine has changes the disk never got (a tab edit waiting
  // for its save), the disk change is merged instead, like drawio's own file merge: diff(base, new disk) is patched
  // onto the current pages, so both survive (the disk wins a same-property conflict). Returns merged: true then.
  function load(xml, base) {
    var doc = new DOMParser().parseFromString(xml, 'text/xml');
    var root = doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length || !root || (root.nodeName !== 'mxfile' && root.nodeName !== 'mxGraphModel')) {
      throw new Error('not a drawio file');
    }
    if (base != null && root.nodeName === 'mxfile') {
      var basePages = null;
      try { basePages = ui().getPagesForXml(base); } catch (e) {}
      if (basePages != null && basePages.length > 0 && !mxUtils.isEmptyObject(ui().diffPages(basePages, snap()))) {
        ui().getCurrentFile().patch([ui().diffPages(basePages, ui().getPagesForXml(xml))], null, false);
        return { merged: true };
      }
    }
    window.pairdraw.loadXml(xml);
    reset();
    return { merged: false };
  }

  window.pairdrawSync = { reset: reset, take: take, snapshot: snapshot, applyDiff: applyDiff, load: load };
})();
