# Diagent Claude Code plugin

Agent-first draw.io diagramming for Claude Code: MCP tools, lint feedback hooks, skills and a reviewer agent.

## Contents

- `.mcp.json`: the `diagent` MCP server, a stdio proxy to the Diagent daemon (starts the daemon when none runs).
- `hooks/`: SessionStart (injects the core rules), PreToolUse (blocks raw edits of `*.drawio`), PostToolUse (lint feedback and session tracking), Stop (blocks the end of a turn while touched diagrams still have errors).
- `skills/diagramming`, `skills/review`, `agents/diagram-reviewer.md`.

## Dev layout

`.mcp.json` runs `node ${CLAUDE_PLUGIN_ROOT}/../packages/mcp/src/cli.ts`, and the Stop hook imports `../../packages/lint/src/index.ts`. Both assume the plugin directory sits next to `packages/` in this monorepo (Node 25 or newer runs the `.ts` sources). A packaged release will need a bundled build instead.

`test/stub-mcp.mjs` is a stub MCP server used by tests only.

## How the hooks work

- PostToolUse on `mcp__plugin_diagent_diagent__.*` records `tool_input.file` and the latest errors in `<cwd>/.diagent/run/session-<session_id>.json`.
- Stop re-checks those files: through the daemon socket (`$DIAGENT_HOME` or `~/.diagent`, `run/daemon.sock`, method `lint`) when it answers, otherwise with the L0 lint. It blocks only when errors remain, never when `stop_hook_active` is set, and gives the daemon up to 20 seconds (a cold daemon starts a browser for its first lint). When a touched diagram could not be checked at all (no daemon and the L0 lint failed, or the budget ran out) it still allows the stop and shows a `systemMessage` naming the files, so an unchecked diagram never passes silently.

## Limits of the raw-edit guard

PreToolUse is a heuristic, not a sandbox. It denies Write, Edit, MultiEdit and NotebookEdit on `*.drawio` and Bash commands that visibly write one: redirection, `tee`, `sed -i`, `perl -i`, `awk -i inplace`, `truncate`, `dd of=`, `cp`/`mv`/`install`/`rsync` to it, `curl -o` and `wget -O`, and inline python, ruby or node scripts that open it for writing. It does not catch:

- `.dio` files (only `*.drawio` is guarded).
- Quoted paths containing spaces in `curl`, `wget`, `awk`, `sed` and `cp` style commands (arguments are split on whitespace; redirection and `tee` handle quotes).
- Paths built at run time (`f=a; echo x > $f.drawio`), globs, `xargs`, `find -exec`, aliases, `eval`, or a script file that writes the diagram (only inline `-c`/`-e` scripts and heredocs are scanned).
- Editors and tools that write the file themselves (`vim`, `code`, `git apply`, `unzip`, `tar`).
- `git checkout` and `git restore` of a diagram are allowed on purpose: they are the user's version control restoring a known file. The daemon reloads a file that changed on disk.

What slips through is still caught afterwards: PostToolUse lints every diagram tool result and Stop re-checks the touched files.

## Tests

`cd plugin && npx vitest run`

## License

Apache-2.0, see `LICENSE`.
