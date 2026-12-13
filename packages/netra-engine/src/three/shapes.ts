/** Parameterized, data-only geometry. All lengths are local scene units. */
import { triangulate2D } from "./csg.generated.js";

type V = [number,number,number];
type XY = [number,number];
export type Shape =
  | {kind:"sweep"; profile:XY[]; path:V[]; twist?:number; endScale?:number}
  | {kind:"loft"; sections:{z:number; profile:XY[]}[]}
  | {kind:"thread"; radius:number; depth:number; pitch:number; length:number; left?:boolean; segments?:number};
export type Surface = {vertices:V[];faces:V[]};

const diff=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add=(a:V,b:V,s:number):V=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]];
function unit(v:V):V {
  const l=Math.hypot(...v);
  if(l<1e-8) throw Error("Repeated point or reversal in sweep");
  return [v[0]/l,v[1]/l,v[2]/l];
}
function bounded(n:number,min:number,max:number) {
  if(!Number.isFinite(n)||n<min||n>max) throw Error("Shape parameter outside ["+min+", "+max+"]");
  return n;
}
function checkPoint(p:number[],n:number) {
  if(!Array.isArray(p)||p.length!==n) throw Error("Expected a "+n+"D point");
  for(const v of p) bounded(v,-200,200);
}
function profile(ring:XY[]) {
  bounded(ring.length,3,64);
  let area=0;
  for(const p of ring) checkPoint(p,2);
  const orient=(a:XY,b:XY,c:XY)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  for(let i=0;i<ring.length;i++) {
    const a=ring[i]!,b=ring[(i+1)%ring.length]!;
    if(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-7) throw Error("Repeated profile vertex");
    area+=a[0]*b[1]-a[1]*b[0];
    for(let j=i+2;j<ring.length;j++){
      if(i===0&&j===ring.length-1) continue;
      const c=ring[j]!,d=ring[(j+1)%ring.length]!;
      if(([0,1] as const).some(k=>Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k]))) continue;
      if(orient(a,b,c)*orient(a,b,d)<=0 && orient(c,d,a)*orient(c,d,b)<=0) throw Error("Profile crosses itself");
    }
  }
  if(Math.abs(area)<1e-9) throw Error("Empty profile");
  return area<0?[...ring].reverse():ring;
}

// Bridge matched loops with consistent winding. The end planes use concave polygon caps.
function connect(rings:V[][],first:XY[],last:XY[]):Surface {
  const n=first.length,offset=(rings.length-1)*n,vertices=rings.flat(),faces:V[]=[];
  if(vertices.length>6000) throw Error("Too many profile samples");
  for(const p of vertices) checkPoint(p,3);
  for(let i=0;i<offset;i++){
    const j=i%n===n-1?i-n+1:i+1;
    faces.push([i,j,i+n],[j,j+n,i+n]);
  }
  for(const [loop,off] of [[first,0],[last,offset]] as const) {
    const cap=triangulate2D(loop, [], undefined) as number[];
    if(cap.length!==3*(n-2)) throw Error("Could not cap profile");
    for(let k=0;k<cap.length;k+=3) {
      const a=off+cap[k]!,b=off+cap[k+1]!,c=off+cap[k+2]!;
      faces.push(off?[a,b,c]:[a,c,b]);
    }
  }
  for(const [a,b,c] of faces) if(Math.hypot(...cross(diff(vertices[b]!,vertices[a]!),diff(vertices[c]!,vertices[a]!)))<1e-12) throw Error("Degenerate profile connection");
  return {vertices,faces};
}

function sweep(s:Extract<Shape,{kind:"sweep"}>):Surface {
  const ring=profile(s.profile),path=s.path;
  bounded(path.length,2,80);
  const twist=bounded(s.twist??0,-1440,1440)*Math.PI/180,endScale=bounded(s.endScale??1,.01,20);
  for(const p of path) checkPoint(p,3);
  const chords=path.slice(1).map((p,i)=>diff(p,path[i]!)),dirs=chords.map(unit);
  const total=chords.reduce((d,v)=>d+Math.hypot(...v),0);
  let u:V=[1,0,0],prev=dirs[0]!,length=0;
  if(Math.abs(prev[0])>.95) u=[0,1,0];
  u=unit(add(u,prev,-dot(u,prev)));
  const rings=path.map((p,i)=>{
    const tangent=i===0?prev:i===dirs.length?dirs[i-1]!:unit(add(dirs[i-1]!,dirs[i]!,1));
    // Minimal rotation from the preceding tangent, with no arbitrary flips at vertical sections.
    const axis=cross(prev,tangent),w=cross(axis,u),denom=1+dot(prev,tangent);
    if(denom<1e-6) throw Error("Reversing sweep");
    u=unit(add(add(u,w,1),cross(axis,w),1/denom));
    prev=tangent;
    if(i) length+=Math.hypot(...chords[i-1]!);
    const t=length/total,scale=1+(endScale-1)*t,angle=t*twist,v=cross(tangent,u);
    const a=Math.cos(angle)*scale,b=Math.sin(angle)*scale;
    return ring.map(([x,y])=>add(add(p,u,a*x-b*y),v,b*x+a*y));
  });
  return connect(rings,ring,ring);
}

function thread(s:Extract<Shape,{kind:"thread"}>):Surface {
  const radius=bounded(s.radius,.01,80),depth=bounded(s.depth,.001,radius*.9);
  const pitch=bounded(s.pitch,.005,80),length=bounded(s.length,.01,100);
  const n=bounded(s.segments??32,8,64),steps=Math.ceil(8*length/pitch);
  if(!Number.isInteger(n)||steps<2||n*(steps+1)>6000) throw Error("Thread sampling outside budget");
  const rings:V[][]=[];
  for(let i=0;i<=steps;i++){
    const z=length*i/steps;
    rings.push(Array.from({length:n},(_,k):V=>{
      const t=k/n,phase=z/pitch-t,theta=2*Math.PI*t;
      const r=radius-2*depth*Math.abs(phase-Math.round(phase));
      return [r*Math.cos(theta),r*Math.sin(theta),z-length/2];
    }));
  }
  const xy=(p:V):XY=>[p[0],p[1]];
  const result=connect(rings,rings[0]!.map(xy),rings.at(-1)!.map(xy));
  // Mirror the tessellation as well as the helix. Using the same diagonal for both
  // hands introduces a volume bias on non-planar flanks.
  if(s.left){
    for(const v of result.vertices) v[1]*=-1;
    for(const f of result.faces) [f[1],f[2]]=[f[2],f[1]];
  }
  return result;
}

export function generateShape(s:Shape):Surface {
  if(s.kind==="sweep") return sweep(s);
  if(s.kind==="thread") return thread(s);
  if(s.kind!=="loft") throw Error("Unknown generator");
  bounded(s.sections.length,2,64);
  const loops=s.sections.map(({z,profile:points},i)=>{
    bounded(z,-200,200);
    if(i && (z<=s.sections[i-1]!.z || points.length!==s.sections[0]!.profile.length)) throw Error("Loft needs corresponding vertices at increasing Z");
    return profile(points);
  });
  return connect(loops.map((loop,i)=>loop.map(([x,y])=>[x,y,s.sections[i]!.z])),loops[0]!,loops.at(-1)!);
}

/** Copy only the supported parameters. Never forward model-defined metadata to the viewer. */
export function shapeParameters(s:Shape):Shape {
  if(s.kind==="thread"){
    const {radius,depth,pitch,length,left,segments}=s;
    if(left!==undefined && typeof left!=="boolean") throw Error("Thread handedness must be a boolean");
    return {kind:s.kind,radius,depth,pitch,length,...(left!==undefined?{left}:{}),...(segments!==undefined?{segments}:{})};
  }
  const copy=<T extends number[]>(points:T[],limit:number,n:number) => {
    if(!Array.isArray(points)||points.length>limit) throw Error("Invalid point count");
    return points.map(p=>{checkPoint(p,n);return [...p] as T;});
  };
  if(s.kind==="sweep") return {kind:s.kind,profile:copy(s.profile,64,2),path:copy(s.path,80,3),
    ...(s.twist!==undefined?{twist:bounded(s.twist,-1440,1440)}:{}),...(s.endScale!==undefined?{endScale:bounded(s.endScale,.01,20)}:{})};
  if(s.kind==="loft" && Array.isArray(s.sections) && s.sections.length<=64) return {
    kind:s.kind,sections:s.sections.map(({profile,z})=>({z:bounded(z,-200,200),profile:copy(profile,64,2)})),
  };
  throw Error("Unknown generator or too many sections");
}

/** Explicit vertices use the forward transform corresponding to the implicit inverse field. */
export function deformShape(vertices:number[][],steps:Record<string,unknown>[]) {
  const get=(v:unknown,min:number,max:number)=>bounded(v as number,min,max);
  return vertices.map(([x=0,y=0,z=0]):V=>{
    for(const s of steps) {
      if(s.mod==="twist"){
        const a=get(s.k,-20,20)*y,c=Math.cos(a),t=Math.sin(a);
        [x,z]=[c*x+t*z,c*z-t*x];
      } else if(s.mod==="scale" && Array.isArray(s.by) && s.by.length===3) {
        x*=get(s.by[0],.01,40);y*=get(s.by[1],.01,40);z*=get(s.by[2],.01,40);
      } else if(s.mod==="taper"){
        const t=Math.max(0,Math.min(1,y/get(s.h,.01,400)+.5));
        const f=get(s.from,.01,20)*(1-t)+get(s.to,.01,20)*t;
        x*=f;z*=f;
      } else throw Error("Generated solids support twist, scale and taper");
    }
    checkPoint([x,y,z],3);
    return [x,y,z];
  });
}
