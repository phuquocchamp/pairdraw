import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const { tool_name: tool, tool_input: ti = {} } = input;

const isDrawio = (s) => /\.drawio$/i.test(s.replace(/^["']|["']$/g, ""));

// Write calls with an inline script: the script text contains ; and quotes, so these are
// checked on the whole command, not per segment.
const SCRIPT_WRITES = [
  // python: open(<x>.drawio, "w"|"a"|"x"|mode="w") or Path(<x>.drawio).write_text/write_bytes
  /\bpython3?\b[\s\S]*\bopen\(\s*[^()]*?\.drawio['"][^()]*?,\s*(?:mode\s*=\s*)?['"][wax]/i,
  /\bpython3?\b[\s\S]*\.drawio['"]\s*\)\s*\.write_(?:text|bytes)\(/i,
  // ruby: File.write / File.binwrite / File.open(<x>.drawio, "w")
  /\bruby\b[\s\S]*File\.(?:write|binwrite)\(\s*['"][^'"]*\.drawio/i,
  /\bruby\b[\s\S]*File\.open\(\s*['"][^'"]*\.drawio['"]\s*,\s*['"][wa]/i,
  // node: fs write functions with a .drawio path
  /\bnode\b[\s\S]*(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream)\(\s*['"`][^'"`]*\.drawio/i,
];

// Does a shell command write to a .drawio file? Heuristic, per command segment.
function bashWritesDrawio(command) {
  if (SCRIPT_WRITES.some((re) => re.test(command))) return true;
  // ">|" (noclobber override) would otherwise be split as a pipe
  for (const seg of command.replace(/>\|/g, ">").split(/&&|\|\||;|\||\n/)) {
    if (/>>?\s*(?:"[^"]*\.drawio"|'[^']*\.drawio'|[^\s"'<>|;&]*\.drawio)(\s|$)/i.test(seg)) return true;
    const tokens = seg.trim().split(/\s+/).filter(Boolean);
    while (tokens.length && (/^\w+=/.test(tokens[0]) || tokens[0] === "sudo")) tokens.shift();
    const [cmd, ...args] = tokens;
    if (!cmd) continue;
    if (cmd === "tee" && args.some(isDrawio)) return true;
    if (cmd === "sed" && args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a)) && args.some(isDrawio)) return true;
    if (cmd === "perl" && args.some((a) => /^-[a-zA-Z]*i/.test(a)) && args.some(isDrawio)) return true;
    if (cmd === "curl" && args.some((a, i) => /^(-[a-zA-Z]*o|--output)$/.test(a) ? isDrawio(args[i + 1] ?? "") : /^-[a-zA-Z]*o./.test(a) ? isDrawio(a.replace(/^-[a-zA-Z]*?o/, "")) : /^--output=/.test(a) && isDrawio(a.slice(9)))) return true;
    if (cmd === "wget" && args.some((a, i) => /^(-[a-zA-Z]*O|--output-document)$/.test(a) ? isDrawio(args[i + 1] ?? "") : /^-[a-zA-Z]*O./.test(a) ? isDrawio(a.replace(/^-[a-zA-Z]*?O/, "")) : /^--output-document=/.test(a) && isDrawio(a.slice(18)))) return true;
    if (["awk", "gawk"].includes(cmd) && args.some((a, i) => (a === "-i" && args[i + 1] === "inplace") || a === "-iinplace" || a === "--include=inplace") && args.some(isDrawio)) return true;
    if (cmd === "truncate" && args.some(isDrawio)) return true;
    if (cmd === "dd" && args.some((a) => a.startsWith("of=") && isDrawio(a.slice(3)))) return true;
    if (["cp", "mv", "install", "rsync"].includes(cmd) && args.length >= 2 && isDrawio(args[args.length - 1])) return true;
  }
  return false;
}

let hit = false;
if ((tool === "Write" || tool === "Edit" || tool === "MultiEdit") && typeof ti.file_path === "string") hit = isDrawio(ti.file_path);
else if (tool === "NotebookEdit" && typeof ti.notebook_path === "string") hit = isDrawio(ti.notebook_path);
else if (tool === "Bash" && typeof ti.command === "string") hit = bashWritesDrawio(ti.command);

if (hit) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Do not edit .drawio XML directly. Use the pairdraw MCP tools: patch_diagram to change a diagram; on a new path it creates the file.",
      },
    }),
  );
}
