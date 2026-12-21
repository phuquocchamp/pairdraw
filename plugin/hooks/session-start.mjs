import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const cwd = input.cwd || process.cwd();

const hasDrawio = readdirSync(cwd).some((f) => f.endsWith(".drawio"));
// .diagent: the project folder name before the rename to Pairdraw
if (!hasDrawio && !existsSync(join(cwd, ".pairdraw")) && !existsSync(join(cwd, ".diagent"))) process.exit(0);

const rules = [
  "Pairdraw rules for .drawio files:",
  "- Never edit .drawio XML directly (Write, Edit, sed, redirection, tee, cp, mv are refused by a guard).",
  "- Create or change a diagram with patch_diagram (ops, not XML); on a new path it creates the file.",
  "- Add, rename, remove, duplicate or reorder pages (the tabs) with edit_pages, then pass the page id to patch_diagram.",
  "- Read a diagram with get_diagram: you get a compact spec, not XML. get_selection gives the cells the user selected in the editor; get_requests gives what they asked on the canvas.",
  "- For vendor icons (AWS, Azure, GCP, Kubernetes...), use search_shapes and pass its style and size to addNode.",
  "- Give every node a stable, meaningful id; ids are reused as mxCell ids.",
  "- Work in small patch batches and use the layout op instead of hand-tuned coordinates.",
  "- Do not move pinned cells (style pairdrawPinned); use the pin op to protect hand-placed cells.",
  "- Before reporting a diagram as done, run the self-check loop of the diagramming skill: screenshot, get_diagram, walk the checklist, fix.",
  "- Use add_note to tell the user what changed or what needs their decision.",
  "- Use the diagramming skill for the workflow and the review skill for a second opinion.",
];
process.stdout.write(
  JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: rules.join("\n") } }),
);
