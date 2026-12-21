// Keyboard presets for Diagent, appended to PreConfig.js (runs before app.min.js).
//
// ?keys=excalidraw (default) or ?keys=classic (drawio defaults, agent keys only).
//
// Config only (Editor.configure keyboardShortcuts, entries {keyCode, control, shift, alt, action}):
//   every key binding below. EditorUi.installKeyboardShortcut resolves the action lazily when the
//   key is pressed, so actions registered later at runtime are found. Exception: Tab (see below).
// Runtime (ui.actions.addAction through Draw.loadPlugin): every diagent* action, because drawio
//   has no tool lock, no shape cycling, no fit-all/fit-selection action without side effects,
//   no zen mode, no line tool without arrowhead, no eraser and no agent actions.
(function () {
  var preset = urlParams['keys'] === 'classic' ? 'classic' : 'excalidraw';

  // Agent keys (plan section 8). Ctrl+K and Ctrl+Shift+L replace drawio's tags and layers. Ctrl+Shift+X toggles the Activity sidebar.
  var agentKeys = [
    { keyCode: 'K', control: true, action: 'diagentAsk' },
    { keyCode: 13, alt: true, action: 'diagentAccept' },
    { keyCode: 8, alt: true, action: 'diagentReject' },
    { keyCode: 221, action: 'diagentNextChange' }, // ]
    { keyCode: 219, action: 'diagentPrevChange' }, // [
    { keyCode: 'L', control: true, shift: true, action: 'diagentNotes' },
    { keyCode: 'X', control: true, shift: true, action: 'diagentActivity' }, // free in drawio and in the presets
  ];

  // Tool keys: letter and number for each tool, as in Excalidraw.
  var toolKeys = [
    ['V', '1', 'diagentToolSelect'],
    ['R', '2', 'diagentToolRectangle'],
    ['D', '3', 'diagentToolRhombus'],
    ['O', '4', 'diagentToolEllipse'],
    ['A', '5', 'diagentToolArrow'],
    ['L', '6', 'diagentToolLine'],
    ['P', '7', 'diagentToolFreehand'],
    ['T', '8', 'diagentToolText'],
    ['E', '0', 'diagentToolEraser'],
  ];

  var excalidrawKeys = [];
  toolKeys.forEach(function (t) {
    excalidrawKeys.push({ keyCode: t[0], action: t[2] });
    excalidrawKeys.push({ keyCode: t[1], action: t[2] });
  });
  excalidrawKeys.push(
    { keyCode: 'H', action: 'diagentToolHand' },
    { keyCode: 'Q', action: 'diagentToolLock' },
    { keyCode: '1', shift: true, action: 'diagentFitAll' },
    { keyCode: '2', shift: true, action: 'diagentFitSelection' },
    { keyCode: 'Z', alt: true, action: 'diagentZen' },
    // drawio letters that now duplicate a tool (C edge, F ellipse, X freehand): unbind
    { keyCode: 'C', action: null },
    { keyCode: 'F', action: null },
    { keyCode: 'X', action: null }
  );

  window.DRAWIO_CONFIG.keyboardShortcuts =
    (preset === 'excalidraw' ? excalidrawKeys : []).concat(agentKeys);

  function register(ui) {
    var graph = ui.editor.graph;
    var actions = ui.actions;
    var SHAPES = ['rectangle', 'rhombus', 'ellipse'];

    ui.diagentTool = 'select';
    ui.diagentToolLock = false;
    ui.diagentZen = false;

    function emit(name, detail) {
      console.log('[diagent] ' + name, detail);
      window.dispatchEvent(new CustomEvent('diagent:' + name, { detail: detail }));
    }

    function leaveModes() {
      if (ui.isPanMode()) ui.setPanMode(false);
      if (ui.freehandWindow != null && ui.freehandWindow.isDrawing()) {
        ui.freehandWindow.stopDrawing();
        ui.freehandWindow.window.setVisible(false);
      }
    }

    function setTool(name) {
      ui.diagentTool = name;
      emit('tool', { tool: name, lock: ui.diagentToolLock });
    }

    // Insert tools keep drawio semantics (insert at the pointer or view center).
    // After one insert the tool goes back to select unless the lock (Q) is on.
    function insertTool(name, insert) {
      return function (evt) {
        leaveModes();
        insert(evt);
        setTool(ui.diagentToolLock ? name : 'select');
      };
    }

    function insertAction(actionName) {
      return function (evt) { actions.get(actionName).funct(evt); };
    }

    var inserters = {
      rectangle: insertAction('insertRectangle'),
      rhombus: insertAction('insertRhombus'),
      ellipse: insertAction('insertEllipse'),
      arrow: insertAction('insertEdge'),
      text: insertAction('insertText'),
      line: function (evt) {
        actions.get('insertEdge').funct(evt);
        graph.setCellStyles('endArrow', 'none', graph.getSelectionCells());
      },
    };

    actions.addAction('diagentToolSelect', function () { leaveModes(); setTool('select'); });
    Object.keys(inserters).forEach(function (name) {
      var key = 'diagentTool' + name.charAt(0).toUpperCase() + name.slice(1);
      actions.addAction(key, insertTool(name, inserters[name]));
    });
    actions.addAction('diagentToolFreehand', function () {
      leaveModes();
      actions.get('insertFreehand').funct();
      setTool('freehand');
    });
    actions.addAction('diagentToolHand', function () {
      leaveModes();
      ui.setPanMode(true);
      setTool('hand');
    });
    // drawio has no eraser: this tool deletes the clicked cell (see click listener below)
    actions.addAction('diagentToolEraser', function () { leaveModes(); setTool('eraser'); });
    actions.addAction('diagentToolLock', function () {
      ui.diagentToolLock = !ui.diagentToolLock;
      emit('tool', { tool: ui.diagentTool, lock: ui.diagentToolLock });
    });

    // Lock: a click on empty canvas repeats the armed insert tool at the pointer.
    graph.addListener(mxEvent.CLICK, function (sender, evt) {
      var cell = evt.getProperty('cell');
      var native = evt.getProperty('event');
      if (ui.diagentTool === 'eraser' && cell != null) {
        graph.removeCells([cell]);
      } else if (cell == null && ui.diagentToolLock && inserters[ui.diagentTool]) {
        inserters[ui.diagentTool](native);
      }
    });

    function shapeOf(cell) {
      var state = graph.view.getState(cell);
      var shape = state != null ? state.style[mxConstants.STYLE_SHAPE] : null;
      return SHAPES.indexOf(shape) >= 0 ? shape : 'rectangle';
    }

    function cycle(step) {
      var vertices = graph.getSelectionCells().filter(function (c) { return graph.model.isVertex(c); });
      if (vertices.length === 0) return;
      graph.model.beginUpdate();
      try {
        vertices.forEach(function (cell) {
          var next = SHAPES[(SHAPES.indexOf(shapeOf(cell)) + step + SHAPES.length) % SHAPES.length];
          graph.setCellStyles(mxConstants.STYLE_SHAPE, next, [cell]);
        });
      } finally {
        graph.model.endUpdate();
      }
    }
    actions.addAction('diagentCycleShape', function () { cycle(1); });
    actions.addAction('diagentCycleShapeBack', function () { cycle(-1); });

    // drawio only runs plain letter shortcuts with an empty selection (typing on a selected cell
    // edits its label, see the keyHandler.getFunction wrapper in diagramly/EditorUi.js). Excalidraw
    // tools must work with a selection too, so in this preset the letters win over type-to-edit
    // (Enter or F2 still edit the label). Digits are not affected.
    if (preset === 'excalidraw') {
      var keyHandler = ui.keyHandler;
      var getFunction = keyHandler.getFunction;
      keyHandler.getFunction = function (evt) {
        var fn = getFunction.apply(this, arguments);
        if (fn == null && evt.keyCode >= 65 && evt.keyCode <= 90 && !evt.ctrlKey && !evt.metaKey &&
            !evt.altKey && !evt.shiftKey && graph.isEnabled() && !graph.isEditing() &&
            !ui.isShapePickerVisible()) {
          return this.normalKeys[evt.keyCode] || null;
        }
        return fn;
      };
    }

    // Tab cannot be a keyboardShortcuts entry: EditorUi's document keydown handler moves the UI
    // focus first and consumes it. A capture-phase listener wins, and only takes Tab while a
    // vertex is selected in the diagram, so Tab still moves focus otherwise.
    if (preset === 'excalidraw') {
      document.addEventListener('keydown', function (evt) {
        if (evt.keyCode !== 9 || evt.ctrlKey || evt.metaKey || evt.altKey || ui.dialog != null) return;
        if (!graph.container.contains(document.activeElement) || graph.isEditing()) return;
        if (!graph.getSelectionCells().some(function (c) { return graph.model.isVertex(c); })) return;
        evt.preventDefault();
        evt.stopPropagation();
        cycle(evt.shiftKey ? -1 : 1);
      }, true);
    }

    actions.addAction('diagentFitAll', function () {
      ui.setFitWindowEnabled(false);
      ui.fitDiagramToWindow(null, null, false, true);
    });
    actions.addAction('diagentFitSelection', function () {
      if (graph.isSelectionEmpty()) return;
      ui.setFitWindowEnabled(false);
      ui.fitDiagramToWindow(null, null, false, false);
    });

    actions.addAction('diagentZen', function () {
      ui.diagentZen = !ui.diagentZen;
      ui.toggleFormatPanel(!ui.diagentZen);
      ui.toggleShapesPanel(!ui.diagentZen);
      emit('zen', { on: ui.diagentZen });
    });

    // Agent stubs: log and dispatch a CustomEvent for the host to handle
    [['Ask', 'ask'], ['Accept', 'accept'], ['Reject', 'reject'],
      ['NextChange', 'nextChange'], ['PrevChange', 'prevChange'], ['Notes', 'notes'], ['Activity', 'activity']
    ].forEach(function (a) {
      actions.addAction('diagent' + a[0], function () {
        emit(a[1], { selection: graph.getSelectionCells().map(function (c) { return c.id; }) });
      });
    });

    if (preset === 'excalidraw') addToolGroup(ui);

    window.diagentUi = ui;
  }

  // Tool group in the toolbar row, centered in the free space between drawio's buttons and the end group.
  // When the row is too narrow for all three, the group moves to the center of the menubar row instead.
  // Each button shows its number key as a badge (letter for hand and lock); the tooltip names both keys.
  var TOOLS = [
    ['diagentToolLock', 'lock', 'Keep tool active', 'Q', null, 'M6.5 9V7a3.5 3.5 0 0 1 7 0v2 M5 9h10v8H5z'],
    ['diagentToolHand', 'hand', 'Hand (pan)', 'H', null, 'M7 10V5.5a1.2 1.2 0 0 1 2.4 0V9 M9.4 9V4.5a1.2 1.2 0 0 1 2.4 0V9 M11.8 9V5.5a1.2 1.2 0 0 1 2.4 0V11c0 3-2 6-5 6-2.2 0-3.4-1.2-4.4-3L3.6 11.2a1.2 1.2 0 0 1 2-1.2L7 11.5'],
    null,
    ['diagentToolSelect', 'select', 'Selection', 'V', '1', 'M5 3l10 6.5-4.3 1.1 2.6 4.8-1.8 1-2.6-4.8L5 15z'],
    ['diagentToolRectangle', 'rectangle', 'Rectangle', 'R', '2', 'M3.5 5h13v10h-13z'],
    ['diagentToolRhombus', 'rhombus', 'Diamond', 'D', '3', 'M10 3l7 7-7 7-7-7z'],
    ['diagentToolEllipse', 'ellipse', 'Ellipse', 'O', '4', 'M10 4.5c3.9 0 7 2.5 7 5.5s-3.1 5.5-7 5.5S3 13 3 10s3.1-5.5 7-5.5z'],
    ['diagentToolArrow', 'arrow', 'Arrow', 'A', '5', 'M3.5 16.5L16 4 M9.5 4H16v6.5'],
    ['diagentToolLine', 'line', 'Line', 'L', '6', 'M3.5 16.5L16.5 3.5'],
    ['diagentToolFreehand', 'freehand', 'Draw', 'P', '7', 'M4 16l1-4 8.5-8.5 3 3L8 15z M11.5 5.5l3 3'],
    ['diagentToolText', 'text', 'Text', 'T', '8', 'M4.5 4.5h11 M10 4.5V16 M7.5 16h5'],
    null,
    ['diagentToolEraser', 'eraser', 'Eraser', 'E', '0', 'M8 16.5h8.5 M3.8 11.7l7.5-7.5a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1l-7.5 7.5H6.6l-2.8-2.8a1.2 1.2 0 0 1 0-1.7z'],
  ];

  var TOOL_CSS = [
    '.dg-tools-wrap { display: flex; justify-content: center; flex: 1 1 auto; min-width: max-content; }',
    '.dg-tools-wrap.dg-tools-up { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }',
    '.dg-tools-up .dg-tool { height: 26px; }',
    '.dg-tools { display: flex; align-items: center; gap: 2px; }',
    '.dg-tool { position: relative; width: 30px; height: 30px; padding: 0; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 5px; background: transparent; color: light-dark(var(--text-color), var(--dark-text-color)); cursor: pointer; }',
    '.dg-tool:hover { background: light-dark(var(--soft-hover-color), var(--dark-soft-hover-color)); }',
    '.dg-tool[aria-pressed="true"] { background: light-dark(#d3e3fd, #1f3a66); color: light-dark(#0b57d0, #a8c7fa); }',
    '.dg-tool:focus-visible { outline: 2px solid light-dark(var(--focus-color), var(--dark-focus-color)); outline-offset: 1px; }',
    '.dg-tool svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }',
    '.dg-tool-key { position: absolute; right: 2px; bottom: 1px; font-size: 9px; line-height: 9px; font-weight: 600; color: light-dark(#6b6b6b, #a0a0a0); }',
    '.dg-tool[aria-pressed="true"] .dg-tool-key { color: inherit; }',
  ].join('\n');

  function addToolGroup(ui) {
    var style = document.createElement('style');
    style.textContent = TOOL_CSS;
    document.head.appendChild(style);

    var wrap = document.createElement('div');
    wrap.className = 'dg-tools-wrap';
    var group = document.createElement('div');
    group.className = 'dg-tools';
    group.setAttribute('role', 'toolbar');
    group.setAttribute('aria-label', 'Drawing tools');
    wrap.appendChild(group);

    var buttons = {};
    TOOLS.forEach(function (t) {
      if (t == null) {
        var sep = document.createElement('div');
        sep.className = 'geSeparator';
        group.appendChild(sep);
        return;
      }
      var keys = t[3] + (t[4] ? ' or ' + t[4] : '');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dg-tool';
      b.title = t[2] + ' (' + keys + ')';
      b.setAttribute('aria-label', t[2] + ', ' + keys);
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' + t[5] + '"></path></svg>';
      var key = document.createElement('span');
      key.className = 'dg-tool-key';
      key.textContent = t[4] || t[3];
      b.appendChild(key);
      // keep the focus on the diagram, so the next key press still reaches drawio's key handler
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function (e) { ui.actions.get(t[0]).funct(e); });
      group.appendChild(b);
      buttons[t[1]] = b;
    });

    function render() {
      Object.keys(buttons).forEach(function (name) {
        var on = name === 'lock' ? ui.diagentToolLock : ui.diagentTool === name;
        buttons[name].setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    window.addEventListener('diagent:tool', render);
    render();

    // drawio may rebuild the toolbar: keep the group between the main buttons and the end group.
    // The main buttons stop growing so the free space goes to the group's wrapper, which centers it.
    function fitsInToolbar(main) {
      var row = ui.toolbarContainer, rs = getComputedStyle(row);
      var end = row.querySelector('.geToolbarEnd');
      var endWidth = end ? end.scrollWidth + parseFloat(getComputedStyle(end).marginLeft) : 0;
      var free = row.clientWidth - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight);
      return main.offsetWidth + group.offsetWidth + endWidth <= free;
    }
    function place() {
      var main = ui.toolbarContainer.querySelector('.geToolbar:not(.geToolbarEnd)');
      if (!main) return;
      main.style.flexGrow = '0'; // measured at its content width
      if (fitsInToolbar(main)) {
        wrap.classList.remove('dg-tools-up');
        if (wrap.previousElementSibling !== main) main.parentNode.insertBefore(wrap, main.nextSibling);
      } else {
        main.style.flexGrow = ''; // the end group goes back to the right edge
        wrap.classList.add('dg-tools-up');
        var bar = ui.menubarContainer;
        if (getComputedStyle(bar).position === 'static') bar.style.position = 'relative';
        if (wrap.parentNode !== bar) bar.appendChild(wrap);
      }
    }
    place();
    new MutationObserver(place).observe(ui.toolbarContainer, { childList: true });
    // the window and the end group (save state, agent pill) change width
    var resize = new ResizeObserver(place);
    resize.observe(ui.toolbarContainer);
    var endGroup = ui.toolbarContainer.querySelector('.geToolbarEnd');
    if (endGroup) resize.observe(endGroup);
  }

  window.diagentOnUi(register);
})();
