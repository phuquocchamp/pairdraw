// Shared contract between MCP, daemon, bridge and plugin (plan.md section 2).
// Other packages import these types and never redefine them.
import { z } from "zod";

// Spec ids are used verbatim as mxCell ids, so they stay stable across edits.
export const Id = z.string().min(1).regex(/^[A-Za-z0-9_.:-]+$/);

// Style key that marks a cell as pinned: layout and agent patches must not move it.
export const PIN_STYLE_KEY = "pairdrawPinned";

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

// Edge bend points, in page coordinates (edges live on the default layer).
export const Waypoint = z.object({ x: z.number(), y: z.number() });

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
    points: z.array(Waypoint).optional(),
  }),
  z.object({
    op: z.literal("update"),
    id: Id,
    label: z.string().optional(),
    style: z.record(StyleKey, StyleValue.nullable()).optional(), // null removes a key; pairdrawPinned is owned by the pin op
    geometry: Geometry.partial().optional(),
    points: z.array(Waypoint).nullable().optional(), // edges only; null or [] clears the bend points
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
  page: z.string().optional(), // page id or unique name; default first page
  ops: z.array(PatchOp).min(1),
});
export type Patch = z.infer<typeof Patch>;

// Page-level ops (the tabs at the bottom of drawio). page: id or name of an existing page.
const PageName = z.string().min(1).max(200);
export const PageOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addPage"), id: Id.optional(), name: PageName, after: z.string().optional() }), // after omitted: last
  z.object({ op: z.literal("renamePage"), page: z.string(), name: PageName }),
  z.object({ op: z.literal("removePage"), page: z.string() }), // the last page cannot be removed
  z.object({ op: z.literal("duplicatePage"), page: z.string(), id: Id.optional(), name: PageName }), // placed after the source
  z.object({ op: z.literal("movePage"), page: z.string(), index: z.number().int().min(0) }), // 0-based position after the move
]);
export type PageOp = z.infer<typeof PageOp>;

export const PagesPatch = z.object({
  file: DrawioPath,
  ops: z.array(PageOp).min(1),
});
export type PagesPatch = z.infer<typeof PagesPatch>;

export const PagesResult = z.object({
  ok: z.boolean(),
  applied: z.number().int(),
  pages: z.array(z.object({ id: z.string(), name: z.string() })), // all pages in order, after the ops
  error: z.string().optional(),
});
export type PagesResult = z.infer<typeof PagesResult>;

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
  rule: z.string(), // "patch.*": how a patch was applied, e.g. "patch.pinned-not-moved"
  severity: Severity,
  ids: z.array(z.string()), // offending cell ids
  message: z.string(),
  hint: z.string().optional(),
  page: z.string().optional(),
});
export type Issue = z.infer<typeof Issue>;

// ok: the patch was applied and saved. issues holds the bridge's notes about how it was applied.
export const PatchResult = z.object({
  ok: z.boolean(),
  applied: z.number().int(),
  issues: z.array(Issue),
  error: z.string().optional(),
});
export type PatchResult = z.infer<typeof PatchResult>;
