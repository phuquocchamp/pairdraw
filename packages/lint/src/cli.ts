import { lintFile } from "./index.ts";
import type { Issue } from "./index.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const files = args.filter((a) => a !== "--json");
if (!files.length) {
  console.error("usage: node packages/lint/src/cli.ts <files...> [--json]");
  process.exit(2);
}

const results: { file: string; issues: Issue[] }[] = [];
for (const file of files) {
  try {
    results.push({ file, issues: await lintFile(file) });
  } catch (e) {
    results.push({
      file,
      issues: [{ rule: "L0.invalid-xml", severity: "error", ids: [], message: `Cannot read file: ${e instanceof Error ? e.message : String(e)}` }],
    });
  }
}

const hasError = results.some((r) => r.issues.some((i) => i.severity === "error"));
if (json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  let errors = 0;
  let warnings = 0;
  for (const { file, issues } of results) {
    if (!issues.length) console.log(`${file}: ok`);
    for (const i of issues) {
      if (i.severity === "error") errors++;
      else warnings++;
      const where = [i.page ? `page "${i.page}"` : "", i.ids.length ? `ids ${i.ids.join(",")}` : ""].filter(Boolean).join(", ");
      console.log(`${file}: ${i.severity} ${i.rule}${where ? ` (${where})` : ""}: ${i.message}`);
      if (i.hint) console.log(`    fix: ${i.hint}`);
    }
  }
  console.log(`\n${errors} error(s), ${warnings} warning(s) in ${files.length} file(s)`);
}
process.exit(hasError ? 1 : 0);
