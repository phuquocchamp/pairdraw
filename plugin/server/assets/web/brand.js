// Pairdraw branding, appended to PreConfig.js after pairdraw-config.js. Runtime hooks only, vendor/drawio is untouched.
// Static parts (title, favicon, manifest, splash logo) are rewritten by server.ts.
(function () {
  var NAME = 'Pairdraw';
  // Where a click on the app icon goes (default is https://www.drawio.com/)
  window.DRAWIO_APP_ICON_URL = '/about.html';

  window.pairdrawOnLoad(function () {
    // Light UI mark; pairdraw-brand.css swaps in mark-white.svg under .geDarkMode (dark mode is decided after this runs)
    Editor.logoImage = '/brand/svg/mark.svg';
    Editor.prototype.appName = NAME;
    // The '?' icons open drawio.com docs and put the URL in their tooltip. Nothing to show offline.
    EditorUi.prototype.createHelpIcon = function () { return document.createElement('span'); };
  });

  // Replace the product name in every UI string. Not inside URLs or file-like words.
  var NAME_RE = /(?<![\/.@\w-])(draw\.io|diagrams\.net|drawio)(?![\w\/-])/gi;

  window.pairdrawOnUi(function (ui) {
    var res = mxResources.resources;
    Object.keys(res).forEach(function (k) {
      if (typeof res[k] === 'string') res[k] = res[k].replace(NAME_RE, NAME);
    });

    var about = ui.actions.get('about');
    about.label = 'About ' + NAME;
    about.funct = function () { window.open('/about.html', '_blank', 'noopener'); };

    // Links to the drawio site and GitHub repo (bottom-right icon, '?' help icons in menus and dialogs). Created lazily, so observe.
    var dropLinks = function () {
      document.querySelectorAll('a[href*="github.com/jgraph"], a[href*="drawio.com"], a[href*="diagrams.net"]').forEach(function (a) { a.remove(); });
    };
    dropLinks();
    new MutationObserver(dropLinks).observe(document.body, { childList: true, subtree: true });
    if (ui.appIcon) ui.appIcon.setAttribute('aria-label', NAME);
    ui.updateDocumentTitle();
  });
})();
