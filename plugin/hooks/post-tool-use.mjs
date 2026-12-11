import { readFileSync } from "node:fs";
import { recordTouch } from "./session.mjs";

const input = JSON.parse(readFileSync(0, "utf8") || "{}");

// The tool_response shape for MCP tools is not documented: accept a string, a content-block
// array, or an object with content or structuredContent.
function resultJson(r) {
  if (r && typeof r === "object" && !Array.isArray(r) && r.structuredContent) return r.structuredContent;
  const blocks = Array.isArray(r) ? r : r && Array.isArray(r.content) ? r.content : null;
  const text = blocks ? blocks.filter((b) => b.type === "text").map((b) => b.text).join("") : r;
  try {
    return typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    return null;
  }
}

// patch_diagram returns { issues: [...] }, check_diagram returns the bare issue array.
const result = resultJson(input.tool_response);
const issues = Array.isArray(result) ? result : result?.issues;
// Session tracking does not depend on the MCP proxy knowing the Claude session id.
if (typeof input.tool_input?.file === "string") recordTouch(input, input.tool_input.file, Array.isArray(issues) ? issues : null);
if (!Array.isArray(issues)) process.exit(0);

const fmt = (i) =>
  `- [${i.rule}] ${i.message} (ids: ${(i.ids || []).join(", ") || "none"})${i.hint ? ` Hint: ${i.hint}` : ""}`;
const errors = issues.filter((i) => i.severity === "error");
const warnings = issues.filter((i) => i.severity === "warning");

if (errors.length) {
  const reason =
    `Diagram lint found ${errors.length} error(s). Fix them with patch_diagram before continuing:\n` +
    errors.map(fmt).join("\n") +
    (warnings.length ? `\nWarnings:\n${warnings.map(fmt).join("\n")}` : "");
  process.stdout.write(JSON.stringify({ decision: "block", reason }));
} else if (warnings.length) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `Diagram lint warnings:\n${warnings.map(fmt).join("\n")}`,
      },
    }),
  );
}
