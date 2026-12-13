import { z } from "zod";
import { normalizeScene3DReport, SCENE3D_MATERIALS, SCENE3D_VIEWS } from "../three/spec.js";
import { ENTITY_PATH, entityPaths } from "../three/entities.js";
import { wheelset } from "../three/wheelset.js";

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/).refine(s => !Object.hasOwn(Object.prototype, s));
const entity = z.string().regex(ENTITY_PATH);
const axis = z.enum(["x","y","z"]);
const scalar = z.number().min(-60).max(60);
const vec = z.tuple([scalar, scalar, scalar]);
const degrees = z.number().min(-360).max(360);
const rot = z.tuple([degrees, degrees, degrees]);
const length = z.number().min(.01).max(40);
const rate = z.number().min(-20).max(20);
const count = z.int().min(2).max(32);
const modifier = z.union([
  z.strictObject({ mod: z.enum(["round","offset"]), r: scalar }),
  z.strictObject({ mod: z.literal("shell"), t: length }),
  z.strictObject({ mod: z.enum(["bend","twist"]), k: rate }),
  z.strictObject({ mod: z.literal("taper"), from: length, to: length, h: length }),
  z.strictObject({ mod: z.literal("mirror"), axis }),
  z.strictObject({ mod: z.literal("scale"), by: z.tuple([length,length,length]) }),
  z.strictObject({ mod: z.literal("displace"), amp: z.number().min(0).max(3), freq: z.number().min(.05).max(30) }),
]);
const profile = z.array(z.tuple([scalar,scalar])).min(3).max(64);
const generator = z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("sweep"),profile,path:z.array(vec).min(2).max(80),twist:degrees.optional(),endScale:length.optional()}),
  z.strictObject({kind:z.literal("loft"),sections:z.array(z.strictObject({z:scalar,profile})).min(2).max(64)}),
  z.strictObject({kind:z.literal("thread"),radius:length,depth:length,length,pitch:length,left:z.boolean().optional(),segments:z.int().min(8).max(64).optional()}),
]);
const faces=z.strictObject({tag:id});
const edit=z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("transform"),faces,by:vec,scale:length.max(10).optional()}),
  z.strictObject({op:z.literal("extrude"),faces,distance:rate,scale:z.number().min(0).max(4).optional()}),
  z.strictObject({op:z.literal("inset"),faces,amount:z.number().min(.02).max(.95)}),
  z.strictObject({op:z.literal("loopcut"),axis,count:z.int().min(1).max(8),at:z.number().min(.02).max(.98).optional()}),
  z.strictObject({op:z.literal("subdivide"),levels:z.int().min(1).max(3)}),
  z.strictObject({op:z.literal("bevel"),edges:z.union([z.strictObject({all:z.literal(true)}),z.strictObject({between:z.tuple([id,id])})]),width:length.max(5),segments:z.int().min(1).max(5).optional()}),
]);
const dimensions = { polymesh:0, box:3, sphere:1, cylinder:3, cone:2, torus:2, capsule:2, pipe:3, ribbon:2, tube:1, lathe:1, extrude:1, axle:2 } as const;
const part = z.strictObject({
  id, entity:entity.optional(), role:z.literal("ground").optional(), type: z.enum(Object.keys(dimensions) as (keyof typeof dimensions)[]),
  pos: vec, size: z.array(length).max(3), rot: rot.optional(), parent: id.optional(),
  label: z.string().min(1).max(32).optional(), desc: z.string().max(160).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), material: z.enum(SCENE3D_MATERIALS).optional(),
  anim: z.strictObject({type: z.enum(["spin","swing"]),
    axis:z.union([axis,z.enum(["-x","-y","-z","self"]),vec.refine(v=>Math.hypot(...v)>1e-6)]),
    axisSpace:z.enum(["world","parent","local"]).optional(), speed:rate, phase:z.number().min(-100).max(100).optional(), pivot:vec.optional(), amp:degrees.min(0).max(180).optional()}).optional(),
  generator:generator.optional(),edit:z.array(edit).min(1).max(8).optional(),
  bevel:z.number().min(0).max(1).optional(),
  modifiers: z.array(modifier).max(5).optional(),
  points: z.array(z.union([z.tuple([scalar,scalar]),vec])).min(2).max(40).optional(),
  velocity: rate.optional(),
}).refine(p => {
  if (p.role === "ground" && p.anim) return false;
  if (p.size.length !== dimensions[p.type]) return false;
  if ((p.type==="polymesh")!==!!p.generator || (p.bevel!==undefined && p.type!=="box")) return false;
  if (p.edit && (p.modifiers || p.bevel!==undefined || !["box","cylinder"].includes(p.type))) return false;
  if (p.type === "axle") return Object.keys(p).every(key => ["id","type","size","pos","label","desc","velocity","parent","entity"].includes(key)) &&
    Math.abs(p.velocity ?? 0) <= p.size[0]! * 20;
  if (p.generator && p.modifiers?.some(m=>!["twist","scale","taper"].includes(m.mod))) return false;
  if (p.velocity !== undefined || (p.modifiers && !p.generator && !["sphere","box","cone","torus","cylinder"].includes(p.type))) return false;
  if (p.type === "ribbon") return p.points?.every((v,i,pts)=>v.length===3 && (!i || v.some((n,j)=>n!==pts[i-1]![j]))) ?? false;
  if (p.type === "tube" || p.type === "extrude" || p.type === "lathe")
    return p.points && p.points.length >= (p.type === "extrude" ? 3 : 2) && p.points.every(pt => pt.length === (p.type === "tube" ? 3 : 2));
  return !p.points && (p.type !== "pipe" || p.size[1]! < p.size[0]!);
});
const operation = z.union([
  z.strictObject({op:z.literal("array"),of:id,count,offset:vec,rot:rot.optional()}),
  z.strictObject({op:z.literal("radial"),of:id,count,axis,center:vec}),
  z.strictObject({op:z.literal("mirror"),of:id,plane:z.enum(["xy","xz","yz"]),about:id.optional(),offset:scalar.optional()}),
  z.strictObject({op:z.enum(["subtract","union","intersect","smooth-union"]),of:id,with:id}),
]);
const motion = z.strictObject({
  target: entity, scope:z.enum(["part","group","entity"]).optional(), rotationSpace:z.enum(["world","local"]).optional(),
  keys: z.array(z.strictObject({
    t:z.number().min(0).max(120),pos:vec.optional(),rot:rot.optional(),
    ease:z.enum(["linear","in","out","inout","step"]).optional(),
  }).refine(k=>!!(k.pos || k.rot))).min(2).max(24)
    .refine(keys=>keys[0]?.t===0 && keys.every((k,i)=>i===0 || k.t>keys[i-1]!.t)),
});
export const assembly = z.object({
  view:z.enum(SCENE3D_VIEWS), camera:z.enum(["perspective","orthographic"]),
  parts:z.array(part).min(1).max(48), ops:z.array(operation).max(16).optional(),
  steps:z.array(z.strictObject({ title:z.string().max(50), text:z.string().max(400), focus:z.array(entity).max(8).optional(), explode:z.number().min(0).max(1).optional() })).max(8).optional(),
  tracks:z.array(motion).max(12).optional(),
  drivers:z.array(z.strictObject({source:id,target:id,input:z.enum(["angle","displacement"]),output:z.enum(["rotate","translate"]),
    axis:z.union([axis,vec]),along:z.union([axis,vec]).optional(),point:z.union([vec,z.string().max(80)]).optional(),pivot:z.union([vec,z.string().max(80)]).optional(),
    range:z.tuple([z.number(),z.number()]),values:z.tuple([z.number(),z.number()]),curve:z.enum(["linear","smooth","step"]).optional()})).max(16).optional(),
});

export function buildAssembly(data: z.infer<typeof assembly>) {
  const ids = new Set<string>();
  const parts: Record<string, unknown>[] = [];
  for (const p of data.parts) {
    if (ids.has(p.id) || (p.parent && !ids.has(p.parent))) return null;
    if (p.type === "axle") {
      const set = wheelset(p.id, p.pos, p.size[0]!, p.size[1]!, p.velocity);
      Object.assign(set[1]!, {label:p.label,desc:p.desc});
      for (const generated of set) {
        if (p.entity) generated.entity = p.entity;
        if (p.parent) generated.parent = p.parent;
        if (p.velocity === undefined && (generated.group === "wheels" || String(generated.id).endsWith("-pin"))) {
          generated.anim = {type:"spin",axis:"z",rollRadius:p.size[0],pivot:[p.pos[0],p.pos[1]+p.size[0]!,p.pos[2]]};
        }
      }
      parts.push(...set);
    } else parts.push(p.type === "extrude" ? {...p,depth:p.size[0]} : p);
    ids.add(p.id);
  }
  if (parts.length > 160 || new Set(parts.map(p => p.id)).size !== parts.length) return null;
  const tracks = (data.tracks ?? []).map(t=>({...t,scope:t.scope??(ids.has(t.target)?"part" as const:"entity" as const)}));
  if (new Set(tracks.map(tr => tr.target)).size !== tracks.length) return null;
  const timeline = tracks.length ? {duration: Math.max(...tracks.map(tr => tr.keys.at(-1)!.t)), tracks} : undefined;
  const { spec, repairs } = normalizeScene3DReport({ ...data, parts, timeline, autoRotate:false, labels:"callout", space:"local" });
  if (!spec?.parts?.length || repairs.some(r => r.kind === "lost")) return null;
  const paths = entityPaths(spec.parts);
  const rendered = new Set([...spec.parts.map(p => p.id), ...paths.keys()]);
  const byId = new Map(spec.parts.map(p => [p.id,p]));
  for (const track of tracks) {
    const targets = track.scope==="part"?[track.target]:paths.get(track.target) ?? [track.target];
    if (["camera","sky","stars","ground","clouds"].includes(track.target)
        || targets.some(key => !byId.has(key) || byId.get(key)?.role === "ground")) return null;
  }
  if (spec.parts.length>160) return null;
  if (spec.parts.some(p=>p.role === "ground" && p.anim)) return null;
  if (data.steps?.some(s => s.focus?.some(key => !rendered.has(key)))) return null;
  return spec;
}

export const ASSEMBLY_PROMPT = `For custom 3D use Assembly("iso","perspective",parts,ops,steps,tracks,drivers). View iso/front/side/top/back. Projection perspective/orthographic. Single line. Y up. Each part {id:"hub",type:"box",pos:[0,0,0],size:[1,1,1],color:"#597483",label:"Hub"}. Unique lowercase IDs. Optional rot:[x,y,z] degrees, parent:"earlier-id" (local coordinates), desc, anim:{type:"spin",axis:"z",speed:2,pivot:[0,0,0]} . Spin speed rad/s, phase radians. Axis x/y/z or [x,y,z] is world at rest. axisSpace:"local" or "parent" uses that frame. Prefer axis:"self" on rotated shafts. For a rigid rotor animate only its hub, parent the blades to it with local positions, or use one radial blade spinning around the shared center. Keep casing and stators as siblings. A track scope:"part" moves descendants only. To affect an outside part explicitly use drivers e.g. [{source:"shaft",target:"lever",input:"angle",range:[0,90],output:"rotate",axis:"x",pivot:"@lever.left",values:[0,30]}] degrees. Swing uses amp degrees and pivot in parent coordinates. Optional modifiers:[{mod:"round",r:0.05}] or shell t, twist/bend k, taper from/to/h. Road: ribbon size [width,thickness], points [[x,y,z],...] (2–40, automatically smoothed). Sizes: sphere [r], cylinder [topR,bottomR,h] Y axis, cone [r,h], torus [R,r], pipe [outer,inner,h], tube [r] + points:[[x,y,z],...], extrude [depth] + points:[[x,y],...]. axle [radius,gauge] pos:[x,surfaceY,z] creates both wheels and shaft along Z. Optional velocity along X. Reuse geometry with ops [{op:"mirror",of:"blade",plane:"yz",about:"hub",offset:0}] or {op:"array",of:"slat",count:8,offset:[1,0,0]}, {op:"radial",of:"blade",axis:"z",center:[0,0,0],count:5}, {op:"subtract",of:"hub",with:"hole"}. Optional guided steps [{title:"Explore",text:"...",focus:["hub"],explode:0}]. Use [] when empty. Group independent objects with entity:"lift/platform" paths, inherited by children. Mark stationary scenery role:"ground". Parent only mounted parts. Optional sixth argument tracks:[{target:"lift",keys:[{t:0,pos:[0,0,0]},{t:3,pos:[0,2,0]}]}] is an array of offset keyframes in seconds. Target an entity or part once, ordered from zero. Omit velocity to roll axles from X travel. Maximum 48 parts before copies, 160 total. Never emit code.`;
