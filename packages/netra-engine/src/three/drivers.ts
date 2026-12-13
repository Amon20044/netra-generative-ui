import {anchorPoint,parseAxis,parseRef,worldFrames,type V3} from "./anchors.js";
import type {Scene3DPart} from "./spec.js";

/** Map one measured input to a rotation in degrees or a translation in scene units.
 * Points are rest-world coordinates, so a pivot travels with its target's parent.
 * No expressions, arbitrary object paths, callbacks or integration over frame time.
 */
export type MotionDriver={
  source:string; target:string; input:"angle"|"displacement"; output:"rotate"|"translate";
  axis:string|V3; along?:string|V3; point?:string|V3; pivot?:string|V3;
  range:[number,number]; values:[number,number]; curve?:"linear"|"smooth"|"step";
};
export type ResolvedDriver=MotionDriver & {direction:V3; sense:V3; sample:V3; origin:V3};
const valid=(v:unknown,n:number):v is number[]=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6);

export function resolveDrivers(raw:unknown,parts:Scene3DPart[]):ResolvedDriver[] {
  if(!Array.isArray(raw)||raw.length>32) throw Error("Expected up to 32 motion drivers");
  const byId=new Map(parts.map(p=>[p.id,p])), frames=worldFrames(parts,new Set(),true);
  const drivers=new Map<string,ResolvedDriver>();
  function position(ref:unknown,id:string):V3 {
    if(valid(ref,3)) return [...ref] as V3;
    const a=parseRef(ref??id);
    const f=a&&frames.get(a.id), p=a&&byId.get(a.id);
    if(!a||!f||!p) throw Error("Invalid control point for "+id);
    return anchorPoint(p,f,a.anchor).map((v,i)=>v+a.offset[i]!) as V3;
  }
  for(const d of raw as MotionDriver[]) {
    const source=d&&byId.get(d.source),target=d&&byId.get(d.target);
    if(!source||!target||target.role==="ground"||drivers.has(d.target)) throw Error("A driver needs an existing source and one unique movable target");
    const direction=parseAxis(d.axis),sense=parseAxis(d.along??"x");
    if(!direction||!sense||!valid(d.range,2)||d.range[0]===d.range[1]||!valid(d.values,2)||
       !["angle","displacement"].includes(d.input)||!["rotate","translate"].includes(d.output)||
       !["linear","smooth","step"].includes(d.curve??"linear")) throw Error("Invalid driver axis, range, easing or channel for "+d.target);
    if(d.input==="angle"&&(!source.anim||source.anim.inherited||!["spin","swing"].includes(source.anim.type))) throw Error("Angle needs a spin or swing on "+d.source);
    const {source:from,target:to,input,output,range,values,curve,point,pivot}=d;
    if([point,pivot].some(v=>v!==undefined&&typeof v!=="string"&&!valid(v,3))) throw Error("Expected an anchor or world position");
    drivers.set(to,{source:from,target:to,input,output,range,values,axis:direction,...(d.along?{along:sense}:{}),
      ...(curve?{curve}:{}),...(point?{point}:{}),...(pivot?{pivot}:{}),
      direction,sense,sample:position(point,from),origin:position(pivot,to)});
  }
  const visiting=new Set<string>(),done=new Set<string>();
  function visit(id:string) {
    if(done.has(id))return;
    if(visiting.has(id)) throw Error("Motion cycle through "+id);
    visiting.add(id);
    const parent=byId.get(id)?.parent, driver=drivers.get(id);
    if(parent)visit(parent);
    if(driver)visit(driver.source);
    visiting.delete(id);done.add(id);
  }
  for(const id of drivers.keys())visit(id);
  return [...drivers.values()];
}
