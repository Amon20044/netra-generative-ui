import {pathFrames} from "../three/solids.generated.js";
import type {Scene3DPart} from "../three/spec.js";
import type {V3} from "../three/anchors.js";

export interface SplineRefine {
  /** 0 keeps the clicked points exactly; 1 evens out jagged control points the most. Default 0. */
  smooth?:number;
  /** Join the end back to the start: a loop track, a ring road, a closed pipe. */
  closed?:boolean;
  /** Roads: the steepest grade allowed, rise over run (0.08 = 8%). Heights are eased to respect it. */
  maxGrade?:number;
}
export type SplineOptions={id:string;kind:"road"|"tube";points:V3[];width:number;thickness?:number;color?:string}&SplineRefine;

const MAX_POINTS=40;
const dist=(a:V3,b:V3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

function checkPoints(points:V3[]){
  if(!Array.isArray(points)||points.length<2||points.length>MAX_POINTS)throw Error("Use 2 to 40 spline control points");
  for(const [i,p] of points.entries()){
    if(!Array.isArray(p)||p.length!==3||!p.every(n=>Number.isFinite(n)&&Math.abs(n)<=200))throw Error("Spline points must be finite vectors within ±200");
    if(i&&dist(p,points[i-1]!)<.0001)throw Error("Adjacent spline points must be distinct");
  }
}

export function splinePart({id,kind,points,width,thickness=.12,color,smooth,closed,maxGrade}:SplineOptions):Scene3DPart{
  if(!/^[a-z][a-z0-9_-]{0,39}$/.test(id)||Object.hasOwn(Object.prototype,id)) throw Error("Expected a lowercase spline id");
  if(kind!=="road"&&kind!=="tube") throw Error("Choose road or tube");
  checkPoints(points);
  if(![width,thickness].every(n=>Number.isFinite(n)&&n>=.02&&n<=40))throw Error("Use dimensions between 0.02 and 40");
  if(color&&!/^#[a-f\d]{6}$/i.test(color))throw Error("Expected a hex colour");
  const refine=!!smooth||!!closed||maxGrade!==undefined;
  const pts=refine?refineSplinePoints(points,{smooth,closed:!!closed&&points.length>=3,maxGrade:kind==="road"?maxGrade:undefined}):points.map(p=>[...p] as V3);
  return {id,type:kind==="road"?"ribbon":"tube",size:kind==="road"?[width,thickness]:[width/2],
    color:color??(kind==="road"?"#64798b":"#58bfbb"),points:pts};
}

/** A point on the centripetal Catmull-Rom segment p1→p2 (no cusps or self-loops, even with uneven spacing). */
function centripetal(p0:V3,p1:V3,p2:V3,p3:V3,t:number):V3{
  const knot=(a:V3,b:V3)=>Math.max(1e-6,Math.sqrt(dist(a,b)));
  const t1=knot(p0,p1),t2=t1+knot(p1,p2),t3=t2+knot(p2,p3);
  const u=t1+(t2-t1)*t;
  const lerp=(a:V3,b:V3,ta:number,tb:number):V3=>a.map((v,i)=>((tb-u)*v+(u-ta)*b[i]!)/(tb-ta)) as V3;
  const a1=lerp(p0,p1,0,t1),a2=lerp(p1,p2,t1,t2),a3=lerp(p2,p3,t2,t3);
  return lerp(lerp(a1,a2,0,t2),lerp(a2,a3,t1,t3),t1,t2);
}

/** Dense samples of the centripetal curve through `pts` (wrapping when closed). */
function sampleCurve(pts:V3[],closed:boolean,perSegment=24):V3[]{
  const n=pts.length;
  const at=(i:number):V3=>closed?pts[((i%n)+n)%n]!:i<0?pts[0]!.map((v,k)=>2*v-pts[1]![k]!) as V3:i>=n?pts[n-1]!.map((v,k)=>2*v-pts[n-2]![k]!) as V3:pts[i]!;
  const out:V3[]=[];
  const segments=closed?n:n-1;
  for(let s=0;s<segments;s++)for(let k=0;k<perSegment;k++)out.push(centripetal(at(s-1),at(s),at(s+1),at(s+2),k/perSegment));
  out.push(closed?[...pts[0]!] as V3:[...pts[n-1]!] as V3);
  return out;
}

/**
 * Turn rough clicked points into a clean, buildable path (at most 40 points, so it stays editable):
 * Taubin smoothing evens out jitter without shrinking the path, the result is resampled at equal arc
 * length along a centripetal Catmull-Rom curve, road grades are eased to `maxGrade`, and a closed path
 * ends where it starts. Endpoints of an open path stay where they were clicked (heights may ease with a grade limit).
 */
export function refineSplinePoints(points:V3[],{smooth=0,closed=false,maxGrade}:SplineRefine={}):V3[]{
  checkPoints(points);
  if(!Number.isFinite(smooth)||smooth<0||smooth>1)throw Error("smooth is between 0 and 1");
  if(maxGrade!==undefined&&!(Number.isFinite(maxGrade)&&maxGrade>=.005&&maxGrade<=1))throw Error("maxGrade is a rise-over-run between 0.005 and 1");
  let pts=points.map(p=>[...p] as V3);
  if(closed&&pts.length>2&&dist(pts[0]!,pts.at(-1)!)<1e-3)pts.pop();
  if(closed&&pts.length<3)throw Error("A closed spline needs at least 3 distinct points");
  const n=pts.length;
  // Taubin λ|μ smoothing: a shrink step then an inflate step, so jitter goes but the overall size stays.
  if(smooth>0&&n>=3){
    const rounds=Math.ceil(smooth*6);
    for(let r=0;r<rounds;r++)for(const f of [.5,-.53]){
      const next=pts.map(p=>[...p] as V3);
      for(let i=0;i<n;i++){
        if(!closed&&(i===0||i===n-1))continue;
        const a=pts[(i-1+n)%n]!,b=pts[(i+1)%n]!,p=pts[i]!;
        for(let k=0;k<3;k++)next[i]![k]=p[k]!+f*((a[k]!+b[k]!)/2-p[k]!);
      }
      pts=next;
    }
  }
  // Even spacing along the curve: uneven clicks are the main cause of overshoot and pinched road edges.
  if(smooth>0||closed){
    const dense=sampleCurve(pts,closed);
    const lengths=[0];
    for(let i=1;i<dense.length;i++)lengths.push(lengths[i-1]!+dist(dense[i]!,dense[i-1]!));
    const total=lengths.at(-1)!;
    const count=Math.max(closed?3:2,Math.min(closed?MAX_POINTS-1:MAX_POINTS,Math.round(n*(smooth>0?1.6:1))+(closed?1:0)));
    const steps=closed?count:count-1;
    const out:V3[]=[];
    let j=0;
    for(let s=0;s<count;s++){
      const target=total*s/steps;
      while(j<lengths.length-2&&lengths[j+1]!<target)j++;
      const span=lengths[j+1]!-lengths[j]!,t=span>0?(target-lengths[j]!)/span:0;
      out.push(dense[j]!.map((v,k)=>v+(dense[j+1]![k]!-v)*t) as V3);
    }
    if(!closed)out[out.length-1]=[...pts[n-1]!] as V3;
    pts=out;
  }
  // Grade limit: forward and backward passes cap the rise between neighbours by grade × horizontal run.
  if(maxGrade!==undefined){
    const run=(a:V3,b:V3)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
    for(let pass=0;pass<4;pass++){
      for(let i=1;i<pts.length;i++){const lim=maxGrade*run(pts[i]!,pts[i-1]!),d=pts[i]![1]-pts[i-1]![1];if(Math.abs(d)>lim)pts[i]![1]=pts[i-1]![1]+Math.sign(d)*lim;}
      for(let i=pts.length-2;i>=0;i--){const lim=maxGrade*run(pts[i]!,pts[i+1]!),d=pts[i]![1]-pts[i+1]![1];if(Math.abs(d)>lim)pts[i]![1]=pts[i+1]![1]+Math.sign(d)*lim;}
    }
  }
  const round=(p:V3)=>p.map(v=>Math.round(v*1e4)/1e4) as V3;
  pts=pts.map(round).filter((p,i,a)=>!i||dist(p,a[i-1]!)>=.0001);
  if(closed)pts.push([...pts[0]!] as V3);
  return pts;
}

/** Grade, turn radius and length of a path, so an agent can check a road before building it. */
export function splineReport(points:V3[],closed=false){
  checkPoints(points);
  const dense=sampleCurve(points.map(p=>[...p] as V3),closed&&points.length>2,16);
  let length=0,maxGrade=0,minRadius=Infinity;
  for(let i=1;i<dense.length;i++){
    const a=dense[i-1]!,b=dense[i]!,run=Math.hypot(b[0]-a[0],b[2]-a[2]);
    length+=dist(a,b);
    if(run>1e-4)maxGrade=Math.max(maxGrade,Math.abs(b[1]-a[1])/run);
    if(i<dense.length-1){
      const c=dense[i+1]!,flat=(p:V3,q:V3)=>Math.hypot(p[0]-q[0],p[2]-q[2]),ab=flat(a,b),bc=flat(b,c),ac=flat(a,c);
      const area=Math.abs((b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2]))/2;
      if(area>1e-9)minRadius=Math.min(minRadius,ab*bc*ac/(4*area));
    }
  }
  return {length:Math.round(length*1000)/1000,maxGrade:Math.round(maxGrade*1000)/1000,minTurnRadius:Number.isFinite(minRadius)?Math.round(minRadius*1000)/1000:null};
}

/** Sample an open path at equal arc-length intervals. Frames use parallel transport. */
export function sampleSpline(points:V3[],segments=64,up:V3=[0,1,0]){
  splinePart({id:"path",points,width:1,kind:"road"});
  if(!Number.isInteger(segments)||segments<1||segments>1024||up.length!==3||!up.every(Number.isFinite)||!Math.hypot(...up))throw Error("Invalid spline sampling options");
  const f=pathFrames(points,up,segments);
  return {length:f.length as number,points:f.P as V3[],tangents:f.T as V3[],normals:f.U as V3[]};
}
