// Sync glue injected into each drawio page (no vendor file is edited).
// Same idea as the embed diff sync in EditorUi.js (embedShadowPages): keep a
// shadow copy of the pages as last synced, diff against it on every local model
// change with diffPages, and apply incoming diffs with DrawioFile.patch, which
// calls patchPages and, with undoable=true, records one undo edit.
(function ()
{
	var params = new URLSearchParams(location.search);
	var role = params.get('role');
	var undoable = params.get('undoable') !== '0';

	function boot(ui)
	{
		var graph = ui.editor.graph;
		var model = graph.model;
		var ws = new WebSocket('ws://127.0.0.1:' + location.port + '/relay?role=' + role);
		var shadow = null;
		var remote = false;
		var seq = 0;
		var pending = {};
		var sync = window.__sync = {
			role: role, ui: ui, ready: false, roundTrips: [], oneWay: [],
			stats: {sent: 0, applied: 0, errors: []}
		};

		function snap()
		{
			return ui.clonePages(ui.pages);
		}

		function post(msg)
		{
			ws.send(JSON.stringify(msg));
		}

		// Local change: diff against the shadow, send, move the shadow forward.
		function onLocalChange()
		{
			if (remote || shadow == null)
			{
				return;
			}

			var current = snap();
			var diff = ui.diffPages(shadow, current);

			if (!mxUtils.isEmptyObject(diff))
			{
				var id = role + ':' + (++seq);
				pending[id] = performance.now();
				sync.stats.sent++;
				post({id: id, diff: diff, sentAt: Date.now()});
			}

			shadow = current;
		}

		function applyRemote(msg)
		{
			var t0 = performance.now();

			remote = true;

			try
			{
				ui.getCurrentFile().patch([msg.diff], null, undoable);
				sync.stats.applied++;
			}
			catch (e)
			{
				sync.stats.errors.push(String(e && e.stack || e));
			}
			finally
			{
				remote = false;
			}

			// Exact current state is the new baseline, so nothing echoes back.
			shadow = snap();
			sync.oneWay.push(Date.now() - msg.sentAt);
			post({ack: msg.id, applyMs: performance.now() - t0});
		}

		function loadFull(xml)
		{
			remote = true;
			ui.setFileData(xml);
			ui.editor.undoManager.clear();
			remote = false;
			shadow = snap();
			sync.ready = true;
		}

		ws.onmessage = function (e)
		{
			var msg = JSON.parse(e.data);

			if (msg.ack)
			{
				if (pending[msg.ack] != null)
				{
					sync.roundTrips.push(performance.now() - pending[msg.ack]);
					delete pending[msg.ack];
				}
			}
			else if (msg.hello && role === 'engine')
			{
				post({full: ui.getFileData()});
			}
			else if (msg.full)
			{
				loadFull(msg.full);
			}
			else if (msg.diff)
			{
				applyRemote(msg);
			}
		};

		ws.onopen = function ()
		{
			model.addListener(mxEvent.CHANGE, onLocalChange);

			if (role === 'engine')
			{
				shadow = snap();
				sync.ready = true;
			}
			else
			{
				post({hello: true});
			}
		};

		sync.hash = function () { return ui.getHashValueForPages(ui.pages); };
		sync.undo = function ()
		{
			var m = ui.editor.undoManager;
			return {size: m.history.length, next: m.indexOfNextAdd};
		};
		sync.cells = function ()
		{
			var out = [];

			for (var id in model.cells)
			{
				var c = model.cells[id];

				if (id === '0' || id === '1') { continue; }

				var g = c.getGeometry();

				out.push({id: id, value: typeof c.value === 'string' ? c.value : (c.value && c.value.getAttribute ? c.value.getAttribute('label') : String(c.value)),
					vertex: !!c.vertex, edge: !!c.edge,
					source: c.source ? c.source.id : null, target: c.target ? c.target.id : null,
					x: g ? g.x : null, y: g ? g.y : null});
			}

			return out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
		};
	}

	// plugins are off (offline=1), so Draw.loadPlugin does not exist: wrap
	// App.main (called once on window load) to get the EditorUi instance.
	var timer = setInterval(function ()
	{
		if (window.App && App.main && !App.main.__wrapped)
		{
			clearInterval(timer);
			var main = App.main;
			App.main = function (callback, createUi)
			{
				return main.call(this, function (ui)
				{
					boot(ui);

					if (callback != null) { callback(ui); }
				}, createUi);
			};
			App.main.__wrapped = true;
		}
	}, 1);
}());
