# H4: ship Diagent as a self-contained Claude Code plugin

Date: 2026-12-12. Scope: plan.md section 9 (distribution, P0).

## What was built

| Piece | Where |
|---|---|
| Marketplace (`diagent`, one plugin `diagent`, `source: "./plugin"`) | `.claude-plugin/marketplace.json` |
| Bundle: `diagent.mjs` with `mcp`, `daemon`, `open <file>`, `doctor` | `scripts/build-plugin.mjs` -> `plugin/server/` (committed) |
| Bundle freshness check | `pnpm check:plugin-build` |
| First-run drawio download (pinned, sha256, lock, atomic rename) | `apps/daemon/src/drawio.ts` |
| Start-up status shared with the MCP client (progress, errors) | `apps/daemon/src/status.ts`, `packages/mcp/src/client.ts` |
| Chrome detection and message | `apps/daemon/src/chrome.ts` |
| `doctor` | `apps/daemon/src/doctor.ts`, `plugin/bin/diagent`, `plugin/skills/doctor/SKILL.md` |
| Install test | `scripts/test-plugin-install.mjs` (`pnpm test:plugin-install`) |
| Docs | `README.md`, `plugin/README.md` |

## Design decisions

**Minimum Node: 22.** Matches the root `engines`, the bundle target is `node22`, and the whole install test was also run on Node 22.22.2 (output below). Node 22 has global `fetch`, which the downloader uses. The bundle needs no TypeScript support at run time (the repo itself runs `.ts` directly on Node 25).

**Bundled, not external.** `ws`, `zod` and `@modelcontextprotocol/sdk` are pure JavaScript, so they go into `diagent.mjs` (1.6 MB unminified, readable in review). The plugin then has exactly one npm dependency. Claude Code installs dependencies with a 60 s limit, no lifecycle scripts and a frozen lockfile; one package with no install script is the safest fit, and the plugin works even when a transitive dependency would have changed. `playwright-core` stays external: it is large, it reads its own files at run time, and it is the dependency users may want to bump on its own. It is pinned to `1.65.2` in `plugin/package.json` with a lockfileVersion 3 `plugin/package-lock.json`, generated in a clean folder so it has no workspace entries. The workspace dependency `@diagent/spec` was removed from `plugin/package.json` (Claude Code skips the install for workspace dependencies, and no plugin test used it). A repo checkout still gets `plugin/node_modules/playwright-core` through pnpm, so `claude --plugin-dir ./plugin` works in dev.

**Deterministic build.** esbuild 0.28.2 (root devDependency, exact pin), `absWorkingDir` fixed to the repo root so path comments are relative, no minify, no legal comments, the output folder is wiped first. `pnpm check:plugin-build` builds into a temp folder and compares every file byte for byte. It depends on `pnpm install --frozen-lockfile` (same dependency versions) and on the `vendor/drawio` submodule (its LICENSE is copied into the assets).

**Run-time paths.** Code that located files relative to the repo now goes through `apps/web/src/assets.ts`. esbuild replaces `process.env.DIAGENT_BUNDLED` with `"1"`, which switches every path to `plugin/server/assets/`. This also guards the standalone web server in `server.ts` (`argv[1] === import.meta.url` would be true inside the bundle and start a server on port 4803).

**drawio artifact.** Release v32.8.3 of jgraph/drawio has one asset, `draw.war`.

| | |
|---|---|
| URL | https://github.com/jgraph/drawio/releases/download/v32.8.3/draw.war |
| Download size | 54,537,157 bytes (54.5 MB) |
| sha256 (pinned, equals GitHub's asset digest) | `2aaaa5f736f2db4ab25c24ded49869d00a631856bc7f54bb23a22478fbf65470` |
| Unpacked | 145 MB (about 140 MB without `WEB-INF`, which is the Java servlet part and is skipped) |
| Time here | whole first diagram call, including download, unpack and Chrome start: 4.6 s to 5.2 s on a fast connection (measured in the `--download` runs below). Expect 10 to 60 s on a slow link. |

The GitHub tag tarball is the whole repository with sources and is larger; the war is already the built web app, so it is the smallest official artifact. Extraction uses a small zip reader in Node (stored and deflate entries, rejects `..` and backslash paths) instead of `unzip`, which Debian-based images often lack. The folder is built in `.tmp-32.8.3-<pid>` and renamed to `drawio/32.8.3/` only when complete; a `mkdir` lock (`.lock-32.8.3`, stale after a dead pid or 15 minutes) stops two processes from racing. `DIAGENT_DRAWIO_URL` and `DIAGENT_DRAWIO_SHA256` exist for the unit tests only.

One finding to know about: `app.min.js` and `viewer*.min.js` in the release war differ byte for byte from the files in `vendor/drawio` (the submodule is at the same tag, but its minified files were built separately). The whole install test, including screenshots, passes against the war, so both work; upgrading drawio should keep running `--download` once.

**Data folder.** `.mcp.json` passes `DIAGENT_DATA=${CLAUDE_PLUGIN_DATA}` (the docs list `env` as a field where `${CLAUDE_PLUGIN_DATA}` is substituted, and the install test confirms the resulting path). The Bash tool does not get that variable, so `bin/diagent` derives the same folder from its own location (`<plugins>/cache/<marketplace>/<plugin>/<version>/server` gives `<plugins>/data/<plugin>-<marketplace>`). Order: `DIAGENT_DATA`, `CLAUDE_PLUGIN_DATA`, derived, then `~/.diagent`.

**Progress and errors during first start.** The daemon opens its socket only after drawio and Chrome are ready. While it starts it writes `run/status.json` (`starting`, `downloading`, `error`). The MCP client, which used to give up after 15 s with "cannot reach diagent daemon", now keeps waiting while the status is fresh (up to 5 minutes), prints the progress line to stderr (visible in the MCP log), and fails at once with the daemon's own message when the status is `error`. Offline output is in the evidence below.

**Chrome.** `channel: "chrome"` is unchanged. `doctor` looks for Chrome at the paths Playwright uses; the daemon turns a launch failure into the text "Google Chrome was not found ... install it from https://www.google.com/chrome/" only when no Chrome is found. That message path has a code review but no end-to-end test here, because Chrome is installed on this machine.

**Install test method.** A directory marketplace (`marketplace add <path>`) loads in place per the docs, which would hide copy bugs. `claude plugin marketplace add` has no form for a local git repository, so the test writes `extraKnownMarketplaces` (git source, `file://` URL of a bare clone) into the throwaway config and runs the documented `CLAUDE_CODE_SYNC_PLUGIN_INSTALL=1 claude --setting-sources user -p /usage` once; Claude Code then clones the marketplace and `claude plugin install diagent@diagent` copies the plugin into the cache and runs the npm install. The git repository is a snapshot of the working tree (`.claude-plugin/` and `plugin/`, tracked and untracked), so uncommitted work is tested. Isolation: `CLAUDE_CONFIG_DIR` points at a temp folder (the plugins root, settings and `.claude.json` all follow it), `DIAGENT_HOME` is a temp folder, `DIAGENT_PORT=0`. The real `~/.claude/settings.json`, `plugins/installed_plugins.json` and `plugins/known_marketplaces.json` are hashed before and after and the test fails if they change. The temp folder is under `/tmp` because a unix socket path is limited to about 100 bytes and the macOS tmpdir is longer (found by the first run). The daemon is stopped only when `ps` shows `--home=<temp home>` on its command line.

## Left undone or untested

- `--claude` (a real `claude -p` run) is implemented but not exercised: the isolated config is not logged in here and `ANTHROPIC_API_KEY` is not set. It prints a SKIP line in that case.
- `claude plugin validate plugin --strict` (the plugin folder alone) reports one warning: files in `bin/` are refused by claude.ai (the plugin is for Claude Code, and `bin/` is the documented way to get `diagent` on PATH). The required command, `claude plugin validate . --strict`, passes.
- Windows is not covered (plan: later).
- A daemon started by an older plugin version keeps running its old code until it idles out (30 minutes).

## Output: build

```
$ node scripts/build-plugin.mjs
built plugin/server
$ node scripts/check-plugin-build.mjs
plugin/server matches a fresh build (52 files)
```

## Output: claude plugin validate . --strict

```
Validating marketplace manifest: /Users/qtphoang/Dev/Works/Indie/diagent/.claude-plugin/marketplace.json

✔ Validation passed
```

Plugin folder alone (the bin/ warning is expected, see above):

```
Validating plugin manifest: /Users/qtphoang/Dev/Works/Indie/diagent/plugin/.claude-plugin/plugin.json

Validating plugin: /Users/qtphoang/Dev/Works/Indie/diagent/plugin/bin

⚠ Found 1 warning:

  ❯ bin: claude.ai refuses a plugin with files in its bin/ folder, though Claude Code loads it. To publish there, move the files to another folder and run them by path.

Provides:

  ❯ hooks: SessionStart command "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs\""
  ❯ hooks: PreToolUse Write|Edit|MultiEdit|NotebookEdit|Bash command "node \"${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use.mjs\""
  ❯ mcpServers: diagent stdio node ["${CLAUDE_PLUGIN_ROOT}/server/diagent.mjs","mcp"]
  ❯ skills: diagent:diagramming
  ❯ skills: diagent:doctor
  ❯ skills: diagent:review
  ❯ agents: diagent:diagram-reviewer
  ❯ bin: diagent

Runs:

  ❯ mcpServerEnv: diagent ["DIAGENT_DATA"]

Hosts not read for: hooks (2), mcpServers (1), skills (3), bin (1)
Hosts not declared: list what these parts reach under "network.hosts" in plugin.json

Plugin directory checks for /Users/qtphoang/Dev/Works/Indie/diagent/plugin. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

⚠ Found 1 plugin directory warning:

  ❯ .claude-plugin/plugin.json icon: No icon (ICON_MISSING). No icon found in the plugin. The validator looked for `icon` in plugin.json and for a file at .claude-plugin/icon.png or .svg, assets/icon.png or .svg, or a similar path.
    Fix: Add a square PNG to the plugin folder at .claude-plugin/icon.png, or set `icon` in plugin.json to the path of a square PNG or JPEG in the plugin: 512 to 2048 px on each side, under 2 MB. SVG and WebP are not accepted. That file may become the listing icon only once: the first time the plugin is saved or submitted in the developer portal. Adding or changing it later does not change the icon.

These plugin directory checks do not change the result below.

The directory also runs a safety scan and a policy review that this command does not.

✘ Validation failed (--strict treats warnings as errors)
```

## Output: pnpm test:plugin-install (Node 25.8.1)

```
$ node scripts/test-plugin-install.mjs
[plugin-install] temp folder /tmp/dgi-RbKRya
[plugin-install] 1. build and validate
Validating marketplace manifest: /Users/qtphoang/Dev/Works/Indie/diagent/.claude-plugin/marketplace.json

✔ Validation passed

[plugin-install] 2. snapshot of the working tree as a git repository (so uncommitted work is tested too)
[plugin-install] 3. add the marketplace (git source) and install into the isolated config
Configured marketplaces:

  ❯ anthropic-plugin-directory
    Source: Built in (Anthropic Directory)

  ❯ diagent
    Source: Git (file:///tmp/dgi-RbKRya/diagent.git)


Installing plugin "diagent@diagent"...✔ Successfully installed plugin: diagent@diagent (scope: user)

[plugin-install] ok: diagent@diagent is recorded in the isolated installed_plugins.json
[plugin-install] ok: install path is the cache copy (/tmp/dgi-RbKRya/claude/plugins/cache/diagent/diagent/0.1.0)
[plugin-install] ok: cache copy is a real copy, not a link to the source
[plugin-install] ok: cache has server/diagent.mjs
[plugin-install] ok: cache has server/assets/bridge.js
[plugin-install] ok: cache has node_modules/playwright-core/package.json
[plugin-install] ok: cache has .mcp.json
[plugin-install] ok: cache has bin/diagent
[plugin-install] ok: cache has package-lock.json
[plugin-install] 4. nothing in the cache copy points outside the plugin root
[plugin-install] ok: no file (16 checked) uses ${CLAUDE_PLUGIN_ROOT}/..
[plugin-install] ok: .mcp.json has no ../ path
[plugin-install] ok: .mcp.json -> ${CLAUDE_PLUGIN_ROOT}/server/diagent.mjs exists in the cache copy
[plugin-install] ok: hooks/hooks.json has no ../ path
[plugin-install] ok: hooks/hooks.json -> ${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs exists in the cache copy
[plugin-install] ok: hooks/hooks.json -> ${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use.mjs exists in the cache copy
[plugin-install] ok: .claude-plugin/plugin.json has no ../ path
[plugin-install] ok: the bundle contains no path of this machine
[plugin-install] 5. start the MCP server exactly as .mcp.json says, from the cache copy
[plugin-install] ok: tools: add_note, clear_notes, get_diagram, open_in_editor, patch_diagram, screenshot
diagent: starting Chrome
[plugin-install] first diagram call took 1.9 s
[plugin-install] ok: create diagram: 5 ops applied
[plugin-install] ok: patch: update a label
[plugin-install] ok: get_diagram returns 3 nodes with the patched label
[plugin-install] ok: the .drawio file on disk has the patch
[plugin-install] ok: screenshot is a PNG of 4163 bytes
[plugin-install] ok: open_in_editor URL http://127.0.0.1:60128/open?code=...
[plugin-install] 6. the editor is served from the bundled assets
[plugin-install] ok: open link redirects
[plugin-install] ok: index.html is drawio branded as Diagent (assets from plugin/server/assets)
[plugin-install] ok: PreConfig.js carries the Diagent scripts
[plugin-install] ok: brand favicon is served
[plugin-install] 7. bin/diagent from the cache copy
[plugin-install] ok: bin/diagent is executable
[ok] Node 25.8.1
[ok] playwright-core 1.65.2
[ok] Google Chrome: /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
[ok] draw.io from DIAGENT_DRAWIO_DIR: /Users/qtphoang/Dev/Works/Indie/diagent/vendor/drawio/src/main/webapp
[info] daemon running (/tmp/dgi-RbKRya/diagent-home/run/daemon.sock)

[plugin-install] ok: doctor reports Chrome and playwright-core
[plugin-install] ok: bin/diagent open prints an editor URL
[plugin-install] ok: the real ~/.claude settings and plugin records are unchanged
[plugin-install] PASS
EXIT=0
```

## Output: test:plugin-install --download (Node 22.22.2, real download)

```
[plugin-install] temp folder /tmp/dgi-mWRA4V
[plugin-install] 1. build and validate
Validating marketplace manifest: /Users/qtphoang/Dev/Works/Indie/diagent/.claude-plugin/marketplace.json

✔ Validation passed

[plugin-install] 2. snapshot of the working tree as a git repository (so uncommitted work is tested too)
[plugin-install] 3. add the marketplace (git source) and install into the isolated config
Configured marketplaces:

  ❯ anthropic-plugin-directory
    Source: Built in (Anthropic Directory)

  ❯ diagent
    Source: Git (file:///tmp/dgi-mWRA4V/diagent.git)


Installing plugin "diagent@diagent"...✔ Successfully installed plugin: diagent@diagent (scope: user)

[plugin-install] ok: diagent@diagent is recorded in the isolated installed_plugins.json
[plugin-install] ok: install path is the cache copy (/tmp/dgi-mWRA4V/claude/plugins/cache/diagent/diagent/0.1.0)
[plugin-install] ok: cache copy is a real copy, not a link to the source
[plugin-install] ok: cache has server/diagent.mjs
[plugin-install] ok: cache has server/assets/bridge.js
[plugin-install] ok: cache has node_modules/playwright-core/package.json
[plugin-install] ok: cache has .mcp.json
[plugin-install] ok: cache has bin/diagent
[plugin-install] ok: cache has package-lock.json
[plugin-install] 4. nothing in the cache copy points outside the plugin root
[plugin-install] ok: no file (16 checked) uses ${CLAUDE_PLUGIN_ROOT}/..
[plugin-install] ok: .mcp.json has no ../ path
[plugin-install] ok: .mcp.json -> ${CLAUDE_PLUGIN_ROOT}/server/diagent.mjs exists in the cache copy
[plugin-install] ok: hooks/hooks.json has no ../ path
[plugin-install] ok: hooks/hooks.json -> ${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs exists in the cache copy
[plugin-install] ok: hooks/hooks.json -> ${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use.mjs exists in the cache copy
[plugin-install] ok: .claude-plugin/plugin.json has no ../ path
[plugin-install] ok: the bundle contains no path of this machine
[plugin-install] 5. start the MCP server exactly as .mcp.json says, from the cache copy
[plugin-install] ok: tools: add_note, clear_notes, get_diagram, open_in_editor, patch_diagram, screenshot
diagent: downloading draw.io 32.8.3 (about 55 MB, first run only)
diagent: downloading draw.io 32.8.3: 0 of 55 MB (0%)
diagent: unpacking draw.io 32.8.3
[plugin-install] first diagram call took 4.6 s (includes the drawio download)
[plugin-install] ok: create diagram: 5 ops applied
[plugin-install] ok: patch: update a label
[plugin-install] ok: get_diagram returns 3 nodes with the patched label
[plugin-install] ok: the .drawio file on disk has the patch
[plugin-install] ok: screenshot is a PNG of 4163 bytes
[plugin-install] ok: open_in_editor URL http://127.0.0.1:60157/open?code=...
[plugin-install] 6. the editor is served from the bundled assets
[plugin-install] ok: open link redirects
[plugin-install] ok: index.html is drawio branded as Diagent (assets from plugin/server/assets)
[plugin-install] ok: PreConfig.js carries the Diagent scripts
[plugin-install] ok: brand favicon is served
[plugin-install] 7. bin/diagent from the cache copy
[plugin-install] ok: bin/diagent is executable
[ok] Node 22.22.2
[ok] playwright-core 1.65.2
[ok] Google Chrome: /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
[ok] draw.io 32.8.3 downloaded: /private/tmp/dgi-mWRA4V/claude/plugins/data/diagent-diagent/drawio/32.8.3
[info] daemon running (/tmp/dgi-mWRA4V/diagent-home/run/daemon.sock)

[plugin-install] ok: doctor reports Chrome and playwright-core
[plugin-install] ok: bin/diagent open prints an editor URL
[plugin-install] ok: drawio 32.8.3 was downloaded into CLAUDE_PLUGIN_DATA (/tmp/dgi-mWRA4V/claude/plugins/data/diagent-diagent/drawio/32.8.3)
[plugin-install] ok: WEB-INF was not extracted
[plugin-install] ok: no lock or temp folder left behind
[plugin-install] ok: the real ~/.claude settings and plugin records are unchanged
[plugin-install] PASS
EXIT=0
```

## Output: offline first run through the real CLI (bundle, closed port)

```
diagent daemon could not start: Cannot download draw.io 32.8.3 from http://127.0.0.1:1/draw.war (fetch failed). Diagent needs it once, on first run. Check your internet connection and try again. Offline: download that file elsewhere, unzip it, and set DIAGENT_DRAWIO_DIR to the unzipped folder.
rc=1
```

## Output: suites

```
=== packages/spec
 Test Files  1 passed (1)
      Tests  20 passed (20)
=== packages/bridge
 Test Files  2 passed (2)
      Tests  40 passed (40)
=== packages/mcp
 Test Files  3 passed (3)
      Tests  15 passed (15)
=== plugin
 Test Files  1 passed (1)
      Tests  108 passed (108)
=== apps/daemon
 Test Files  9 passed (9)
      Tests  58 passed (58)
=== apps/web
 Test Files  3 passed (3)
      Tests  44 passed (44)
=== typecheck
$ tsc -p tsconfig.json --noEmit
=== e2e
  "ok": true,
  "applied": 1,
  "issues": []
} (28 ms)
get_diagram nodes: user:User, web:Web app, api:API, db:Postgres, cache:Redis cache
get_diagram edges: user->web, web->api, api->db, api->cache
screenshot: image/png 7851 bytes
file on disk has cache label: true
DONE
```
