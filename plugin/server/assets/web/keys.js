// Keyboard presets for Pairdraw, appended to PreConfig.js (runs before app.min.js).
//
// ?keys=excalidraw (default) or ?keys=classic (drawio defaults, agent keys only).
//
// Config only (Editor.configure keyboardShortcuts, entries {keyCode, control, shift, alt, action}):
//   every key binding below. EditorUi.installKeyboardShortcut resolves the action lazily when the
//   key is pressed, so actions registered later at runtime are found. Exception: Tab (see below).
// Runtime (ui.actions.addAction through Draw.loadPlugin): every pairdraw* action, because drawio
//   has no tool lock, no shape cycling, no fit-all/fit-selection action without side effects,
//   no zen mode, no line tool without arrowhead, no eraser and no agent actions.
(function () {
  var preset = urlParams['keys'] === 'classic' ? 'classic' : 'excalidraw';

  // Agent keys (plan section 8). Ctrl+K and Ctrl+Shift+L replace drawio's tags and layers. Ctrl+Shift+X toggles the Activity sidebar.
  var agentKeys = [
    { keyCode: 'K', control: true, action: 'pairdrawAsk' },
    { keyCode: 13, alt: true, action: 'pairdrawAccept' },
    { keyCode: 8, alt: true, action: 'pairdrawReject' },
    { keyCode: 221, action: 'pairdrawNextChange' }, // ]
    { keyCode: 219, action: 'pairdrawPrevChange' }, // [
    { keyCode: 'L', control: true, shift: true, action: 'pairdrawNotes' },
    { keyCode: 'X', control: true, shift: true, action: 'pairdrawActivity' }, // free in drawio and in the presets
  ];

  // Tool keys: letter and number for each tool, as in Excalidraw.
  var toolKeys = [
    ['V', '1', 'pairdrawToolSelect'],
    ['R', '2', 'pairdrawToolRectangle'],
    ['D', '3', 'pairdrawToolRhombus'],
    ['O', '4', 'pairdrawToolEllipse'],
    ['A', '5', 'pairdrawToolArrow'],
    ['L', '6', 'pairdrawToolLine'],
    ['P', '7', 'pairdrawToolFreehand'],
    ['T', '8', 'pairdrawToolText'],
    ['E', '0', 'pairdrawToolEraser'],
  ];

  var excalidrawKeys = [];
  toolKeys.forEach(function (t) {
    excalidrawKeys.push({ keyCode: t[0], action: t[2] });
    excalidrawKeys.push({ keyCode: t[1], action: t[2] });
  });
  excalidrawKeys.push(
    { keyCode: 'H', action: 'pairdrawToolHand' },
    { keyCode: 'Q', action: 'pairdrawToolLock' },
    { keyCode: '1', shift: true, action: 'pairdrawFitAll' },
    { keyCode: '2', shift: true, action: 'pairdrawFitSelection' },
    { keyCode: 'Z', alt: true, action: 'pairdrawZen' },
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

    ui.pairdrawTool = 'select';
    ui.pairdrawToolLock = false;
    ui.pairdrawZen = false;

    function emit(name, detail) {
      console.log('[pairdraw] ' + name, detail);
      window.dispatchEvent(new CustomEvent('pairdraw:' + name, { detail: detail }));
    }

    function leaveModes() {
      if (ui.isPanMode()) ui.setPanMode(false);
      if (ui.freehandWindow != null && ui.freehandWindow.isDrawing()) {
        ui.freehandWindow.stopDrawing();
        ui.freehandWindow.window.setVisible(false);
      }
    }

    function setTool(name) {
      ui.pairdrawTool = name;
      emit('tool', { tool: name, lock: ui.pairdrawToolLock });
    }

    function insertAction(actionName) {
      return function (evt) { actions.get(actionName).funct(evt); };
    }

    var inserters = {
      // rounded corners, as Excalidraw draws its rectangles
      rectangle: function (evt) {
        actions.get('insertRectangle').funct(evt);
        graph.setCellStyles('rounded', '1', graph.getSelectionCells());
      },
      rhombus: insertAction('insertRhombus'),
      ellipse: insertAction('insertEllipse'),
      arrow: insertAction('insertEdge'),
      text: insertAction('insertText'),
      line: function (evt) {
        actions.get('insertEdge').funct(evt);
        graph.setCellStyles('endArrow', 'none', graph.getSelectionCells());
      },
    };
    var EDGES = { arrow: true, line: true };
    var SHAPE_TOOLS = ['rectangle', 'rhombus', 'ellipse', 'arrow', 'line'];

    // After one insert the tool goes back to select unless the lock (Q) is on.
    function finish(name) {
      setTool(ui.pairdrawToolLock ? name : 'select');
    }

    // Shape tools only arm, as in Excalidraw: a drag on the canvas draws the shape, a click inserts it
    // at its default size (drawHandler below), Enter inserts it at the view center.
    actions.addAction('pairdrawToolSelect', function () { leaveModes(); setTool('select'); });
    SHAPE_TOOLS.forEach(function (name) {
      actions.addAction('pairdrawTool' + name.charAt(0).toUpperCase() + name.slice(1), function () {
        leaveModes();
        setTool(name);
      });
    });
    // Text also only arms: a click inserts it there and edits its label, Enter at the view center.
    actions.addAction('pairdrawToolText', function () { leaveModes(); setTool('text'); });
    actions.addAction('pairdrawToolFreehand', function () {
      leaveModes();
      actions.get('insertFreehand').funct();
      setTool('freehand');
    });
    actions.addAction('pairdrawToolHand', function () {
      leaveModes();
      ui.setPanMode(true);
      setTool('hand');
    });
    // drawio has no eraser: this tool deletes the clicked cell (see click listener below)
    actions.addAction('pairdrawToolEraser', function () { leaveModes(); setTool('eraser'); });
    actions.addAction('pairdrawToolLock', function () {
      ui.pairdrawToolLock = !ui.pairdrawToolLock;
      emit('tool', { tool: ui.pairdrawTool, lock: ui.pairdrawToolLock });
    });

    graph.addListener(mxEvent.CLICK, function (sender, evt) {
      var cell = evt.getProperty('cell');
      if (ui.pairdrawTool === 'eraser' && cell != null) graph.removeCells([cell]);
    });

    // Inserts with drawio's own action (its style and default size), then moves the new cell to the
    // pointer: a and b are graph points, b is null for a click. Edges attach to the vertices at their ends.
    // One model update, so one undo step.
    function insertAt(name, a, b, source, target) {
      var model = graph.getModel();
      model.beginUpdate();
      try {
        inserters[name](null);
        var cell = graph.getSelectionCell();
        if (cell == null) return;
        var geo = cell.geometry.clone();
        if (EDGES[name]) {
          geo.setTerminalPoint(a, true);
          geo.setTerminalPoint(b || new mxPoint(a.x + graph.defaultEdgeLength, a.y), false);
          geo.points = [];
          if (source != null) model.setTerminal(cell, source, true);
          if (target != null && target !== source) model.setTerminal(cell, target, false);
        } else if (b != null && name !== 'text') {
          geo.x = Math.min(a.x, b.x);
          geo.y = Math.min(a.y, b.y);
          geo.width = Math.max(Math.abs(b.x - a.x), graph.gridSize);
          geo.height = Math.max(Math.abs(b.y - a.y), graph.gridSize);
        } else {
          geo.x = a.x - geo.width / 2;
          geo.y = a.y - geo.height / 2;
        }
        model.setGeometry(cell, geo);
      } finally {
        model.endUpdate();
      }
      var added = graph.getSelectionCell();
      if (name === 'text' && added != null && !graph.isEditing()) graph.startEditingAtCell(added);
    }

    var DRAG_MIN = 4; // px: less is a click
    var PREVIEW = { rectangle: mxRectangleShape, rhombus: mxRhombus, ellipse: mxEllipse };
    var drag = null;

    function vertexAt(me) {
      var cell = graph.getCellAt(me.getGraphX(), me.getGraphY());
      return cell != null && graph.getModel().isVertex(cell) ? cell : null;
    }
    function dragged(me) {
      return Math.abs(me.getGraphX() - drag.x) >= DRAG_MIN || Math.abs(me.getGraphY() - drag.y) >= DRAG_MIN;
    }
    function drawPreview(me) {
      var x = me.getGraphX(), y = me.getGraphY();
      if (drag.shape == null) {
        drag.shape = EDGES[drag.tool] ? new mxPolyline([], '#0b57d0', 1) : new (PREVIEW[drag.tool] || mxRectangleShape)(new mxRectangle(), null, '#0b57d0', 1);
        drag.shape.isDashed = true;
        drag.shape.isRounded = drag.tool === 'rectangle';
        drag.shape.pointerEvents = false;
        drag.shape.init(graph.view.getOverlayPane());
      }
      if (EDGES[drag.tool]) drag.shape.points = [new mxPoint(drag.x, drag.y), new mxPoint(x, y)];
      else drag.shape.bounds = new mxRectangle(Math.min(drag.x, x), Math.min(drag.y, y), Math.abs(x - drag.x), Math.abs(y - drag.y));
      drag.shape.redraw();
    }
    function endDrag() {
      if (drag != null && drag.shape != null) drag.shape.destroy();
      drag = null;
    }

    var drawHandler = {
      mouseDown: function (sender, me) {
        var name = ui.pairdrawTool;
        if (!(SHAPE_TOOLS.indexOf(name) >= 0 || name === 'text') || !graph.isEnabled() || graph.isEditing() ||
            !mxEvent.isLeftMouseButton(me.getEvent())) return;
        drag = { tool: name, x: me.getGraphX(), y: me.getGraphY(), start: graph.getPointForEvent(me.getEvent(), false), source: vertexAt(me), shape: null };
        me.consume();
      },
      mouseMove: function (sender, me) {
        if (drag == null) return;
        if (drag.tool !== 'text' && dragged(me)) drawPreview(me);
        me.consume();
      },
      mouseUp: function (sender, me) {
        if (drag == null) return;
        var d = drag, moved = d.tool !== 'text' && dragged(me);
        endDrag();
        insertAt(d.tool, d.start, moved ? graph.getPointForEvent(me.getEvent(), false) : null, d.source, moved ? vertexAt(me) : null);
        finish(d.tool);
        me.consume();
      },
    };
    // First in line, so a drag with a tool armed draws instead of starting drawio's rubberband or panning
    graph.addMouseListener(drawHandler);
    graph.mouseListeners.unshift(graph.mouseListeners.pop());

    // Enter inserts the armed shape at the view center and starts editing a vertex label (keyboard only use).
    // Escape disarms. Capture phase: drawio's own Enter and Escape handling runs after.
    document.addEventListener('keydown', function (evt) {
      var name = ui.pairdrawTool;
      if (evt.keyCode === 27) {
        endDrag();
        if (SHAPE_TOOLS.indexOf(name) >= 0 || name === 'text') setTool('select');
        return;
      }
      if (evt.keyCode !== 13 || evt.ctrlKey || evt.metaKey || evt.altKey || evt.shiftKey || ui.dialog != null) return;
      if ((SHAPE_TOOLS.indexOf(name) < 0 && name !== 'text') || graph.isEditing() || !graph.container.contains(document.activeElement)) return;
      evt.preventDefault();
      evt.stopPropagation();
      inserters[name](null);
      if (!EDGES[name] && graph.getSelectionCell() != null && !graph.isEditing()) graph.startEditingAtCell(graph.getSelectionCell());
      finish(name);
    }, true);

    var drawCss = document.createElement('style');
    drawCss.textContent = '.dg-drawing, .dg-drawing * { cursor: crosshair !important; }';
    document.head.appendChild(drawCss);
    window.addEventListener('pairdraw:tool', function (e) {
      graph.container.classList.toggle('dg-drawing', SHAPE_TOOLS.indexOf(e.detail.tool) >= 0 || e.detail.tool === 'text');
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
    actions.addAction('pairdrawCycleShape', function () { cycle(1); });
    actions.addAction('pairdrawCycleShapeBack', function () { cycle(-1); });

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

    actions.addAction('pairdrawFitAll', function () {
      ui.setFitWindowEnabled(false);
      ui.fitDiagramToWindow(null, null, false, true);
    });
    actions.addAction('pairdrawFitSelection', function () {
      if (graph.isSelectionEmpty()) return;
      ui.setFitWindowEnabled(false);
      ui.fitDiagramToWindow(null, null, false, false);
    });

    actions.addAction('pairdrawZen', function () {
      ui.pairdrawZen = !ui.pairdrawZen;
      ui.toggleFormatPanel(!ui.pairdrawZen);
      ui.toggleShapesPanel(!ui.pairdrawZen);
      emit('zen', { on: ui.pairdrawZen });
    });

    // Agent stubs: log and dispatch a CustomEvent for the host to handle
    [['Ask', 'ask'], ['Accept', 'accept'], ['Reject', 'reject'],
      ['NextChange', 'nextChange'], ['PrevChange', 'prevChange'], ['Notes', 'notes'], ['Activity', 'activity']
    ].forEach(function (a) {
      actions.addAction('pairdraw' + a[0], function () {
        emit(a[1], { selection: graph.getSelectionCells().map(function (c) { return c.id; }) });
      });
    });

    moveZoom(ui);

    // drawio shows the small checkbox-only More Shapes dialog when offline (always, in Pairdraw). The full
    // dialog with previews needs no network either: its thumbnails ship with drawio.
    actions.get('shapes').funct = function () {
      var dlg = new MoreShapesDialog(ui, true);
      var size = MoreShapesDialog.getSize(dlg, 680, 480);
      ui.showDialog(dlg.container, size.width, size.height, true, true);
    };
    if (preset === 'excalidraw') addToolGroup(ui);

    window.pairdrawUi = ui;
  }

  // Tool group in the toolbar row, centered in the free space between drawio's buttons and the end group.
  // When the row is too narrow for all three, the group moves to the center of the menubar row instead.
  // Each button shows its number key as a badge (letter for hand and lock); the tooltip names both keys.
  var TOOLS = [
    ['pairdrawToolLock', 'lock', 'Keep tool active', 'Q', null, 'M6.5 9V7a3.5 3.5 0 0 1 7 0v2 M5 9h10v8H5z'],
    ['pairdrawToolHand', 'hand', 'Hand (pan)', 'H', null, 'M7 10V5.5a1.2 1.2 0 0 1 2.4 0V9 M9.4 9V4.5a1.2 1.2 0 0 1 2.4 0V9 M11.8 9V5.5a1.2 1.2 0 0 1 2.4 0V11c0 3-2 6-5 6-2.2 0-3.4-1.2-4.4-3L3.6 11.2a1.2 1.2 0 0 1 2-1.2L7 11.5'],
    null,
    ['pairdrawToolSelect', 'select', 'Selection', 'V', '1', 'M5 3l10 6.5-4.3 1.1 2.6 4.8-1.8 1-2.6-4.8L5 15z'],
    ['pairdrawToolRectangle', 'rectangle', 'Rectangle', 'R', '2', 'M6 5h8a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5v-5A2.5 2.5 0 0 1 6 5z'],
    ['pairdrawToolRhombus', 'rhombus', 'Diamond', 'D', '3', 'M10 3l7 7-7 7-7-7z'],
    ['pairdrawToolEllipse', 'ellipse', 'Ellipse', 'O', '4', 'M10 4.5c3.9 0 7 2.5 7 5.5s-3.1 5.5-7 5.5S3 13 3 10s3.1-5.5 7-5.5z'],
    ['pairdrawToolArrow', 'arrow', 'Arrow', 'A', '5', 'M3.5 16.5L16 4 M9.5 4H16v6.5'],
    ['pairdrawToolLine', 'line', 'Line', 'L', '6', 'M3.5 16.5L16.5 3.5'],
    ['pairdrawToolFreehand', 'freehand', 'Draw', 'P', '7', 'M4 16l1-4 8.5-8.5 3 3L8 15z M11.5 5.5l3 3'],
    ['pairdrawToolText', 'text', 'Text', 'T', '8', 'M4.5 4.5h11 M10 4.5V16 M7.5 16h5'],
    null,
    ['pairdrawToolEraser', 'eraser', 'Eraser', 'E', '0', 'M8 16.5h8.5 M3.8 11.7l7.5-7.5a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1l-7.5 7.5H6.6l-2.8-2.8a1.2 1.2 0 0 1 0-1.7z'],
  ];

  var TOOL_CSS = [
    '.dg-tools-wrap { display: flex; justify-content: center; flex: 1 1 auto; min-width: max-content; }',
    '.dg-tools-wrap.dg-tools-up { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }',
    '.dg-tools-up .dg-tool { height: 26px; }',
    // floating on the canvas, top center. The canvas reaches under the splitter column before its cell (negative
    // margin), so the group spans both to be centered on what the person sees.
    '.dg-tools-wrap.dg-tools-float { grid-column: 2 / 4; grid-row: 3; align-self: start; justify-self: center; flex: none; margin-top: 10px; z-index: 2; }',
    '.dg-tools-float .dg-tools { padding: 4px; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 9px; background: light-dark(var(--card-color), var(--dark-card-color)); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12); }',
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

    // drawio's undo and redo lead the group (they keep their own enabled state and tooltips)
    var undo = Array.prototype.slice.call(ui.toolbar.container.children).filter(function (e) {
      return e.omniboxAction === 'undo' || e.omniboxAction === 'redo';
    });
    if (undo.length > 0) {
      var undoSep = document.createElement('div');
      undoSep.className = 'geSeparator';
      group.insertBefore(undoSep, group.firstChild);
      undo.reverse().forEach(function (e) { group.insertBefore(e, group.firstChild); });
      // separators left at the start or next to another separator
      Array.prototype.slice.call(ui.toolbar.container.children).forEach(function (e) {
        var prev = e.previousElementSibling;
        if (e.className === 'geSeparator' && (!prev || prev.className === 'geSeparator')) e.parentNode.removeChild(e);
      });
    }

    function render() {
      Object.keys(buttons).forEach(function (name) {
        var on = name === 'lock' ? ui.pairdrawToolLock : ui.pairdrawTool === name;
        buttons[name].setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    window.addEventListener('pairdraw:tool', render);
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
      // header.js floats the group on the canvas when the toolbar row has nothing else (tab editor)
      if (ui.pairdrawToolsFloat) {
        wrap.classList.remove('dg-tools-up');
        wrap.classList.add('dg-tools-float');
        var editor = ui.diagramContainer.parentNode;
        if (wrap.parentNode !== editor) editor.appendChild(wrap);
        return;
      }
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
    ui.pairdrawPlaceTools = place;
    new MutationObserver(place).observe(ui.toolbarContainer, { childList: true });
    // the window and the end group (save state, agent pill) change width
    var resize = new ResizeObserver(place);
    resize.observe(ui.toolbarContainer);
    var endGroup = ui.toolbarContainer.querySelector('.geToolbarEnd');
    if (endGroup) resize.observe(endGroup);
  }

  // drawio's zoom input and zoom in/out buttons move from the toolbar to a vertical group at the bottom
  // left of the canvas (the same elements, so typing a zoom and the zoom menu still work).
  var ZOOM_CSS = [
    '.dg-zoom { grid-column: 3; grid-row: 3; align-self: end; justify-self: start; margin: 0 0 16px 12px; z-index: 2; width: 48px; display: flex; flex-direction: column; overflow: hidden; border: 1px solid light-dark(var(--border-color), var(--dark-border-color)); border-radius: 6px; background: light-dark(var(--card-color), var(--dark-card-color)); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }',
    '.dg-zoom > .geButton { width: 48px !important; height: 30px; margin: 0; padding: 0; border-radius: 0; background-position: center; }',
    '.dg-zoom > .geZoomInput { box-sizing: border-box; height: 28px; text-align: center; font-size: 12px; background-image: none !important; border-style: solid none; border-width: 1px; border-color: light-dark(var(--border-color), var(--dark-border-color)); }',
  ].join('\n');

  function moveZoom(ui) {
    var style = document.createElement('style');
    style.textContent = ZOOM_CSS;
    document.head.appendChild(style);
    var box = document.createElement('div');
    box.className = 'dg-zoom';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Zoom');
    ui.diagramContainer.parentNode.appendChild(box); // .geEditor, the CSS grid: same cell as the canvas

    var byTitle = function (row, key) {
      var label = mxResources.get(key);
      return Array.prototype.filter.call(row.querySelectorAll('.geButton'), function (b) {
        return (b.getAttribute('title') || '').indexOf(label) === 0;
      })[0];
    };
    // drawio may rebuild the toolbar: whenever its zoom items are back in it, move them out again
    function place() {
      var row = ui.toolbarContainer;
      var input = row.querySelector('.geZoomInput');
      if (!input) return;
      var zoomIn = byTitle(row, 'zoomIn'), zoomOut = byTitle(row, 'zoomOut');
      [input, zoomIn, zoomOut].forEach(function (e) {
        // the separator after each zoom item goes too
        var next = e && e.nextElementSibling;
        if (next && next.className === 'geSeparator') next.parentNode.removeChild(next);
      });
      box.textContent = '';
      [zoomIn, input, zoomOut].forEach(function (e) { if (e) box.appendChild(e); });
    }
    place();
    new MutationObserver(place).observe(ui.toolbarContainer, { childList: true, subtree: true });

    // drawio opens the zoom menu below the input, which is off screen at the bottom of the canvas:
    // move it beside the group, bottom aligned, inside the window
    // (drawio calls setCurrentMenu right after it opens a menu for an element)
    var setCurrentMenu = ui.setCurrentMenu;
    ui.setCurrentMenu = function (menu, elt) {
      setCurrentMenu.apply(this, arguments);
      if (elt == null || elt.parentNode !== box || menu == null || menu.div == null) return;
      var r = box.getBoundingClientRect(), h = menu.div.offsetHeight;
      menu.div.style.left = (r.right + 6) + 'px';
      menu.div.style.top = Math.max(8, Math.min(r.bottom - h, window.innerHeight - h - 8)) + 'px';
    };
  }

  window.pairdrawOnUi(register);
})();
