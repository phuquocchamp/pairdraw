# T3: drawio webapp as the Diagent tab editor (plan section 11, item 3)

Verdict: YES for cloud off, plugins off, PWA off, local-only network and the Excalidraw key preset, with no edit to
`vendor/drawio`. Config/URL params cover the switches. `keyboardShortcuts` alone is NOT enough for the preset: it
only binds keys to existing actions and misses three behaviors (see "Not possible by config alone").

Vendor: `vendor/drawio/src/main/webapp` (v32.8.3, prebuilt `js/app.min.js`). Browser: Chrome (`channel: 'chrome'`).

## Files (all under apps/web unless noted)

| File | Purpose |
|---|---|
| `src/server.ts` | node:http static server on 127.0.0.1:4803. Serves the vendor webapp, sets CSP, redirects `/` to `/index.html` with default URL params, serves `/js/PreConfig.js` = vendor PreConfig + `diagent-config.js` + `keys.js` |
| `src/diagent-config.js` | `window.DRAWIO_CONFIG`, plus `diagentOnUi(fn)` hook and the opt-in `anon` plugin |
| `src/keys.js` | Excalidraw and classic presets, all `diagent*` actions, agent key stubs |
| `vitest.config.ts`, `test/global-setup.ts`, `test/helpers.ts` | test harness (server started once, files run serially) |
| `test/editor.test.ts` | cloud, SW, plugins, network tests (6) |
| `test/keys.test.ts` | one test per key plus keyboard-only diagram, classic preset (32) |

## How it is wired (no vendor edit)

1. Server redirects `/` to `/index.html?offline=1&local=1&plugins=0&pwa=0&splash=0&noSaveBtn=1&noExitBtn=1&stealth=1&ui=kennedy`
   (only keys the URL does not already set). Done by redirect because `bootstrap.js` reads `local` before any hook runs.
2. `js/PreConfig.js` is drawio's documented pre-load hook ("Replace with your custom configurations"). The server
   returns the vendor file plus our two scripts, so our `window.DRAWIO_CONFIG` replaces the `null` the vendor file sets.
   `App.main` then calls `Editor.configure(DRAWIO_CONFIG)`, which installs `keyboardShortcuts`.
3. `diagentOnUi` wraps the global `mxscript` so it fires right after `app.min.js` loads and before `App.main`, then
   queues callbacks through drawio's own `App.initPluginCallback` + `Draw.loadPlugin`. The user plugin list stays empty.
4. CSP on every response: `default-src 'self'; connect-src 'self'; script-src 'self' blob:; ...` (no unsafe-eval or
   unsafe-inline for scripts; Mermaid, PlantUML and MathJax paths were not exercised).

## Commands and real output

```
cd apps/web
unset -f node npm npx; export PATH=/opt/homebrew/bin:$PATH
npx vitest run --reporter=verbose        # full log: evidence/T3-editor/vitest-output.txt
```

```
 Test Files  2 passed (2)
      Tests  38 passed (38)
   Duration  61.71s
```

Captured test output (File menu and network):

```
File menu entries: {"File":["New...","Open from","Save⌘+S","Save as...⌘+⇧+S","Rename...","Import from","Export as","New Library","Open Library from","Properties...","Page Setup...","Print...⌘+P","Close"],"Open from":["Device..."],"Import from":["Device..."],"Export as":["PNG...","JPEG...","WebP...","Animation...","SVG...","PDF...","HTML...","XML...","URL...","JSON..."]}
requests: 15, hosts: ["127.0.0.1:4803"]
```

Type check: `tsc --noEmit --strict` over `src/server.ts` and `test/*.ts` is clean.

## Requirement table

| Requirement | Result | Mechanism | Test |
|---|---|---|---|
| No storage dialog at load, no cloud mode | PASS (`ui.dialog` null, `App.mode` null, no drive/oneDrive/dropbox/trello/notion/m365 client) | URL `offline=1` + `local=1` (+ `stealth=1`, `splash=0`) | loads with no storage dialog |
| File menu and submenus have no cloud entries | PASS. Open from = Device only, Import from = Device only | URL `local=1` (with only `offline=1`, "Browser..." (localStorage) also appears) | File menu... |
| No service worker | PASS (`Editor.enableServiceWorker` false, 0 registrations, no `service-worker`/`workbox` request) | URL `pwa=0` (+ `offline=1`) | registers no service worker |
| Plugins off by default | PASS (`mxSettings.getPlugins()` empty, `App.pluginsLoaded` empty, no `/plugins/` request) | URL `plugins=0` + `offline=1` | empty plugin list |
| Anonymize still available | PASS as opt-in: `?diagentPlugins=anon` loads only `plugins/anonymize.js`; `trello`, `ex` etc. are ignored | runtime: `App.loadPlugins(['anon'])` from `diagent-config.js` (drawio's own `p=` param is dead under `offline=1`) | allows only anonymize |
| Network only 127.0.0.1 | PASS (15 requests, one host). A page `fetch('https://example.com')` is blocked | CSP `connect-src 'self'` (server header) + `offline=1` | makes only 127.0.0.1 requests |
| V / 1 select | PASS: leaves hand mode, tool = select | config binding + runtime action `diagentToolSelect` | v / 1 |
| R / 2 rectangle | PASS (new cell, shape not rhombus/ellipse) | config + runtime action calling drawio `insertRectangle` | r / 2 |
| D / 3 rhombus | PASS (shape rhombus) | config + `insertRhombus` | d / 3 |
| O / 4 ellipse | PASS (shape ellipse) | config + `insertEllipse` | o / 4 |
| A / 5 arrow | PASS (edge, no `endArrow=none`) | config + `insertEdge` | a / 5 |
| L / 6 line | PASS (edge with `endArrow=none`) | config + runtime action (insertEdge then style) | l / 6 |
| P / 7 freehand | PASS (`freehandWindow.isDrawing()` true, V stops it) | config + `insertFreehand` | p / 7 |
| T / 8 text | PASS (text cell, label editing started) | config + `insertText` | t / 8 |
| E / 0 eraser | PASS, but drawio has no equivalent: new runtime tool, clicking a cell deletes it | config + runtime action + `graph` CLICK listener | e / 0 |
| H hand | PASS (`isPanMode()` true) | config + `setPanMode(true)` | h |
| Q tool lock | PASS: lock off, a click on empty canvas adds nothing; lock on, tool stays armed and each empty-canvas click inserts one more shape; Q again unlocks | new runtime action + CLICK listener | q |
| Tab / Shift+Tab cycle shape | PASS: rectangle, rhombus, ellipse, rectangle, ellipse, rhombus. With empty selection Tab keeps normal focus movement | runtime capture-phase keydown listener (config cannot do it, see below) | Tab and Shift+Tab |
| Shift+1 fit all | PASS (both far-apart cells inside the viewport, scale < 1) | config + runtime action `fitDiagramToWindow` | Shift+1 / Shift+2 |
| Shift+2 fit selection | PASS (scale greater than fit-all scale, selected cell in view) | config + runtime action | same |
| Alt+Z zen | PASS for side panels: format and shapes panels hide, second press restores. Menubar and toolbar stay (`05-zen-mode.png`) | config + runtime action (`toggleFormatPanel`, `toggleShapesPanel`) | Alt+z |
| Ctrl/Cmd+K ask, Alt+Enter accept, Alt+Backspace reject, ] next, [ prev, Cmd+Shift+L lint | PASS: each logs `[diagent] ...` and dispatches `CustomEvent('diagent:<name>', {detail:{selection:[ids]}})`. drawio's tags dialog, layers dialog and delete do not run | config (overrides drawio Ctrl+K tags, Ctrl+Shift+L layers) + stub runtime actions | agent keys |
| "draw.io classic" preset | PASS: `?keys=classic` leaves drawio defaults (D rectangle, R rhombus, C edge, digits do nothing). Only the 6 agent keys are configured | config: empty list + agent keys | classic preset (3) |
| Keyboard-only diagram | PASS: `03-shapes-drawn-with-keys.png` (R, Enter+type, Alt+Shift+Arrow to clone and connect, Tab to reshape, T for free text, Shift+Arrow to nudge, Shift+1) | all of the above | keyboard-only diagram |

Which mechanism needed what: config `keyboardShortcuts` was enough to bind every key to an action by name (the action
is resolved when the key is pressed, so actions registered later at runtime are found). Every `diagent*` action
needed runtime registration via `ui.actions.addAction`. URL params did all of cloud/plugin/PWA/network. A runtime
`keyHandler`/listener hook was needed for letters-with-selection and Tab.

## Not possible by config alone (needed a runtime workaround, still no vendor edit)

1. Letter keys with a selection. drawio's `keyHandler.getFunction` (diagramly/EditorUi.js, "Ignores normal keystrokes
   as shortcuts if cells are selected") returns null for plain A-Z when anything is selected, so typing starts label
   editing. `keyboardShortcuts` cannot change that. Workaround: `keys.js` wraps `ui.keyHandler.getFunction` in the
   Excalidraw preset. Trade-off: with a selection, letters no longer type-to-edit; use Enter or F2. Digits are unaffected.
2. Tab. `EditorUi`'s document keydown handler moves UI focus and consumes Tab before the key handler runs, so a
   `keyboardShortcuts` entry for keyCode 9 never fires. Workaround: capture-phase `keydown` listener, active only
   when a vertex is selected in the diagram.
3. Tool semantics. drawio has no modal tools: each tool key inserts the shape immediately (at the pointer or view
   centre) instead of arming a drag-to-draw tool. Q "lock" is therefore approximated as "keep the tool armed and
   insert on each empty-canvas click". True Excalidraw drag-to-draw would need changes in the graph's mouse handling.
4. Eraser has no drawio equivalent (done as a small runtime tool). Zen only hides the side panels.
5. `window.DRAWIO_CONFIG` is reset by the vendor `PreConfig.js`, so the config can only be injected by serving a
   composed `/js/PreConfig.js` (the server does it) or an equivalent post-load call.
6. `offline=1` stops drawio loading any plugin, including `p=anon`, so the anonymize opt-in is our own call to
   `App.loadPlugins`.

## Known limits and notes

- `local=1` means settings are not persisted in localStorage (preset and UI choice come from the URL each load).
- The Help > Keyboard Shortcuts sheet (`04-help-or-shortcuts.png`) lists drawio defaults only. Our `diagent*` actions have
  no menu entry, label or `action.shortcut` (the config binding runs before they exist), so they are not listed.
- `ui=kennedy` (classic skin) chosen because the Fusion theme turns Hand into read-only mode (`isHandReadOnly`).
- Playwright tests use `ControlOrMeta` so they pass on macOS and Linux; run only on macOS here.
- Chrome opened the File menu only on the second click in some runs; `openMenu` retries.
- The mxscript wrapper depends on `bootstrap.js` calling the global `mxscript('js/app.min.js', cb)`; a drawio upgrade
  that changes that load path would break it (tests would catch it: `diagentUi` would be undefined).

## Screenshots (1440x900, real Playwright captures)

- `01-editor-loaded.png` editor at load, no dialog
- `02-file-menu-no-cloud.png` File menu with Open from submenu (Device only)
- `03-shapes-drawn-with-keys.png` diagram created only through the keyboard
- `04-help-or-shortcuts.png` Keyboard Shortcuts sheet
- `05-zen-mode.png` zen mode
