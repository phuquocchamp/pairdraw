import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const cwd = input.cwd || process.cwd();

const hasDrawio = readdirSync(cwd).some((f) => f.endsWith(".drawio"));
if (!hasDrawio && !existsSync(join(cwd, ".diagent"))) process.exit(0);

const rules = [
  "Diagent rules for .drawio files:",
  "- Never edit .drawio XML directly (Write, Edit, sed, redirection, tee, cp, mv are blocked).",
  "- Create or change a diagram with patch_diagram (ops, not XML); on a new path it creates the file.",
  "- Read a diagram with get_diagram: you get a compact spec, not XML.",
  "- Give every node a stable, meaningful id; ids are reused as mxCell ids.",
  "- After each patch read the returned issues. Severity error must be fixed before you finish.",
  "- Warnings: fix them or say why they are acceptable.",
  "- Do not move pinned cells (style diagentPinned); use the pin op to protect hand-placed cells.",
  "- Prefer the layout op over hand-tuned coordinates.",
  "- Take a screenshot and run check_diagram before reporting a diagram as done.",
  "- Use the diagramming skill for the workflow and the review skill for a second opinion.",
];
process.stdout.write(
  JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: rules.join("\n") } }),
);
