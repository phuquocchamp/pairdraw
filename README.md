# Diagent

Agent-first draw.io diagramming for Claude Code. The agent edits diagrams with structured patches over MCP, checks its own work with screenshots, and you open the same file in a live editor tab.

## Install

Requirements: Node 22 or newer, Google Chrome, `npm` on PATH (Claude Code uses it to install the plugin's one dependency), macOS or Linux.

```
claude plugin marketplace add phuquocchamp/diagent
claude plugin install diagent@diagent
```

Inside a Claude Code session the same two steps are:

```
/plugin marketplace add phuquocchamp/diagent
/plugin install diagent@diagent
```

Then run `/reload-plugins` (or start a new session) and check `/mcp`: the server `plugin:diagent:diagent` should be connected. Run `/diagent:doctor` to check Node, Chrome, the draw.io download and the daemon.

### First run

Diagent does not ship the draw.io web app (about 140 MB unpacked). The first diagram call downloads the pinned release, draw.io 32.8.3 (`draw.war` from the jgraph/drawio GitHub release, 54.5 MB, sha256 checked), unpacks only the web app into the plugin data folder (`~/.claude/plugins/data/diagent-diagent/drawio/32.8.3/`) and reuses it from then on, also across plugin updates. The call waits for the download and reports progress in the MCP log. Offline, it fails with a message that says what to do. To use a copy you already have, set `DIAGENT_DRAWIO_DIR` to a draw.io checkout or to an unzipped `draw.war`.

### Update and uninstall

```
claude plugin update diagent@diagent
claude plugin uninstall diagent@diagent
```

Updating takes effect after `/reload-plugins` or a new session. A running Diagent daemon keeps its old code until it is idle for 30 minutes.

### Command line

While the plugin is enabled, `diagent` is on the PATH of Claude's Bash tool:

```
diagent open <file.drawio>   # prints a one-time editor URL
diagent doctor               # checks Node, Chrome, draw.io download, daemon
```

## What the agent gets

| Tool | Does |
|---|---|
| `get_diagram` | Compact spec of every page (nodes, edges, labels, geometry), not XML |
| `patch_diagram` | Structured ops (add, update, remove, group, pin, layout); the whole patch is rolled back on error |
| `screenshot` | PNG of a page; `labels: true` draws every cell id on it |
| `get_selection` | What the user selected in the open editor tab |
| `get_requests` | Requests the user typed on the canvas (Cmd/Ctrl+K), with the selected cells |
| `add_note`, `clear_notes` | Notes in the editor header; a note can answer a request |
| `search_shapes` | drawio's own shape index (AWS, Azure, GCP, Kubernetes...), offline, with styles ready for `addNode` |
| `export_diagram` | SVG (diagram embedded), PNG or PDF on disk |
| `list_versions`, `diff_versions`, `restore_version` | Every change is kept as a version in `~/.diagent/history/`, diffed by cell id |
| `open_in_editor` | One-time link to the live editor tab |

In the editor tab, each agent patch stays outlined until you accept it (Alt+Enter) or reject it (Alt+Backspace); `]` and `[` move between them. Edits made while the daemon is away are sent when it is back.

## Develop

```
pnpm install
claude --plugin-dir ./plugin     # run the plugin in place; /mcp shows plugin:diagent:diagent
pnpm build:plugin                # bundle the daemon, MCP proxy and CLI into plugin/server (commit the result)
pnpm check:plugin-build          # fails when plugin/server differs from a fresh build
pnpm test:plugin-install         # real install into a throwaway Claude config, then runs the MCP server from the cached copy
pnpm test:plugin-install --download   # same, with the real draw.io download
pnpm test:plugin-install --claude     # also runs `claude -p` (needs ANTHROPIC_API_KEY)
claude plugin validate . --strict
```

`pnpm test` runs the unit suites. Running from the repository uses `vendor/drawio` (a git submodule: `git submodule update --init`) with no download.

How it fits together: `docs/plan.md` section 7 (plugin) and section 9 (distribution). Claude Code copies an installed plugin to `~/.claude/plugins/cache/`, so `plugin/` must not reference anything outside itself; `pnpm test:plugin-install` catches that.

## License

Apache-2.0 (see `plugin/LICENSE` and `NOTICE`). draw.io is Apache-2.0, Copyright JGraph Ltd.
