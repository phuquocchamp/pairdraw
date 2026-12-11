# F3: live editor sync, header, agent notes

The user opens a .drawio file in the tab editor served by the daemon, sees agent edits live, and their own edits go back through the daemon (single writer) to the engine page and the file.

## Design

### Serving and auth
- `apps/web/src/server.ts` exports `handleRequest(req, res)` (and `EDITOR_QUERY`); standalone `startServer` still works. The daemon mounts it on its HTTP server (127.0.0.1, `DIAGENT_PORT`, default 4806).
- Editor URL keeps drawio's params: `/index.html?offline=1&local=1&...&file=<canonical absolute path>`. No token in it.
- Static editor files are public on loopback (they hold no data). Host header must be our own address (DNS rebinding).
- `/health`, `/rpc` and every WebSocket need either the bearer token (`Authorization` or `?token=`, Origin optional as before) or the session cookie plus a present, same-origin Origin. Foreign Origin is 403, no credential is 401.
- Open flow: `open_in_editor` (MCP) or `node packages/mcp/src/cli.ts open <file>` asks the daemon for a one-time code (`/open?code=<32 hex>`, 2 minute TTL, deleted on first use, valid or not). `/open` sets `diagent_<port>=<random>; HttpOnly; SameSite=Strict; Path=/` and redirects to the editor URL. The cookie name carries the port because cookies are not isolated by port (the dev server on 4803 shares the host). No browser is launched.
- `file` params (RPC, `/sync`, open): absolute, `.drawio` or `.dio`, parent directory realpath'd; this canonical path keys the per-file queue, sessions, sync rooms, watchers and notes.
- Idle shutdown does not fire while a tab is connected. `/rpc` body is capped (8 MB); non-object JSON no longer crashes `handle`.

### Sync protocol (WS `/sync?file=`, JSON, `apps/daemon/src/sync-hub.ts`, `apps/web/src/sync.js`)
- tab to daemon: `{t:"hello"}`, `{t:"resync"}`, `{t:"change", id, diff}` (diff from drawio `diffPages(shadow, current)`).
- daemon to tab: `full {xml, hash, rev, client, reason, notes, agent, status}`, `diff {diff|null, hash, rev, from, id, source}`, `notes`, `agent {online, applying}`, `status {state}`.
- Ordering: every change of a file runs in the daemon's per-file serial queue (the same one used for MCP calls). Tab diff, then `engine.sync.applyDiff` (DrawioFile.patch non-undoable in the engine page, then `take()` = diff of the page against its shadow). That resulting diff goes to every tab including the sender (id = ack). The engine page is the authority: on a same-property conflict its value wins and all tabs converge to it.
- Hash: every `diff` carries `getHashValueForPages` of the engine page. A tab compares only when it has no change in flight (otherwise back-to-back edits would look like a mismatch); on mismatch it sends `resync` and gets a `full`.
- Undo: agent diffs (`source:"agent"`) are applied with `patch(..., undoable=true)` (one undo step, verified by undo stack size +1 and a real Ctrl+Z). Other tabs' edits and the sender's own echo use `undoable=false`; when the engine's diff equals what the tab sent, the echo is skipped (no patch at all), so a user edit stays one undo step.
- Agent patch: `Engine.applyPatch(patch, {afterApply})`; the hook runs right after `applyOps` and broadcasts the diff before the save.
- After a tab change the daemon saves (coalesced, one save covers a burst), status messages `saving` then `saved`.
- External change: the daemon polls the file (`fs.watchFile`, 150 ms). The engine remembers the text it last read or wrote; a different text on disk reloads the engine page (validated first) and sends `full` (reason `external`) to all tabs. An unparseable file keeps the engine state and shows "Changed on disk" until the next save.
- Review fixes done on the way: engine page cache is freshened from disk before each operation; `save` refuses to overwrite a file that changed on disk (it reloads instead); saves are atomic (temp file in the same dir, fsync, rename).

### Header (`apps/web/src/header.js`, only with `?file=`)
- Title spot: real file name, full path as tooltip, save state dot and text: Saved / Saving / Changed on disk / Offline. drawio's own "Unsaved changes" status is hidden; the tab file reports unmodified and Ctrl+S is a no-op (the daemon saves).
- Right of the menubar row: agent pill. "Agent connected" with the #2BD48F dot when an MCP session called the daemon within the window (`agentTtlMs`, default 10 min; `open`/`ping` do not count), the dot pulses while an agent patch is applying (min 700 ms visible), `prefers-reduced-motion` replaces the animation by a static ring. Grey dot and "Agent offline" otherwise.
- Agent notes badge ("N notes", neutral; the dot is green only when N > 0). Click opens a panel, newest first, with time and text (set with `textContent`, never HTML). Clicking a note selects its cell ids.
- Uses drawio's CSS variables with `light-dark()`, 12 px like drawio's status text, works in light and dark (`dark=1`).

### Notes (replaces the lint badge, per the later user decision)
MCP `add_note({file, text, ids?, level?})` (zod: text 1 to 500 chars, ids max 100, level info or warning) and `clear_notes({file})`. Daemon keeps at most 50 notes per file in memory with timestamps and broadcasts them over the sync WS (also inside `full`). All lint use was removed from daemon, engine, MCP and web: no `@diagent/lint`, no `Engine.lint`, no `hasLintScene`, no `lint` RPC, no `latestIssues`, no `check_diagram`, no issues in `session.status`. `PatchResult.issues` now holds only the bridge's own patch notes.

## Files
- apps/web/src/server.ts (handler export, script injection), sync.js, header.js
- apps/daemon/src/daemon.ts (HTTP, auth, open codes, canonicalization), sync-hub.ts (rooms, protocol, notes, watch, agent state), engine.ts, engine-sync.js (engine page side), engine-api.ts (optional `sync`, `PatchHooks`)
- packages/mcp/src/index.ts (`open_in_editor`, `add_note`, `clear_notes`; `check_diagram` removed), cli.ts (`open`)
- tests: apps/daemon/test/live.test.ts, header.test.ts, live-helpers.ts; updated engine, transport and mcp tests; apps/daemon/vitest.config.ts

## Tests (real Chrome, real engine, temp home under the scratchpad, ports 4820 to 4827)
- MCP `patch_diagram` appears in an open tab in under 1 s and is one undo step (a real Ctrl+Z removes it, the undo goes back to the engine and file).
- Tab edit (real mouse drag, F2, typing) reaches the engine spec and the file on disk; tab hash equals engine hash; undo stack grew by exactly 2 (drag, relabel), 0 resyncs.
- Two tabs converge, including a simultaneous same-property edit; hashes of both tabs and the engine are equal.
- External rewrite reloads two tabs; a later agent patch builds on the new content.
- Auth: no cookie gives 401 on the WS; foreign Origin 403; non-absolute file 400; the code works once (second use 403); cookie alone without Origin is 401; a browser that skipped `/open` loads the editor but stays Offline.
- Header: file name, path tooltip, Saved; Saving then Saved (slow save wrapper); Changed on disk (valid and unparseable rewrite); Offline when the daemon stops; pill offline, connected, pulsing, offline after the window (TTL 3 s in the test), reduced motion; notes badge count, panel order, plain text (an `<img onerror>` note stays text), selection, clear, cap at 50.
- Perf, 500 cells, 30 tab edits (label change) measured from the edit until the engine's answer is processed: median 26.9 ms, p95 134.5 ms, max 276.9 ms (a previous run: 48.3 / 154.9 / 188). `perf.json` holds the latest.

Flaky test fix (live.test.ts "tab edit"): it typed before the in-place editor had focus. It now waits for the engine to see the move, for `graph.isEditing()` plus the editor having focus, and for the typed text, then for engine spec, file and hash. Assertions were not loosened. Reliability: 7 consecutive runs of live+header, then 5 consecutive full apps/daemon runs and a verbose run: all green.

Real output (`vitest-output.txt` has the whole run):
```
 Test Files  4 passed (4)
      Tests  29 passed (29)
```
Other suites at current HEAD: apps/web 44 passed (run with `DIAGENT_WEB_PORT=4822` because a dev server holds 4803), packages/mcp 5 passed, packages/bridge 40 passed, plugin 108 passed, `tsc -p tsconfig.json --noEmit` clean.

## Screenshots (Playwright, 1440x900, in this folder)
header-light.png, header-dark.png, notes-panel.png, live-agent-patch.png (pill pulsing right after an MCP patch started), two-tabs-converged.png.

## Known gaps
- `Engine.measure` is kept (unused by the daemon) because packages/bridge tests call it; delete it with the bridge `measure()`.
- Offline edits in a tab are overwritten by the `full` on reconnect (no queueing); a tab edit racing an agent patch that reloads from disk is replaced by the reload.
- Notes are in memory only (lost on daemon restart).
- Only the current page's selection and view are never synced (by design); a diagram with changed page ids after an external rewrite is handled by a full reload, not a diff.
- The cookie is per host, so any local process that can read it (same user) can use it; it is HttpOnly and daemon-lifetime only.
- `diagentLint` key action in apps/web/src/keys.js still exists as a stub (outside this task).
- The fixed engine static port issue and the other follow-ups from the review are untouched.
