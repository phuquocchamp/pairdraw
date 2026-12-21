// Injected into the drawio page after the editor is ready. Plain browser script, no imports.
// Exposes window.pairdraw. Contract types live in packages/spec (PatchOp, DiagramSpec, PatchResult).
(function () {
  'use strict';

  // Must equal PIN_STYLE_KEY in packages/spec.
  var PIN_KEY = 'pairdrawPinned';
  var DEFAULT_W = 120;
  var DEFAULT_H = 60;
  // Default size per shape when addNode gives no w/h. Text is sized to its label instead.
  var SHAPE_SIZES = {
    rect: [120, 60], rounded: [120, 60], ellipse: [120, 80], rhombus: [80, 80], note: [80, 100],
    cylinder: [60, 80], actor: [30, 60], cloud: [120, 80], text: [120, 30]
  };
  var DEFAULT_FONT_SIZE = 12;

  var SHAPE_STYLES = {
    rect: 'rounded=0;whiteSpace=wrap;html=1;',
    rounded: 'rounded=1;whiteSpace=wrap;html=1;',
    ellipse: 'ellipse;whiteSpace=wrap;html=1;',
    rhombus: 'rhombus;whiteSpace=wrap;html=1;',
    text: 'text;html=1;strokeColor=none;fillColor=none;align=center;verticalAlign=middle;whiteSpace=wrap;',
    note: 'shape=note;whiteSpace=wrap;html=1;backgroundOutline=1;darkOpacity=0.05;',
    cylinder: 'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;',
    actor: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;',
    cloud: 'ellipse;shape=cloud;whiteSpace=wrap;html=1;'
  };
  var EDGE_STYLE = 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;';
  var GROUP_STYLE = 'group;';
  var GROUP_LABELED_STYLE = 'swimlane;whiteSpace=wrap;html=1;container=1;collapsible=0;startSize=24;';

  // Spec LayoutAlgorithm -> key of EditorUi.CSV_ELK_LAYOUTS (drawio's own ELK presets). circle is mxCircleLayout.
  var LAYOUTS = {
    verticalflow: 'verticalflow', horizontalflow: 'horizontalflow', verticaltree: 'verticaltree',
    horizontaltree: 'horizontaltree', radialtree: 'elkRadial', organic: 'organic', stress: 'elkStress'
  };
  var PIN_GAP = 20; // free space kept between a pinned cell and the cells pushed away from it

  var ui = null;
  function getUi() {
    if (ui == null) ui = window.__pairdrawUi;
    if (ui == null) throw new Error('drawio editor is not ready');
    return ui;
  }
  function graph() { return getUi().editor.graph; }
  function model() { return graph().getModel(); }

  // ---- style helpers ----
  function parseStyle(s) {
    var map = {}, order = [];
    String(s || '').split(';').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      var k = i < 0 ? part : part.slice(0, i);
      if (!(k in map)) order.push(k);
      map[k] = i < 0 ? null : part.slice(i + 1);
    });
    return { map: map, order: order };
  }
  function styleToString(p) {
    return p.order.filter(function (k) { return k in p.map; }).map(function (k) {
      return p.map[k] == null ? k : k + '=' + p.map[k];
    }).join(';') + ';';
  }
  function mergeStyle(base, extra) {
    var p = parseStyle(base);
    Object.keys(extra || {}).forEach(function (k) {
      var v = extra[k];
      if (v == null) { delete p.map[k]; return; }
      if (!(k in p.map)) p.order.push(k);
      p.map[k] = v;
    });
    return styleToString(p);
  }
  // Keys and values end up in a ';' separated 'k=v' string: a ';' or '=' in a key, or a ';' in a value, would
  // smuggle extra style keys. The pin key is owned by the pin op.
  function checkStyle(style) {
    Object.keys(style || {}).forEach(function (k) {
      var v = style[k];
      if (k === '' || /[;=]/.test(k)) throw new Error('invalid style key: ' + JSON.stringify(k));
      if (typeof v === 'string' && v.indexOf(';') >= 0) throw new Error('style value of ' + k + ' must not contain ";"');
      if (k === PIN_KEY) throw new Error('style key ' + PIN_KEY + ' can only be changed with the pin op');
    });
  }
  function styleValue(cell, key) {
    var p = parseStyle(cell.getStyle());
    return key in p.map ? p.map[key] : undefined;
  }
  function isPinned(cell) { return styleValue(cell, PIN_KEY) === '1'; }

  // ---- label helpers: labels are html=1, so plain text is escaped on write and unescaped on read ----
  function encodeLabel(text) {
    return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  }
  function decodeLabel(cell) {
    var v = cell.value;
    if (v == null) return '';
    if (typeof v !== 'string') v = v.getAttribute ? (v.getAttribute('label') || '') : String(v);
    if (styleValue(cell, 'html') !== '1') return v;
    // DOMParser documents have no browsing context: scripts, handlers and image loads stay inert,
    // unlike innerHTML on an element of the live engine page.
    var doc = new DOMParser().parseFromString('<!DOCTYPE html><body>' + v.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
    return doc.body.textContent;
  }

  function inferShape(cell) {
    var p = parseStyle(cell.getStyle());
    var m = p.map;
    if (p.order[0] === 'group' || p.order[0] === 'swimlane') return 'group';
    if (m.shape === 'note') return 'note';
    if (m.shape === 'cylinder3' || m.shape === 'cylinder') return 'cylinder';
    if (m.shape === 'umlActor') return 'actor';
    if (m.shape === 'cloud') return 'cloud';
    if (p.order[0] === 'ellipse' || m.shape === 'ellipse') return 'ellipse';
    if (p.order[0] === 'rhombus' || m.shape === 'rhombus') return 'rhombus';
    if (p.order[0] === 'text') return 'text';
    if (m.rounded === '1') return 'rounded';
    return 'rect';
  }

  // ---- model helpers ----
  function getCell(id) {
    var c = model().getCell(id);
    if (c == null) throw new Error('unknown id: ' + id);
    return c;
  }
  // The root cell and the layers (children of root) are structure, not content.
  function getContentCell(id, what) {
    var c = getCell(id), m = model();
    if (c === m.getRoot() || m.getParent(c) === m.getRoot()) throw new Error('cannot ' + what + ' root or layer cell: ' + id);
    return c;
  }
  function requireFreeId(id) {
    if (model().getCell(id) != null) throw new Error('duplicate id: ' + id);
  }
  function layerOf() { return graph().getDefaultParent(); }

  function autoPlace(parent) {
    var m = model(), n = m.getChildCount(parent), x = 40, y = 40, right = null, top = null;
    for (var i = 0; i < n; i++) {
      var c = m.getChildAt(parent, i), g = m.isVertex(c) ? m.getGeometry(c) : null;
      if (g == null) continue;
      right = right == null ? g.x + g.width : Math.max(right, g.x + g.width);
      top = top == null ? g.y : Math.min(top, g.y);
    }
    if (right != null) { x = right + 40; y = top; }
    return { x: x, y: y };
  }

  function applyGeometry(cell, geo) {
    if (!geo) return;
    var g = model().getGeometry(cell);
    g = g == null ? new mxGeometry(0, 0, DEFAULT_W, DEFAULT_H) : g.clone();
    if (geo.x != null) g.x = geo.x;
    if (geo.y != null) g.y = geo.y;
    if (geo.w != null) g.width = geo.w;
    if (geo.h != null) g.height = geo.h;
    model().setGeometry(cell, g);
  }

  function defaultSize(shape, label) {
    var d = SHAPE_SIZES[shape] || [DEFAULT_W, DEFAULT_H];
    if (shape !== 'text' || !label) return d;
    var r = mxUtils.getSizeForString(encodeLabel(label), DEFAULT_FONT_SIZE, mxConstants.DEFAULT_FONTFAMILY);
    return [Math.max(40, Math.ceil(r.width) + 20), Math.max(20, Math.ceil(r.height) + 10)];
  }

  // ---- ops ----
  function opAddNode(op, ctx) {
    requireFreeId(op.id);
    checkStyle(op.style);
    var parent = op.parent != null ? getCell(op.parent) : layerOf();
    if (parent === model().getRoot()) throw new Error('cannot add a node to the root cell: ' + op.parent);
    var base = SHAPE_STYLES[op.shape || 'rect'];
    if (base == null) throw new Error('unknown shape: ' + op.shape);
    var geo = op.geometry || {};
    var pos = (geo.x == null || geo.y == null) ? autoPlace(parent) : null;
    var size = defaultSize(op.shape || 'rect', op.label);
    var cell = new mxCell(encodeLabel(op.label), new mxGeometry(
      geo.x != null ? geo.x : pos.x, geo.y != null ? geo.y : pos.y,
      geo.w != null ? geo.w : size[0], geo.h != null ? geo.h : size[1]), mergeStyle(base, op.style));
    cell.setId(op.id);
    cell.setVertex(true);
    cell.setConnectable(true);
    model().add(parent, cell);
  }

  function opAddEdge(op) {
    requireFreeId(op.id);
    checkStyle(op.style);
    var src = getContentCell(op.source, 'connect'), tgt = getContentCell(op.target, 'connect');
    var geometry = new mxGeometry();
    geometry.relative = true;
    var cell = new mxCell(encodeLabel(op.label), geometry, mergeStyle(EDGE_STYLE, op.style));
    cell.setId(op.id);
    cell.setEdge(true);
    model().add(layerOf(), cell);
    model().setTerminal(cell, src, true);
    model().setTerminal(cell, tgt, false);
    if (op.points) setPoints(cell, op.points);
  }

  // Points come in page coordinates; drawio stores them relative to the edge's parent, which the model moves
  // to the terminals' nearest common container.
  function setPoints(cell, points) {
    var m = model();
    if (!m.isEdge(cell)) throw new Error('points only apply to edges: ' + cell.id);
    var ox = 0, oy = 0;
    for (var p = m.getParent(cell); p != null && m.isVertex(p); p = m.getParent(p)) {
      var pg = m.getGeometry(p);
      if (pg != null && !pg.relative) { ox += pg.x; oy += pg.y; }
    }
    var g = m.getGeometry(cell).clone();
    g.points = (points || []).map(function (pt) { return new mxPoint(pt.x - ox, pt.y - oy); });
    m.setGeometry(cell, g);
  }

  function opUpdate(op, ctx) {
    var cell = getContentCell(op.id, 'update'), m = model();
    checkStyle(op.style);
    if (op.label !== undefined) m.setValue(cell, encodeLabel(op.label));
    if (op.style) m.setStyle(cell, mergeStyle(cell.getStyle(), op.style));
    if (op.points !== undefined) setPoints(cell, op.points);
    if (op.geometry) {
      var moves = op.geometry.x != null || op.geometry.y != null;
      if (moves && isPinned(cell)) {
        ctx.issues.push({ rule: 'patch.pinned-not-moved', severity: 'warning', ids: [op.id],
          message: 'Cell is pinned, position change ignored.', hint: 'Unpin it first with a pin op.' });
        applyGeometry(cell, { w: op.geometry.w, h: op.geometry.h });
      } else {
        applyGeometry(cell, op.geometry);
      }
    }
  }

  function opRemove(op, ctx) {
    var cell = getContentCell(op.id, 'remove'), m = model(), pinnedIds = [];
    (function walk(c) {
      if (m.isVertex(c) && isPinned(c)) pinnedIds.push(c.id);
      for (var i = 0, n = m.getChildCount(c); i < n; i++) walk(m.getChildAt(c, i));
    })(cell);
    if (pinnedIds.length) {
      ctx.issues.push({ rule: 'patch.removed-pinned', severity: 'warning', ids: pinnedIds,
        message: 'Removed pinned cell(s): ' + pinnedIds.join(', ') + '.', hint: 'Pinned cells are meant to stay; check this removal was intended.' });
    }
    graph().removeCells([cell], true);
  }

  function opGroup(op) {
    requireFreeId(op.id);
    var m = model();
    var children = op.children.map(function (id) { return getContentCell(id, 'group'); });
    var parent = m.getParent(children[0]);
    var labeled = op.label != null && op.label !== '';
    var box = graph().getBoundingBoxFromGeometry(children, true);
    var pad = 20, top = labeled ? 24 : 0;
    var gx = box.x - pad, gy = box.y - pad - top;
    var group = new mxCell(encodeLabel(op.label), new mxGeometry(gx, gy, box.width + 2 * pad, box.height + 2 * pad + top),
      labeled ? GROUP_LABELED_STYLE : GROUP_STYLE);
    group.setId(op.id);
    group.setVertex(true);
    group.setConnectable(false);
    m.add(parent, group);
    children.forEach(function (c) {
      var g = m.getGeometry(c);
      if (g != null && !c.isEdge()) {
        g = g.clone();
        g.x -= gx; g.y -= gy;
        m.setGeometry(c, g);
      }
      m.add(group, c);
    });
  }

  function opPin(op) {
    var cell = getContentCell(op.id, 'pin');
    var extra = {}; extra[PIN_KEY] = op.pinned ? '1' : null;
    model().setStyle(cell, mergeStyle(cell.getStyle(), extra));
  }

  function rectsOverlap(a, b, gap) {
    return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
  }

  // Pushes u out of the pinned rect p along the axis with the smallest move. Returns the new geometry.
  function pushOut(u, p, gap) {
    var opts = [
      { x: p.x - gap - u.width, y: u.y }, { x: p.x + p.width + gap, y: u.y },
      { x: u.x, y: p.y - gap - u.height }, { x: u.x, y: p.y + p.height + gap }
    ];
    opts.sort(function (a, b) { return Math.abs(a.x - u.x) + Math.abs(a.y - u.y) - Math.abs(b.x - u.x) - Math.abs(b.y - u.y); });
    var g = u.clone(); g.x = opts[0].x; g.y = opts[0].y;
    return g;
  }

  // Absolute position of a cell's origin: its own relative geometry plus those of its vertex ancestors.
  function absOrigin(cell) {
    var m = model(), x = 0, y = 0;
    for (var c = cell; c != null; c = m.getParent(c)) {
      var g = m.isVertex(c) ? m.getGeometry(c) : null;
      if (g != null) { x += g.x; y += g.y; }
    }
    return { x: x, y: y };
  }

  // Pin strategy: ELK has no fixed nodes, so every cell is laid out, pinned cells are put back at their exact
  // coordinates, and unpinned vertices that now overlap a pinned one are pushed out of it (PIN_GAP of free space).
  function opLayout(op) {
    var algo = op.algorithm || 'verticalflow';
    var entry;
    if (algo === 'circle') entry = { layout: 'mxCircleLayout', config: {} };
    else if (LAYOUTS[algo]) entry = EditorUi.CSV_ELK_LAYOUTS[LAYOUTS[algo]];
    else throw new Error('unknown layout algorithm: ' + op.algorithm);
    if (entry == null) throw new Error('drawio has no layout preset for: ' + algo);
    var g = graph(), m = model();
    var layouts = g.createLayouts([entry]);
    var scope = op.scope ? new Set(op.scope.map(function (id) { return getCell(id).id; })) : null;
    var layer = g.getDefaultParent();

    var pinned = [];
    (function walk(parent) {
      for (var i = 0, n = m.getChildCount(parent); i < n; i++) {
        var c = m.getChildAt(parent, i);
        if (m.isVertex(c) && isPinned(c) && m.getGeometry(c) != null) pinned.push({ cell: c, geo: m.getGeometry(c).clone(), abs: absOrigin(c) });
        walk(c);
      }
    })(m.getRoot());

    var inScope = function (t) { return t != null && scope.has(t.id); };
    layouts.forEach(function (layout) {
      if (scope) {
        layout.cellFilter = function (c) {
          if (m.isEdge(c)) return inScope(m.getTerminal(c, true)) && inScope(m.getTerminal(c, false));
          return scope.has(c.id);
        };
      }
      if (scope && typeof layout.executeSync !== 'function') {
        // mxGraphLayout (circle) has no cellFilter: ignore what is out of scope.
        layout.isVertexIgnored = function (v) { return !scope.has(v.id); };
        layout.isEdgeIgnored = function (ed) { return !inScope(m.getTerminal(ed, true)) || !inScope(m.getTerminal(ed, false)); };
      }
      (layout.executeSync || layout.execute).call(layout, layer);
    });

    // Anchor the new arrangement on the first pinned cell the layout moved, so the result stays
    // next to it instead of landing far away. Cells the layout did not touch are left alone.
    var anchor = null;
    for (var k = 0; k < pinned.length && !anchor; k++) {
      var now = m.getGeometry(pinned[k].cell);
      if (m.getParent(pinned[k].cell) === layer && (now.x !== pinned[k].geo.x || now.y !== pinned[k].geo.y)) anchor = pinned[k];
    }
    if (anchor) {
      var now0 = m.getGeometry(anchor.cell), dx = anchor.geo.x - now0.x, dy = anchor.geo.y - now0.y;
      for (var j = 0, cnt = m.getChildCount(layer); j < cnt; j++) {
        var ch = m.getChildAt(layer, j), cg = m.getGeometry(ch);
        if (cg == null || isPinned(ch) || (scope && m.isVertex(ch) && !scope.has(ch.id))) continue;
        if (m.isEdge(ch) && (!cg.points || !cg.points.length)) continue;
        if (m.isEdge(ch) && scope && !(inScope(m.getTerminal(ch, true)) && inScope(m.getTerminal(ch, false)))) continue;
        cg = cg.clone();
        if (m.isEdge(ch)) cg.points = cg.points.map(function (pt) { return new mxPoint(pt.x + dx, pt.y + dy); });
        else { cg.x += dx; cg.y += dy; }
        m.setGeometry(ch, cg);
      }
    }
    // A pinned cell inside a group keeps its absolute position even when the layout moved the group.
    // Parents come before children in this list, so a child sees its parent already restored.
    pinned.forEach(function (p) {
      var par = m.getParent(p.cell), g = p.geo.clone();
      if (par !== layer && par != null) {
        var po = absOrigin(par);
        g.x = p.abs.x - po.x; g.y = p.abs.y - po.y;
      }
      m.setGeometry(p.cell, g);
    });

    // Push unpinned vertices off pinned ones. Few passes: a push can land on another pinned cell.
    var moved = {};
    for (var pass = 0; pass < 10; pass++) {
      var changed = false;
      for (var q = 0, total = m.getChildCount(layer); q < total; q++) {
        var v = m.getChildAt(layer, q), vg = m.isVertex(v) ? m.getGeometry(v) : null;
        if (vg == null || isPinned(v) || (scope && !scope.has(v.id))) continue;
        for (var r = 0; r < pinned.length; r++) {
          if (m.getParent(pinned[r].cell) !== layer || !rectsOverlap(vg, pinned[r].geo, PIN_GAP)) continue;
          vg = pushOut(vg, pinned[r].geo, PIN_GAP);
          m.setGeometry(v, vg);
          moved[v.id] = true; changed = true;
        }
      }
      if (!changed) break;
    }
    // Bend points computed for the old positions would now route through the wrong places.
    for (var e = 0, ec = m.getChildCount(layer); e < ec; e++) {
      var ed = m.getChildAt(layer, e), eg = m.isEdge(ed) ? m.getGeometry(ed) : null;
      if (eg == null || !eg.points || !eg.points.length) continue;
      var s0 = m.getTerminal(ed, true), t0 = m.getTerminal(ed, false);
      if (scope && !(s0 && t0 && scope.has(s0.id) && scope.has(t0.id))) continue;
      if ((s0 && (moved[s0.id] || isPinned(s0))) || (t0 && (moved[t0.id] || isPinned(t0)))) {
        eg = eg.clone(); eg.points = []; m.setGeometry(ed, eg);
      }
    }
  }

  var OPS = { addNode: opAddNode, addEdge: opAddEdge, update: opUpdate, remove: opRemove, group: opGroup, pin: opPin, layout: opLayout };

  // ---- public API ----
  // Runs fn on the requested page (default: the first page, as in the spec) and then puts the tab's
  // selection back. Switches are quiet: no undo entry, so a patch stays one undo step.
  // A page by id, else by name; a name shared by several pages is refused.
  function findPage(pages, ref) {
    var byId = pages.filter(function (p) { return p.getId() === ref; });
    if (byId.length > 0) return byId[0];
    var byName = pages.filter(function (p) { return p.getName() === ref; });
    if (byName.length > 1) throw new Error('page name is not unique, use the page id: ' + ref);
    if (byName.length === 0) throw new Error('unknown page: ' + ref);
    return byName[0];
  }

  function withPage(pageId, fn) {
    var u = getUi(), pages = u.pages || [], prev = u.currentPage, target = prev;
    if (pages.length > 0) target = pageId != null ? findPage(pages, pageId) : pages[0];
    var switched = target != null && prev != null && target !== prev;
    if (switched) u.selectPage(target, true);
    try { return fn(); } finally { if (switched) u.selectPage(prev, true); }
  }

  // Atomicity does not use the undo manager (its history is capped at 100 and shifts): the undoable edits the
  // patch produces are captured from the model and undone directly when an op fails.
  function applyOps(ops, pageId) {
    try {
      return withPage(pageId, function () { return applyOpsOnPage(ops); });
    } catch (e) {
      return { ok: false, applied: 0, issues: [], error: e.message };
    }
  }

  function applyOpsOnPage(ops) {
    var um = getUi().editor.undoManager, m = model(), ctx = { issues: [] }, applied = 0, edits = [];
    var capture = function (sender, evt) { edits.push(evt.getProperty('edit')); };
    m.addListener(mxEvent.UNDO, capture);
    var failure = null;
    m.beginUpdate();
    try {
      for (var i = 0; i < ops.length; i++) {
        var fn = OPS[ops[i].op];
        if (!fn) throw new Error('unknown op: ' + ops[i].op);
        try { fn(ops[i], ctx); } catch (e) { throw new Error('op ' + i + ' (' + ops[i].op + '): ' + e.message); }
        applied++;
      }
    } catch (e) {
      failure = e;
    } finally {
      m.endUpdate();
      m.removeListener(capture);
    }
    if (failure) {
      for (var k = edits.length - 1; k >= 0; k--) {
        edits[k].undo();
        var at = um.history.indexOf(edits[k]);
        if (at >= 0) um.history.splice(at, 1);
      }
      um.indexOfNextAdd = um.history.length;
      return { ok: false, applied: 0, issues: ctx.issues, error: failure.message };
    }
    return { ok: true, applied: applied, issues: ctx.issues };
  }

  // ---- page ops (the tabs) ----
  // Checked on a list of {id, name} first, so a bad op changes nothing; then run as drawio's own undoable page
  // changes in one model update (one undo step, and the tabs get them as a pages diff). The engine keeps
  // showing the page it showed before.
  function checkPageOps(ops, list) {
    var idx = function (ref) {
      var byId = list.filter(function (p) { return p.id === ref; });
      if (byId.length > 0) return list.indexOf(byId[0]);
      var byName = list.filter(function (p) { return p.name === ref; });
      if (byName.length > 1) throw new Error('page name is not unique, use the page id: ' + ref);
      if (byName.length === 0) throw new Error('unknown page: ' + ref);
      return list.indexOf(byName[0]);
    };
    var freeId = function (id) {
      if (id != null && list.some(function (p) { return p.id === id; })) throw new Error('page id already exists: ' + id);
      return id != null ? id : '\u0000new' + Math.random();
    };
    for (var i = 0; i < ops.length; i++) {
      var o = ops[i];
      try {
        if (o.op === 'addPage') {
          list.splice(o.after != null ? idx(o.after) + 1 : list.length, 0, { id: freeId(o.id), name: o.name });
        } else if (o.op === 'renamePage') {
          list[idx(o.page)].name = o.name;
        } else if (o.op === 'removePage') {
          if (list.length <= 1) throw new Error('cannot remove the last page');
          list.splice(idx(o.page), 1);
        } else if (o.op === 'duplicatePage') {
          list.splice(idx(o.page) + 1, 0, { id: freeId(o.id), name: o.name });
        } else if (o.op === 'movePage') {
          if (o.index >= list.length) throw new Error('index out of range: ' + o.index);
          list.splice(o.index, 0, list.splice(idx(o.page), 1)[0]);
        } else {
          throw new Error('unknown op: ' + o.op);
        }
      } catch (e) { throw new Error('op ' + i + ' (' + o.op + '): ' + e.message); }
    }
  }

  function runPageOp(u, o) {
    var m = model();
    if (o.op === 'addPage') {
      var page = u.createPage(o.name, o.id != null ? o.id : u.createPageId());
      var at = o.after != null ? u.pages.indexOf(findPage(u.pages, o.after)) + 1 : u.pages.length;
      m.execute(new ChangePage(u, page, page, at, true));
    } else if (o.op === 'renamePage') {
      m.execute(new RenamePage(u, findPage(u.pages, o.page), o.name));
    } else if (o.op === 'removePage') {
      var gone = findPage(u.pages, o.page), i = u.pages.indexOf(gone);
      if (gone === u.currentPage) m.execute(new ChangePage(u, gone, u.pages[i === u.pages.length - 1 ? i - 1 : i + 1]));
      else m.execute(new ChangePage(u, gone, u.currentPage, null, true));
    } else if (o.op === 'duplicatePage') {
      var src = findPage(u.pages, o.page), copy;
      // Same steps as EditorUi.duplicatePage, which only copies the page on screen, shows the copy and takes no id.
      withPage(src.getId(), function () {
        var g = graph(), node = src.node.cloneNode(false), cloneMap = {}, lookup = g.createCellLookup([g.model.root]);
        node.removeAttribute('id');
        copy = new DiagramPage(node, o.id != null ? o.id : u.createPageId());
        copy.root = g.cloneCell(g.model.root, null, cloneMap);
        var tmp = new mxGraphModel();
        tmp.prefix = Editor.guid() + '-';
        tmp.setRoot(copy.root);
        g.updateCustomLinks(g.createCellMapping(cloneMap, lookup), [copy.root]);
        copy.viewState = g.getViewState();
        u.initDiagramNode(copy);
        copy.viewState.scale = 1;
        delete copy.viewState.scrollLeft;
        delete copy.viewState.scrollTop;
        delete copy.viewState.currentRoot;
        delete copy.viewState.defaultParent;
        copy.setName(o.name);
      });
      m.execute(new ChangePage(u, copy, copy, u.pages.indexOf(src) + 1, true));
    } else if (o.op === 'movePage') {
      m.execute(new MovePage(u, u.pages.indexOf(findPage(u.pages, o.page)), o.index));
    }
  }

  function pageList() {
    return (getUi().pages || []).map(function (p) { return { id: p.getId(), name: p.getName() }; });
  }

  function applyPageOps(ops) {
    var u = getUi(), m = model(), um = u.editor.undoManager, edits = [], applied = 0, failure = null;
    try {
      if (u.pages == null || u.pages.length === 0) throw new Error('this file has no pages');
      checkPageOps(ops, pageList());
    } catch (e) {
      return { ok: false, applied: 0, pages: u.pages ? pageList() : [], error: e.message };
    }
    if (graph().isEditing()) graph().stopEditing(false);
    var capture = function (sender, evt) { edits.push(evt.getProperty('edit')); };
    m.addListener(mxEvent.UNDO, capture);
    m.beginUpdate();
    try {
      for (var i = 0; i < ops.length; i++) {
        try { runPageOp(u, ops[i]); } catch (e) { throw new Error('op ' + i + ' (' + ops[i].op + '): ' + e.message); }
        applied++;
      }
    } catch (e) {
      failure = e;
    } finally {
      m.endUpdate();
      m.removeListener(capture);
    }
    if (failure) {
      for (var k = edits.length - 1; k >= 0; k--) {
        edits[k].undo();
        var at = um.history.indexOf(edits[k]);
        if (at >= 0) um.history.splice(at, 1);
      }
      um.indexOfNextAdd = um.history.length;
      return { ok: false, applied: 0, pages: pageList(), error: failure.message };
    }
    return { ok: true, applied: applied, pages: pageList() };
  }

  function pageSpec(id, name, root) {
    var nodes = [], edges = [], parentOf = function (c) { return c.getParent(); };
    (function walk(p) {
      for (var i = 0, n = p.getChildCount(); i < n; i++) {
        var c = p.getChildAt(i);
        if (c.isVertex()) {
          var g = c.getGeometry(), par = parentOf(c);
          var node = { id: c.id, label: decodeLabel(c), shape: inferShape(c) };
          if (par && par.isVertex()) node.parent = par.id;
          if (isPinned(c)) node.pinned = true;
          if (g) node.geometry = { x: g.x, y: g.y, w: g.width, h: g.height };
          nodes.push(node);
        } else if (c.isEdge()) {
          var e = { id: c.id, source: c.source ? c.source.id : null, target: c.target ? c.target.id : null };
          var l = decodeLabel(c);
          if (l) e.label = l;
          edges.push(e);
        }
        walk(c);
      }
    })(root);
    return { id: id, name: name, nodes: nodes, edges: edges };
  }

  // All pages, independent of which one the tab shows.
  function getSpec() {
    var u = getUi(), pages = [];
    if (u.pages == null || u.pages.length === 0) {
      return { file: '', pages: [pageSpec('page-1', 'Page-1', model().getRoot())] };
    }
    u.pages.forEach(function (p) {
      var root;
      if (p === u.currentPage) root = model().getRoot();
      else { u.updatePageRoot(p); root = p.root; }
      pages.push(pageSpec(p.getId(), p.getName(), root));
    });
    return { file: '', pages: pages };
  }

  function getSelection() {
    return graph().getSelectionCells().map(function (c) { return c.id; });
  }

  // SVG markup of a page (default: the first, as in the spec); engine rasterises it with the browser.
  // embed puts the whole file in the svg's content attribute, like drawio's editable SVG export.
  function snapshot(pageId, embed) {
    return withPage(pageId == null ? null : pageId, function () {
      var svg = graph().getSvg('#ffffff', 1, 20, true, false, true, true);
      if (embed) svg.setAttribute('content', exportXml());
      return mxUtils.getXml(svg);
    });
  }

  function exportXml() {
    return mxUtils.getXml(getUi().getXmlFileData(true, false, true));
  }

  function loadXml(xml) {
    var u = getUi();
    u.setFileData(xml);
    u.editor.undoManager.clear();
    u.editor.graph.clearSelection();
    return true;
  }

  // drawio's own shape search (the sidebar's built-in index of every library, offline). Its results are closures that
  // build a sidebar thumbnail; they are run with the thumbnail builders swapped for a recorder, which yields the exact
  // cells, style and size drawio would insert. Bare style tokens (named styles such as "ellipse" or "image") are spelled
  // out from the stylesheet, so the style round-trips through addNode's key/value style.
  function resolveStyle(style) {
    var p = parseStyle(style), out = {}, sheet = graph().getStylesheet().styles;
    p.order.forEach(function (k) {
      if (p.map[k] != null) return;
      var named = sheet[k];
      if (named) Object.keys(named).forEach(function (n) { if (!(n in out) && typeof named[n] !== 'object' && typeof named[n] !== 'function') out[n] = String(named[n]); });
      else if (!('shape' in p.map)) out.shape = k;
    });
    p.order.forEach(function (k) { if (p.map[k] != null) out[k] = p.map[k]; });
    Object.keys(out).forEach(function (k) { if (/[;=]/.test(k) || out[k].indexOf(';') >= 0 || k === PIN_KEY) delete out[k]; });
    return out;
  }
  function searchShapes(query, limit) {
    var sb = getUi().sidebar;
    return new Promise(function (resolve, reject) {
      sb.searchEntries(String(query), limit, 0, function (results) {
        var out = [], seen = {};
        var origV = sb.createVertexTemplateFromCells, origE = sb.createEdgeTemplateFromCells;
        var rec = function (cells, w, h, title) { return { cells: cells, w: w, h: h, title: title }; };
        sb.createVertexTemplateFromCells = rec;
        sb.createEdgeTemplateFromCells = rec;
        try {
          results.forEach(function (fn) {
            var r;
            try { r = fn(); } catch (e) { return; }
            if (!r || !r.cells || r.cells.length !== 1 || !r.cells[0].vertex) return; // single shapes only, no edges or templates
            var style = r.cells[0].getStyle() || '';
            if (seen[style]) return;
            seen[style] = true;
            var g = r.cells[0].getGeometry();
            out.push({ title: r.title || '', style: resolveStyle(style), w: g ? g.width : r.w, h: g ? g.height : r.h });
          });
        } finally {
          sb.createVertexTemplateFromCells = origV;
          sb.createEdgeTemplateFromCells = origE;
        }
        resolve(out.slice(0, limit));
      }, function (e) { reject(new Error(String(e))); }, true);
    });
  }

  // Semantic diff of two drawio files, by cell id on each page (pages matched by id). Needs no loaded model: both
  // texts are decoded with drawio's own page reader. x/y alone is a move; anything else that differs is a change.
  function cellsOfPages(xml) {
    var out = {};
    getUi().getPagesForXml(xml).forEach(function (p) {
      var cells = {};
      (function walk(c) {
        if (c == null) return;
        if (c.vertex || c.edge) cells[c.id] = c;
        for (var i = 0, n = c.getChildCount(); i < n; i++) walk(c.getChildAt(i));
      })(p.root);
      out[p.getId()] = { name: p.getName(), cells: cells };
    });
    return out;
  }
  function describeCell(c) {
    var d = { id: c.id, kind: c.edge ? 'edge' : 'node', label: decodeLabel(c) };
    if (c.edge) { d.source = c.source ? c.source.id : null; d.target = c.target ? c.target.id : null; }
    return d;
  }
  function diffXml(aXml, bXml) {
    var A = cellsOfPages(aXml), B = cellsOfPages(bXml), pages = [], ids = {};
    Object.keys(A).concat(Object.keys(B)).forEach(function (k) { ids[k] = true; });
    Object.keys(ids).forEach(function (pid) {
      var a = A[pid] ? A[pid].cells : {}, b = B[pid] ? B[pid].cells : {};
      var r = { page: pid, name: (B[pid] || A[pid]).name, added: [], removed: [], changed: [], moved: [] };
      if (!A[pid]) r.pageAdded = true;
      if (!B[pid]) r.pageRemoved = true;
      Object.keys(b).forEach(function (id) { if (!a[id]) r.added.push(describeCell(b[id])); });
      Object.keys(a).forEach(function (id) { if (!b[id]) r.removed.push(describeCell(a[id])); });
      Object.keys(b).forEach(function (id) {
        var x = a[id], y = b[id];
        if (!x) return;
        var fields = [], ga = x.getGeometry(), gb = y.getGeometry();
        var la = decodeLabel(x), lb = decodeLabel(y);
        if (la !== lb) fields.push('label');
        if ((x.getStyle() || '') !== (y.getStyle() || '')) fields.push('style');
        var pa = x.getParent() ? x.getParent().id : null, pb = y.getParent() ? y.getParent().id : null;
        if (pa !== pb) fields.push('parent');
        if (x.edge && ((x.source && x.source.id) !== (y.source && y.source.id) || (x.target && x.target.id) !== (y.target && y.target.id))) fields.push('ends');
        if (ga && gb) {
          if (ga.width !== gb.width || ga.height !== gb.height) { if (!x.edge) fields.push('size'); }
          if (x.edge && JSON.stringify(ga.points || []) !== JSON.stringify(gb.points || [])) fields.push('route');
        }
        var moved = !x.edge && ga && gb && (ga.x !== gb.x || ga.y !== gb.y);
        if (fields.length) {
          var d = describeCell(y);
          d.fields = fields;
          if (fields.indexOf('label') >= 0) d.before = la;
          if (moved) d.fields.push('position');
          r.changed.push(d);
        } else if (moved) {
          r.moved.push({ id: id, label: lb });
        }
      });
      if (r.pageAdded || r.pageRemoved || r.added.length || r.removed.length || r.changed.length || r.moved.length) pages.push(r);
    });
    return { pages: pages, summary: diffSummaryText(pages) };
  }
  function diffSummaryText(pages) {
    var parts = [], name = function (d) { return d.label ? '"' + d.label.slice(0, 40) + '"' : d.id; };
    var list = function (xs) { return xs.slice(0, 5).map(name).join(', ') + (xs.length > 5 ? ' and ' + (xs.length - 5) + ' more' : ''); };
    pages.forEach(function (p) {
      var pre = pages.length > 1 ? p.name + ': ' : '';
      if (p.pageAdded) parts.push('new page ' + p.name);
      if (p.pageRemoved) { parts.push('removed page ' + p.name); return; }
      if (p.added.length) parts.push(pre + 'added ' + list(p.added));
      if (p.removed.length) parts.push(pre + 'removed ' + list(p.removed));
      var rel = p.changed.filter(function (c) { return c.fields.indexOf('label') >= 0; });
      rel.slice(0, 5).forEach(function (c) { parts.push(pre + 'renamed "' + c.before.slice(0, 40) + '" to "' + c.label.slice(0, 40) + '"'); });
      var ends = p.changed.filter(function (c) { return c.fields.indexOf('ends') >= 0; });
      if (ends.length) parts.push(pre + 'reconnected ' + list(ends));
      var other = p.changed.filter(function (c) { return c.fields.indexOf('label') < 0 && c.fields.indexOf('ends') < 0; });
      if (other.length) parts.push(pre + 'changed ' + other.length + ' (' + Object.keys(other.reduce(function (o, c) { c.fields.forEach(function (f) { o[f] = 1; }); return o; }, {})).join(', ') + ')');
      if (p.moved.length) parts.push(pre + 'moved ' + p.moved.length);
    });
    return parts.join('; ') || 'no change';
  }

  function undoDepth() { return getUi().editor.undoManager.indexOfNextAdd; }
  function undo() { getUi().editor.undoManager.undo(); }

  window.pairdraw = {
    applyOps: applyOps, applyPageOps: applyPageOps, getSpec: getSpec, getSelection: getSelection, snapshot: snapshot,
    exportXml: exportXml, loadXml: loadXml, undoDepth: undoDepth, undo: undo, searchShapes: searchShapes, diffXml: diffXml
  };
})();
