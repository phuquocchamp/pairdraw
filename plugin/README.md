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
- Stop re-checks those files: through the daemon socket (`$DIAGENT_HOME` or `~/.diagent`, `run/daemon.sock`, method `lint`) when it answers, otherwise with the L0 lint. It blocks only when errors remain, never when `stop_hook_active` is set, and gives up after 5 seconds.

## Tests

`cd plugin && npx vitest run`

## License

Apache-2.0, see `LICENSE`.
