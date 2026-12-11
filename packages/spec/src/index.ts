// Shared contract between MCP, daemon, bridge, lint and plugin hooks (plan.md section 2).
// Other packages import these types and never redefine them.
import { z } from "zod";

// Spec ids are used verbatim as mxCell ids, so they stay stable across edits.
export const Id = z.string().min(1).regex(/^[A-Za-z0-9_.:-]+$/);

// Style key that marks a cell as pinned: layout and agent patches must not move it.
export const PIN_STYLE_KEY = "diagentPinned";

// Absolute path (POSIX, drive letter or UNC) of a .drawio or .dio file.
export const DrawioPath = z
  .string()
  .refine((p) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(p), "must be an absolute path")
  .refine((p) => /\.(drawio|dio)$/i.test(p), "must end in .drawio or .dio");

// Style maps end up in a ';' separated 'k=v' string: a ';' or '=' in a key, or a ';' in a value, would smuggle extra keys.
const StyleKey = z.string().min(1).regex(/^[^;=]+$/, 'style key must not contain ";" or "="');
const StyleValue = z.string().regex(/^[^;]*$/, 'style value must not contain ";"');

export const Shape = z.enum(["rect", "rounded", "ellipse", "rhombus", "text", "note", "cylinder", "actor", "cloud"]);

export const Geometry = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});

// drawio's own layout presets (EditorUi.CSV_ELK_LAYOUTS / ElkLayout.MENU_PRESETS in v32.8.x).
// All are ELK based except "circle" (mxCircleLayout). The pre-ELK mx layouts are retired upstream.
export const LayoutAlgorithm = z.enum([
  "verticalflow", // ELK layered, top to bottom: flowcharts, architecture
  "horizontalflow", // ELK layered, left to right: pipelines
  "verticaltree", // ELK mrtree, top to bottom: org charts, hierarchies
  "horizontaltree", // ELK mrtree, left to right: mind maps
  "radialtree", // ELK radial
  "organic", // ELK force
  "stress", // ELK stress
  "circle", // mxCircleLayout
]);
export type LayoutAlgorithm = z.infer<typeof LayoutAlgorithm>;

export const PatchOp = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addNode"),
    id: Id,
    label: z.string().default(""),
    shape: Shape.default("rect"),
    parent: Id.optional(), // group/container id; default layer "1"
    style: z.record(StyleKey, StyleValue).optional(), // extra drawio style keys
    geometry: Geometry.partial().optional(), // omitted: engine places it
  }),
  z.object({
    op: z.literal("addEdge"),
    id: Id,
    source: Id,
    target: Id,
    label: z.string().optional(),
    style: z.record(StyleKey, StyleValue).optional(),
  }),
  z.object({
    op: z.literal("update"),
    id: Id,
    label: z.string().optional(),
    style: z.record(StyleKey, StyleValue.nullable()).optional(), // null removes a key; diagentPinned is owned by the pin op
    geometry: Geometry.partial().optional(),
  }),
  z.object({ op: z.literal("remove"), id: Id }), // also removes connected edges and children
  z.object({ op: z.literal("group"), id: Id, children: z.array(Id).min(1), label: z.string().optional() }),
  z.object({ op: z.literal("pin"), id: Id, pinned: z.boolean() }),
  z.object({
    op: z.literal("layout"),
    algorithm: LayoutAlgorithm.default("verticalflow"),
    scope: z.array(Id).optional(), // omitted: whole page; pinned cells never move
  }),
]);
export type PatchOp = z.infer<typeof PatchOp>;

export const Patch = z.object({
  file: DrawioPath, // absolute path of the .drawio/.dio file
  page: z.string().optional(), // page id; default first page
  ops: z.array(PatchOp).min(1),
});
export type Patch = z.infer<typeof Patch>;

// Compact summary returned to the agent instead of XML.
export const SpecNode = z.object({
  id: Id,
  label: z.string(),
  shape: z.string(),
  parent: Id.optional(),
  pinned: z.boolean().optional(),
  geometry: Geometry.optional(),
});
export const SpecEdge = z.object({ id: Id, source: Id.nullable(), target: Id.nullable(), label: z.string().optional() });
export const SpecPage = z.object({
  id: z.string(),
  name: z.string(),
  nodes: z.array(SpecNode),
  edges: z.array(SpecEdge),
});
// file is output only: the bridge emits "" and the daemon fills it in, so it is not held to DrawioPath.
export const DiagramSpec = z.object({ file: z.string(), pages: z.array(SpecPage) });
export type DiagramSpec = z.infer<typeof DiagramSpec>;

export const Severity = z.enum(["error", "warning"]);
export const Issue = z.object({
  rule: z.string(), // e.g. "L0.duplicate-id", "L1.overlap"
  severity: Severity,
  ids: z.array(z.string()), // offending cell ids
  message: z.string(),
  hint: z.string().optional(),
  page: z.string().optional(),
});
export type Issue = z.infer<typeof Issue>;

// Rule ids: "L0.*" structure (packages/lint, no browser), "L1.*" geometry (measured in the engine page),
// "patch.*" notes about how a patch was applied (e.g. "patch.pinned-not-moved", a warning).

// Absolute geometry measured in the engine page, input of the L1 rules.
export const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export const Point = z.object({ x: z.number(), y: z.number() });
export const MeasuredVertex = z.object({
  kind: z.literal("vertex"),
  id: z.string(),
  parent: z.string(), // "1" (default layer) when top level
  container: z.boolean(), // group, swimlane or container: may hold other vertices
  shape: z.string(), // drawio style "shape" or the base style name ("rect", "ellipse", "text"...)
  bounds: Rect,
  label: z.string(), // plain text
  labelBounds: Rect.optional(), // measured text box; absent when label is empty
  fontSize: z.number().optional(),
  fontColor: z.string().optional(), // "#rrggbb"; absent when default
  fillColor: z.string().optional(), // "#rrggbb"; absent when "none" or default
  pinned: z.boolean(),
});
export const MeasuredEdge = z.object({
  kind: z.literal("edge"),
  id: z.string(),
  parent: z.string(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  points: z.array(Point), // rendered polyline, absolute, from source port to target port
  label: z.string(),
  labelBounds: Rect.optional(),
  fontSize: z.number().optional(),
});
export const MeasuredScene = z.object({
  page: z.string(),
  gridSize: z.number(),
  cells: z.array(z.discriminatedUnion("kind", [MeasuredVertex, MeasuredEdge])),
});
export type MeasuredScene = z.infer<typeof MeasuredScene>;

// ok: the patch was applied and saved. Lint errors do not make it false: they are in issues.
export const PatchResult = z.object({
  ok: z.boolean(),
  applied: z.number().int(),
  issues: z.array(Issue),
  error: z.string().optional(),
});
export type PatchResult = z.infer<typeof PatchResult>;
