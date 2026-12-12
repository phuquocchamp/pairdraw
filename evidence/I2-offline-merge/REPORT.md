# I2: offline edits in the tab, and a disk change racing an unsaved edit

F3 (`evidence/F3-live/REPORT.md`) listed two losses: offline edits in a tab were overwritten by the `full` on reconnect, and a tab edit racing a reload from disk was replaced by the reload. Both are fixed. Each test below failed on the old code (checked by stashing the fix) and passes now.

## Disk change while a tab edit waits for its save

- Cause: a tab edit is applied to the engine page and saved a moment later. A write to the file in between made the engine reload from disk and drop the edit.
- Fix (`apps/daemon/src/engine-sync.js`, `engine.ts`, `sync-hub.ts`): when the engine has changes the disk never got, it merges instead of reloading, as drawio's own file merge does. `diff(old disk text, new disk text)` is patched onto the current pages, the tabs get that as an ordinary diff, and the result is saved. The disk wins a same-property conflict. Without unsaved changes it reloads as before.
- Test: `apps/daemon/test/merge.test.ts`. The save is slowed to 800 ms, the tab renames `a`, the file is rewritten with `b` renamed and `c` added; engine, tab and file end with all three changes and equal hashes. A plain rewrite with nothing unsaved still replaces the content.

## Tab edits while the daemon is away

- Cause 1: a tab could not reconnect at all after a daemon restart, because session cookies lived in daemon memory. They are now kept as sha256 hashes in `~/.diagent/run/sessions.json` (0600, last 200).
- Cause 2: on reconnect the tab replaced its content with the daemon's. The tab now keeps the pages the daemon last confirmed (set on every full sync and on every diff whose hash matches). On reconnect it computes `diff(confirmed, current)`, applies the daemon's content, then patches that diff back and sends it as an ordinary change. Inserts the daemon already has (an edit sent just before the link broke) are dropped so nothing is inserted twice. Offline edits are not sent one by one and do not set the state to Saving.
- Test: `apps/daemon/test/offline.test.ts`. The daemon stops; the tab renames `a`, inserts `off1` and deletes `b`; a new daemon starts on the same home and port; an agent patch adds `ag` before the tab is back. The tab, the engine and the file end with all four changes, equal hashes and Saved. A reconnect without offline edits sends nothing.

## Rule

Recorded in `docs/plan.md` section 2: offline and unsaved edits are kept and put on top; the engine wins same-property conflicts with offline edits, the disk wins them with unsaved tab edits.
