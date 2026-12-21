import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { getWebapp } from "../../web/src/assets.ts";

// Templates of the New dialog: drawio's own files under <webapp>/templates, by id only (the tab never sends a path).
// thumb is the PNG drawio ships next to each template, served by the editor's static files.
export type Template = { id: string; name: string; file: string | null };
export const TEMPLATES: Template[] = [
  { id: "blank", name: "Blank diagram", file: null },
  { id: "flowchart", name: "Flowchart", file: "basic/flowchart.xml" },
  { id: "sequence", name: "Sequence", file: "basic/sequence.xml" },
  { id: "erd", name: "Entity relation", file: "basic/erd.xml" },
  { id: "classes", name: "Class diagram", file: "basic/classes.xml" },
  { id: "swimlanes", name: "Swimlanes", file: "basic/swimlanes.xml" },
  { id: "aws", name: "AWS architecture", file: "cloud/aws/aws_1.xml" },
  { id: "mindmap", name: "Mind map", file: "basic/mindmap.xml" },
];
export const templateList = () => TEMPLATES.map((t) => ({ id: t.id, name: t.name, thumb: t.file ? `/templates/${t.file.replace(/\.xml$/, ".png")}` : null }));

const BLANK = `<mxfile><diagram id="page-1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>\n`;

// drawio stores a compressed page as base64 of raw deflate of the URI-encoded XML. Pairdraw files are uncompressed.
function decompress(text: string): string {
  return decodeURIComponent(inflateRawSync(Buffer.from(text.trim(), "base64")).toString("latin1"));
}

export function templateXml(id: unknown): string {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`unknown template ${String(id)}`);
  if (!t.file) return BLANK;
  const raw = readFileSync(join(getWebapp(), "templates", t.file), "utf8");
  const pages = raw.replace(/<diagram([^>]*)>([^<]+)<\/diagram>/g, (_m, attrs: string, body: string) => `<diagram${attrs}>${decompress(body)}</diagram>`);
  return pages.replace(/<mxfile[^>]*>/, "<mxfile>") + "\n";
}
