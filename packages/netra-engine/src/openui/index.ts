export { expects3D } from "../three/intent.js";
/** Optional OpenUI Lang adapter. The host owns rendering and all control state. */
import { createStreamingParser, type LibraryJSONSchema } from "@openuidev/lang-core";
import { assembly, buildAssembly, ASSEMBLY_PROMPT } from "./assembly.js";
import { z } from "zod";
import { normalizeScene3D, SCENE3D_ASSETS, type Scene3DSpec } from "../three/spec.js";
import { normalizeUi, buildUiLayoutPrompt } from "../uikit/index.js";

const assets = Object.keys(SCENE3D_ASSETS);
const title = z.string().trim().min(1).max(120);
const cell = z.union([z.string().max(200), z.number(), z.boolean()]);
const label = z.string().trim().min(1).max(60);
const caption = z.string().max(400);
const chart = z.object({
  title, labels: z.union([label,z.array(label).min(1).max(60)]),
  values:z.array(z.number().min(-1e15).max(1e15)).min(1).max(60),
  unit:z.string().max(16), caption:caption.optional(),
}).refine(d => typeof d.labels === "string" || d.labels.length === d.values.length);
const nodeIndex = z.int().min(1).max(8);
const point = z.tuple([z.number().min(0).max(100), z.number().min(0).max(60)]);
const blocks = {
  Heading: z.object({ text: title }),
  Bars: chart,
  Line: chart,
  Series: z.object({
    title, labels:z.union([label,z.array(label).min(2).max(120)]),
    lines:z.array(z.tuple([label,z.array(z.number().min(-1e15).max(1e15)).min(2).max(120)])).min(1).max(5),
    unit:z.string().max(16),caption:caption.optional(),
  }).refine(d=>new Set(d.lines.map(([name])=>name)).size===d.lines.length &&
    d.lines.every(([,values])=>values.length===(typeof d.labels==="string"?d.lines[0]![1].length:d.labels.length))),
  Diagram: z.object({
    title,mode:z.enum(["er","system"]),
    nodes:z.array(z.tuple([label,z.array(label).min(1).max(12)])).min(2).max(8),
    edges:z.array(z.tuple([nodeIndex,nodeIndex,label])).min(1).max(16),
  }).refine(d=>new Set(d.nodes.map(([name])=>name)).size===d.nodes.length &&
    d.edges.every(([a,b])=>a!==b && Math.max(a,b)<=d.nodes.length)),
  Grid: z.object({title, items:z.array(z.tuple([label,caption])).min(1).max(24)}),
  Flow: z.object({
    title, nodes:z.array(z.tuple([label,caption])).min(2).max(8),
    edges:z.array(z.tuple([nodeIndex,nodeIndex,caption])).min(1).max(16),
    style:z.enum(["clean","sketch"]).optional(),
  }).refine(d => d.edges.every(([a,b]) => a !== b && Math.max(a,b) <= d.nodes.length)),
  Sketch: z.object({title, strokes:z.array(z.array(point).min(2).max(64)).min(1).max(40), caption}),
  Assembly: assembly,
  Note: z.object({ text: z.string().trim().min(1).max(2000) }),
  Model: z.object({ asset: z.enum(assets), params:z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,23}$/),z.number().min(-10000).max(10000)).refine(p=>Object.keys(p).length<=8).optional() }),
  Gears: z.object({ teeth: z.int().min(8).max(40), driven: z.int().min(6).max(40), rpm: z.number().min(-60).max(60) }),
  Sheet: z.object({ columns: z.array(title).min(1).max(12), rows: z.array(z.array(cell).max(12)).min(1).max(100) }),
  // The two kinds of UI. Predefined: a catalogue tree or layout, data only (fewest tokens; empty slots are left out).
  Ui: z.object({ spec: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown()).max(40)]) }),
  // Custom: code for what no component covers. Always rendered in a sandboxed frame.
  Custom: z.object({ title, html: z.string().trim().min(1).max(24_000), css: z.string().max(8_000).optional(), js: z.string().max(16_000).optional() }),
};
/** Each block's content field: when it is empty the block is simply left out, not reported as an error. */
const CONTENT: Partial<Record<keyof typeof blocks, string>> = { Heading:"text", Note:"text", Bars:"values", Line:"values", Series:"lines", Diagram:"nodes", Grid:"items", Flow:"nodes", Sketch:"strokes", Sheet:"rows", Ui:"spec", Custom:"html" };
const blank = (v: unknown): boolean => v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length);
export type NetraKind = keyof typeof blocks;
type Kind = NetraKind;
export interface NetraExtension { kind:"Extension"; id:string; name:string; data:Record<string,unknown> }
export interface CatalogueOptions {
  /** Only enabled names are advertised and accepted. */
  enabled?: readonly Kind[];
  extensions?: Record<string,{props:z.ZodObject; hint:string}>;
}
export type NetraBlock = {
  [K in Kind]: { kind: K; id: string; data: z.infer<typeof blocks[K]> }
}[Kind] | NetraExtension;
export interface NetraLesson { title: string; blocks: NetraBlock[] }
export interface NetraFrame { pending:string[]; lesson: NetraLesson | null; errors: string[]; complete: boolean }

const ref = (name: string) => ({ $ref: "#/$defs/" + name });
function makeSchema(defs:Record<string,z.ZodObject>):LibraryJSONSchema {
const names = Object.keys(defs);
return {
  properties: Object.fromEntries(["Lesson", ...names].map(name => [name, ref(name)])),
  $defs: {
    Lesson: {
      type: "object", required: ["title", "blocks"],
      properties: { title: { type: "string" }, blocks: { type: "array", items: { anyOf: names.map(ref) } } },
    },
    ...Object.fromEntries(Object.entries(defs).map(([name, def]) => [name, z.toJSONSchema(def)])),
  },
};

}

const hints:Record<Kind,string> = {
  Heading:'Heading("Section")',
  Note:'Note("Short direct answer") for prose.',
  Series:'Series("Loss","Epoch",[["Train",[0.8,0.4]],["Validation",[0.9,0.6]]],"","Illustrative data") for 1–5 numeric series with equal lengths and a shared unit. Prefix or list of labels.',
  Diagram:'Diagram("Title","er",[["User",["PK id"]],["Order",["PK id","FK user_id"]]],[[1,2,"1:N places"]]) for ER diagrams. Use "system" for architecture or neural layers, details in lists, label every edge. 2–8 nodes, 1-based indices.',
  Grid:'Grid("Title",[["Term","Explanation"],...]) for comparisons.',
  Sheet:'Sheet(["Item","Count"],[["A",2],["B",3]]) rectangular exact data.',
  Bars:'Bars("Retry delays","Retry",[1,2,4,8,16,30],"s","Caption") compares values. Prefix auto-numbers or supply matching labels.',
  Line:'Line("Trend",["Jan","Feb"],[2,4],"kg","Caption") for trends.',
  Flow:'Flow("Title",[["Start","Description"],["End","Description"]],[[1,2,"Why"]],"sketch") for processes and cycles. Edges use 1-based node numbers. 2–8 nodes. Style clean or sketch.',
  Sketch:'Sketch("Title",[[[0,40],[50,5],[100,40]],[[10,40],[90,40]]],"Caption") for freehand paths x=0..100 y=0..60 down.',
  Gears:'Gears(12,24,10) integer driver teeth 8–40, driven 6–40, signed input RPM -60..60.',
  Model:'Model("asset") for matching 3D only. IDs: '+assets.join(",")+'. For a locomotive use Model("train",{cars:2}) with 1–4 carriages.',
  Assembly: ASSEMBLY_PROMPT,
  Ui:'Ui({type:"TopSplit",top:[...],left:{...},right:{...},ratio:"60/40"}) reuse-first UI: compose predefined or registered components inside predefined spatial layouts (Dashboard, Report, Compare, Detail, Guide, Split, TopSplit, Bento) or a Netra UI tree (Stat, Table, Chart, Flowchart, Tabs, Accordion, Timeline, Steps, Card, Grid...). Data only; leave out empty slots. Layouts:\n'+buildUiLayoutPrompt(),
  Custom:'Custom("Title","<div>...</div>","css","optional js") LAST resort only when reusable components and predefined spatial layouts cannot explain the answer cleanly (simulations, bespoke widgets). Runs sandboxed.',
};

export function createOpenUICatalogue(options:CatalogueOptions={}) {
  const defs:Record<string,z.ZodObject> = {};
  const lines=["Only OpenUI Lang. One assignment per line. No fences, code, HTML, actions or expressions.",
    'First root = Lesson("Specific title",[a,b]) then define each referenced block (a = ...). 1–12 blocks. At most one 3D scene. Lead with the answer or requested visual. Interleave short Note blocks with complementary visuals next to each claim. Cover every requested format. Use only these components and supplied or labelled example data.',
    'Two kinds of block: predefined components (data only, cheapest, always consistent) first; Custom only when none fits. Never write an empty block or placeholder; leave it out.'];
  for (const name of new Set(options.enabled ?? Object.keys(blocks) as Kind[])) {
    if (!Object.hasOwn(blocks,name)) throw new TypeError("Unknown component: "+name);
    defs[name]=blocks[name];
    lines.push(hints[name]);
  }
  for (const [name,extension] of Object.entries(options.extensions ?? {})) {
    if (!/^[A-Z][A-Za-z0-9]{0,39}$/.test(name) || name==="Lesson" || name==="Extension" || Object.hasOwn(blocks,name))
      throw new TypeError("Reserved or invalid component name: "+name);
    defs[name]=extension.props.strict();
    lines.push(name+"("+Object.keys(extension.props.shape).join(",")+") "+extension.hint);
  }
  if (!Object.keys(defs).length) throw new TypeError("Enable at least one component.");
  const schema=makeSchema(defs);
  const reader=()=>makeReader(defs,schema);
  return {
    prompt:lines.join("\n"), reader,
    /** Rules have priority. On a miss, a disabled model or missing adapter costs zero requests. */
    async resolve<T>(input:T, options:{
      rules:readonly ((input:T)=>string|undefined)[];
      model?:false | ((input:T,prompt:string)=>Promise<string>);
    }) {
      for (const rule of options.rules) {
        const source=rule(input);
        if (source!==undefined) return {via:"rule" as const,source,frame:reader().push(source,true)};
      }
      if (!options.model) return null;
      const source=await options.model(input,lines.join("\n"));
      return {via:"model" as const,source,frame:reader().push(source,true)};
    }
  };
}
const standard=createOpenUICatalogue();
export const NETRA_OPENUI_PROMPT=standard.prompt;
export const createNetraOpenUI=standard.reader;
/** Optional prompt sections. The caller says which ones a turn needs (its router, or the user's choice of mode); nothing is guessed from words. */
export interface NetraPromptSections { scene3d?: boolean; series?: boolean; diagram?: boolean; meshEdits?: boolean }
/**
 * The OpenUI prompt with only the sections a turn needs, to save tokens. Pass the sections explicitly. With no argument, or a string (the
 * old signature), it is the full prompt: a question's wording is never used to decide what the model may build.
 */
export function netraPromptFor(sections?: NetraPromptSections | string) {
  const want: NetraPromptSections = !sections || typeof sections === "string" ? { scene3d: true, series: true, diagram: true, meshEdits: true } : sections;
  let prompt=standard.prompt;
  if (!want.scene3d) prompt=prompt.replace("\n"+ASSEMBLY_PROMPT,"");
  if (!want.series) prompt=prompt.replace("\n"+hints.Series,"");
  if (!want.diagram) prompt=prompt.replace("\n"+hints.Diagram,"");
  if (want.scene3d && want.meshEdits) {
    prompt+='\nBox or cylinder supports edit:[{op:"extrude",faces:{tag:"top"},distance:1,scale:0.6}] or transform with by:[x,y,z], inset with amount, subdivide with levels. Do not mix edit with modifiers. For generated solids use type:"polymesh",size:[],generator:{kind:"thread",radius:1,depth:0.1,pitch:0.3,length:2} or {kind:"sweep",profile:[[0,0],[1,0],[0,1]],path:[[0,0,0],[0,1,0],[0,2,0]],twist:45,endScale:0.8} (total degrees around path, use several stations) or {kind:"loft",sections:[{z:0,profile:[[0,0],[1,0],[0,1]]},{z:2,profile:[[0,0],[2,0],[0,2]]}]}.';
  }
  return prompt;
}

/** Convert only validated component props to renderer input. No generated source is executed. */
export function sceneForBlock(block: NetraBlock): Scene3DSpec | null {
  if (block.kind === "Assembly") return buildAssembly(assembly.parse(block.data));
  if (block.kind === "Gears") return normalizeScene3D({ asset: "gear-train", params: blocks.Gears.parse(block.data) });
  if (block.kind === "Model") return normalizeScene3D(blocks.Model.parse(block.data));
  return null;
}

/** One reader per response. Commit complete lines only. Invalid final output never replaces the last usable frame. */
function makeReader(defs:Record<string,z.ZodObject>,schema:LibraryJSONSchema) {
  const parser = createStreamingParser(schema, "Lesson");
  let pending = "", length = 0, ended = false;
  let lesson: NetraLesson | null = null;
  let waiting: string[] = [];
  return {
    push(delta: string, complete = false): NetraFrame {
      if (ended) throw new Error("OpenUI stream already ended");
      ended = complete;
      length += delta.length;
      if (length > 32_768) throw new RangeError("OpenUI output exceeds 32,768 characters");
      pending += delta;
      const cut = complete ? pending.length : pending.lastIndexOf("\n") + 1;
      if (!cut && !complete) return { pending:waiting, lesson, errors: [], complete };
      const source = pending.slice(0, cut);
      pending = pending.slice(cut);
      const result = parser.push(source, complete);
      const { root, meta } = result;
      waiting = meta.unresolved.slice(0,12);
      const errors = meta.errors.map(e => e.message);
      if (result.queryStatements.length || result.mutationStatements.length || result.rootExpression || Object.keys(result.stateDeclarations).length)
        errors.push("This catalogue accepts static components only.");
      if (complete && (meta.unresolved.length || meta.incomplete)) errors.push("Incomplete OpenUI response.");
      const heading = title.safeParse(root?.props.title);
      const items = root?.props.blocks;
      if (root?.typeName !== "Lesson" || !heading.success || !Array.isArray(items) || items.length > 12 || meta.statementCount > 32) {
        if (complete) errors.push("Expected a Lesson with one to twelve blocks.");
      } else {
        const output: NetraBlock[] = [];
        for (const item of items) {
          if (item?.type !== "element" || item.hasDynamicProps || !Object.hasOwn(defs, item.typeName)) {
            errors.push("Unsupported OpenUI block.");
            continue;
          }
          const kind = item.typeName as Kind;
          // An empty predefined block has nothing to say: leave it out quietly instead of failing the answer.
          const contentKey = CONTENT[kind];
          if (contentKey && blank((item.props as Record<string, unknown>)?.[contentKey])) continue;
          const parsed = defs[kind]!.safeParse(item.props);
          if (!parsed.success) { errors.push("Invalid " + kind + " parameters."); continue; }
          if (!Object.hasOwn(blocks,kind)) {
            output.push({id:item.componentId ?? String(output.length), kind:"Extension", name:kind, data:parsed.data});
            continue;
          }
          if (kind === "Assembly" && !buildAssembly(parsed.data as z.infer<typeof assembly>)) {
            errors.push("Invalid Assembly geometry or references.");
            continue;
          }
          if (kind === "Ui" && !normalizeUi((parsed.data as {spec:unknown}).spec)) continue;
          const data = parsed.data as z.infer<typeof blocks[Kind]>;
          if ("rows" in data && data.rows.some(row => row.length !== data.columns.length)) {
            errors.push("Sheet rows must match the columns.");
            continue;
          }
          output.push({ id: item.componentId ?? String(output.length), kind, data } as NetraBlock);
        }
        if (complete && !output.length) errors.push("Empty lesson.");
        if (output.filter(b => b.kind === "Model" || b.kind === "Gears" || b.kind === "Assembly").length > 1) errors.push("Only one 3D scene per lesson.");
        // Valid blocks commit even when a sibling is broken; the errors still say what was skipped.
        if (output.length && !meta.incomplete) lesson = { title: heading.data, blocks: output };
      }
      return { pending:waiting, lesson, errors: complete ? errors : [], complete };
    },
  };
}
export { writeOpenUIRun, type OpenUIRunOptions, type OpenUIWriter, type OpenUIStatus } from "./run.js";

/** Preview just the current Assembly statement. Only complete, validated part objects
 * enter the live renderer. Never treat this provisional view as a committed lesson. */
export function createAssemblyPreview() {
  const parser = createStreamingParser(makeSchema({Assembly:assembly}),"Assembly");
  let buffer = "", started = false, finished = false, length = 0;
  let depth = 0, quoted = false, escaped = false, inParts = false;
  let count = 0, scanned = 0;

  return (delta: string): Scene3DSpec | undefined => {
    if (finished || (length += delta.length) > 32_768) return;
    buffer += delta;
    if (!started) {
      const match = /(?:^|\n)\s*[\w]+\s*=\s*Assembly\s*\(/.exec(buffer);
      if (!match) return;
      buffer = "root = Assembly(" + buffer.slice(match.index + match[0].length);
      started = true;
    }

    // The streaming parser can synthesize closing delimiters for partial objects.
    // Publish only after a real, outer part brace, even inside a one-byte stream.
    let boundary = 0;
    for (; scanned < buffer.length; scanned++) {
      const ch = buffer[scanned];
      if (ch === "\n") { finished = true; break; }
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (!inParts) inParts = ch === "[";
      else if (depth === 0 && ch === "]") { finished = true; break; }
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        if (++count > 48) { finished = true; return; }
        boundary = scanned + 1;
      }
    }
    if (!boundary) return;
    const {root} = parser.push(buffer.slice(0, boundary));
    buffer = buffer.slice(boundary);
    scanned -= boundary;
    const props = root?.props;
    if (!props || !Array.isArray(props.parts) || props.parts.length !== count) return;
    const checked = assembly.safeParse({view:props.view, camera:props.camera, parts:props.parts});
    if (checked.success) return buildAssembly(checked.data) ?? undefined;
  };
}
