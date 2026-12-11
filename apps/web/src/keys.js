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

    window.diagentUi = ui;
  }

  window.diagentOnUi(register);
})();
