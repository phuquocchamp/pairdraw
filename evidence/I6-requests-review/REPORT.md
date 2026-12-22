# I6: requests from the canvas, review of agent patches

Both use the agent keys that `apps/web/src/keys.js` already bound (plan section 8). The UI is `apps/web/src/agent.js`, appended to PreConfig.js like the other tab scripts.

## Requests from the canvas

- Cmd/Ctrl+K opens a small dialog that shows the scope ("1 selected: Alpha" or "Whole diagram"), a text box and the five latest requests with their status. Enter sends, Shift+Enter adds a line, Esc closes. Offline, it says the request was not sent.
- The tab sends `{t:"request", text, ids, page}`. The hub keeps up to 50 requests per file (saved with the notes in `~/.diagent/state/`), logs them in Activity as a tab `request`, and broadcasts the list to the tabs.
- `get_requests` returns the open requests of a file, or of every file the daemon knows, and marks them taken (`peek: true` leaves them open). `add_note` with `request` marks one done; an unknown id is refused.
- The agent is not notified: it has to call `get_requests` (the session rules and the diagramming skill tell it to).

## Review of agent patches

- Each agent diff a tab applies is one undo step. `sync.js` keeps that undoable edit and the cells it inserted or updated as a pending review.
- A bar at the top right of the canvas (below the tool group when there is no room beside it) shows "Agent change i of n: k cells" with `[`, `]`, Reject and Accept all. The cells of the focused change are outlined in the agent green.
- Alt+Enter accepts all (nothing is sent). Alt+Backspace rejects the focused change and every later pending one (a later patch may build on it, for example an edge to a node it added), newest first, in one model update: each edit is undone like a local edit and taken out of the undo history, so the engine, the file and the other tabs follow, and the history records it as a `tab` version. A full resync clears the list, since the undo history is gone.
- Limit: a reject undoes whole patches, not single cells, and takes the later pending patches with it. If the user changed the same cells afterwards, those overlapping values are undone too.

## Tests

`apps/daemon/test/agent-ui.test.ts` (3), real mouse and keyboard in Chrome:
- Request: click a node, Cmd/Ctrl+K, type, Enter; `get_requests` returns it with the node id and page, a second call returns nothing; the tab shows Taken, then Done after `add_note` with the request id; a whole-diagram request with `peek` stays open.
- Review: two agent patches show "2 of 2"; Alt+Backspace removes the second from the tab, the engine and the file (equal hashes); Alt+Enter hides the bar; versions read `tab, agent, agent`.
- Out of order: patch 1 adds node `c`, patch 2 an edge from `c`; `[` then Alt+Backspace on patch 1 removes both, and no edge in the spec or the file points to a missing cell. This test failed before the reject cascaded (the edge was left dangling).

Screenshots: `ask-dialog.png`, `review-bar.png`, `review-bar-wide.png`.
