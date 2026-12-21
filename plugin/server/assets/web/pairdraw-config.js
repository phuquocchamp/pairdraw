// Appended to drawio's js/PreConfig.js by server.ts, so it replaces
// `window.DRAWIO_CONFIG = null`. App.main passes it to Editor.configure.
// Cloud storage, plugins, PWA and network are switched off by the URL
// params the server adds (see DEFAULT_QUERY in server.ts), not here.
window.DRAWIO_CONFIG = {
  // Filled by keys.js from the ?keys= preset
  keyboardShortcuts: [],
  // Plan section 4: uncompressed .drawio files so Git diffs read well
  compressXml: false,
};

// pairdrawOnUi(fn) runs fn(ui) once the EditorUi exists, through drawio's own Draw.loadPlugin queue,
// without a plugin file and without touching the user plugin list. It wraps mxscript so that it
// fires right after app.min.js loads and before App.main builds the UI.
(function () {
  var callbacks = [];
  var loadCallbacks = [];
  window.pairdrawOnUi = function (fn) { callbacks.push(fn); };
  // pairdrawOnLoad(fn) runs right after app.min.js is loaded, before App.main creates the UI.
  window.pairdrawOnLoad = function (fn) { loadCallbacks.push(fn); };

  var mxscriptOrig = window.mxscript;
  window.mxscript = function (src, onLoad) {
    if (/(^|\/)app\.min\.js$/.test(src) && typeof onLoad === 'function') {
      var rest = Array.prototype.slice.call(arguments, 2);
      return mxscriptOrig.apply(this, [src, function () {
        loadCallbacks.forEach(function (fn) { fn(); });
        App.initPluginCallback();
        callbacks.forEach(function (fn) { window.Draw.loadPlugin(fn); });
        onLoad();
      }].concat(rest));
    }
    return mxscriptOrig.apply(this, arguments);
  };

  // Opt-in plugins, allowlist of one: ?pairdrawPlugins=anon. ?offline=1 and ?plugins=0 stop drawio
  // from loading any plugin itself, so App.loadPlugins is called here instead (same-origin file).
  var ALLOWED = ['anon'];
  window.pairdrawOnUi(function () {
    var wanted = (urlParams['pairdrawPlugins'] || '').split(';').filter(function (k) {
      return ALLOWED.indexOf(k) >= 0;
    });
    if (wanted.length > 0) App.loadPlugins(wanted);
  });
})();
