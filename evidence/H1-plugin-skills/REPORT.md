# H1 plugin skills report

## Changes (plugin/** only)
- Removed hooks/post-tool-use.mjs, stop.mjs, session.mjs; hooks.json now registers only SessionStart and PreToolUse. No import of packages/lint remains in the plugin (plugin/package.json still lists it; left for later cleanup).
- hooks/session-start.mjs: new short rules pointing at the diagramming skill and the screenshot + get_diagram self-check loop, add_note; no lint, check_diagram or quality blocking.
- skills/diagramming: SKILL.md (lean workflow), checklist.md (general checklist and what is NOT a problem), layout.md (algorithms, pins, scope), kinds/{flowchart,sequence,er,c4,aws,bpmn}.md.
- skills/review/SKILL.md and agents/diagram-reviewer.md: read-only reviewer (tools Read, Grep, Glob, get_diagram, screenshot) scoring against checklists and request fidelity.
- README.md and plugin.json description updated.
- test/hooks.test.ts: dropped PostToolUse, session recording and Stop tests; kept SessionStart and all PreToolUse tests; added tests for hooks.json events, SessionStart text, skill/agent frontmatter, kinds files, no lint wording, reviewer read-only.

## Test output (cd plugin && npx vitest run)
```

 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/plugin


 Test Files  1 passed (1)
      Tests  108 passed (108)
   Start at  00:53:46
   Duration  9.29s (tests 100%)

```

## claude plugin validate plugin
```
Validating plugin manifest: /Users/qtphoang/Dev/Works/Indie/diagent/plugin/.claude-plugin/plugin.json

Provides:

  ❯ hooks: SessionStart command "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs\""
  ❯ hooks: PreToolUse Write|Edit|MultiEdit|NotebookEdit|Bash command "node \"${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use.mjs\""
  ❯ mcpServers: diagent stdio node ["${CLAUDE_PLUGIN_ROOT}/../packages/mcp/src/cli.ts"]
  ❯ skills: diagent:diagramming
  ❯ skills: diagent:review
  ❯ agents: diagent:diagram-reviewer

Hosts not read for: hooks (2), mcpServers (1), skills (2)
Hosts not declared: list what these parts reach under "network.hosts" in plugin.json

Plugin directory checks for /Users/qtphoang/Dev/Works/Indie/diagent/plugin. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

⚠ Found 1 plugin directory warning:

  ❯ .claude-plugin/plugin.json icon: No icon (ICON_MISSING). No icon found in the plugin. The validator looked for `icon` in plugin.json and for a file at .claude-plugin/icon.png or .svg, assets/icon.png or .svg, or a similar path.
    Fix: Add a square PNG to the plugin folder at .claude-plugin/icon.png, or set `icon` in plugin.json to the path of a square PNG or JPEG in the plugin: 512 to 2048 px on each side, under 2 MB. SVG and WebP are not accepted. That file may become the listing icon only once: the first time the plugin is saved or submitted in the developer portal. Adding or changing it later does not change the icon.

These plugin directory checks do not change the result below.

The directory also runs a safety scan and a policy review that this command does not.

ℹ Advice (does not change the verdict):

  ❯ /Users/qtphoang/Dev/Works/Indie/diagent/plugin/README.md: This README has no line that installs "diagent" from a marketplace. Add the install line, which works in one step on Claude Code 2.1.275 or later. Validate the folder that holds its marketplace.json to have <owner>/<repo> filled in, and the name its marketplace lists it under.
      /plugin install diagent --marketplace <owner>/<repo>

✔ Validation passed
```
