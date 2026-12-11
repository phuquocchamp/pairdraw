// Renders each failing L1 fixture as SVG in one HTML page and screenshots it with playwright-core.
// Run from repo root: node --experimental-strip-types evidence/F2-lint-l1/render.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { lintScene } from "../../packages/lint/src/index.ts";

const root = new URL("../../", import.meta.url).pathname;
const out = root + "evidence/F2-lint-l1/";
const names = ["overlap", "edge-through-node", "label-overflow", "label-overlap", "edge-crossings", "isolated-node", "low-contrast", "small-font"];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

function svg(name) {
  const scene = JSON.parse(readFileSync(root + "test/fixtures/lint-l1/" + name + ".json", "utf8"));
  const issues = lintScene(scene);
  const bad = new Set(issues.flatMap((i) => i.ids));
  const col = (id) => (bad.has(id) ? "#d00" : "#333");
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  const grow = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  let body = "";
  for (const c of scene.cells) {
    if (c.kind === "vertex") {
      const b = c.bounds; grow(b.x, b.y); grow(b.x + b.w, b.y + b.h);
      body += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${bad.has(c.id) ? "#fdd" : "#fff"}" fill-opacity=".7" stroke="${col(c.id)}" stroke-width="2"/>`;
      body += `<text x="${b.x + 3}" y="${b.y + 12}" font-size="11" fill="${col(c.id)}">${esc(c.id)}</text>`;
      if (c.labelBounds) { const l = c.labelBounds; grow(l.x, l.y); grow(l.x + l.w, l.y + l.h); body += `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="none" stroke="${col(c.id)}" stroke-dasharray="3 2"/>`; }
    } else {
      const pts = c.points.map((p) => { grow(p.x, p.y); return p.x + "," + p.y; }).join(" ");
      body += `<polyline points="${pts}" fill="none" stroke="${col(c.id)}" stroke-width="2"/>`;
      if (c.labelBounds) { const l = c.labelBounds; grow(l.x, l.y); grow(l.x + l.w, l.y + l.h); body += `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="none" stroke="${col(c.id)}" stroke-dasharray="3 2"/>`; }
    }
  }
  const pad = 20;
  const vb = `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`;
  const msg = issues.map((i) => `<div><b>${i.rule}</b> (${i.severity}) [${i.ids.join(", ")}] ${esc(i.message)}</div>`).join("");
  return `<figure><svg viewBox="${vb}" width="380" height="240">${body}</svg><figcaption><b>${name}</b>${msg}</figcaption></figure>`;
}

const html = `<!doctype html><meta charset="utf-8"><style>body{font:12px sans-serif;margin:12px;display:grid;grid-template-columns:repeat(4,400px);gap:12px}figure{margin:0;border:1px solid #ccc;padding:8px}svg{background:#fafafa}figcaption div{color:#d00}</style>${names.map(svg).join("")}`;
writeFileSync(out + "l1-fixtures.html", html);
const txt = readFileSync(out + "test-output.txt", "utf8");
writeFileSync(out + "l1-tests.html", `<!doctype html><meta charset="utf-8"><body style="margin:12px;background:#111"><pre style="color:#ddd;font:12px/1.35 Menlo,monospace">${esc(txt)}</pre>`);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1700, height: 600 } });
await page.goto("file://" + out + "l1-fixtures.html");
await page.screenshot({ path: out + "l1-fixtures.png", fullPage: true });
await page.setViewportSize({ width: 1100, height: 600 });
await page.goto("file://" + out + "l1-tests.html");
await page.screenshot({ path: out + "l1-tests.png", fullPage: true });
await browser.close();
