# I5: version history, semantic diff, restore; state kept across restarts

## Version history

- `apps/daemon/src/history.ts`: each time the file on disk changes, a full copy goes to `~/.diagent/history/<hash>/<v>.xml`, listed in `index.json` with time, author, MCP client and summary. Owner-only, at most 200 versions per file, identical consecutive texts are skipped.
- Authors: `disk` (version 1, the content when the daemon first sees the file), `agent` (each successful patch, summary from the ops), `tab` (saved editor edits), `external` (another program wrote the file), `restore`.
- Location: outside the user's repository, per machine. Plan section 12 keeps open whether to offer an in-repo `.diagent/history/` that can be committed.
- `diff_versions` runs in the scratch engine page and decodes both texts with drawio's `getPagesForXml`. It compares cells by id per page: added, removed, changed (label with the old text, style, parent, ends, size, route) and moved (x/y only), plus a one-line summary.
- `restore_version` replaces the engine content, saves, sends a full resync to the tabs, and records a new `restore` version, so nothing is lost.

## Notes, activity and requests across daemon restarts

`apps/daemon/src/state.ts`: one JSON file per diagram in `~/.diagent/state/` (0600, atomic, writes coalesced for 300 ms, flushed on close). Loaded on first use of the file. Malformed saved entries are dropped, not trusted.

## Tests

- `apps/daemon/test/history.test.ts`: agent patch is version 2; a tab rename plus move is version 3 (`tab`); an outside write is version 4 (`external`); the diff 1..3 is `added "Cache", "reads"; renamed "Alpha" to "Alpha API"; moved 1`; the diff 3..4 is `renamed "Beta" to "Beta (git)"`; restoring version 1 reloads the tab, removes `Cache` from the file and records version 5, whose diff to version 1 is `no change`; an unknown version is refused. Output in `history.txt`.
- `apps/daemon/test/activity.test.ts`, "persistence across a daemon restart": notes and finished activity survive two restarts, the state file is 0600, `clear_notes` is saved too, a garbage file and malformed entries are ignored.
