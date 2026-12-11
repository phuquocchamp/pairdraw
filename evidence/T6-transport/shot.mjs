import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
const dir = import.meta.dirname;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const page = (title, body) => `<!doctype html><meta charset=utf-8><body style="margin:0;background:#0d1117;color:#e6edf3;font:13px/1.45 ui-monospace,Menlo,monospace"><div style="padding:20px 28px;width:1000px"><h2 style="font:600 18px system-ui;color:#58a6ff;margin:0 0 12px">${title}</h2><pre style="margin:0;white-space:pre-wrap">${esc(body)}</pre></div>`;
const jobs = [
  ["01-transport-tests", "T6 transport tests (vitest, verbose)", readFileSync(dir + "/test-daemon.txt", "utf8") + "\n" + readFileSync(dir + "/test-mcp.txt", "utf8")],
  ["02-mcp-demo", "T6 demo: two MCP clients, one daemon, dangling-edge issue", readFileSync(dir + "/demo-output.txt", "utf8")],
];
const b = await chromium.launch({ channel: "chrome" });
for (const [name, t, body] of jobs) {
  writeFileSync(`${dir}/${name}.html`, page(t, body));
  const p = await b.newPage({ viewport: { width: 1050, height: 400 } });
  await p.goto(`file://${dir}/${name}.html`);
  await p.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}
await b.close();
