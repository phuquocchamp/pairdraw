# F4 plugin: session tracking, Stop hook, Bash detection, real MCP wiring

## Files changed (all under plugin/)
- hooks/session.mjs (new): session file path, read, atomic write. Format `{touched: abs paths[], issues: [{file, ...Issue}] (latest errors)}`.
- hooks/post-tool-use.mjs: records `tool_input.file` and errors via `recordTouch` before emitting block/additionalContext.
- hooks/stop.mjs: rewritten. Re-checks each touched file: daemon socket (`$DIAGENT_HOME` or ~/.diagent, `run/daemon.sock`, JSON-RPC method `lint` with `{file, session}`, one connection) else L0 `lintFile` imported from `../../packages/lint/src/index.ts`. Blocks only on remaining errors, per-file reason. Allows on `stop_hook_active`, no session file, missing files. Hard 5 s `process.exit(0)` timer; a refused/absent socket falls back immediately.
- hooks/pre-tool-use.mjs: added python/python3 (open w/a/x, mode=, Path.write_text/bytes, heredoc), ruby File.write/open, node fs writes (whole-command regexes), plus perl -i, dd of=, rsync, truncate, `>|` (segment checks; `install` already existed).
- .mcp.json: real proxy `node ${CLAUDE_PLUGIN_ROOT}/../packages/mcp/src/cli.ts` (dev layout). test/stub-mcp.mjs kept for tests only.
- skills/diagramming/SKILL.md (layout table with when-to-use for all 8 algorithms), skills/diagramming/kinds/flowchart.md ("hierarchical" removed).
- README.md, LICENSE (Apache-2.0 text, new).
- test/hooks.test.ts: Stop tests rewritten (old ones used the DIAGENT_STATE stub with nonexistent files), new tests added; temp dirs under the scratchpad f4 dir.

## Results
- `npx vitest run`: 83 passed (tests.txt, f4-tests.png). Groups: SessionStart 3, PreToolUse 28, PostToolUse 4, session recording 3, Stop 4 + fake daemon 3 + stale socket 1, Bash script/tool writes 19 deny + 21 allow.
- `claude plugin validate plugin`: "Validation passed" (plugin-validate.txt). README/LICENSE warnings are gone. Remaining: ICON_MISSING (directory check, not part of the verdict) and an advice line about a marketplace install line in the README.
- f4-stop-block.png: real output of stop.mjs against a copy of the dangling-edge fixture, rendered in HTML and screenshotted with playwright-core.
- No live `claude -p` session was run.

## Remaining gaps
- Dev layout only: .mcp.json and the L0 fallback import reach into ../packages. A published plugin needs a bundled proxy and lint.
- Daemon `lint` call also registers the file in the daemon's "session" (touch) with the Claude session id, which differs from the MCP proxy's own session key; harmless but not unified.
- The daemon socket is only tested against a fake server speaking the protocol read from daemon.ts, not the real daemon.
- Bash detection stays heuristic: a script file (`python3 script.py a.drawio`), variable paths, or an inline script that only mentions python/node in an echo string can be false negatives or rare false positives.
- Stop budget: if the daemon answers slowly for the first file, the remaining files fall to L0 only until the 5 s hard exit, which then allows the stop.
- No icon, no marketplace install line.
