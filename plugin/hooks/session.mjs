import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Session file: {touched: string[] (absolute paths), issues: [{file, ...Issue}] (latest errors)}.
export function sessionFile(input) {
  if (process.env.DIAGENT_STATE) return process.env.DIAGENT_STATE;
  return join(input.cwd || process.cwd(), ".diagent", "run", `session-${input.session_id}.json`);
}

export function readSession(input) {
  const f = sessionFile(input);
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
}

// issues === null means the tool result carried no issue list: keep the previous ones.
export function recordTouch(input, file, issues) {
  if (!input.session_id && !process.env.DIAGENT_STATE) return;
  const abs = resolve(input.cwd || process.cwd(), file);
  const f = sessionFile(input);
  const state = readSession(input) ?? { touched: [], issues: [] };
  if (!state.touched.includes(abs)) state.touched.push(abs);
  if (issues) {
    const errors = issues.filter((i) => i.severity === "error").map((i) => ({ file: abs, ...i }));
    state.issues = [...(state.issues || []).filter((i) => i.file !== abs), ...errors];
  }
  mkdirSync(dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, f);
}
