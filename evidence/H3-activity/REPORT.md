# H3: Activity sidebar

Live view of what MCP clients and tabs do to the open diagram.

## Design

**Entry shape** (`apps/daemon/src/activity.ts`, type `Activity`)

| field | meaning |
|---|---|
| `id` | random, same id on the start and end message of one call |
| `at` | start time, ms since epoch |
| `source` | `"mcp"` or `"tab"` |
| `client` | MCP `clientInfo.name` (sent by the proxy with every RPC), `"mcp"` when unknown, `"tab"` for tab edits; max 64 chars |
| `session` | MCP session id when known |
| `tool` | `get_diagram`, `patch_diagram`, `screenshot`, `add_note`, `clear_notes`, `open_in_editor`, `edit` (tab) |
| `pending`, `ms`, `ok`, `error` | in flight (`ms` and `ok` null), duration, outcome, message (max 300 chars) |
| `summary` | max 120 chars. patch: `addNode 5, update 3, layout verticalflow`. get_diagram: `N nodes, M edges`. add_note: the note text. tab edit: `add 2, update 1, remove 1`. open_in_editor: `one-time link` (the URL is never stored) |
| `ids` | touched cell ids, max 500 |
| `changes` | optional: `added`, `updated` and `removed` cell ids, max 500 each. The tab looks up the names in the open diagram, so no label reaches an entry |

Summaries are built from the request shape and counts only. No XML, file content, token, one-time URL or image data reaches an entry (asserted in the daemon test).

**Where it is recorded.** `daemon.ts` `handle()` wraps every RPC whose params carry a valid file: `hub.activity.begin()` before the call enters the per-file queue (so a queued call shows as pending), `finish()` after it. A patch result with `ok:false` and a thrown error both become error entries. Tab edits are recorded in `sync-hub.ts` where a `change` message is applied. Ring buffer: 200 finished entries per canonical file, in memory; in-flight entries are kept apart and appended to the backlog.

**Broadcast.** The hub sends `{t:"activity", entry}` to the ready tabs of that file when a call starts and again when it ends (same id, tab replaces). The `full` message carries `activity: backlog`, so a new tab (or a resync) gets history plus in-flight calls with its first sync. Notes and the sync protocol are otherwise unchanged.

**Tab.** `sync.js` keeps `S.activity` (max 200). `activity.js` (appended to PreConfig.js after `header.js`) adds an "Activity" button next to the notes badge and an `aside` that is a fifth column of drawio's `.geEditor` CSS grid (class `dg-act-open` adds the column), right of the format panel. Closing it removes the column, so the canvas gets its full width back; `ui.refresh(true)` is called on toggle. Newest first, grouped by minute; a row says what was done and with which tool, errors in red, read tools muted; filters All, Changes, Reads, Errors; a click opens the exact time, duration, client, names of the added, updated and removed cells with "Show on canvas" (highlights the cells, dims the rest and zooms out to fit them; Esc, a click on the canvas or the button ends it; nothing is written to the file) and "Select"; a live dot (tab and running row) pulses while a call is pending and is static under `prefers-reduced-motion`. Light and dark via `light-dark()` tokens as in `header.js`. All text via `textContent`.

**Shortcut: `Cmd/Ctrl+Shift+X`.** Checked against drawio's `keyHandler.bindAction` list (Ctrl+Shift+ A B D E F G H I J K L M O P R S U Y Z 6 are taken, X is not) and the keys.js presets (plain X is only unbound). Registered as `diagentActivity` in keys.js, documented in keys.js and docs/plan.md section 8. The classic-preset test list of configured actions gained `diagentActivity` (an addition, no assertion weakened).

## Tests

- `apps/daemon/test/activity.test.ts` (5): summaries, ring cap 200 and truncation, recording through the socket (client, session, tool, ids, duration; no XML, token, URL or image data in entries), broadcast to the file's tabs only, tab edits as source `tab` including an error, backlog for a late tab.
- `apps/daemon/test/activity-ui.test.ts` (3, real daemon, real tab, MCP client): toggle by button and shortcut with canvas width restored and a window resize; MCP patch visible within 1 s with client name and summary; error patch in red (rgb 209,52,56) with its message; tab edit as `tab`; filters; details with cell names; "Show on canvas" highlights, dims and ends with Esc; "Select" selects cells; backlog in a second tab; hostile client name and summary rendered as text (`__pwned` undefined); pending row with live dot and reduced motion.

Screenshots: `activity-sidebar.png` (light), `activity-sidebar-dark.png`, `show-on-canvas.png`, `show-on-canvas-dark.png`, 1440x900.

## Suite results

Run with `unset -f node npm npx; export PATH=/opt/homebrew/bin:$PATH`.

```
packages/spec     Test Files 1 passed (1)   Tests 20 passed (20)
packages/bridge   Test Files 2 passed (2)   Tests 40 passed (40)
packages/mcp      Test Files 2 passed (2)   Tests 13 passed (13)
plugin            Test Files 1 passed (1)   Tests 108 passed (108)
apps/daemon run 1 Test Files 8 passed (8)   Tests 50 passed (50)
apps/daemon run 2 Test Files 8 passed (8)   Tests 50 passed (50)
apps/daemon run 3 Test Files 8 passed (8)   Tests 50 passed (50)
apps/web (DIAGENT_WEB_PORT=4822) Test Files 3 passed (3)   Tests 44 passed (44)
pnpm typecheck    tsc -p tsconfig.json --noEmit: no errors
node evidence/E2E/e2e.ts: exit 0 (patch applied 10, warm relabel 29 ms, get_diagram, screenshot image/png, file on disk updated)
```
