<a id="readme-top"></a>

<div align="center">

<img src="assets/marketing/png/github-social-1280x640.png" alt="Pairdraw: draw diagrams with an AI pair" width="100%">

# <img src="assets/brand/svg/icon.svg" alt="" width="32" height="32"> Pairdraw

[![License](https://img.shields.io/badge/License-Apache_2.0-blue)](plugin/LICENSE)
[![Node](https://img.shields.io/badge/Node-22+-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-stdio_proxy_%2B_local_daemon-6E56CF)](https://modelcontextprotocol.io)
[![Claude Code](https://img.shields.io/badge/Claude_Code-plugin-D97757?logo=anthropic&logoColor=white)](https://code.claude.com)
[![draw.io](https://img.shields.io/badge/draw.io-32.8.3-F08705?logo=diagramsdotnet&logoColor=white)](https://github.com/jgraph/drawio)

**draw.io for AI agents: patch, self-check, review live.**

Ask Claude *"draw the order flow as an AWS event-driven diagram"* and it edits a real `.drawio` file with structured patches, checks its own work with screenshots, and you watch and correct the same file in a live editor tab.

[**Install**](#-installation) | [**Tools**](#%EF%B8%8F-tools) | [**Live editor**](#%EF%B8%8F-live-editor) | [**Develop**](#-development)

</div>

---

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#-about-the-project">About The Project</a>
      <ul>
        <li><a href="#-the-problem">The Problem</a></li>
        <li><a href="#-the-approach">The Approach</a></li>
        <li><a href="#%EF%B8%8F-architecture">Architecture</a></li>
        <li><a href="#-built-with">Built With</a></li>
      </ul>
    </li>
    <li><a href="#%EF%B8%8F-gallery">Gallery</a></li>
    <li><a href="#%EF%B8%8F-project-structure">Project Structure</a></li>
    <li>
      <a href="#-getting-started">Getting Started</a>
      <ul>
        <li><a href="#-prerequisites">Prerequisites</a></li>
        <li><a href="#-installation">Installation</a></li>
        <li><a href="#-first-run">First Run</a></li>
        <li><a href="#%EF%B8%8F-configuration">Configuration</a></li>
      </ul>
    </li>
    <li><a href="#-usage">Usage</a></li>
    <li><a href="#%EF%B8%8F-tools">Tools</a></li>
    <li><a href="#%EF%B8%8F-live-editor">Live Editor</a></li>
    <li><a href="#-how-checking-works">How Checking Works</a></li>
    <li><a href="#-development">Development</a></li>
    <li><a href="#%EF%B8%8F-roadmap">Roadmap</a></li>
    <li><a href="#-license">License</a></li>
    <li><a href="#-contact">Contact</a></li>
  </ol>
</details>

## 📖 About The Project

Pairdraw is a local, agent-first draw.io editor shipped as a Claude Code plugin: an MCP server, a local daemon that runs the draw.io engine, a live editor tab, skills with self-check checklists, and a read-only reviewer agent.

### 🧩 The Problem

An agent that writes draw.io XML by hand produces files that look fine as text and broken on screen: overlapping shapes, edges through boxes, labels cut off. It cannot see the result, so it cannot fix it. Generate-once tools hand you a diagram and stop there: you cannot edit the same file together, and some send the diagram to a hosted server.

### 🧭 The Approach

- **Structured patches, not XML.** `get_diagram` returns a compact spec (nodes, edges, labels, geometry). `patch_diagram` applies ops (add, update, remove, group, pin, layout), and the whole patch is rolled back on error.
- **The agent sees its work.** `screenshot` renders a page to PNG, optionally with every cell id drawn on it, so the agent can walk a checklist and fix what it sees.
- **One file, two editors.** The agent and you edit the same `.drawio` file. Agent patches show in your editor tab, outlined until you accept or reject them.
- **Raw edits are guarded.** A PreToolUse hook denies Write, Edit and visible shell writes to `*.drawio`, to keep the agent on the MCP tools.
- **Every change is a version.** History is kept in `~/.pairdraw/history/`, diffed by cell id, and restorable.
- **Local only.** The daemon listens on 127.0.0.1 with a per-start token. draw.io runs in headless Chrome on your machine; nothing is sent to a hosted service.
- **draw.io untouched.** The pinned draw.io release is used as is. Pairdraw adds its UI and bridge from outside, so upstream updates stay a version bump.

### 🏗️ Architecture

```mermaid
flowchart LR
    U([You]) -->|request| C[Claude Code]
    S["skills: diagramming, review<br/>checklists per diagram kind"] -.->|guides| C
    C <-->|"JSON-RPC over stdio"| M["pairdraw mcp<br/>stdio proxy"]
    M <-->|"local socket"| D["pairdraw daemon<br/>one per machine"]
    D --> E["engine: headless Chrome<br/>draw.io + bridge.js"]
    D <-->|"read, write, watch"| F[(".drawio files<br/>~/.pairdraw/history")]
    D <-->|"HTTP + WebSocket<br/>127.0.0.1:4806"| B["editor tab<br/>draw.io UI + Pairdraw UI"]
    U -->|edits| B
```

A `patch_diagram` call runs through these steps:

1. The MCP proxy forwards the call to the daemon, and starts the daemon if none runs. A daemon left running from an older plugin build is restarted with the new one.
2. The daemon applies the ops in the engine page through `bridge.js`. On error it rolls back the whole patch.
3. It writes the file, stores a version, and syncs the change to every open editor tab, where it stays outlined for review.
4. The agent calls `screenshot` and `get_diagram`, walks the checklist, and patches again or leaves a note.

### 🧱 Built With

| Layer | Choice |
|---|---|
| MCP server | TypeScript, [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk), stdio proxy to the daemon |
| Daemon | Node 22, one process per machine, HTTP + WebSocket on 127.0.0.1, idle exit after 30 minutes |
| Engine | [draw.io](https://github.com/jgraph/drawio) 32.8.3 in headless Chrome through [`playwright-core`](https://playwright.dev) |
| Editor UI | draw.io web app plus Pairdraw scripts appended to `PreConfig.js` (header, rail, Activity tab, agent requests, key presets) |
| Agent guidance | Skills `diagramming` (checklists for architecture, AWS, C4, sequence, flowchart, swimlane, class and ERD), `review`, `doctor`; agent `diagram-reviewer` |
| Distribution | Claude Code plugin + marketplace; one bundled `pairdraw.mjs` built with esbuild |
| Tests | [Vitest](https://vitest.dev) unit suites, jsdom UI tests, a real plugin install into a throwaway Claude config |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🖼️ Gallery

Diagrams drawn with Pairdraw. Each is an animated SVG export: the dashed flows move, and the draw.io source is embedded, so the file opens again in draw.io for editing.

**Serverless e-commerce on AWS (v2):** Multi-AZ, RDS Proxy, Stripe payments through EventBridge and SQS, AWS Backup.

<img src="diagrams/aws-serverless-ecommerce.svg" alt="Serverless e-commerce web app on AWS, with animated request flows" width="100%">

**Three-tier e-commerce on AWS:**

<img src="diagrams/aws-ecommerce-3tier.svg" alt="Three-tier e-commerce web app on AWS, with animated request flows" width="100%">

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🗂️ Project Structure

```
pairdraw/
├── .claude-plugin/
│   └── marketplace.json       # Lets `claude plugin marketplace add phuquocchamp/pairdraw` find the plugin
├── plugin/                    # The installed plugin; must not reference anything outside itself
│   ├── .claude-plugin/        # plugin.json manifest
│   ├── .mcp.json              # The `pairdraw` MCP server: node server/pairdraw.mjs mcp
│   ├── server/                # Build output of `pnpm build:plugin` (pairdraw.mjs + assets), committed
│   ├── hooks/                 # SessionStart (core rules) and PreToolUse (raw-edit guard)
│   ├── skills/                # diagramming (checklist, layout, kinds/*.md), review, doctor
│   ├── agents/                # diagram-reviewer: read-only, scores and returns fixes
│   └── bin/pairdraw            # CLI on Claude's PATH: open, doctor
├── apps/
│   ├── daemon/                # Daemon: engine, file I/O and watch, history, sync hub, templates, doctor
│   └── web/                   # Editor tab: server and scripts added to draw.io (header, sidebar, activity, agent, keys)
├── packages/
│   ├── mcp/                   # MCP tools and the daemon client
│   ├── bridge/                # bridge.js: stable API inside the draw.io page (applyOps, getSpec, snapshot, export)
│   └── spec/                  # The compact diagram spec and patch op types
├── scripts/                   # build-plugin, check-plugin-build, test-plugin-install, measure-tokens
├── vendor/drawio              # draw.io git submodule, used when running from the repository
└── docs/plan.md               # Product and architecture plan
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🚀 Getting Started

### ✅ Prerequisites

* [Claude Code](https://code.claude.com)
* Node 22 or newer
* Google Chrome
* `npm` on `PATH` (Claude Code uses it to install the plugin's one dependency, `playwright-core`)
* macOS or Linux

### 📦 Installation

1. Install the plugin:
   ```sh
   claude plugin marketplace add phuquocchamp/pairdraw
   claude plugin install pairdraw@pairdraw
   ```
   Inside a Claude Code session the same two steps are `/plugin marketplace add phuquocchamp/pairdraw` and `/plugin install pairdraw@pairdraw`.

2. Run `/reload-plugins` (or start a new session) and check `/mcp`:
   ```
   plugin:pairdraw:pairdraw ✔ connected
   ```

3. Run `/pairdraw:doctor` to check Node, Chrome, the draw.io download and the daemon.

**Update:** `claude plugin update pairdraw@pairdraw`, then `/reload-plugins` or a new session. A running daemon keeps its old code until it is idle for 30 minutes.

**Uninstall:** `claude plugin uninstall pairdraw@pairdraw`.

### 📥 First Run

Pairdraw does not ship the draw.io web app (about 140 MB unpacked). The first diagram call downloads the pinned release, draw.io 32.8.3 (`draw.war` from the jgraph/drawio GitHub release, 54.5 MB, sha256 checked), unpacks only the web app into `~/.claude/plugins/data/pairdraw-pairdraw/drawio/32.8.3/`, and reuses it from then on, also across plugin updates.

The call waits for the download and reports progress in the MCP log. Offline, it fails with a message that says what to do. To use a copy you already have, set `PAIRDRAW_DRAWIO_DIR`.

### ⚙️ Configuration

Pairdraw needs no settings. These environment variables change its defaults:

| Variable | Default | Meaning |
|---|---|---|
| `PAIRDRAW_DRAWIO_DIR` | | A draw.io checkout or an unzipped `draw.war`, used instead of the download |
| `PAIRDRAW_HOME` | `~/.pairdraw` | Daemon state, run files, token and version history |
| `PAIRDRAW_PORT` | `4806` | HTTP and WebSocket port of the daemon, on 127.0.0.1 |
| `PAIRDRAW_IDLE_MINUTES` | `30` | The daemon exits after this long without clients |
| `PAIRDRAW_RPC_TIMEOUT_MS` | `60000` | Timeout of one MCP call to the daemon |

The plugin passes `CLAUDE_PLUGIN_DATA` to the server as `PAIRDRAW_DATA`, which is where the draw.io download goes.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🧑‍💻 Usage

Ask in plain language. The `diagramming` skill tells Claude which tools to call and which checklist to use:

- *"Draw the checkout flow as a flowchart in docs/checkout.drawio"*
- *"Make an AWS diagram of this service: API Gateway, Lambda, SQS, DynamoDB"*
- *"Move the database into the private subnet and fix the crossing edges"*
- *"What did I select? Turn it into a swimlane"*
- `/pairdraw:review` for a second opinion from the read-only reviewer

From Claude's Bash tool, while the plugin is enabled:

```sh
pairdraw open <file.drawio>   # prints a one-time editor URL
pairdraw doctor               # checks Node, Chrome, draw.io download, daemon
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🛠️ Tools

| Tool | What it does |
|---|---|
| `get_diagram` | Compact spec of every page (nodes, edges, labels, geometry), not XML |
| `patch_diagram` | Structured ops (add, update, remove, group, pin, layout); the whole patch is rolled back on error |
| `edit_pages` | Add, rename, remove, duplicate or reorder pages (the tabs); all ops apply or none do |
| `screenshot` | PNG of a page; `labels: true` draws every cell id on it |
| `get_selection` | What the user selected in the open editor tab |
| `get_requests` | Requests the user typed on the canvas (Cmd/Ctrl+K), with the selected cells |
| `add_note`, `clear_notes` | Notes in the editor header; a note can answer a request |
| `search_shapes` | draw.io's own shape index (AWS, Azure, GCP, Kubernetes...), offline, with styles ready for `addNode` |
| `export_diagram` | SVG (diagram embedded), PNG or PDF on disk; one page or every page |
| `list_versions`, `diff_versions`, `restore_version` | Every change is a version in `~/.pairdraw/history/`, diffed by cell id |
| `open_in_editor` | One-time link to the live editor tab, optionally on a given page |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🖊️ Live Editor

`open_in_editor` or `pairdraw open` gives a one-time link to the full draw.io editor, served by the daemon on 127.0.0.1.

- **Review agent patches.** Each patch stays outlined until you accept it (Alt+Enter) or reject it (Alt+Backspace); `]` and `[` move between them.
- **Ask on the canvas.** Select cells and press Cmd/Ctrl+K to type a request. The agent reads it with `get_requests` and can answer with a note.
- **Activity.** A tab of the format panel (Cmd/Ctrl+Shift+X) lists what the agent did: its reads and its patches.
- **Diagrams rail.** A rail left of the editor lists the open and recent diagrams, and has a New dialog that creates a diagram from a template.
- **Keys.** The default preset uses Excalidraw-style tool keys (V, R, D, O, A, L, P, T, E and 1 to 0). `?keys=classic` keeps the draw.io defaults.
- **Offline edits.** Edits made while the daemon is away are sent when it is back.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🔍 How Checking Works

Pairdraw does not lint. The agent checks its own work, guided by the `diagramming` skill:

1. Patch in small batches with `patch_diagram`.
2. Call `screenshot` and `get_diagram`, then walk `checklist.md` and the file for the diagram kind. The checklist also lists what is not a problem, such as nesting in boundaries.
3. Fix, then tell the user with `add_note` what changed or what needs their decision.

Nothing blocks the end of a turn. Only the PreToolUse guard denies actions, and only raw edits of `.drawio` files. The guard is a heuristic, not a sandbox: see [plugin/README.md](plugin/README.md#limits-of-the-raw-edit-guard) for what it does not catch.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🔧 Development

### Run from a clone

```sh
git clone https://github.com/phuquocchamp/pairdraw.git && cd pairdraw
git submodule update --init      # vendor/drawio, so no download is needed
pnpm install
claude --plugin-dir ./plugin     # run the plugin in place; /mcp shows plugin:pairdraw:pairdraw
```

### Build and test

```sh
pnpm test                              # unit suites
pnpm typecheck
pnpm build:plugin                      # bundle daemon, MCP proxy and CLI into plugin/server (commit the result)
pnpm check:plugin-build                # fails when plugin/server differs from a fresh build
pnpm test:plugin-install               # real install into a throwaway Claude config, then runs the MCP server from the cached copy
pnpm test:plugin-install --download    # same, with the real draw.io download
pnpm test:plugin-install --claude      # also runs `claude -p` (needs ANTHROPIC_API_KEY)
claude plugin validate . --strict
```

Claude Code copies an installed plugin to `~/.claude/plugins/cache/`, so `plugin/` must not reference anything outside itself; `pnpm test:plugin-install` catches that. Design notes: [`docs/plan.md`](docs/plan.md), section 7 (plugin) and section 9 (distribution).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 🗺️ Roadmap

- [x] MCP tools: spec, patches with rollback, screenshots, selection, notes, shape search, export
- [x] Version history with diff and restore
- [x] Live editor tab with patch review, canvas requests and Activity tab
- [x] Skills with per-kind checklists, reviewer agent, raw-edit guard
- [x] Claude Code plugin with draw.io downloaded on first use
- [x] Workspace rail with a Diagrams flyout and a New dialog from templates
- [ ] Simpler editor: hide unused draw.io toolbar buttons, menus and panels
- [ ] Windows support

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 📄 License

Apache-2.0, see [`plugin/LICENSE`](plugin/LICENSE) and [`NOTICE`](NOTICE). draw.io is Apache-2.0, Copyright JGraph Ltd.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## 📬 Contact

Project maintainer: [@phuquocchamp](https://github.com/phuquocchamp)

Project Link: [https://github.com/phuquocchamp/pairdraw](https://github.com/phuquocchamp/pairdraw)

<p align="right">(<a href="#readme-top">back to top</a>)</p>
