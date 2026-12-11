import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const hook = (name: string) => join(__dirname, "..", "hooks", `${name}.mjs`);
const BASE = "/private/tmp/claude-1574288596/s/612464129103/scratchpad/f4"; // short: unix socket paths are limited to ~104 chars
const FIXTURES = join(__dirname, "..", "..", "test", "fixtures", "lint");
mkdirSync(BASE, { recursive: true });

function run(name: string, input: unknown, env: Record<string, string> = {}) {
  const r = spawnSync("node", [hook(name)], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, DIAGENT_HOME: tmp(), ...env } });
  return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) : null, raw: r.stdout, err: r.stderr };
}

const tmp = () => mkdtempSync(join(BASE, "d-"));

// Async variant: a fake daemon in this process can only answer while the event loop runs.
function runAsync(name: string, input: unknown, env: Record<string, string>) {
  return new Promise<{ out: any; raw: string; ms: number }>((resolve) => {
    const t0 = Date.now();
    const c = spawn("node", [hook(name)], { env: { ...process.env, ...env } });
    let raw = "";
    c.stdout.on("data", (d) => (raw += d));
    c.on("close", () => resolve({ out: raw ? JSON.parse(raw) : null, raw, ms: Date.now() - t0 }));
    c.stdin.end(JSON.stringify(input));
  });
}
const errIssue = { rule: "L0.dangling-edge", severity: "error", ids: ["e1"], message: "Edge e1 has no target", hint: "Set target" };
const warnIssue = { rule: "L1.overlap", severity: "warning", ids: ["a", "b"], message: "a overlaps b" };
const mcpResult = (issues: unknown[]) => [{ type: "text", text: JSON.stringify({ ok: true, applied: 1, issues }) }];
const post = (tool_response: unknown) => ({
  hook_event_name: "PostToolUse",
  tool_name: "mcp__plugin_diagent_diagent__patch_diagram",
  tool_input: {},
  tool_response,
});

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
  it("injects rules when cwd has .diagent/", () => {
    const cwd = tmp();
    mkdirSync(join(cwd, ".diagent"));
    expect(run("session-start", { cwd }).out.hookSpecificOutput.additionalContext).toMatch(/patch_diagram.*creates the file/);
    expect(run("session-start", { cwd }).out.hookSpecificOutput.additionalContext).not.toContain("create_diagram");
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

describe("PostToolUse", () => {
  it("blocks with reason listing errors (content-block array)", () => {
    const r = run("post-tool-use", post(mcpResult([errIssue, warnIssue])));
    expect(r.code).toBe(0);
    expect(r.out.decision).toBe("block");
    expect(r.out.reason).toContain("L0.dangling-edge");
    expect(r.out.reason).toContain("Edge e1 has no target");
    expect(r.out.reason).toContain("L1.overlap");
  });
  it("accepts { content: [...] } and raw JSON string shapes", () => {
    expect(run("post-tool-use", post({ content: mcpResult([errIssue]) })).out.decision).toBe("block");
    expect(run("post-tool-use", post(JSON.stringify({ issues: [errIssue] }))).out.decision).toBe("block");
  });
  it("sends warnings only via additionalContext", () => {
    const r = run("post-tool-use", post(mcpResult([warnIssue])));
    expect(r.out.decision).toBeUndefined();
    expect(r.out.hookSpecificOutput.hookEventName).toBe("PostToolUse");
    expect(r.out.hookSpecificOutput.additionalContext).toContain("a overlaps b");
  });
  it("check_diagram returns a bare issue array: errors block and warnings go to context", () => {
    const r = run("post-tool-use", { ...post([{ type: "text", text: JSON.stringify([errIssue, warnIssue]) }]), tool_name: "mcp__plugin_diagent_diagent__check_diagram" });
    expect(r.out.decision).toBe("block");
    expect(r.out.reason).toContain("L0.dangling-edge");
    const w = run("post-tool-use", post([{ type: "text", text: JSON.stringify([warnIssue]) }]));
    expect(w.out.hookSpecificOutput.additionalContext).toContain("a overlaps b");
    expect(run("post-tool-use", post([{ type: "text", text: "[]" }])).raw).toBe("");
  });
  it("is silent with no issues or unparsable output", () => {
    expect(run("post-tool-use", post(mcpResult([]))).raw).toBe("");
    expect(run("post-tool-use", post("not json")).raw).toBe("");
  });
});

// A project dir holding a copy of a lint fixture.
function project(fixture: string, name = "a.drawio") {
  const cwd = tmp();
  copyFileSync(join(FIXTURES, fixture), join(cwd, name));
  return cwd;
}
const sessionPath = (cwd: string, id: string) => join(cwd, ".diagent", "run", `session-${id}.json`);
const readState = (cwd: string, id: string) => JSON.parse(readFileSync(sessionPath(cwd, id), "utf8"));

describe("session recording (PostToolUse)", () => {
  it("records the touched file and latest errors, creating dirs", () => {
    const cwd = tmp();
    const input = { ...post(mcpResult([errIssue, warnIssue])), cwd, session_id: "s1", tool_input: { file: "a.drawio" } };
    expect(run("post-tool-use", input).out.decision).toBe("block");
    const st = readState(cwd, "s1");
    expect(st.touched).toEqual([join(cwd, "a.drawio")]);
    expect(st.issues).toHaveLength(1); // errors only
    expect(st.issues[0]).toMatchObject({ file: join(cwd, "a.drawio"), rule: "L0.dangling-edge" });
  });
  it("replaces the issues of a file on the next call and keeps other files", () => {
    const cwd = tmp();
    const call = (file: string, issues: unknown[]) =>
      run("post-tool-use", { ...post(mcpResult(issues)), cwd, session_id: "s2", tool_input: { file } });
    call("a.drawio", [errIssue]);
    call("b.drawio", [errIssue]);
    call("a.drawio", []); // a fixed
    const st = readState(cwd, "s2");
    expect(st.touched).toEqual([join(cwd, "a.drawio"), join(cwd, "b.drawio")]);
    expect(st.issues.map((i: any) => i.file)).toEqual([join(cwd, "b.drawio")]);
  });
  it("records the errors of a bare issue array (check_diagram)", () => {
    const cwd = tmp();
    const input = { ...post([{ type: "text", text: JSON.stringify([errIssue, warnIssue]) }]), cwd, session_id: "s4", tool_input: { file: "a.drawio" } };
    run("post-tool-use", input);
    const st = readState(cwd, "s4");
    expect(st.issues).toHaveLength(1);
    expect(st.issues[0]).toMatchObject({ file: join(cwd, "a.drawio"), rule: "L0.dangling-edge" });
    run("post-tool-use", { ...input, tool_response: [{ type: "text", text: "[]" }] }); // fixed
    expect(readState(cwd, "s4").issues).toEqual([]);
  });
  it("records nothing without tool_input.file", () => {
    const cwd = tmp();
    run("post-tool-use", { ...post(mcpResult([errIssue])), cwd, session_id: "s3", tool_input: {} });
    expect(existsSync(sessionPath(cwd, "s3"))).toBe(false);
  });
});

describe("Stop", () => {
  const touchedSession = (cwd: string, id: string, files: string[]) => {
    mkdirSync(join(cwd, ".diagent", "run"), { recursive: true });
    writeFileSync(sessionPath(cwd, id), JSON.stringify({ touched: files, issues: [] }));
  };
  const stop = (cwd: string, id: string, extra: Record<string, unknown> = {}, env: Record<string, string> = {}) =>
    run("stop", { hook_event_name: "Stop", cwd, session_id: id, ...extra }, env);

  it("allows when there is no session file", () => {
    expect(stop(tmp(), "none").raw).toBe("");
  });
  it("daemon down: L0 fallback blocks on errors, listing them per file", () => {
    const cwd = project("dangling-edge.drawio");
    touchedSession(cwd, "s1", ["a.drawio"]);
    const r = stop(cwd, "s1");
    expect(r.out.decision).toBe("block");
    expect(r.out.reason).toContain(join(cwd, "a.drawio"));
    expect(r.out.reason).toContain("L0.dangling-edge");
  });
  it("daemon down: allows a valid diagram and skips a missing file", () => {
    const cwd = project("valid.drawio");
    touchedSession(cwd, "s2", ["a.drawio", "gone.drawio"]);
    expect(stop(cwd, "s2").raw).toBe("");
  });
  it("respects stop_hook_active", () => {
    const cwd = project("dangling-edge.drawio");
    touchedSession(cwd, "s3", ["a.drawio"]);
    expect(stop(cwd, "s3", { stop_hook_active: true }).raw).toBe("");
  });

  describe("fake daemon socket", () => {
    let server: Server | undefined;
    afterEach(() => void server?.close());
    // Answers `lint` calls with `answer(file)`; records requests.
    const fakeDaemon = (home: string, answer: (file: string) => unknown, requests: any[] = []) => {
      mkdirSync(join(home, "run"), { recursive: true });
      server = createServer((c) => {
        let buf = "";
        c.on("data", (d) => {
          buf += d;
          let nl;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const m = JSON.parse(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
            requests.push(m);
            c.write(JSON.stringify({ id: m.id, result: answer(m.params.file) }) + "\n");
          }
        });
      }).listen(join(home, "run", "daemon.sock"));
      return new Promise<void>((r) => server!.on("listening", () => r()));
    };

    it("uses the daemon answer (not L0) and blocks on its errors", async () => {
      const home = tmp();
      const cwd = project("valid.drawio"); // L0 would say fine; the daemon knows better
      touchedSession(cwd, "d1", ["a.drawio"]);
      const requests: any[] = [];
      await fakeDaemon(home, () => [{ rule: "L2.flow", severity: "error", ids: ["n1"], message: "no end node" }], requests);
      const r = await runAsync("stop", { cwd, session_id: "d1" }, { DIAGENT_HOME: home });
      expect(r.out.decision).toBe("block");
      expect(r.out.reason).toContain("L2.flow");
      expect(requests[0]).toMatchObject({ method: "lint", params: { file: join(cwd, "a.drawio"), session: "d1" } });
    });
    it("allows when the daemon reports only warnings", async () => {
      const home = tmp();
      const cwd = project("dangling-edge.drawio"); // L0 would block; the daemon is authoritative
      touchedSession(cwd, "d2", ["a.drawio"]);
      await fakeDaemon(home, () => [warnIssue]);
      const r = await runAsync("stop", { cwd, session_id: "d2" }, { DIAGENT_HOME: home });
      expect(r.raw).toBe("");
    });
    it("a daemon that answers late (slower than the old 5 s budget) is still used", async () => {
      const home = tmp();
      const cwd = project("valid.drawio");
      touchedSession(cwd, "late", ["a.drawio"]);
      mkdirSync(join(home, "run"), { recursive: true });
      server = createServer((c) => {
        let buf = "";
        c.on("data", (d) => {
          buf += d;
          if (!buf.includes("\n")) return;
          const m = JSON.parse(buf.slice(0, buf.indexOf("\n")));
          setTimeout(() => c.write(JSON.stringify({ id: m.id, result: [{ rule: "L2.slow", severity: "error", ids: [], message: "slow lint" }] }) + "\n"), 5500);
        });
      }).listen(join(home, "run", "daemon.sock"));
      await new Promise<void>((r) => server!.on("listening", () => r()));
      const r = await runAsync("stop", { cwd, session_id: "late" }, { DIAGENT_HOME: home });
      expect(r.out.decision).toBe("block");
      expect(r.out.reason).toContain("L2.slow");
      expect(r.ms).toBeGreaterThan(5000);
    }, 20_000);
    it("a socket that accepts but never answers: falls back or exits within the budget", async () => {
      const home = tmp();
      const cwd = project("dangling-edge.drawio");
      touchedSession(cwd, "d3", ["a.drawio"]);
      mkdirSync(join(home, "run"), { recursive: true });
      server = createServer(() => {}).listen(join(home, "run", "daemon.sock"));
      await new Promise<void>((r) => server!.on("listening", () => r()));
      const r = await runAsync("stop", { cwd, session_id: "d3" }, { DIAGENT_HOME: home, DIAGENT_STOP_BUDGET_MS: "2000" });
      expect(r.ms).toBeLessThan(4000);
      expect(r.out.decision).toBe("block"); // L0 fallback caught the error
    }, 10_000);
  });

  it("lint unavailable for a touched file: allows the stop but tells the user (systemMessage), no silent pass", () => {
    const cwd = tmp();
    mkdirSync(join(cwd, "a.drawio")); // exists, but cannot be read as a file: L0 fails and there is no daemon
    touchedSession(cwd, "un", ["a.drawio"]);
    const r = stop(cwd, "un");
    expect(r.out.decision).toBeUndefined();
    expect(r.out.systemMessage).toContain("could not check");
    expect(r.out.systemMessage).toContain(join(cwd, "a.drawio"));
  });
  it("a checked file still blocks while an unchecked one is reported in the same answer", () => {
    const cwd = project("dangling-edge.drawio");
    mkdirSync(join(cwd, "b.drawio"));
    touchedSession(cwd, "mix", ["a.drawio", "b.drawio"]);
    const r = stop(cwd, "mix");
    expect(r.out.decision).toBe("block");
    expect(r.out.reason).toContain("L0.dangling-edge");
    expect(r.out.systemMessage).toContain(join(cwd, "b.drawio"));
    expect(r.out.systemMessage).not.toContain(join(cwd, "a.drawio"));
  });
  it("the default budget is 20 s and the daemon call gets the budget minus a margin", () => {
    const src = readFileSync(hook("stop"), "utf8");
    expect(src).toMatch(/DIAGENT_STOP_BUDGET_MS\) \|\| 20_000/);
    expect(src).toMatch(/deadline - Date\.now\(\) - 500/);
  });
  it("stale socket path (file, nobody listening) does not hang and falls back to L0", () => {
    const home = tmp();
    mkdirSync(join(home, "run"), { recursive: true });
    writeFileSync(join(home, "run", "daemon.sock"), ""); // regular file standing in for a dead socket
    const cwd = project("dangling-edge.drawio");
    touchedSession(cwd, "st", ["a.drawio"]);
    const t0 = Date.now();
    const r = stop(cwd, "st", {}, { DIAGENT_HOME: home });
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(r.out.decision).toBe("block");
  });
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
