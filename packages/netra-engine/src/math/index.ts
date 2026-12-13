import {compileExpr} from "../three/math.generated.js";
import {measureParts, type V3} from "../three/anchors.js";
import {applyScenePatch, type ScenePatch} from "../three/patch.js";
import type {Scene3DSpec} from "../three/spec.js";
export {compileExpr,rng,gaussian,noise3,fbm,catmullRom,sampleCurve,gradient2,gradientDescent,pendulumStep,projectile,ramp} from "../three/math.generated.js";
export {rotateVec,axisAngleQuat,eulerToQuat,qMul} from "../three/ops.js";
export {qFromTo} from "../three/anchors.js";

const finite=(n:number)=>{if(!Number.isFinite(n)) throw Error("Expected a finite number");return n;};
const add=(a:V3,b:V3,k=1)=>a.map((v,i)=>v+b[i]!*k) as V3;
const dot=(a:V3,b:V3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=(a:V3)=>{const d=Math.hypot(...a);if(d<1e-12) throw Error("Zero vector");return a.map(v=>v/d) as V3;};
const cross=(a:V3,b:V3):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export type Point=V3|string;
export type MathQuery=
  | {op:"formula";expr:string;vars?:Record<string,number>}
  | {op:"sample"|"integrate"|"root";expr:string;from:number;to:number;count?:number;vars?:Record<string,number>}
  | {op:"solve";matrix:number[][];rhs:number[]}
  | {op:"stats";values:number[]}
  | {op:"distance"|"angle"|"dot"|"cross"|"direction"|"midpoint"|"subtract"|"add";a:Point;b:Point}
  | {op:"rotate"|"reflect"|"project";a:Point;axis:V3;origin?:Point;degrees?:number};

/** Solve Ax=b with scaled partial pivoting. No caller-owned rows are mutated. */
export function solveLinear(matrix:number[][],rhs:number[]):number[]{
  const n=matrix.length;
  if(!n||n>32||rhs.length!==n) throw Error("Expected a square matrix of order 1–32 and matching RHS");
  const rows=matrix.map((row,i)=>{
    if(row.length!==n) throw Error("Non-square matrix");
    const scale=Math.max(...row.map(Math.abs));
    if(!scale) throw Error("Singular matrix");
    return [...row, rhs[i]!].map(v=>finite(v)/scale);
  });
  for(let col=0;col<n;col++){
    let pivot=col;
    for(let r=col+1;r<n;r++) if(Math.abs(rows[r]![col]!)>Math.abs(rows[pivot]![col]!)) pivot=r;
    const line=rows[pivot]!,d=line[col]!;
    if(Math.abs(d)<1e-12) throw Error("Singular or ill-conditioned matrix");
    rows[pivot]=rows[col]!;rows[col]=line;
    for(let j=col;j<=n;j++) line[j]=finite(line[j]!/d);
    for(let i=0;i<n;i++) if(i!==col){
      const row=rows[i]!,k=row[col]!;
      for(let j=col;j<=n;j++) row[j]=finite(row[j]!-k*line[j]!);
    }
  }
  return rows.map(row=>row[n]!);
}

export function resolver(scene?:Scene3DSpec){
  const byId=new Map(measureParts(scene?.parts??[]).map(m=>[m.id,m]));
  return (a:Point):V3=>{
    if(Array.isArray(a)&&a.length===3) return a.map(finite) as V3;
    if(typeof a!=="string") throw Error("Expected [x,y,z] or @id.anchor");
    const match=/^@([\w-]+)(?:\.([\w-]+))?$/.exec(a);
    const m=match&&byId.get(match[1]!);
    const key=match?.[2]??"center";
    const point=m&&(key==="axis"?m.axis:key==="min"?m.bounds[0]:key==="max"?m.bounds[1]:Object.hasOwn(m.anchors,key)?m.anchors[key]:undefined);
    if(!point) throw Error("Unknown anchor "+a);
    return point;
  };
}

/** Evaluate related operations in one request. Formula functions take radians, geometric rotations take degrees. */
export function calculate(queries:MathQuery[],scene?:Scene3DSpec) {
  if(!queries.length||queries.length>48) throw Error("Expected 1–48 queries");
  const point=resolver(scene);
  return queries.map(q=>{
    if(q.op==="solve") return solveLinear(q.matrix,q.rhs);
    if(q.op==="stats"){
      if(!q.values.length||q.values.length>4096) throw Error("Expected 1–4096 samples");
      let mean=0,sum=0;
      q.values.forEach((x,i)=>{const delta=finite(x)-mean;mean+=delta/(i+1);sum+=delta*(x-mean);});
      return {min:Math.min(...q.values),max:Math.max(...q.values),mean:finite(mean),populationDeviation:finite(Math.sqrt(sum/q.values.length))};
    }
    if("expr" in q) {
      const f=compileExpr(q.expr,true);
      if(!f) throw Error("Invalid formula");
      if(q.op==="formula") return f(q.vars??{});
      const n=q.count??64, a=finite(q.from), b=finite(q.to);
      if(!Number.isInteger(n)||n<2||n>512) throw Error("Expected 2–512 intervals");
      const scope={...q.vars,x:a},y=(x:number)=>{scope.x=x;return f(scope);};
      if(q.op==="root"){
        let left=a,right=b,w=y(a);
        if(!w) return a;
        if(y(b)===0) return b;
        if(Math.sign(y(b))===Math.sign(w)) throw Error("Root needs opposite endpoint signs");
        for(let i=0;i<64;i++){
          const mid=(left+right)/2,v=y(mid);
          if(Math.abs(v)<1e-12) return mid;
          if(Math.sign(v)===Math.sign(w)){left=mid;w=v;}else right=mid;
        }
        const root=(left+right)/2;
        if(Math.abs(y(root))>1e-7) throw Error("Could not verify root");
        return root;
      }
      const dx=(b-a)/n;
      if(q.op==="sample") return Array.from({length:n+1},(_,i)=>[a+i*dx,y(a+i*dx)]);
      if(q.op!=="integrate" || n%2) throw Error("Simpson integration needs an even interval count");
      let total=y(a)+y(b);
      for(let i=1;i<n;i++) total+=(i%2?4:2)*y(a+i*dx);
      return finite(total*dx/3);
    }
    const a=point(q.a);
    if("b" in q){
      const b=point(q.b);
      switch(q.op){
        case "dot":return dot(a,b);
        case "cross":return cross(a,b);
        case "distance":return Math.hypot(...add(a,b,-1));
        case "direction":return unit(add(b,a,-1));
        case "midpoint":return add(a,add(b,a,-1),.5);
        case "angle":return Math.acos(Math.max(-1,Math.min(1,dot(unit(a),unit(b)))))*180/Math.PI;
        case "add":return add(a,b);
        case "subtract":return add(a,b,-1);
      }
    }
    const axis=unit(point(q.axis)),origin=point(q.origin??[0,0,0]),p=add(a,origin,-1);
    if(q.op==="project"||q.op==="reflect") return add(a,axis,-dot(p,axis)*(q.op==="reflect"?2:1));
    if(q.op!=="rotate") throw Error("Unsupported operation");
    const t=finite(q.degrees!)*Math.PI/180,c=Math.cos(t);
    return add(add(add(origin,p,c),cross(axis,p),Math.sin(t)),axis,dot(axis,p)*(1-c));
  });
}

export type Placement={id:string;anchor?:string;to:Point;offset?:V3;axes?:string};
/** Plan in world coordinates, resolving each target against the preceding placement.
 * Return one reversible patch batch. Refuse a constraint the engine could not satisfy. */
export function planPlacement(input:Scene3DSpec,items:Placement[]):ScenePatch[]{
  if(!items.length||items.length>24) throw Error("Expected 1–24 placements");
  let current=input;
  const patches:ScenePatch[]=[];
  for(const task of items){
    const point=resolver(current),from="@"+task.id+"."+(task.anchor??"center");
    const axes=task.axes??"xyz";
    if(!/^[xyz]{1,3}$/.test(axes)) throw Error("Use x, y, z or a combination");
    const target=add(point(task.to),point(task.offset??[0,0,0]));
    const delta=add(target,point(from),-1).map((v,k)=>axes.includes("xyz"[k]!)?v:0);
    if(Math.hypot(...delta)<1e-6) continue;
    const patch={op:"move",id:task.id,by:delta};
    const next=applyScenePatch(current,[patch]);
    if(!next.spec||!next.changed) throw Error(next.report[0]?.message??"Cannot place part");
    current=next.spec;
    const after=resolver(current);
    const wanted=add(after(task.to),point(task.offset??[0,0,0]));
    if(after(from).some((v,i)=>axes.includes("xyz"[i]!)&&Math.abs(v-wanted[i]!)>1e-4)) throw Error("Placement constraint unsatisfied for "+task.id);
    patches.push(patch);
  }
  return patches;
}
