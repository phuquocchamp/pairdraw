# T5 Claude Code plugin and hooks: report

## Files (all under plugin/)
- .claude-plugin/plugin.json (name "diagent"), .mcp.json (server "diagent", stdio, `node ${CLAUDE_PLUGIN_ROOT}/test/stub-mcp.mjs`, stub for now)
- hooks/hooks.json, hooks/session-start.mjs, hooks/pre-tool-use.mjs, hooks/post-tool-use.mjs, hooks/stop.mjs (plain Node, no deps)
- skills/diagramming/SKILL.md, skills/diagramming/kinds/flowchart.md, skills/review/SKILL.md, agents/diagram-reviewer.md
- test/stub-mcp.mjs (tool patch_diagram returning one L0 error), test/hooks.test.ts (36 vitest cases)
- No bin/ dir was created (the task did not list one).

## Commands and results
- `cd plugin && npx vitest run --reporter=verbose`: 36 passed (full output in hook-tests.txt, pasted below, screenshot 01-hook-tests.png).
- `claude plugin validate plugin`: "Validation passed" (plugin-validate.txt). Directory-profile checks (not part of the pass result) flag missing README, LICENSE and icon; not addressed, out of scope.
- Live runs: 2 headless `claude -p` runs (claude 2.1.345), stub MCP wired via the plugin's .mcp.json, cwd in scratch dir, `--allowedTools mcp__plugin_diagent_diagent__patch_diagram` (a first attempt with `--permission-mode bypassPermissions` was refused by the auto-mode classifier before running anything). Cost about 0.29 USD for run 1.

```

 RUN  v5.1.2 /Users/qtphoang/Dev/Works/Indie/diagent/plugin

 ✓ test/hooks.test.ts > SessionStart > injects rules when cwd has a .drawio file 74ms
 ✓ test/hooks.test.ts > SessionStart > injects rules when cwd has .diagent/ 74ms
 ✓ test/hooks.test.ts > SessionStart > is silent in an unrelated dir 81ms
 ✓ test/hooks.test.ts > PreToolUse > denies Write and Edit on .drawio 198ms
 ✓ test/hooks.test.ts > PreToolUse > allows Write on other files 179ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: echo "<mxfile/>" > a.drawio 136ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: echo x >> docs/flow.drawio 112ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: cat in.xml > '/p/my flow.drawio' 102ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: echo x>a.drawio 71ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: printf x | tee a.drawio 111ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: tee -a a.drawio < in.xml 83ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: sed -i 's/a/b/' a.drawio 83ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: sed -i.bak 's/a/b/' a.drawio 117ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: sed --in-place -e 's/a/b/' a.drawio 119ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: cp template.xml a.drawio 88ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: mv /tmp/out.xml a.drawio 122ms
 ✓ test/hooks.test.ts > PreToolUse > denies Bash write: cd d && echo x > a.drawio 79ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: cat a.drawio 95ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: ls *.drawio 111ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: grep mxCell a.drawio > found.txt 100ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: cp a.drawio backup.txt 106ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: mv a.drawio b.xml 109ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: sed 's/a/b/' a.drawio 84ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: sed -n '1,5p' a.drawio 70ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: wc -l a.drawio | tee count.txt 69ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: echo hi > out.txt 74ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: npm test 71ms
 ✓ test/hooks.test.ts > PreToolUse > allows Bash: diff a.drawio b.drawio 2>&1 84ms
 ✓ test/hooks.test.ts > PostToolUse > blocks with reason listing errors (content-block array) 355ms
 ✓ test/hooks.test.ts > PostToolUse > accepts { content: [...] } and raw JSON string shapes 1260ms
 ✓ test/hooks.test.ts > PostToolUse > sends warnings only via additionalContext 215ms
 ✓ test/hooks.test.ts > PostToolUse > is silent with no issues or unparsable output 152ms
 ✓ test/hooks.test.ts > Stop > blocks when errors remain (DIAGENT_STATE) 84ms
 ✓ test/hooks.test.ts > Stop > reads .diagent/run/session-<id>.json by default 78ms
 ✓ test/hooks.test.ts > Stop > respects stop_hook_active 96ms
 ✓ test/hooks.test.ts > Stop > allows stop with warnings only, or no state file 165ms

 Test Files  1 passed (1)
      Tests  36 passed (36)
   Start at  22:57:04
   Duration  5.38s (tests 100%)

```

## Doc findings (fetched, not from memory)
Sources: https://code.claude.com/docs/en/plugins-reference (redirects content to the manifest reference), https://code.claude.com/docs/en/hooks.md, https://code.claude.com/docs/en/skills.
- bin/ on PATH: YES. Standard layout table: "Executables | `bin/` | Files here are on the Bash tool's `PATH` while the plugin is enabled, so Claude runs them as bare commands. claude.ai and Cowork don't install a plugin that has this directory". Plan.md's "needs verification" for bin/diagent is resolved (only for the Bash tool, not for hook processes; hooks should use ${CLAUDE_PLUGIN_ROOT}).
- Plugin MCP tool name form: `mcp__plugin_<plugin-name>_<server-name>__<tool>`, matcher `mcp__plugin_diagent_diagent__.*` is correct. Confirmed live: tool ran as mcp__plugin_diagent_diagent__patch_diagram.
- Manifest: only `name` required; hooks file must wrap events in a top-level "hooks" key; component dirs at plugin root; ${CLAUDE_PLUGIN_ROOT} resolves in hook command/args and MCP stdio command/args/env. Names starting `claude-` are rejected.
- Hook stdin common fields: session_id, transcript_path, cwd, permission_mode, hook_event_name (plus prompt_id, agent_id). PreToolUse: tool_name, tool_input, tool_use_id; Write tool_input {file_path (always absolute), content}, Edit {file_path, old_string, new_string}, Bash {command, description, timeout, run_in_background}.
- PreToolUse deny: `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}`; reason is shown to Claude. Top-level decision/reason is deprecated for this event.
- PostToolUse: stdin has tool_input and tool_response; output `decision:"block"` + `reason`, or `hookSpecificOutput.additionalContext`. Docs: "`block` adds the `reason` next to the tool result. Claude still sees the original output". The MCP tool_response JSON shape is NOT documented ("exact schema depends on the tool"); post-tool-use.mjs accepts a string, a content-block array, `{content:[...]}`, or structuredContent. Not verified live which shape the CLI sends (I did not capture hook stdin; the hook did parse and block correctly in the live run, so the shape it received was one of those four).
- Stop: stdin has stop_hook_active, last_assistant_message; output `{"decision":"block","reason":"..."}`. Extra doc fact: Claude Code caps consecutive stop-hook continuations at 8 (CLAUDE_CODE_STOP_HOOK_BLOCK_CAP).
- SessionStart: `hookSpecificOutput.additionalContext` (plain stdout also accepted).
- Exit code 2 blocks and stderr is the reason; other non-zero codes are non-blocking. Our hooks always exit 0 and use JSON.
- SKILL.md frontmatter: name, description (+ optional fields). Subagent frontmatter is on a separate page (not fetched); agents/diagram-reviewer.md uses name, description, tools and validated.

## Item 5 answer (plan.md section 11.5): what does the model see when PostToolUse returns block?
1. The model sees BOTH the unchanged original tool result AND the hook's `reason`. The block does not replace or hide the tool output (the tool already ran; matches the docs).
2. The reason arrives as a separate message after the tool result, not inside the tool_result block. It is prefixed with `PostToolUse:<tool_name> hook blocking error from command: "<hook command>": ` followed by the exact `reason` text. No `<system-reminder>` wrapper or tags were reported. Caveat: this wording comes from the model's own verbatim copy in run 2, not from a raw API log; the stream-json transcript only records the original tool_result (the hook message is not a transcript event), so treat the prefix as strongly indicated, not byte-proven.
3. Practical consequences: put the actionable text in `reason` (it is quoted whole); keep it short since the original result is also present; the prefix shows the hook command, so a short command is nicer. In the same message the harness appended an unrelated output-style line from the user's environment.
4. Behavior: the model recognised the block as an instruction to fix the error with patch_diagram (it declined only because the prompt limited it to one call).

Run 2 excerpt (from run2-transcript.jsonl, also run2-excerpt.txt, screenshot 02-posttooluse-block-transcript.png):
```
TOOL CALL: mcp__plugin_diagent_diagent__patch_diagram {"file":"a.drawio","ops":[{"op":"noop"}]}

TOOL RESULT (transcript): [{"type":"text","text":"{\"ok\":true,\"applied\":1,\"issues\":[{\"rule\":\"L0.dangling-edge\",\"severity\":\"error\",\"ids\":[\"e1\"],\"message\":\"Edge e1 has no target\",\"hint\":\"Set target on e1 or remove it\"}]}"}]

MODEL REPORT (verbatim):
Here is everything that appeared after the call, copied exactly.

**Tool result:**
```
{"ok":true,"applied":1,"issues":[{"rule":"L0.dangling-edge","severity":"error","ids":["e1"],"message":"Edge e1 has no target","hint":"Set target on e1 or remove it"}]}
```

**Next message, separate from the tool result:**
```
PostToolUse:mcp__plugin_diagent_diagent__patch_diagram hook blocking error from command: "node "${CLAUDE_PLUGIN_ROOT}/hooks/post-tool-use.mjs"": Diagram lint found 1 error(s). Fix them with patch_diagram before continuing:
- [L0.dangling-edge] Edge e1 has no target (ids: e1) Hint: Set target on e1 or remove it

Concise output style is active. Be concise: lead with the result, skip preamble and narration, keep only what the user needs.
```

The hook text came as its own message after the tool result, not inside it. It had no wrapper tags or `<system-reminder>` block around it. The only label was the `PostToolUse:... hook blocking error from command: ...` prefix shown above. The "Concise output style is active..." line came right after it in that same message.

The hook asked me to fix the dangling edge `e1`. I didn't, because you asked for exactly one call.
```
Run 1 (run1-transcript.jsonl) gave the same result: the model quoted "Diagram lint found 1 error(s). Fix them with patch_diagram before continuing:\n- [L0.dangling-edge] Edge e1 has no target (ids: e1) Hint: Set target on e1 or remove it" as the hook's message.

## Caveats and not done
- Stop hook uses the stub state file only (DIAGENT_STATE or .diagent/run/session-<id>.json with `{touched, issues}`); no daemon and no L0 fallback lint yet. Live Stop and PreToolUse hooks were not exercised in a headless run, only via piped-input tests (and `claude plugin validate`).
- Stop respects stop_hook_active by always allowing, so the model gets exactly one retry per stop.
- Bash detection is a regex/token heuristic: not covered are writes via python/node scripts, `dd of=`, `rsync`, `cat <<EOF` into a variable path, subshell/variable expansion, or `;` inside quoted strings (those split segments but only cause false negatives or rare false positives). A quoted path containing `|` or `;` is not handled.
- The stub .mcp.json points at test/stub-mcp.mjs; swap to the real MCP proxy later.
- Directory-submission checks (README, LICENSE, icon) are unmet.
