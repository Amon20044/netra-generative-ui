/** One isolated document per caller. Only data crosses the model boundary. */
import {resolver,type Point,calculate,planPlacement,type Placement,type MathQuery} from "../math/index.js";
import {SceneDocument, type TransactionResult} from "../three/document.js";
import {closestName, coerceToSchema, schemaErrors} from "../utils/coerceArgs.js";
import {repairJson} from "../utils/repairJson.js";
import {SCENE_TOOL_SCHEMAS, describeScene, measureScene, sceneGraph} from "../three/patch.js";
import {normalizeScene3DReport, SCENE3D_PRIMS, SCENE3D_ASSETS, type Scene3DSpec} from "../three/spec.js";
import {sanitizeEdits} from "../three/meshkit.generated.js";
import {splinePart,splineReport,analyzeScene, clearance, exportScene, EXPORT_FORMATS, fromFlat, localSolid, meshScene, modifyMesh, sectionMesh, topology, type ExportFormat, type MeshStep} from "../geometry/index.js";

type Obj=Record<string,unknown>;
const object=(properties:Obj,required:string[]=[])=>({type:"object",properties,required,additionalProperties:false});
const num={type:"number"}, text={type:"string",minLength:1,maxLength:64};
const revision={type:"integer",minimum:0,description:"Revision returned by the last successful read or write."};
const list=(items:Obj,maxItems:number,minItems=1)=>({type:"array",items,minItems,maxItems});
const xy=list(num,2,2),vec=list(num,3,3),ring=list(xy,64,3);
const generator={oneOf:[
  object({kind:{const:"sweep"},profile:ring,path:list(vec,80,2),twist:num,endScale:num},["kind","profile","path"]),
  object({kind:{const:"loft"},sections:list(object({z:num,profile:ring},["z","profile"]),64,2)},["kind","sections"]),
  object({kind:{const:"thread"},radius:num,depth:num,length:num,pitch:num,left:{type:"boolean"},segments:{type:"integer",minimum:8,maximum:64}},["kind","radius","depth","length","pitch"]),
]};
const shapes=SCENE3D_PRIMS.filter(t=>t!=="proc");
const patchList=SCENE_TOOL_SCHEMAS.scene_patch.parameters.properties.patches;
const edits={op:{enum:["weld","smooth","decimate","solidify"]},tolerance:num,strength:num,iterations:{type:"integer"},ratio:num,crease:num,thickness:num};
const tool=(name:string,description:string,props:Obj={},required:string[]=[])=>({name,description,inputSchema:object({...props,sceneId:{...text,description:"Optional isolated document key, default main. Repeat on each call."}},required)});
const point={oneOf:[vec,text]};
const query=object({
  op:{enum:["formula","integrate","sample","root","stats","solve","dot","cross","angle","direction","distance","add","subtract","midpoint","rotate","reflect","project"]},
  a:point,b:point,expr:{type:"string",maxLength:160},vars:{type:"object"},from:num,to:num,count:{type:"integer"},
  origin:point,axis:vec,degrees:num,values:list(num,4096),matrix:list(list(num,32),32),rhs:list(num,32),
},["op"]);
export const sceneTools=[
  tool("scene_list","List session-local scene keys and revisions. Each document has independent history."),
  tool("scene_spline","Add a smooth road or tube from 2 to 40 world points or @part.anchor references. Width is full width or diameter. smooth 0..1 evens out rough points (0.5 is a good default for hand-placed points); closed joins the end to the start; maxGrade caps a road's slope (0.08 = 8%). The result reports length, steepest grade and tightest turn radius.",{
    revision,id:text,kind:{enum:["road","tube"]},width:num,thickness:num,points:list(point,40,2),color:text,
    smooth:{type:"number",minimum:0,maximum:1},closed:{type:"boolean"},maxGrade:{type:"number",minimum:.005,maximum:1}
  },["revision","id","kind","points","width"]),
  tool("scene_rig","Attach child subtrees to a movable part, keeping their world pose. motion replaces the scene's rig: one entry per rigid assembly, by joint kind: {turn:'fan',axis:'x',at:'@shaft.center',speed:3} | {swing:'door',at:'@door.left',range:[0,80]} | {slide:'piston-*',dir:'y',range:[0,0.4],stagger:0.25} | {orbit:'moon',around:'@earth.center'} | {pulse:'heart',kind:'beat'} | {follow:'gear-b',of:'gear-a'}; everything attached to a target moves with it. Optional spin or swing on the root only. Use self for a shaft. Drivers explicitly move outsiders. Input angle in degrees or displacement of point along an axis. range maps to values, clamped. step triggers at range end.",{
    revision,root:text,children:list(text,64),motion:list({type:"object"},24,0),anim:object({type:{enum:["spin","swing"]},axis:point,axisSpace:{enum:["parent","local","world"]},speed:num,amp:num,pivot:point},["type","axis","speed"]),
    drivers:list(object({source:text,target:text,input:{enum:["angle","displacement"]},output:{enum:["translate","rotate"]},axis:point,along:point,point,pivot:point,curve:{enum:["smooth","step","linear"]},range:xy,values:xy},["source","target","input","output","axis","range","values"]),32,0)
  },["revision","root"]),
  tool("scene_math","Batch queries. For vectors a,b accept [x,y,z] or @part.anchor. Rotate a around axis at origin by degrees. Reflect or project a on the plane with normal axis. Scalar expr uses radians. Integrate, sample and root use x from..to. Solve matrix/rhs or get stats of values.",{queries:list(query,48)},["queries"]),
  tool("scene_place","Snap anchors in order in one undo step. Example {id:'post',anchor:'bottom',to:'@base.top',offset:[0,0.1,0]}. Optional axes like y constrain translation. Anchors follow local faces.",{
    revision,placements:list(object({id:text,anchor:text,to:point,offset:vec,axes:text},["id","to"]),24),
  },["revision","placements"]),
  tool("scene_create","Start a document (up to 8 per session). Use Y up, local positions, entity paths for groups and role ground for fixed parts. A part needs an id and type.",{
    scene:{type:"object",properties:{
      parts:list({type:"object",properties:{id:text,type:{enum:shapes},parent:text,entity:text,size:list(num,8),pos:vec,rot:vec,generator},required:["id","type"]},480),
      asset:{enum:Object.keys(SCENE3D_ASSETS)},params:{type:"object"},ops:list({type:"object"},60,0),timeline:{type:"object"},rig:list({type:"object"},24,0),drivers:list({type:"object"},32,0),
    }},
  },["scene"]),
  tool("scene_read","Read the outline, available edits, revision and undo state. Pass ids for authored parameters.",{ids:list(text,32)}),
  tool("scene_measure","Read world dimensions and attachment anchors. Filter by part id for smaller replies.",{ids:list(text,32)}),
  tool("scene_patch","Commit an atomic patch batch. For box/cylinder use edit.add with a step (loopcut, bevel, inset, extrude, transform, subdivide). Use update.set.generator to regenerate a parametric part.",{
    revision,patches:{...patchList,minItems:1},opId:text,requireClosed:{type:"boolean"},
  },["revision","patches"]),
  tool("scene_generate","Add a parametric sweep, polygon loft or thread. Use matching section vertices, increasing Z, twist in degrees. Thread radius is the outer radius.",{
    revision,id:text,generator,pos:vec,rot:vec,entity:text,parent:text,color:text,
  },["revision","id","generator"]),
  tool("scene_mesh","Bake local geometry into an editable triangle mesh. This replaces the generator or primitive. Undo restores it. Solidify open sheets, weld seams, smooth or decimate.",{
    revision,id:text,steps:list(object(edits,["op"]),8),
  },["revision","id","steps"]),
  tool("scene_inspect","Inspect rest geometry. Returns topology, solids and optional pair contacts. Volume sums parts and counts overlapping material twice.",{ids:list(text,32),contacts:{type:"boolean"}}),
  tool("scene_clearance","Measure minimum separation between two rest meshes.",{a:text,b:text},["a","b"]),
  tool("scene_section","Cut a part with a world plane and report cross section area and loops.",{id:text,axis:{enum:["x","y","z"]},at:num},["id","axis","at"]),
  tool("scene_history","Undo or redo one committed change.",{revision,action:{enum:["undo","redo"]}},["revision","action"]),
  tool("scene_export","Export the current rest assembly. JSON retains editable scene data and animation.",{format:{enum:["json",...Object.keys(EXPORT_FORMATS)]}},["format"]),
];
export const openAITools=sceneTools.map(({name,description,inputSchema})=>({type:"function" as const,function:{name,description,parameters:inputSchema}}));
export const anthropicTools=sceneTools.map(({name,description,inputSchema})=>({name,description,input_schema:inputSchema}));
export interface SceneToolOptions {
  validate?:(scene:Scene3DSpec)=>readonly string[];
  output?:(file:{filename:string;mime:string;data:string|Uint8Array})=>unknown;
}

function checkJSON(value:unknown,depth=0) {
  if(depth>32) throw Error("Maximum argument depth exceeded");
  if(typeof value==="number"&&!Number.isFinite(value)) throw Error("Non-finite number");
  if(!value||typeof value!=="object") return;
  for(const [key,v] of Object.entries(value)) {
    if(["__proto__","constructor","prototype","code","moduleUrl"].includes(key)||(key==="type"&&v==="proc")) throw Error("Only declarative scene data is allowed");
    checkJSON(v,depth+1);
  }
}
// Validate the JSON Schema subset used by this catalogue, including callers without constrained decoding. Messages name the field, the expected values and what was sent.
function check(schema:Obj,v:unknown,path:string) {
  const errors=schemaErrors(schema,v,path,3);
  if(errors.length) throw Error(errors.join("; "));
}
function session(options:SceneToolOptions) {
  let doc:SceneDocument|undefined;
  const state=()=>({revision:doc!.rev,canUndo:doc!.canUndo,canRedo:doc!.canRedo,parts:doc!.spec?.parts?.length??0});
  const failure=(error:string)=>({ok:false,error,revision:doc?.rev??0});
  const receipt=(r:TransactionResult)=>r.ok?{ok:true,...state(),appliedRevision:r.rev,report:r.report}:{...failure(r.status),report:r.report};
  function call(name:string,input:Obj={}):Obj {
    // Adapter: repair what models commonly get wrong ("3" for 3, {x,y,z} for vectors, scene_id for sceneId, …) and tell the agent what changed.
    const def=sceneTools.find(t=>t.name===name);
    const {value:args,fixes}=def?coerceToSchema<Obj>(input,def.inputSchema as Obj,{path:name}):{value:input,fixes:[]};
    const result=run(name,args);
    return fixes.length?{...result,repaired:fixes.slice(0,12)}:result;
  }
  function run(name:string,args:Obj):Obj {
    try {
      const def=sceneTools.find(t=>t.name===name);
      if(!def) throw Error("Unknown tool");
      const raw=JSON.stringify(args);
      if(raw.length>520000) throw Error("Request exceeds size limit");
      checkJSON(args);
      check(def.inputSchema,args,name);
      if(name==="scene_math") return {ok:true,revision:doc?.rev??0,result:calculate(args.queries as MathQuery[],doc?.spec??undefined)};
      if(name==="scene_create"){
        if(doc) throw Error("Session already has a scene. Use scene_patch");
        const {spec,repairs}=normalizeScene3DReport(args.scene);
        const lost=repairs.filter(r=>r.kind==="lost");
        if(!spec||lost.length) return {...failure("Invalid scene"),repairs};
        const issues=options.validate?.(structuredClone(spec));
        if(issues?.length) return {...failure("Validation failed"),issues};
        doc=new SceneDocument(spec,24);
        return {ok:true,...state(),repairs,outline:describeScene(spec,1200)};
      }
      if(!doc?.spec) throw Error("Call scene_create first");
      const scene=doc.spec;
      const ok=(result:unknown)=>({ok:true,...state(),result});
      if(name!=="scene_patch"&&args.revision!==undefined&&args.revision!==doc.rev) return failure("conflict");
      if(name==="scene_history") return receipt(args.action==="undo"?doc.undo():doc.redo());
      const ids=args.ids as string[]|undefined;
      if(name==="scene_read") {
        const parts=ids?sceneGraph(scene)?.parts.filter(p=>ids.includes(p.id)):undefined;
        return ok({outline:describeScene(scene),parts,drivers:scene.drivers,
          hierarchy:scene.parts?.filter(p=>!ids||ids.includes(p.id)||ids.includes(p.parent??"")).map(p=>({id:p.id,parent:p.parent,entity:p.entity,role:p.role,motor:p.anim&&!p.anim.inherited?p.anim:undefined})),edits:["loopcut","extrude","inset","transform","bevel","subdivide"],history:doc.history.slice(-5)});
      }
      if(name==="scene_measure") return ok(measureScene(scene,ids));
      const build=()=>meshScene(scene,{maxTriangles:250000});
      if(name==="scene_inspect"){
        const meshes=build().filter(m=>!ids||ids.includes(m.id));
        if(!meshes.length) throw Error("No matching solid parts");
        if(args.contacts&&meshes.length>32) throw Error("Select up to 32 parts for contact checks");
        const result=analyzeScene(meshes,{contacts:!!args.contacts});
        const {floating,intersecting,...totals}=result.totals;
        return ok(args.contacts?result:{parts:result.parts,totals});
      }
      if(name==="scene_clearance"||name==="scene_section"){
        const meshes=build();
        const find=(id:unknown)=>{
          const part=meshes.find(m=>m.id===id);
          if(!part) throw Error("Missing mesh "+id);
          return part;
        };
        return ok(name==="scene_clearance"?clearance(find(args.a),find(args.b)):sectionMesh(find(args.id),{axis:args.axis as "x"|"y"|"z",at:Number(args.at)}));
      }
      if(name==="scene_export"){
        const file=args.format==="json"?{filename:"scene.json",mime:"application/json",data:JSON.stringify(scene)}:exportScene(build(),args.format as ExportFormat);
        return ok(options.output?options.output(file):file);
      }
      let patches=args.patches;
      let splineInfo:ReturnType<typeof splineReport>|undefined;
      if(name==="scene_spline"){
        const points=(args.points as Point[]).map(resolver(scene));
        const part=splinePart({id:String(args.id),kind:args.kind as "road"|"tube",points,width:Number(args.width),thickness:args.thickness as number|undefined,color:args.color as string|undefined,
          smooth:args.smooth as number|undefined,closed:args.closed as boolean|undefined,maxGrade:args.maxGrade as number|undefined});
        patches=[{op:"add",part}];
        splineInfo=splineReport(part.points as [number,number,number][]);
      }
      if(name==="scene_rig"){
        const root=scene.parts?.find(p=>p.id===args.root);
        if(!root||root.role==="ground")throw Error("Select a movable root");
        const ops:Obj[]=[];
        for(const id of new Set((args.children??[]) as string[])){
          const child=scene.parts?.find(p=>p.id===id);
          if(!child||child.role==="ground"||id===root.id)throw Error("Invalid child "+id);
          if(child.parent!==root.id)ops.push({op:"reparent",id,parent:root.id,preserve:"world"});
        }
        if(args.anim) ops.push({op:"update",id:root.id,set:{anim:args.anim}});
        if(args.drivers)ops.push({op:"scene",set:{drivers:args.drivers}});
        if(args.motion)ops.push({op:"scene",set:{rig:args.motion}});
        if(!ops.length)throw Error("No rig changes");
        patches=ops;
      }
      if(name==="scene_place"){
        const plan=planPlacement(scene,args.placements as Placement[]);
        if(!plan.length) return ok({alreadyPlaced:true});
        patches=plan;
      }
      if(name==="scene_generate"){
        const {revision:_,...part}=args;
        patches=[{op:"add",part:{...part,type:"polymesh"}}];
      }
      if(name==="scene_mesh"){
        const p=sceneGraph(scene)?.parts.find(p=>p.id===args.id);
        const rendered=scene.parts?.find(p=>p.id===args.id);
        if(!p||!rendered||p.type!==rendered.type||p.link) throw Error("Choose an authored part without live links or pending booleans");
        const solid=localSolid(rendered);
        if(!solid) throw Error("No local surface");
        const edited=modifyMesh({...fromFlat(solid,p.id),sheet:solid.sheet},args.steps as MeshStep[]);
        const {vertices,faces}=edited;
        if(vertices.length>12000||faces.length>24000||vertices.some(v=>v.some(x=>Math.abs(x)>200))) throw Error("Baked mesh exceeds scene limits");
        patches=[{op:"update",id:p.id,set:{type:"polymesh",vertices,faces},unset:["generator","base","size","edit","modifiers","sdf","noise","points","bevel","svg","obj","stations","depth","holes"]}];
      }
      for(const p of patches as Obj[]){
        if(p.op==="edit.add"&&!sanitizeEdits([p.step]).length) throw Error("Invalid mesh step");
      }
      const result=doc.apply(patches,{atomic:true,baseRevision:args.revision as number,opId:args.opId as string|undefined,label:name,
        validate(candidate){
          if(!candidate.parts?.length&&!candidate.asset) return ["A session needs a scene"];
          const issues=[...(options.validate?.(candidate)??[])];
          if(JSON.stringify(scene)===JSON.stringify(candidate)) issues.push("No change to the scene");
          if(args.requireClosed||name==="scene_mesh"){
            for(const m of meshScene(candidate,{maxTriangles:250000})) {
              if(!args.requireClosed&&m.id!==args.id) continue;
              const t=topology(m);
              if((args.requireClosed||!m.sheet)&&!t.closed) issues.push(m.id+" is open or degenerate");
            }
          }
          return issues;
        }});
      const done=receipt(result);
      return splineInfo&&done.ok?{...done,spline:splineInfo}:done;
    } catch(e) { return failure(e instanceof Error?e.message:"Invalid tool request"); }
  }
  return {call,get revision(){return doc?.rev??0;},get snapshot(){return doc?.spec?structuredClone(doc.spec):null;}};
}

/** Explicit per-call keys avoid a shared active scene race between concurrent clients. */
export function createSceneTools(options:SceneToolOptions={}) {
  const docs=new Map<string,ReturnType<typeof session>>();
  function call(asked:string,input:Obj|string={}):Obj {
    // Arguments sent as JSON text (some clients double-encode them) are repaired and parsed.
    const parsed=typeof input==="string"?repairJson<Obj>(input,{expect:"object"}):{ok:true,value:input};
    const args=parsed.value;
    if(!parsed.ok||!args||typeof args!=="object"||Array.isArray(args))return {ok:false,error:"Expected tool arguments as a JSON object"};
    const names=[...sceneTools.map(t=>t.name),"scene_list"];
    const name=names.includes(asked)?asked:names.find(n=>n.replace(/[_\s.-]/g,"").toLowerCase()===String(asked).replace(/[_\s.-]/g,"").toLowerCase()||n==="scene_"+asked);
    if(!name){
      const near=closestName(String(asked),names,"scene_");
      return {ok:false,error:`Unknown tool ${JSON.stringify(String(asked).slice(0,60))}.${near?` Did you mean ${near}?`:""} Tools: ${names.join(", ")}`};
    }
    const {sceneId="main",...params}=args;
    if(typeof sceneId!=="string"||!/^[-a-zA-Z0-9_]{1,64}$/.test(sceneId))return {ok:false,error:"Invalid sceneId"};
    if(name==="scene_list")return {ok:true,scenes:[...docs].map(([id,d])=>({sceneId:id,revision:d.revision}))};
    if(name==="scene_create"&&!docs.has(sceneId)&&docs.size>=8)return {ok:false,error:"Session limit is 8 scenes"};
    const doc=docs.get(sceneId)??session(options);
    const result=doc.call(name,params);
    if(name==="scene_create"&&result.ok)docs.set(sceneId,doc);
    return sceneId==="main"?result:{...result,sceneId};
  }
  return {call,snapshotFor:(id:string)=>docs.get(id)?.snapshot??null,get snapshot(){return docs.get("main")?.snapshot??null;}};
}
