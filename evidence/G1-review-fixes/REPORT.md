# G1 review fixes

Commits: bridge `d778b01`, spec `2fe69c4`, lint `fff4955`, plugin `2889958` (plus this report).

| # | Finding | Fix | Regression test | Result |
|---|---|---|---|---|
| 1 | Rollback depended on the undo index (capped at 100) | `applyOps` captures the model's undoable edits through an `mxEvent.UNDO` listener and undoes them directly on failure; history entries are scrubbed. Success is still one edit. | bridge `review-fixes.test.ts`: "a failed patch is rolled back even after more than 100 successful patches", "success is still one undo step after the history is full" | pass (fails on old code) |
| 2 | remove/update/group/pin on root or layer | `getContentCell` rejects root and layers ("cannot X root or layer cell"); also addNode parent "0" and addEdge terminals on root/layers | "root and layer cells" (10 ops incl. a second layer, each checked for rollback) | pass (9 of 10 fail on old code) |
| 3 | `innerHTML` on untrusted labels | `decodeLabel` uses `DOMParser` (text/html, inert) | "an onerror payload in a label does not run in the engine page" | pass (fails on old code) |
| 4 | Sticky page | `withPage`: no `page` means the first page; selection restored with quiet `selectPage` (no undo entry). `measure` uses the same rule; `getSpec` always lists all pages. | "pages" (4 tests: first page default, selection restored + undo depth, failed patch on another page, unknown page) | pass |
| 5 | Pinned guarantees | style may not contain `diagentPinned` (rejected, pin op only); `patch.removed-pinned` warning for a pinned cell or pinned descendants; `;`/`=` in keys and `;` in values rejected in spec and bridge; pinned cell in a moved group keeps its absolute position | "pinned and style guarantees" (update keeps pin, removed-pinned, 4 smuggling cases, pinned inside group with a group that really moves) | pass |
| 6 | Scoped layout crash on null terminal | guard with `inScope(...)` instead of `.id` on a null terminal | "scoped layout: does not crash on an edge with a null terminal and bend points" | pass |
| 7 | Spec `file` | `DrawioPath`: absolute (POSIX, drive letter, UNC) and `.drawio`/`.dio`, case-insensitive. `DiagramSpec.file` is output only (the bridge emits `""`), so it is left a plain string. | spec.test.ts: 7 accepted, 10 rejected paths, style schema | pass |
| 8 | Lint hardening | `forEachBoxPair`: boxes over 256 grid cells are not bucketed and are tested directly; `inflateRawSync` capped at 50 MB, giving `L0.invalid-xml`; backdrops (see below) | l1-geometry "oversized boxes" (4), lint "compressed page limits" (2), l1 "backdrops" (7) | pass (old code: 1e6 box did not finish in 100 s; zip bomb and backdrop tests fail) |
| 9a | Non-existent `create_diagram` | messages and skill say "patch_diagram creates the file" | hooks.test: SessionStart and deny reason | pass |
| 9b | check_diagram bare array ignored | PostToolUse accepts an array as the issue list, records errors in the session file | "check_diagram returns a bare issue array", "records the errors of a bare issue array" | pass |
| 9c | Matcher | `Write\|Edit\|MultiEdit\|NotebookEdit\|Bash`; MultiEdit uses `file_path`, NotebookEdit `notebook_path` | "hooks.json matches ...", "denies MultiEdit and NotebookEdit" | pass |
| 9d | Bash heuristics | deny `curl -o/--output`, `wget -O/--output-document`, `awk/gawk -i inplace` on `.drawio`; `git checkout`/`git restore` allowed on purpose; limits in `plugin/README.md` | 13 deny and 11 allow cases | pass |
| 9e | Stop fails open after 5 s | budget 20 s; unchecked files (no daemon and L0 failed, or budget exhausted) give `systemMessage` and still allow the stop | "lint unavailable ...", "a checked file still blocks while an unchecked one is reported", "a daemon that answers late (5.5 s)", budget test | pass |

## Decisions

- Backdrop rule: a non-container vertex that is unlabeled or filled and fully contains another vertex (1 px tolerance) gets no `L1.overlap` with it; edges that start or end in a vertex it holds get no `L1.edge-through-node` for it; label checks against it are skipped. A labeled, unfilled box around other vertices, partial overlaps and ordinary overlaps stay errors. Documented in the `l1.ts` header.
- Stop output: per the hooks docs the universal `systemMessage` field is "shown to the user". `hookSpecificOutput.additionalContext` on Stop continues the conversation, which would not "still allow the stop", so it is not used.
- git checkout/restore of a diagram is allowed (user's VCS); curl/wget writes are denied.

## Not fixed or open

- A backdrop with no edges on a page with edges still gets `L1.isolated-node` (warning). Not in scope, left as is.
- Quoted paths with spaces are not understood by the Bash heuristic for curl/wget/awk/sed/cp (documented in plugin/README.md). `.dio` is not guarded by PreToolUse.
- After rollback past a full undo history the oldest undo entry (shifted out by the failed patch's own entry) is not restored.
- `Engine.lint` (apps/daemon, not mine) measures the patch's page, or now the first page when no page is given; it checks only one page for L1.
- `apps/daemon/test/live.test.ts` "tab edit ... real mouse and keyboard" failed once in a full parallel run and passed alone (6 of 6). Looks like load flakiness, not touched by my paths; flagging it.
- `pnpm typecheck` at root: clean.

## Test output (final run, all suites)

```
packages/spec    Test Files 1 passed (1)   Tests 20 passed (20)
packages/bridge  Test Files 2 passed (2)   Tests 40 passed (40)   (25 new, own engine on port 4841)
packages/lint    Test Files 3 passed (3)   Tests 90 passed (90)
plugin           Test Files 1 passed (1)   Tests 115 passed (115)
apps/daemon      Test Files 1 failed | 2 passed   Tests 1 failed | 25 passed | 1 skipped  (live.test.ts flake above; 6/6 when run alone)
packages/mcp     Test Files 1 passed (1)   Tests 5 passed (5)
pnpm typecheck   clean
```

New bridge tests against the old bridge.js (HEAD before the fix): `25 tests | 23 failed` (the two that pass on old code are the success-undo test and unknown-page).
