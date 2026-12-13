/**
 * Headless geometry: the same solids the viewer draws, as closed triangle meshes, plus analysis and file export.
 * Own meshes are in scene units, +Y up. No browser, GPU or third-party dependencies.
 */
import { normalizeScene3DReport, type Scene3DPart } from "../three/spec.js";
import { worldFrames } from "../three/anchors.js";
import { rotateVec } from "../three/ops.js";
import * as SOLIDS from "../three/solids.generated.js";
import * as CSG from "../three/csg.generated.js";
import * as ANALYSIS from "../three/analysis.generated.js";
import * as EXPORTERS from "../three/exporters.generated.js";

// The kernels are plain JavaScript (shared with the viewer); their typed surface is this module.
/* eslint-disable @typescript-eslint/no-explicit-any */
const S = SOLIDS as any, K = CSG as any, AN = ANALYSIS as any, EX = EXPORTERS as any;
const partSolid = S.partSolid as (p:unknown,o:{segments?:number;quality?:number})=>(FlatMesh&{sheet?:boolean;exact?:boolean;approx?:boolean})|null;
const csgCore = K.csg as (kind:string,a:FlatMesh,b:FlatMesh,o?:unknown)=>(FlatMesh&{closed?:boolean})|null;

type V = [number,number,number];
type Surface = { vertices: V[]; faces: V[] };
/** A flat mesh: positions [x, y, z, ...] and triangle indices [a, b, c, ...]. */
export type FlatMesh = { p: number[]; i: number[] };
export type Mesh = Surface & {id:string;entity?:string;color?:string;material?:string;bounds:[V,V];
  /** Two-sided open surface (plane, ring): no volume. */ sheet?:boolean;
  /** Exact polyhedral boolean result. */ exact?:boolean;
  /** Approximated by Surface Nets (smooth blends, warps). */ approx?:boolean};
export interface BuildOptions {
  /** Radial segments for round parts (default 32). */
  segments?: number;
  /** Level-of-detail factor used where `segments` does not apply (SDF resolution, rounded boxes). */
  quality?: number;
  maxTriangles?: number;
  /** Trusted host-provided tessellator for a domain shape, in its local frame. Wins over the built-in one. */
  surface?: (part:Scene3DPart)=>Surface|undefined;
  /** What to do with a part that has no headless solid (generator code): "throw" (default) or "skip". */
  unsupported?: "throw" | "skip";
}
const cross = (a:V,b:V,c:V):V => {
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  return [y*w-z*v,z*u-x*w,x*v-y*u];
};
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const axes = [0,1,2] as const;
const triples=(list:ArrayLike<number>)=>Array.from({length:Math.floor(list.length/3)},(_,i):V=>[list[3*i]!,list[3*i+1]!,list[3*i+2]!]);
/** Flat arrays of a mesh (for analysis and booleans). */
export function toFlat(m:Surface|FlatMesh):FlatMesh{
  if("p" in m) return m;
  const p:number[]=[],i:number[]=[];
  for(const v of m.vertices) p.push(v[0],v[1],v[2]);
  for(const f of m.faces) i.push(f[0],f[1],f[2]);
  return {p,i};
}
/** Mesh triples from flat arrays. */
export function fromFlat(m:FlatMesh,id="mesh"):Mesh{
  const vertices=triples(m.p),faces=triples(m.i);
  const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity];
  for(const v of vertices) for(const k of axes){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
  return {id,vertices,faces,bounds:[lo,hi]};
}
const SHAPE_KEYS=["type","size","base","edit","sdf","extent","res","smooth","points","depth","closed","up","noise","bevel","holes","svg","stations","obj","vertices","faces","dir"] as const;

/** The closed mesh of one part in its own frame (see `partSolid` in the solids kernel). */
export function localSolid(p:Scene3DPart,options:BuildOptions={}):(FlatMesh&{sheet?:boolean;exact?:boolean;approx?:boolean})|null{
  const n=Math.min(128,Math.max(8,4*Math.round((options.segments||32)/4)));
  return partSolid(p,{segments:n,quality:options.quality??1});
}

export function meshScene(input:unknown, options:BuildOptions={}):Mesh[]{
  const {spec,repairs}=normalizeScene3DReport(input);
  const loss=repairs.find(r=>r.kind==="lost");
  if(loss || !spec?.parts?.length || spec.asset) throw new Error(loss?.message??"Expected an editable assembly");
  const frames=worldFrames(spec.parts,new Set(),true);
  const reuse=new Map<string,(Surface&{sheet?:boolean;exact?:boolean;approx?:boolean})|null>();
  let remaining=Math.min(2_000_000,options.maxTriangles??600_000);
  const out:Mesh[]=[];
  for(const p of spec.parts){
    if (p.link) throw new Error("A live link requires a sampled pose");
    const f=frames.get(p.id)!;
    const rec=p as unknown as Record<string,unknown>;
    const key=JSON.stringify(SHAPE_KEYS.map(k=>rec[k]));
    let raw:(Surface&{sheet?:boolean;exact?:boolean;approx?:boolean})|undefined=options.surface?.(p);
    if(!raw){
      if(reuse.has(key)) raw=reuse.get(key)??undefined;
      else {
        let solid:ReturnType<typeof localSolid>=null;
        try { solid=localSolid(p,options); }
        catch(e){ if(options.unsupported==="skip"){reuse.set(key,null);continue;} throw new Error(`No headless surface for ${p.type} (${p.id}): ${(e as Error).message}`); }
        const s=solid?{vertices:triples(solid.p),faces:triples(solid.i),sheet:solid.sheet,exact:solid.exact,approx:solid.approx}:null;
        reuse.set(key,s); raw=s??undefined;
      }
    }
    if(!raw) continue; // no solid (a particle stream)
    remaining-=raw.faces.length;
    if(!raw.faces.length || remaining<0) throw new Error("Empty mesh or triangle budget exceeded at "+p.id);
    const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity];
    const vertices=raw.vertices.map(([x,y,z])=>{
      const point=rotateVec(f.quat,[x*f.scale[0],y*f.scale[1],z*f.scale[2]]);
      for(const i of axes) {
        point[i]+=f.pos[i];
        if(!Number.isFinite(point[i])) throw new Error("Nonfinite geometry at "+p.id);
        lo[i]=Math.min(lo[i],point[i]);hi[i]=Math.max(hi[i],point[i]);
      }
      return point;
    });
    const flip=f.scale[0]*f.scale[1]*f.scale[2]<0;
    const faces=raw.faces.map(([a,b,c]):V=>{
      if(!vertices[a] || !vertices[b] || !vertices[c]) throw new Error("Invalid triangle at "+p.id);
      return flip?[a,c,b]:[a,b,c];
    });
    const m:Mesh={id:p.id,entity:p.entity,color:p.color,material:p.material,vertices,faces,bounds:[lo,hi]};
    if(raw.sheet) m.sheet=true; if(raw.exact) m.exact=true; if(raw.approx) m.approx=true;
    out.push(m);
  }
  return out;
}

/** Closed edge incidence and consistent orientation are checked independently of absolute volume. */
export function topology(m:Mesh) {
  const edges=new Map<number,{count:number;balance:number}>();
  let area=0,signedVolume=0,degenerate=0;
  for(const [a,b,c] of m.faces) {
    const p=m.vertices[a]!,normal=cross(p,m.vertices[b]!,m.vertices[c]!);
    const twice=Math.hypot(...normal);
    if(twice<1e-12) degenerate++;
    area+=twice/2;signedVolume+=dot(p,normal)/6;
    for(const [u,v] of [[a,b],[b,c],[c,a]] as [number,number][]){
      const key=Math.min(u,v)*m.vertices.length+Math.max(u,v);
      const edge=edges.get(key)??{count:0,balance:0};
      edge.count++;edge.balance+=u<v?1:-1;edges.set(key,edge);
    }
  }
  let open=0,nonManifold=0,inconsistent=0;
  for(const edge of edges.values()){
    if(edge.count===1) open++;
    if(edge.count>2) nonManifold++;
    if(edge.count===2 && edge.balance!==0) inconsistent++;
  }
  return {id:m.id,area,signedVolume,triangles:m.faces.length,open,nonManifold,inconsistent,degenerate,
    closed:!!m.faces.length && !open && !nonManifold && !inconsistent && !degenerate};
}

// ------------------------------------------------------------------ analysis
export type PartReport = { id:string; V:number; E:number; F:number; chi:number; shells:number; genus:number|null; closed:boolean;
  defects:{open:number;nonManifold:number;inconsistent:number;degenerate:number}; volume:number; area:number; centroid:V; bounds:[V,V]; size:V;
  inertia?:number[][]; principal?:{moment:number;axis:V}[]; sheet?:boolean; exact?:boolean; approx?:boolean };
export type Contact = { a:string; b:string; kind:"INTERSECTING"|"CONTACT"|"NEAR"|"DISJOINT"; gap?:number; gapAtLeast?:number; at?:V; contained?:boolean };
export interface AnalyzeOptions extends BuildOptions { inertia?:boolean; contacts?:boolean; touch?:number; near?:number; density?:number }
/**
 * One report an agent can diff after every edit: per part V/E/F, Euler characteristic, genus, closedness, volume, area,
 * centroid and bounds (optionally inertia), totals, and the contact graph (what touches, crosses or nearly touches what).
 */
export function analyzeScene(input:unknown|Mesh[], options:AnalyzeOptions={}){
  const meshes=Array.isArray(input) && input.every(m=>m && typeof m==="object" && "faces" in m)?input as Mesh[]:meshScene(input,options);
  if(!meshes.length) throw new Error("No measurable surfaces in this scene");
  const parts:PartReport[]=meshes.map(m=>({id:m.id,...AN.analyzeMesh(toFlat(m),{inertia:options.inertia,density:options.density}),...(m.sheet?{sheet:true}:{}),...(m.exact?{exact:true}:{}),...(m.approx?{approx:true}:{})}));
  const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity];
  for(const m of meshes) for(const k of axes){lo[k]=Math.min(lo[k],m.bounds[0][k]);hi[k]=Math.max(hi[k],m.bounds[1][k]);}
  const contacts:Contact[]=options.contacts===false?[]:AN.contactGraph(meshes.map(m=>({id:m.id,...toFlat(m)})),{touch:options.touch,near:options.near});
  const r=(v:number)=>+v.toFixed(6);
  return {parts,contacts,
    totals:{parts:parts.length,triangles:parts.reduce((s,p)=>s+p.F,0),volume:r(parts.reduce((s,p)=>s+(p.sheet?0:p.volume),0)),area:r(parts.reduce((s,p)=>s+p.area,0)),
      bounds:[lo.map(r),hi.map(r)] as [V,V],open:parts.filter(p=>!p.closed && !p.sheet).map(p=>p.id),
      intersecting:contacts.filter(c=>c.kind==="INTERSECTING").map(c=>[c.a,c.b] as [string,string]),
      floating:options.contacts===false?[]:floatingParts(parts.map(p=>p.id),contacts)}};
}
/** Parts that touch nothing (no CONTACT or INTERSECTING edge) in a multi-part assembly. */
function floatingParts(ids:string[],contacts:Contact[]){
  if(ids.length<2) return [];
  const touched=new Set<string>();
  for(const c of contacts) if(c.kind==="CONTACT" || c.kind==="INTERSECTING"){touched.add(c.a);touched.add(c.b);}
  return ids.filter(id=>!touched.has(id));
}
/** Volume, area, centroid, inertia tensor (about the centroid) and principal axes of one mesh. */
export function massProperties(m:Mesh|FlatMesh,density=1){
  const mp=AN.massProperties(toFlat(m),density);
  return {...mp,principal:AN.principalAxes(mp.inertia)};
}
/** Cut a mesh (or several) with a plane: { axis: "x"|"y"|"z", at } or { n: [x, y, z], d }. Loops, areas, holes, perimeter. */
export function sectionMesh(m:Mesh|FlatMesh|(Mesh|FlatMesh)[],plane:{axis?:"x"|"y"|"z";at?:number;n?:V;d?:number}={}){
  const list=Array.isArray(m)?m:[m];
  const merged:FlatMesh={p:[],i:[]};
  for(const x of list){const f=toFlat(x),o=merged.p.length/3;merged.p.push(...f.p);for(const k of f.i) merged.i.push(k+o);}
  return AN.section(merged,plane);
}
/** Exact minimum distance between two meshes' surfaces (0 when they touch or cross) and the closest points. */
export function clearance(a:Mesh|FlatMesh,b:Mesh|FlatMesh){ return AN.clearance(toFlat(a),toFlat(b)); }
/** Contact graph of meshes: INTERSECTING, CONTACT (within touch), NEAR (within near) or DISJOINT for every pair. */
export function contacts(meshes:Mesh[],opts:{touch?:number;near?:number}={}):Contact[]{ return AN.contactGraph(meshes.map(m=>({id:m.id,...toFlat(m)})),opts); }
/** Generalised winding number: about 1 inside a closed mesh, 0 outside. */
export function windingNumber(m:Mesh|FlatMesh,p:V){ return AN.windingNumber(toFlat(m),p); }
/** Flat faces of a mesh, largest first. */
export function planarRegions(m:Mesh|FlatMesh,angle=1){ return AN.planarRegions(toFlat(m),angle); }
/** Mirror symmetry about the centroid planes normal to x, y and z. */
export function symmetry(m:Mesh|FlatMesh,tol?:number){ return AN.symmetry(toFlat(m),tol); }
/** Wall thickness sampled along inward normals: minimum and median. */
export function wallThickness(m:Mesh|FlatMesh,samples=400){ return AN.wallThickness(toFlat(m),samples); }
/** Exact boolean of two closed meshes ("union" | "subtract" | "intersect"): closed result, `closed` says so honestly. */
export function booleanMesh(kind:"union"|"subtract"|"intersect",a:Mesh|FlatMesh,b:Mesh|FlatMesh,id="result"):Mesh&{closed?:boolean}{
  const r=csgCore(kind,toFlat(a),toFlat(b));
  return {...fromFlat(r??{p:[],i:[]},id),closed:r?.closed};
}
/** Union of many closed meshes (bounding-box disjoint groups are just concatenated). */
export function unionMeshes(list:(Mesh|FlatMesh)[],id="union"){ return fromFlat((K.unionAll(list.map(toFlat)) as FlatMesh|null)??{p:[],i:[]},id); }
/** An SDF graph meshed exactly when it is polyhedral (hard booleans of primitives), else null. */
export function exactSdfMesh(tree:unknown,opts:{segments?:number;quality?:number}={}){ const m=K.exactSdf(tree,opts) as FlatMesh|null; return m?fromFlat(m,"sdf"):null; }
/** An SVG path extruded into a closed solid (curves flattened, holes by the even-odd rule). */
export function extrudeSvg(d:string,depth=0.2,bevel=0,id="extrude"){ return fromFlat(S.extrudeShapes(S.ringsToShapes(S.parseSvgPath(d,24).map((r:[number,number][])=>r.map(([x,y])=>[x,-y]))),depth,bevel,3) as FlatMesh,id); }
/** Merge coincident vertices of a flat mesh and drop collapsed triangles. */
export const weldFlat=(m:FlatMesh,tol=1e-9)=>S.weld(m,tol) as FlatMesh;

// ------------------------------------------------------------------ export
export function writeOBJ(meshes:Mesh[]) {
  const lines:string[]=[];
  let offset=1;
  for(const m of meshes){
    lines.push("o "+m.id);
    for(const [x,y,z] of m.vertices) lines.push("v "+x+" "+y+" "+z);
    for(const [a,b,c] of m.faces) lines.push("f "+(offset+a)+" "+(offset+b)+" "+(offset+c));
    offset+=m.vertices.length;
  }
  return lines.join("\n")+"\n";
}

export function writeSTL(meshes:Mesh[]) {
  const count=meshes.reduce((n,m)=>n+m.faces.length,0);
  const raw=new Uint8Array(84+50*count),out=new DataView(raw.buffer);
  out.setUint32(80,count,true);
  let at=84;
  for(const {vertices,faces} of meshes) for(const [a,b,c] of faces){
    const pa=vertices[a]!,pb=vertices[b]!,pc=vertices[c]!,normal=cross(pa,pb,pc);
    const length=Math.hypot(...normal)||1;
    for(const value of [...normal.map(v=>v/length),...pa,...pb,...pc]){
      out.setFloat32(at,value,true);at+=4;
    }
    at+=2;
  }
  return raw;
}
export interface ExportOptions { scale?:number; unit?:"millimeter"|"centimeter"|"meter"|"micron"; zUp?:boolean; materials?:Record<string,unknown>; name?:string; title?:string; unitLabel?:string; creaseAngle?:number; toBed?:boolean }
export const writeSTLAscii=(m:Mesh[],o:ExportOptions={})=>EX.writeSTLAscii(m,o) as string;
export const writeOBJWithMTL=(m:Mesh[],o:ExportOptions&{mtlName?:string}={})=>EX.writeOBJWithMTL(m,o) as {obj:string;mtl:string};
export const writePLY=(m:Mesh[],o:ExportOptions={})=>EX.writePLY(m,o) as Uint8Array;
export const writeGLB=(m:Mesh[],o:ExportOptions={})=>EX.writeGLB(m,o) as Uint8Array;
export const write3MF=(m:Mesh[],o:ExportOptions={})=>EX.write3MF(m,o) as Uint8Array;
export const writeSTEP=(m:Mesh[],o:ExportOptions={})=>EX.writeSTEP(m,o) as string;
export const writeSVGDrawing=(m:Mesh[],o:ExportOptions={})=>EX.writeSVGDrawing(m,o) as string;
export const zipStore=(entries:{name:string;data:Uint8Array|string}[])=>EX.zipStore(entries) as Uint8Array;
export const crc32=(bytes:Uint8Array)=>EX.crc32(bytes) as number;
export const MATERIAL_PRESETS=EX.MATERIAL_PRESETS as Record<string,{c:number;m:number;r:number;o?:number;e?:number}>;

export type ExportFormat="glb"|"stl"|"stl-ascii"|"obj"|"ply"|"3mf"|"step"|"svg";
export const EXPORT_FORMATS:Record<ExportFormat,{ext:string;mime:string;binary:boolean;label:string}>={
  glb:{ext:"glb",mime:"model/gltf-binary",binary:true,label:"glTF binary (PBR materials)"},
  stl:{ext:"stl",mime:"model/stl",binary:true,label:"STL (binary)"},
  "stl-ascii":{ext:"stl",mime:"model/stl",binary:false,label:"STL (ASCII)"},
  obj:{ext:"zip",mime:"application/zip",binary:true,label:"OBJ + MTL (zipped)"},
  ply:{ext:"ply",mime:"application/octet-stream",binary:true,label:"PLY (binary, vertex colours)"},
  "3mf":{ext:"3mf",mime:"model/3mf",binary:true,label:"3MF (print-ready, Z up)"},
  step:{ext:"step",mime:"model/step",binary:false,label:"STEP AP214 (faceted B-rep)"},
  svg:{ext:"svg",mime:"image/svg+xml",binary:false,label:"SVG drawing (three views, dimensions)"},
};
/** One call from a scene (or meshes) to a file: { data, ext, mime, filename, triangles, parts }. */
export function exportScene(input:unknown|Mesh[],format:ExportFormat,options:ExportOptions&BuildOptions={}){
  const meshes=Array.isArray(input) && input.every(m=>m && typeof m==="object" && "faces" in m)?input as Mesh[]:meshScene(input,options);
  if(!meshes.length) throw new Error("No exportable surfaces in this scene");
  const spec=Object.hasOwn(EXPORT_FORMATS,format)?EXPORT_FORMATS[format]:undefined;
  if(!spec) throw new Error("Unknown export format "+format);
  const base=(options.name||"scene").replace(/[^\w.-]+/g,"-");
  let data:Uint8Array|string;
  switch(format){
    case "glb": data=writeGLB(meshes,options); break;
    case "stl": data=EX.writeSTLBinary(meshes,options) as Uint8Array; break;
    case "stl-ascii": data=writeSTLAscii(meshes,options); break;
    case "obj": { const {obj,mtl}=writeOBJWithMTL(meshes,{...options,mtlName:base+".mtl"}); data=zipStore([{name:base+".obj",data:obj},{name:base+".mtl",data:mtl}]); break; }
    case "ply": data=writePLY(meshes,options); break;
    case "3mf": data=write3MF(meshes,options); break;
    case "step": data=writeSTEP(meshes,{...options,name:base+".step"}); break;
    case "svg": data=writeSVGDrawing(meshes,options); break;
  }
  return {data,ext:spec.ext,mime:spec.mime,filename:base+"."+spec.ext,parts:meshes.length,triangles:meshes.reduce((s,m)=>s+m.faces.length,0)};
}

export { modifyMesh, type MeshStep } from "./modeling.js";
export { generateShape, type Shape } from "../three/shapes.js";
export {splinePart,sampleSpline,refineSplinePoints,splineReport,type SplineOptions,type SplineRefine} from "./spline.js";
