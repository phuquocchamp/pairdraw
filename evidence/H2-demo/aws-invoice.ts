// Draws the invoice processing architecture with drawio AWS4 icons through the Diagent MCP server.
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const file = process.argv[2];
if (!existsSync(file)) writeFileSync(file, '<mxfile><diagram id="p1" name="Invoice pipeline"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>');

const abs: Record<string, { x: number; y: number }> = {};
const ops: any[] = [];
const node = (id: string, label: string, x: number, y: number, w: number, h: number, style: Record<string, string>, parent?: string, shape = "rect") => {
  abs[id] = { x, y };
  const p = parent ? abs[parent] : { x: 0, y: 0 };
  ops.push({ op: "addNode", id, label, shape, parent, geometry: { x: x - p.x, y: y - p.y, w, h }, style });
};
const ICON = { sketch: "0", outlineConnect: "0", fontColor: "#232F3E", gradientColor: "none", strokeColor: "#ffffff", dashed: "0", verticalLabelPosition: "bottom", verticalAlign: "top", align: "center", html: "1", fontSize: "11", aspect: "fixed", whiteSpace: "wrap", labelWidth: "120", labelBackgroundColor: "#ffffff", shape: "mxgraph.aws4.resourceIcon" };
const C = { compute: "#ED7100", storage: "#7AA116", db: "#C925D1", integ: "#E7157B", ml: "#01A88D", analytics: "#8C4FFF", migrate: "#7AA116" };
const icon = (id: string, label: string, res: string, color: string, x: number, y: number, parent: string) =>
  node(id, label, x, y, 56, 56, { ...ICON, fillColor: color, resIcon: `mxgraph.aws4.${res}` }, parent);
const column = (id: string, label: string, x: number, y: number, w: number, h: number, parent: string) =>
  node(id, label, x, y, w, h, { fillColor: "none", strokeColor: "#879196", verticalAlign: "top", fontStyle: "1", fontSize: "14", container: "1", collapsible: "0" }, parent);
const lane = (id: string, label: string, x: number, y: number, w: number, h: number, parent: string) =>
  node(id, label, x, y, w, h, { fillColor: "none", strokeColor: "#879196", verticalAlign: "bottom", align: "left", spacingLeft: "26", spacingBottom: "4", fontSize: "11", container: "1", collapsible: "0" }, parent);
let n = 0;
const badge = (num: number, x: number, y: number, parent: string) =>
  node(`badge${num}`, String(num), x, y, 26, 26, { fillColor: "#000000", strokeColor: "none", fontColor: "#ffffff", fontStyle: "1", fontSize: "13" }, parent, "ellipse");
// port: [exitX, exitY, entryX, entryY]; undefined parts are left to the router
const edge = (source: string, target: string, label?: string, port?: (number | undefined)[]) => {
  const st: Record<string, string> = { strokeColor: "#879196", endArrow: "block", endSize: "4", fontSize: "10", labelBackgroundColor: "#ffffff" };
  ["exitX", "exitY", "entryX", "entryY"].forEach((k, i) => { if (port?.[i] != null) st[k] = String(port[i]); });
  ops.push({ op: "addEdge", id: `e${++n}`, source, target, label, style: st });
};
const L = 0, R = 1, T = 0, B = 1;

// Boundaries
node("src", "Source Data", 0, 0, 240, 800, { shape: "mxgraph.aws4.group", grIcon: "mxgraph.aws4.group_corporate_data_center", strokeColor: "#232F3E", fillColor: "none", verticalAlign: "top", align: "left", spacingLeft: "30", fontColor: "#232F3E", fontStyle: "1", fontSize: "14", container: "1", collapsible: "0" });
node("cloud", "AWS Cloud", 260, 0, 1420, 800, { shape: "mxgraph.aws4.group", grIcon: "mxgraph.aws4.group_aws_cloud_alt", strokeColor: "#232F3E", fillColor: "none", verticalAlign: "top", align: "left", spacingLeft: "30", fontColor: "#232F3E", fontStyle: "1", fontSize: "14", container: "1", collapsible: "0" });
column("ingest", "Data Ingestion", 330, 50, 270, 730, "cloud");
column("lake", "Scalable Data Lake", 620, 50, 170, 730, "cloud");
column("transform", "Transformation/Business Logic", 810, 50, 640, 730, "cloud");
column("report", "Reporting & Visualization", 1470, 50, 190, 730, "cloud");
lane("lane1", "Validation & Data Extraction", 940, 120, 160, 530, "transform");
lane("lane2", "Business Logic", 1250, 120, 170, 530, "transform");

// Source data
node("srcloc", "Source Location\n\nPDF", 30, 140, 180, 140, { fillColor: "#ffffff", strokeColor: "#232F3E", verticalAlign: "top", fontStyle: "1" }, "src");
node("email", "Bill from Utility Provider", 86, 470, 64, 42, { ...ICON, shape: "mxgraph.aws4.email_2", fillColor: "#DD344C", strokeColor: "none", aspect: "fixed" }, "src");
node("tariff", "Tariff Upload\n\nXLS / CSV / XML", 30, 610, 180, 130, { fillColor: "#ffffff", strokeColor: "#232F3E", verticalAlign: "top", fontStyle: "1" }, "src");
badge(1, 16, 126, "src"); badge(2, 52, 470, "src");

// Ingestion
icon("sftp", "AWS Transfer SFTP", "transfer_for_sftp", C.migrate, 440, 130, "ingest");
icon("lsftp", "Lambda SFTP Pull", "lambda", C.compute, 440, 250, "ingest");
icon("sns", "SNS to receive email", "sns", C.integ, 370, 470, "ingest");
icon("lemail", "PDF extraction from email", "lambda", C.compute, 510, 470, "ingest");
icon("ltariff", "Tariff SFTP Pull", "lambda", C.compute, 440, 650, "ingest");
badge(6, 410, 640, "ingest");

// Data lake
icon("s3bills", "PDF bills uploaded in folders", "s3", C.storage, 677, 250, "lake");
icon("s3email", "PDF storage from email", "s3", C.storage, 677, 470, "lake");
icon("s3tariff", "Tariff files", "s3", C.storage, 677, 650, "lake");

// Transformation
icon("textract", "Amazon Textract", "textract", C.ml, 850, 130, "transform");
icon("titan", "amazon.titan-embed-text-v1", "bedrock", C.ml, 850, 260, "transform");
icon("eb", "Event routing", "eventbridge", C.integ, 850, 370, "transform");
icon("claude1", "anthropic.claude-3-sonnet on Bedrock", "bedrock", C.ml, 850, 520, "transform");
icon("lpdf", "PDF Extraction / Validation", "lambda", C.compute, 992, 250, "lane1");
icon("lwrite", "Write to DynamoDB", "lambda", C.compute, 992, 370, "lane1");
icon("lorg", "Organise data", "lambda", C.compute, 992, 520, "lane1");
icon("snsErr", "Invoice Validation Error Notification", "sns", C.integ, 1150, 100, "transform");
icon("pgvector", "Aurora pgvector database", "aurora", C.db, 1150, 250, "transform");
icon("ddbInv", "Extracted invoices in DynamoDB", "dynamodb", C.db, 1150, 370, "transform");
icon("claude2", "anthropic.claude-3-sonnet on Bedrock", "bedrock", C.ml, 1150, 520, "transform");
icon("lctx", "Context Embeddings", "lambda", C.compute, 1307, 250, "lane2");
icon("lbiz", "Business Validation", "lambda", C.compute, 1307, 370, "lane2");
icon("lpush", "Push to Reporting DB", "lambda", C.compute, 1307, 520, "lane2");
icon("sfn", "Utility data extraction", "step_functions", C.integ, 850, 670, "transform");
icon("ddbTariff", "Tariff data DynamoDB table", "dynamodb", C.db, 1150, 670, "transform");
badge(3, 836, 345, "transform"); badge(4, 926, 636, "transform"); badge(5, 1120, 92, "transform");
badge(7, 820, 665, "transform"); badge(8, 1120, 665, "transform"); badge(9, 1236, 636, "transform");

// Reporting
const RIGHT = { labelPosition: "right", verticalLabelPosition: "middle", align: "left", verticalAlign: "middle", labelWidth: "90" };
const iconR = (id: string, label: string, res: string, color: string, x: number, y: number) =>
  node(id, label, x, y, 56, 56, { ...ICON, ...RIGHT, fillColor: color, resIcon: `mxgraph.aws4.${res}` }, "report");
iconR("auroraRep", "Aurora Reporting Database", "aurora", C.db, 1500, 200);
iconR("qs", "Reports for payment validation", "quicksight", C.analytics, 1500, 400);
iconR("whatif", "What-if Analysis", "sagemaker", C.ml, 1500, 620);
badge(10, 1478, 190, "report"); badge(11, 1478, 610, "report");

// Flows
edge("srcloc", "sftp", "SFTP Push"); edge("srcloc", "lsftp", "SFTP Pull");
edge("sftp", "s3bills"); edge("lsftp", "s3bills");
edge("email", "sns"); edge("sns", "lemail"); edge("lemail", "s3email");
edge("tariff", "ltariff", "SFTP Pull"); edge("ltariff", "s3tariff");
edge("s3bills", "eb", undefined, [R, 0.5, L, 0.25]); edge("s3email", "eb", undefined, [R, 0.5, L, 0.75]); edge("s3tariff", "sfn");
edge("eb", "lpdf", undefined, [R, 0.25, L, 0.5]); edge("lpdf", "textract", undefined, [L, 0.2, R, 0.5]); edge("lpdf", "titan", undefined, [L, 0.8, R, 0.5]); edge("lpdf", "pgvector", "Embeddings");
edge("lpdf", "snsErr", undefined, [0.5, T, L, 0.5]); edge("snsErr", "auroraRep", "Invoice validation error", [R, 0.5, 0.5, T]);
edge("eb", "lwrite"); edge("lwrite", "ddbInv"); edge("eb", "lorg", undefined, [R, 0.75, L, 0.5]); edge("lorg", "claude1");
edge("ddbInv", "lbiz"); edge("lctx", "pgvector"); edge("lbiz", "claude2", undefined, [L, 0.75, R, 0.5]); edge("lbiz", "lpush");
edge("lpush", "auroraRep", undefined, [R, 0.5, L, 0.5]); edge("sfn", "ddbTariff", "Tariff Storage"); edge("ddbTariff", "lbiz", undefined, [R, 0.5, R, 0.5]);
edge("auroraRep", "qs", undefined, [0.5, B, 0.5, T]); edge("whatif", "qs", undefined, [0.5, T, 0.5, B]);

const c = new Client({ name: "aws-invoice", version: "0" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, "../../packages/mcp/src/cli.ts")] }));
const txt = (r: any) => r.content.find((x: any) => x.type === "text")?.text;
console.log("patch:", txt(await c.callTool({ name: "patch_diagram", arguments: { file, ops } })));
const shot: any = await c.callTool({ name: "screenshot", arguments: { file } });
writeFileSync(join(import.meta.dirname, "aws-invoice.png"), Buffer.from(shot.content.find((x: any) => x.type === "image").data, "base64"));
console.log("ops:", ops.length);
await c.close();
