# Pairdraw Claude Code plugin

Agent-first draw.io diagramming for Claude Code: MCP tools, a raw-edit guard, skills with self-check checklists and a reviewer agent.

## Contents

- `.mcp.json`: the `pairdraw` MCP server (`node server/pairdraw.mjs mcp`), a stdio proxy to the Pairdraw daemon (starts the daemon when none runs).
- `hooks/`: SessionStart (injects the core rules when the project has `.drawio` files or `.pairdraw/`) and PreToolUse (blocks raw edits of `*.drawio`). No hook judges diagram quality.
- `skills/diagramming` (workflow, `checklist.md`, `layout.md`, `kinds/*.md` for architecture, AWS, C4, sequence, flowchart, swimlane, class and ERD), `skills/review`, `skills/doctor` (`/pairdraw:doctor`), `agents/diagram-reviewer.md`.

## Install and layout

```
claude plugin marketplace add phuquocchamp/pairdraw
claude plugin install pairdraw@pairdraw
```

Claude Code copies this folder into its cache, so nothing here may point outside it. `server/` is the build output of `pnpm build:plugin` (`pairdraw.mjs` plus `assets/`): plain JS, Node 22 or newer, committed. `playwright-core` is the only runtime dependency left out of the bundle; Claude Code installs it from `package.json` and `package-lock.json`. `bin/pairdraw` runs `server/pairdraw.mjs` (`open`, `doctor`). The draw.io web app is downloaded on first use; see the root README.

`test/stub-mcp.mjs` is a stub MCP server used by tests only.

## How checking works

Pairdraw does not lint. The agent checks its own work, guided by the `diagramming` skill:

1. Patch in small batches with `patch_diagram`.
2. Self-check: call `screenshot` and `get_diagram`, then walk `skills/diagramming/checklist.md` and the file for the diagram kind. The checklist also lists what is not a problem (nesting in boundaries, boundaries that overlap on purpose, edges crossing boundary borders).
3. Fix, then tell the user with `add_note` what changed or what needs their decision.

For a second opinion, `/pairdraw:review` runs the read-only `diagram-reviewer` agent (tools `get_diagram` and `screenshot` only). It scores the diagram against the same checklists and the request, and returns fixes without editing.

Nothing blocks the end of a turn. Only the PreToolUse guard denies actions, and only raw edits of `.drawio` files, to keep the agent on the MCP tools.

## Limits of the raw-edit guard

PreToolUse is a heuristic, not a sandbox. It denies Write, Edit, MultiEdit and NotebookEdit on `*.drawio` and Bash commands that visibly write one: redirection, `tee`, `sed -i`, `perl -i`, `awk -i inplace`, `truncate`, `dd of=`, `cp`/`mv`/`install`/`rsync` to it, `curl -o` and `wget -O`, and inline python, ruby or node scripts that open it for writing. It does not catch:

- `.dio` files (only `*.drawio` is guarded).
- Quoted paths containing spaces in `curl`, `wget`, `awk`, `sed` and `cp` style commands (arguments are split on whitespace; redirection and `tee` handle quotes).
- Paths built at run time (`f=a; echo x > $f.drawio`), globs, `xargs`, `find -exec`, aliases, `eval`, or a script file that writes the diagram (only inline `-c`/`-e` scripts and heredocs are scanned).
- Editors and tools that write the file themselves (`vim`, `code`, `git apply`, `unzip`, `tar`).
- `git checkout` and `git restore` of a diagram are allowed on purpose: they are the user's version control restoring a known file. The daemon reloads a file that changed on disk.

What slips through is not detected by the plugin. The daemon reloads a file that changed on disk.

## Tests

`cd plugin && npx vitest run`

## License

Apache-2.0, see `LICENSE`.
