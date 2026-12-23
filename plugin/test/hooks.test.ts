import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const hook = (name: string) => join(__dirname, "..", "hooks", `${name}.mjs`);
const BASE = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f4"; // short: unix socket paths are limited to ~104 chars
mkdirSync(BASE, { recursive: true });

function run(name: string, input: unknown, env: Record<string, string> = {}) {
  const r = spawnSync("node", [hook(name)], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, PAIRDRAW_HOME: tmp(), ...env } });
  return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) : null, raw: r.stdout, err: r.stderr };
}

const tmp = () => mkdtempSync(join(BASE, "d-"));

describe("SessionStart", () => {
  it("injects rules when cwd has a .drawio file", () => {
    const cwd = tmp();
    writeFileSync(join(cwd, "a.drawio"), "<mxfile/>");
    const { code, out } = run("session-start", { hook_event_name: "SessionStart", cwd });
    expect(code).toBe(0);
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    const lines = out.hookSpecificOutput.additionalContext.split("\n");
    expect(lines.length).toBeLessThanOrEqual(15);
    expect(out.hookSpecificOutput.additionalContext).toContain("patch_diagram");
  });
  it("injects rules when cwd has .pairdraw/", () => {
    const cwd = tmp();
    mkdirSync(join(cwd, ".pairdraw"));
    expect(run("session-start", { cwd }).out.hookSpecificOutput.additionalContext).toMatch(/patch_diagram.*creates the file/);
    expect(run("session-start", { cwd }).out.hookSpecificOutput.additionalContext).not.toContain("create_diagram");
  });
  it("points at the skill and the self-check loop, with no lint or blocking talk", () => {
    const cwd = tmp();
    writeFileSync(join(cwd, "a.drawio"), "<mxfile/>");
    const ctx: string = run("session-start", { cwd }).out.hookSpecificOutput.additionalContext;
    expect(ctx).toContain("diagramming skill");
    expect(ctx).toContain("screenshot");
    expect(ctx).not.toMatch(/lint|check_diagram|block|issues/i);
  });
  it("injects rules when a .drawio file is in a subfolder", () => {
    const cwd = tmp();
    mkdirSync(join(cwd, "docs", "architecture"), { recursive: true });
    writeFileSync(join(cwd, "docs", "architecture", "a.drawio"), "<mxfile/>");
    expect(run("session-start", { cwd }).out.hookSpecificOutput.additionalContext).toContain("patch_diagram");
  });
  it("is silent when the only .drawio file is too deep or in a skipped folder", () => {
    const cwd = tmp();
    mkdirSync(join(cwd, "a", "b", "c", "d"), { recursive: true });
    writeFileSync(join(cwd, "a", "b", "c", "d", "deep.drawio"), "<mxfile/>");
    mkdirSync(join(cwd, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(cwd, "node_modules", "pkg", "x.drawio"), "<mxfile/>");
    mkdirSync(join(cwd, ".git"));
    writeFileSync(join(cwd, ".git", "x.drawio"), "<mxfile/>");
    expect(run("session-start", { cwd }).raw).toBe("");
  });
  it("is silent in an unrelated dir", () => {
    const cwd = tmp();
    writeFileSync(join(cwd, "a.txt"), "x");
    const r = run("session-start", { cwd });
    expect(r.code).toBe(0);
    expect(r.raw).toBe("");
  });
});

describe("PreToolUse", () => {
  const deny = (r: ReturnType<typeof run>) => {
    expect(r.code).toBe(0);
    expect(r.out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(r.out.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(r.out.hookSpecificOutput.permissionDecisionReason).toMatch(/patch_diagram.*creates the file/);
    expect(r.out.hookSpecificOutput.permissionDecisionReason).not.toContain("create_diagram");
  };
  const pass = (r: ReturnType<typeof run>) => {
    expect(r.code).toBe(0);
    expect(r.raw).toBe("");
  };
  const bash = (command: string) => run("pre-tool-use", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });

  it("denies Write and Edit on .drawio", () => {
    deny(run("pre-tool-use", { tool_name: "Write", tool_input: { file_path: "/p/a.drawio", content: "x" } }));
    deny(run("pre-tool-use", { tool_name: "Edit", tool_input: { file_path: "/p/a.drawio", old_string: "a", new_string: "b" } }));
  });
  it("allows Write on other files", () => {
    pass(run("pre-tool-use", { tool_name: "Write", tool_input: { file_path: "/p/a.ts", content: "x" } }));
    pass(run("pre-tool-use", { tool_name: "Write", tool_input: { file_path: "/p/a.drawio.md", content: "x" } }));
  });

  it.each([
    'echo "<mxfile/>" > a.drawio',
    "echo x >> docs/flow.drawio",
    "cat in.xml > '/p/my flow.drawio'",
    "echo x>a.drawio",
    "printf x | tee a.drawio",
    "tee -a a.drawio < in.xml",
    "sed -i 's/a/b/' a.drawio",
    "sed -i.bak 's/a/b/' a.drawio",
    "sed --in-place -e 's/a/b/' a.drawio",
    "cp template.xml a.drawio",
    "mv /tmp/out.xml a.drawio",
    "cd d && echo x > a.drawio",
  ])("denies Bash write: %s", (c) => deny(bash(c)));

  it.each([
    "cat a.drawio",
    "ls *.drawio",
    "grep mxCell a.drawio > found.txt",
    "cp a.drawio backup.txt",
    "mv a.drawio b.xml",
    "sed 's/a/b/' a.drawio",
    "sed -n '1,5p' a.drawio",
    "wc -l a.drawio | tee count.txt",
    "echo hi > out.txt",
    "npm test",
    "diff a.drawio b.drawio 2>&1",
  ])("allows Bash: %s", (c) => pass(bash(c)));
});

describe("PreToolUse Bash: script and tool writes", () => {
  const verdict = (command: string) =>
    run("pre-tool-use", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }).out?.hookSpecificOutput?.permissionDecision ?? "allow";

  it.each([
    `python3 -c "open('a.drawio','w').write('<mxfile/>')"`,
    `python -c 'open("docs/a.drawio", "a").write(x)'`,
    `python3 -c "open('a.drawio', mode='w').write('x')"`,
    `python3 -c "from pathlib import Path; Path('a.drawio').write_text('x')"`,
    "python3 - <<'EOF'\nwith open('a.drawio', 'w') as f:\n    f.write('x')\nEOF",
    "perl -i -pe 's/a/b/' a.drawio",
    "perl -pi.bak -e 's/a/b/' a.drawio",
    `ruby -e "File.write('a.drawio', 'x')"`,
    `ruby -e "File.open('a.drawio', 'w') { |f| f << 'x' }"`,
    `node -e "require('fs').writeFileSync('a.drawio','x')"`,
    `node -e "require('fs').appendFileSync('a.drawio','x')"`,
    "dd if=in.xml of=a.drawio",
    "dd of=/p/a.drawio bs=1k < in.xml",
    "rsync -a build/out.xml a.drawio",
    "rsync -av src/ user@host:/x/a.drawio",
    "install -m 644 in.xml a.drawio",
    "truncate -s 0 a.drawio",
    "echo x >| a.drawio",
    "cat in.xml >| docs/a.drawio",
  ])("denies: %s", (c) => expect(verdict(c)).toBe("deny"));

  it.each([
    `python3 -c "print(open('a.drawio').read())"`,
    `python3 -c "open('a.drawio','r').read()"`,
    `python3 -c "open('out.txt','w').write(open('a.drawio').read())"`,
    `python3 -c "from pathlib import Path; print(Path('a.drawio').read_text())"`,
    "python3 script.py --check",
    "perl -i -pe 's/a/b/' a.txt",
    "perl -ne 'print if /mxCell/' a.drawio",
    `ruby -e "puts File.read('a.drawio')"`,
    `ruby -e "File.write('out.txt', 'x')"`,
    `node -e "console.log(require('fs').readFileSync('a.drawio','utf8').length)"`,
    `node -e "require('fs').writeFileSync('out.json','x')"`,
    "node scripts/build.js && ls node_modules",
    "dd if=a.drawio of=backup.bin",
    "dd if=/dev/zero of=disk.img bs=1k count=1",
    "rsync -a a.drawio backup/",
    "rsync -a src/ dest/",
    "install -m 755 tool /usr/local/bin/tool",
    "truncate -s 0 app.log",
    "echo x >| out.txt",
    "cat a.drawio | head -5",
    "echo a || echo b > out.txt",
  ])("allows: %s", (c) => expect(verdict(c)).toBe("allow"));
});

describe("PreToolUse: more tools and commands (G1)", () => {
  const preV = (input: object) => run("pre-tool-use", input).out?.hookSpecificOutput?.permissionDecision ?? "allow";
  const verdict = (command: string) => preV({ tool_name: "Bash", tool_input: { command } });

  it("hooks.json matches Write, Edit, MultiEdit, NotebookEdit and Bash", () => {
    const cfg = JSON.parse(readFileSync(join(__dirname, "..", "hooks", "hooks.json"), "utf8"));
    const matcher: string = cfg.hooks.PreToolUse[0].matcher;
    for (const t of ["Write", "Edit", "MultiEdit", "NotebookEdit", "Bash"]) expect(new RegExp(`^(?:${matcher})$`).test(t), t).toBe(true);
    expect(new RegExp(`^(?:${matcher})$`).test("Read")).toBe(false);
  });
  it("denies MultiEdit and NotebookEdit on .drawio, allows other paths", () => {
    expect(preV({ tool_name: "MultiEdit", tool_input: { file_path: "/p/a.drawio", edits: [] } })).toBe("deny");
    expect(preV({ tool_name: "MultiEdit", tool_input: { file_path: "/p/a.ts", edits: [] } })).toBe("allow");
    expect(preV({ tool_name: "NotebookEdit", tool_input: { notebook_path: "/p/a.drawio", new_source: "x" } })).toBe("deny");
    expect(preV({ tool_name: "NotebookEdit", tool_input: { notebook_path: "/p/n.ipynb", new_source: "x" } })).toBe("allow");
  });
  it.each([
    "curl -o a.drawio https://x.test/a.xml",
    "curl -sSo a.drawio https://x.test/a.xml",
    "curl -oa.drawio https://x.test/a.xml",
    "curl --output docs/a.drawio https://x.test/a.xml",
    "curl --output=a.drawio https://x.test/a.xml",
    "curl -fsSL https://x.test/a.xml -o '/p/a.drawio'",
    "wget -O a.drawio https://x.test/a.xml",
    "wget -qO a.drawio https://x.test/a.xml",
    "wget -Oa.drawio https://x.test/a.xml",
    "wget --output-document=a.drawio https://x.test/a.xml",
    "wget --output-document a.drawio https://x.test/a.xml",
    "awk -i inplace '{gsub(/a/,\"b\")}1' a.drawio",
    "gawk -i inplace '{print}' a.drawio",
  ])("denies: %s", (c) => expect(verdict(c)).toBe("deny"));
  it.each([
    "curl -o a.xml https://x.test/a.xml",
    "curl https://x.test/a.drawio",
    "curl https://x.test/a.xml | grep mxCell",
    "wget -O a.xml https://x.test/a.xml",
    "wget -O - https://x.test/a.drawio",
    "awk '{print}' a.drawio",
    "awk -i inplace '{print}' notes.txt",
    "git checkout -- a.drawio",
    "git checkout HEAD~1 -- docs/a.drawio",
    "git restore a.drawio",
    "git restore --source=HEAD~1 a.drawio",
  ])("allows: %s", (c) => expect(verdict(c)).toBe("allow"));
});

describe("plugin layout", () => {
  const root = join(__dirname, "..");
  it("hooks.json registers only PreToolUse and SessionStart", () => {
    const cfg = JSON.parse(readFileSync(join(root, "hooks", "hooks.json"), "utf8"));
    expect(Object.keys(cfg.hooks).sort()).toEqual(["PreToolUse", "SessionStart"]);
  });
  it("has no quality hooks and no import of packages/lint", () => {
    for (const f of ["post-tool-use.mjs", "stop.mjs", "session.mjs"]) expect(existsSync(join(root, "hooks", f)), f).toBe(false);
    for (const f of ["pre-tool-use.mjs", "session-start.mjs"]) expect(readFileSync(join(root, "hooks", f), "utf8")).not.toMatch(/lint/i);
  });
  const frontmatter = (file: string) => {
    const m = readFileSync(join(root, file), "utf8").match(/^---\n([\s\S]*?)\n---\n/);
    expect(m, `${file} frontmatter`).not.toBeNull();
    return Object.fromEntries(m![1].split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
  };
  it.each([
    ["skills/diagramming/SKILL.md", "diagramming"],
    ["skills/review/SKILL.md", "review"],
    ["agents/diagram-reviewer.md", "diagram-reviewer"],
  ])("%s has valid frontmatter", (file, name) => {
    const fm = frontmatter(file);
    expect(fm.name).toBe(name);
    expect(fm.description.length).toBeGreaterThan(20);
  });
  it.each(["architecture", "aws", "c4", "class", "erd", "flowchart", "sequence", "swimlane"])("kinds/%s.md exists", (k) => {
    expect(existsSync(join(root, "skills", "diagramming", "kinds", `${k}.md`))).toBe(true);
  });
  it("skills and agents never mention lint or check_diagram", () => {
    for (const f of ["skills/diagramming/SKILL.md", "skills/diagramming/layout.md", "skills/diagramming/checklist.md", "skills/review/SKILL.md", "agents/diagram-reviewer.md"])
      expect(readFileSync(join(root, f), "utf8"), f).not.toMatch(/lint|check_diagram/i);
  });
  it("reviewer agent is read-only", () => {
    const tools = frontmatter("agents/diagram-reviewer.md").tools;
    expect(tools).toContain("get_diagram");
    expect(tools).toContain("screenshot");
    expect(tools).not.toMatch(/patch_diagram|Write|Edit|add_note/);
  });
});
