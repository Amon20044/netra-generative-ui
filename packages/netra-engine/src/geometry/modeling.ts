import {fromFlat, toFlat, topology, weldFlat, type Mesh} from "./index.js";

type V = [number,number,number];
export type MeshStep =
  | {op:"weld"; tolerance?:number}
  | {op:"solidify"; thickness:number}
  | {op:"smooth"; strength?:number; iterations?:number}
  | {op:"decimate"; ratio:number; crease?:number};

const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const plus=(a:V,b:V,s=1):V=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s];
const unit=(a:V):V=>{
  const l=Math.hypot(...a);
  if(l<1e-12) throw Error("Undefined normal");
  return [a[0]/l,a[1]/l,a[2]/l];
};
const normal=([i,j,k]:V,v:V[]):V=>{
  const a=sub(v[j]!,v[i]!),b=sub(v[k]!,v[i]!);
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
};
function number(v:number,lo:number,hi:number){
  if(!Number.isFinite(v)||v<lo||v>hi) throw Error("Expected value in ["+lo+", "+hi+"]");
  return v;
}
function edges(vertices:V[],faces:V[]){
  const map=new Map<number,{a:number;b:number;tri:number[]}>();
  const neighbors=vertices.map(()=>new Set<number>()),incident=vertices.map(()=>new Set<number>());
  faces.forEach((face,i)=>{
    for(let k=0;k<3;k++){
      const a=face[k]!,b=face[(k+1)%3]!,key=Math.min(a,b)*vertices.length+Math.max(a,b);
      const edge=map.get(key)??{a,b,tri:[] as number[]};
      if(edge.tri.length && (edge.tri.length>1||edge.a===a)) throw Error("Inconsistent or non-manifold mesh");
      edge.tri.push(i);map.set(key,edge);
      incident[a]!.add(i);
      neighbors[a]!.add(b);neighbors[b]!.add(a);
    }
  });
  const boundary=new Set<number>();
  for(const e of map.values()) if(e.tri.length===1) {boundary.add(e.a);boundary.add(e.b);}
  return {map,neighbors,incident,boundary};
}

// Collapse a disjoint batch of short edges. The link condition, crease pins and normal checks
// leave a mesh above its requested target when further collapses would damage it.
function reduce(vertices:V[],faces:V[],target:number,crease:number) {
  const {map,neighbors,incident,boundary}=edges(vertices,faces);
  const normals=faces.map(f=>unit(normal(f,vertices)));
  const cos=Math.cos(crease*Math.PI/180);
  const sorted=[...map.values()].map(e=>{
    if(e.tri.length===2&&dot(normals[e.tri[0]!]!,normals[e.tri[1]!]!)<cos) { boundary.add(e.a);boundary.add(e.b); }
    return {...e,d:Math.hypot(...sub(vertices[e.a]!,vertices[e.b]!))};
  }).sort((a,b)=>a.d-b.d);
  const replace=new Map<number,number>();
  for(const {a,b} of sorted){
    if(faces.length-2*replace.size<=target+1) break;
    if(boundary.has(a)||boundary.has(b)) continue;
    const common=[...neighbors[a]!].filter(x=>neighbors[b]!.has(x));
    if(common.length!==2 || neighbors[common[0]!]!.has(common[1]!)) continue;
    const old=vertices[a]!,point=plus(old,sub(vertices[b]!,old),.5);
    vertices[a]=point;
    const valid=[...incident[a]!,...incident[b]!].every(i=>{
      const f=faces[i]!;
      if(f.includes(a)&&f.includes(b)) return true;
      const n=normal(f.map(k=>k===b?a:k) as V,vertices),len=Math.hypot(...n);
      return len>1e-10&&dot(n,normals[i]!)>.25*len;
    });
    if(!valid){vertices[a]=old; continue;}
    replace.set(b,a);
    for(const k of [a,b,...neighbors[a]!,...neighbors[b]!]) boundary.add(k);
  }
  if(!replace.size) return faces;
  return faces.map(f=>f.map(i=>replace.get(i)??i) as V).filter(([a,b,c])=>a!==b&&b!==c&&a!==c);
}

/** Immutable, bounded triangle editing. A plane and ring may arrive as double-sided sheets. */
export function modifyMesh(input:Mesh,steps:readonly MeshStep[]):Mesh {
  if(!steps.length||steps.length>8||input.faces.length>100000) throw Error("Mesh edit budget exceeded");
  let vertices=input.vertices.map(v=>[...v] as V),faces=input.faces.map(f=>[...f] as V);
  if(vertices.some(v=>v.length!==3||!v.every(Number.isFinite))||faces.some(f=>f.length!==3||f.some(i=>!Number.isInteger(i)||!vertices[i]))) throw Error("Invalid mesh");
  if(input.sheet) {
    const seen=new Set<string>();
    faces=faces.filter(f=>{
      const key=[...f].sort((a,b)=>a-b).join(",");
      if(seen.has(key)) return false;
      seen.add(key);return true;
    });
  }
  let closed=topology({...input,vertices,faces}).closed;
  for(const step of steps){
    if(step.op==="weld"){
      const out=fromFlat(weldFlat(toFlat({vertices,faces}),number(step.tolerance??1e-7,1e-10,1)));
      vertices=out.vertices; faces=out.faces;
    } else if(step.op==="solidify"){
      const d=number(step.thickness,.00001,100)/2;
      const {map,boundary}=edges(vertices,faces);
      if(!boundary.size) throw Error("Solidify expects an open surface");
      const sums=vertices.map(():V=>[0,0,0]);
      for(const f of faces) {
        const n=normal(f,vertices);
        for(const i of f) sums[i]=plus(sums[i]!,n);
      }
      const count=vertices.length;
      vertices=[d,-d].flatMap(s=>vertices.map((v,i)=>plus(v,unit(sums[i]!),s)));
      faces=faces.concat(faces.map(([a,b,c]):V=>[a+count,c+count,b+count]));
      for(const {a,b,tri} of map.values()) if(tri.length===1) faces.push([b,a,a+count],[b,a+count,b+count]);
      closed=true;
    } else if(step.op==="smooth"){
      const {neighbors,boundary}=edges(vertices,faces);
      const strength=number(step.strength??.25,0,1);
      const rounds=number(step.iterations??1,1,12);
      if(!Number.isInteger(rounds)) throw Error("Integral smoothing iteration count required");
      for(let k=0;k<rounds;k++) vertices=vertices.map((v,i)=>{
        const ns=neighbors[i]!;
        if(!ns.size||boundary.has(i)) return v;
        let out=v;
        for(const j of ns) out=plus(out,sub(vertices[j]!,v),strength/ns.size);
        return out;
      });
    } else if(step.op==="decimate"){
      const target=Math.ceil(faces.length*number(step.ratio,.05,1));
      const crease=number(step.crease??45,0,180);
      for(let i=0;i<12&&faces.length>target;i++){
        const next=reduce(vertices,faces,target,crease);
        if(next===faces) break;
        faces=next;
      }
    } else throw Error("Unknown mesh edit");
    if(!faces.length||faces.length>100000) throw Error("Empty mesh or too many triangles");
    const indices=new Map<number,number>(),used:V[]=[];
    faces=faces.map(f=>f.map(i=>{
      if(!indices.has(i)) indices.set(i,used.push(vertices[i]!)-1);
      return indices.get(i)!;
    }) as V);
    vertices=used;
    const t=topology({...input,vertices,faces});
    if(t.degenerate||t.nonManifold||t.inconsistent||(closed&&!t.closed)) throw Error("Edit would break mesh topology");
    closed=t.closed;
  }
  const result=fromFlat(toFlat({vertices,faces}),input.id);
  return {...result,color:input.color,entity:input.entity,material:input.material,sheet:!closed||undefined};
}
