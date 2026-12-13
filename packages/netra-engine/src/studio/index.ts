/** Optional editor. Three and its file loaders stay outside the streamed viewer. */
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {splinePart,type SplineOptions, localSolid, MATERIAL_PRESETS } from "../geometry/index.js";
import { worldFrames } from "../three/anchors.js";
import { normalizeScene3DReport, type Scene3DPart, type Scene3DSpec } from "../three/spec.js";

export type Mode="translate"|"rotate"|"scale";
export type StudioState={
  objects:{id:string;name:string;parent?:string}[];
  selected:string;
  path?:SplineOptions;
  editablePath:boolean;
  parent:string;
  triangles:number;
  position:number[];
  rotation:number[];
  scale:number[];
  undo:boolean;redo:boolean;isolated:boolean;native:boolean;
};
type Entry={node:T.Group;surface:T.Object3D;part?:Scene3DPart;triangles:number};
type Command={keep?:Entry[];undo:()=>void;redo:()=>void};
const maxTriangles=2_000_000;
function materialOf(part:Scene3DPart) {
  const preset=part.material && Object.hasOwn(MATERIAL_PRESETS,part.material)?MATERIAL_PRESETS[part.material]:undefined;
  return new T.MeshStandardMaterial({color:part.color??preset?.c??0xb8c4ce,roughness:preset?.r??.45,metalness:preset?.m??.1,side:T.DoubleSide});
}
function pose(node:T.Object3D) {return {p:node.position.clone(),q:node.quaternion.clone(),s:node.scale.clone()};}
function restore(node:T.Object3D,m:ReturnType<typeof pose>){node.position.copy(m.p);node.quaternion.copy(m.q);node.scale.copy(m.s);}
function release(objects:T.Object3D[]){
  const resources=new Set<{dispose:()=>void}>();
  for(const root of objects) root.traverse(obj=>{
    if(!(obj instanceof T.Mesh||obj instanceof T.Line||obj instanceof T.Points)) return;
    resources.add(obj.geometry);
    for(const m of Array.isArray(obj.material)?obj.material:[obj.material]){
      resources.add(m);
      for(const value of Object.values(m)) if(value instanceof T.Texture) resources.add(value);
    }
  });
  resources.forEach(r=>r.dispose());
}

async function readAsset(file:File) {
  if(file.size>64*1024*1024) throw Error("Choose a model up to 64 MiB.");
  const manager=new T.LoadingManager();
  manager.setURLModifier(url=>{
    if(!/^(blob:|data:)/.test(url)) throw Error("Embed all resources inside the model.");
    return url;
  });
  if(/\.glb$/i.test(file.name)){
    const {GLTFLoader}=await import("three/examples/jsm/loaders/GLTFLoader.js");
    const data=await file.arrayBuffer();
    const view=new DataView(data);
    if(view.byteLength<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2) throw Error("Expected GLB 2.0");
    const json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,view.getUint32(12,true))));
    if(json.buffers?.some((b:{uri?:string})=>b.uri)||json.images?.some((b:{uri?:string})=>b.uri)) throw Error("Use a self-contained GLB with embedded buffer views.");
    if(json.accessors?.some((a:{count:number})=>a.count>maxTriangles*3)||json.nodes?.length>10000) throw Error("Asset exceeds editor limits.");
    return (await new GLTFLoader(manager).parseAsync(data,"")).scene;
  }
  if(/\.obj$/i.test(file.name)){
    const {OBJLoader}=await import("three/examples/jsm/loaders/OBJLoader.js");
    return new OBJLoader(manager).parse(await file.text());
  }
  if(/\.stl$/i.test(file.name)){
    const {STLLoader}=await import("three/examples/jsm/loaders/STLLoader.js");
    const geo=new STLLoader(manager).parse(await file.arrayBuffer());
    if(!geo.getAttribute("normal")) geo.computeVertexNormals();
    return new T.Mesh(geo,new T.MeshStandardMaterial({color:0xc5d3dc,roughness:.43,metalness:.32}));
  }
  throw Error("Open GLB, OBJ or STL.");
}

/** Mount on an empty host. An on-demand renderer and transform history share geometry buffers. */
export function createStudio(host:HTMLElement,source:unknown,change:(state:StudioState)=>void) {
  const initial=normalizeScene3DReport(source);
  if(!initial.spec?.parts?.length || initial.repairs.some(r=>r.kind==="lost")) throw Error("Choose an editable parts scene.");
  const spec=initial.spec;
  const entries=new Map<string,Entry>(),cache=new Map<string,T.BufferGeometry>(),all=new Set<Entry>();
  const root=new T.Group();
  let path:SplineOptions|undefined;
  let editing:Entry|undefined;
  let snapped=false;
  const parentId=(node:T.Object3D)=>node.parent===root?"":node.parent?.name??"";
  let total=0,serial=0,isolated=false,selected="",disposed=false;
  const geometry=(p:Scene3DPart)=>{
    if(p.link||p.type==="proc"||p.type==="stream") throw Error("Live links, scripted geometry and particles need the playback viewer.");
    const key=JSON.stringify([p.type,p.base,p.edit,p.size,p.points,p.depth,p.bevel,p.sdf,p.res,p.smooth,p.extent,p.noise,p.dir,p.stations,p.vertices,p.faces,p.holes,p.closed,p.up,p.svg,p.obj]);
    const hit=cache.get(key);
    if(hit) return hit;
    const m=localSolid(p,{segments:64});
    if(!m?.i.length) throw Error("Could not build "+p.id);
    let geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(m.p,3));geo.setIndex(m.i);
    if(["box","mesh","gear","extrude","polymesh"].includes(p.type)) geo=geo.toNonIndexed();
    geo.computeVertexNormals();
    cache.set(key,geo);
    return geo;
  };
  const make=(p:Scene3DPart)=>{
    const geo=geometry(p);
    const triangles=(geo.index??geo.getAttribute("position")).count/3;
    const node=new T.Group(),surface=new T.Mesh(geo,materialOf(p));
    node.name=p.id;node.add(surface);
    return {node,surface,part:p,triangles};
  };
  const frames=worldFrames(spec.parts!,new Set(),true);
  for(const p of spec.parts!){
    const e=make(p), f=frames.get(p.id)!;
    total+=e.triangles;
    if(total>maxTriangles) throw Error("This scene exceeds two million triangles.");
    e.node.position.fromArray(f.pos);e.node.quaternion.fromArray(f.quat);e.node.scale.fromArray(f.scale);
    entries.set(p.id,e);all.add(e);
  }
  // Netra parent positions rotate with the parent, but its authored size is per mesh.
  // Attach in world space with unit parent scale and keep part scale on the surface.
  for(const e of entries.values()){
    e.surface.scale.copy(e.node.scale);e.node.scale.setScalar(1);
    const parent=e.part?.parent&&frames.get(e.part.parent);
    if(parent) {
      const inverse=new T.Quaternion().fromArray(parent.quat).invert();
      e.node.position.sub(new T.Vector3().fromArray(parent.pos)).applyQuaternion(inverse);
      e.node.quaternion.premultiply(inverse);
    }
    (entries.get(e.part?.parent??"")?.node??root).add(e.node);
  }
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.75));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  const canvas=renderer.domElement;
  canvas.setAttribute("aria-label","3D editor viewport");canvas.tabIndex=0;
  host.append(canvas);
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.01,1000);
  const env=new RoomEnvironment(),pmrem=new T.PMREMGenerator(renderer),light=pmrem.fromScene(env,.045);
  scene.environment=light.texture;env.dispose();pmrem.dispose();
  const keyLight=new T.DirectionalLight(0xffebd2,2.1);
  keyLight.position.set(4,7,4);
  const fill=new T.HemisphereLight(0xdfefff,0xbab0b2,1.1);
  const grid=new T.GridHelper(100,100,0x52606d,0x34404c);
  const orbit=new OrbitControls(camera,canvas);
  const gizmo=new TransformControls(camera,canvas);
  gizmo.setSize(.86);
  scene.add(root,keyLight,fill,grid,gizmo.getHelper());
  const box=new T.Box3Helper(new T.Box3(),new T.Color(0xffac78));
  scene.add(box);
  const guidelines=new T.Group();
  scene.add(guidelines);
  const past:Command[]=[],future:Command[]=[];
  const get=()=>entries.get(selected);
  let frame=0;
  function draw(){
    if(disposed||frame) return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const current=get();
      box.visible=!!current&&!path;
      if(current) box.box.setFromObject(current.node);
      renderer.render(scene,camera);
    });
  }
  const refresh=()=>{
    const e=get();
    if(e&&!path) gizmo.attach(e.node);else gizmo.detach();
    for(const item of entries.values()){
      let visible=!isolated||!e;
      for(let n:T.Object3D|null=item.node;n&&!visible;n=n.parent) if(n===e?.node) visible=true;
      item.surface.visible=visible&&item!==editing;
    }
    const objects:StudioState["objects"]=[];
    root.traverse(node=>{
      if(!node.name)return;
      const item=entries.get(node.name);
      if(item?.node===node)objects.push({id:node.name,name:item.part?.label||node.name,parent:parentId(node)});
    });
    change({objects, path:path?structuredClone(path):undefined,parent:e?parentId(e.node):"",
      editablePath:!!e?.part&&["tube","ribbon"].includes(e.part.type)&&!!e.part.points&&e.part.points.length<=40,
      selected,triangles:total,position:e?.node.position.toArray()??[],scale:e?.node.scale.toArray()??[],
      rotation:e?[e.node.rotation.x,e.node.rotation.y,e.node.rotation.z].map(T.MathUtils.radToDeg):[],
      undo:!!past.length,redo:!!future.length,isolated,native:[...entries.values()].every(o=>o.part)});
    draw();
  };
  function fit(selection=false){
    const bounds=new T.Box3().setFromObject(selection&&get()?get()!.node:root);
    if(bounds.isEmpty()) return;
    const center=bounds.getCenter(new T.Vector3()),radius=Math.max(bounds.getSize(new T.Vector3()).length()*.5,.001);
    const angle=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(camera.aspect,1));
    const distance=radius*1.12/Math.sin(angle);
    const direction=camera.position.clone().sub(orbit.target);
    if(!direction.lengthSq()) direction.set(1,.69,1.72);
    camera.near=distance/2500;camera.far=distance*500;camera.updateProjectionMatrix();
    camera.position.copy(center).addScaledVector(direction.normalize(),distance);
    orbit.target.copy(center);orbit.update();
    grid.position.y=bounds.min.y-radius*.005;
    grid.scale.setScalar(10**Math.floor(Math.log10(radius/2)));
    draw();
  }
  function resize(){
    const w=Math.max(host.clientWidth,1),h=Math.max(host.clientHeight,1);
    renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();draw();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(host);resize();
  function commit(c:Command){
    past.push(c);if(past.length>80) past.shift();future.length=0;
    // Bound detached imports as well as the visible scene. Geometry is shared across transforms.
    const retained=()=>new Set([...entries.values(),...past.flatMap(c=>c.keep??[])]);
    let keep=retained();
    while(past.length>1&&[...keep].reduce((sum,e)=>sum+e.triangles,0)>maxTriangles*2){past.shift();keep=retained();}
    for(const item of all)if(!keep.has(item)){
      if(!item.part)release([item.surface]);
      else if(item.surface instanceof T.Mesh)item.surface.material.dispose();
      all.delete(item);
    }
    refresh();
  }
  function showPath(next?:SplineOptions){
    if(next&&next.points.length>1)splinePart(next);
    path=next;
    release([guidelines]);guidelines.clear();
    if(!next){editing=undefined;refresh();return;}
    const basis=editing?.surface;
    if(basis){basis.updateWorldMatrix(true,false);guidelines.matrix.copy(basis.matrixWorld);}
    else guidelines.matrix.identity();
    guidelines.matrixAutoUpdate=false;guidelines.matrixWorldNeedsUpdate=true;
    const pts=next.points.map(v=>new T.Vector3(...v));
    const radius=Math.max(.035,Math.min(.18,next.width*.13));
    const ball=new T.SphereGeometry(radius,12,8);
    const marker=new T.MeshBasicMaterial({color:0xffad74,depthTest:false});
    for(const pt of pts){
      const m=new T.Mesh(ball,marker);m.position.copy(pt);m.renderOrder=5;guidelines.add(m);
    }
    if(pts.length>=2){
      // The centre line follows the refined curve (smoothing, loop, grade limit) that Finish will build.
      const part=splinePart(next);
      const shown=(part.points as [number,number,number][]).map(v=>new T.Vector3(...v));
      const curve=new T.CatmullRomCurve3(shown,false,"centripetal");
      const geo=new T.BufferGeometry().setFromPoints(curve.getSpacedPoints(shown.length*12));
      const centerline=new T.Line(geo,new T.LineBasicMaterial({color:0xffbd80,depthTest:false}));
      centerline.renderOrder=4;guidelines.add(centerline);
      const m=localSolid(part);
      if(m){
        const preview=new T.BufferGeometry();
        preview.setAttribute("position",new T.Float32BufferAttribute(m.p,3));preview.setIndex(m.i);preview.computeVertexNormals();
        guidelines.add(new T.Mesh(preview,new T.MeshStandardMaterial({color:0x55bcb8,transparent:true,opacity:.75,side:T.DoubleSide})));
      }
    }
    refresh();
  }
  function record(node:T.Object3D,before:ReturnType<typeof pose>){
    const after=pose(node);
    if(after.s.toArray().some(v=>!Number.isFinite(v)||Math.abs(v)<1e-6)){restore(node,before);refresh();return;}
    if(before.p.equals(after.p)&&before.s.equals(after.s)&&before.q.equals(after.q)) return;
    const set=(m:typeof before)=>{restore(node,m);selected=node.name;};
    commit({undo:()=>set(before),redo:()=>set(after)});
  }
  let initialPose:ReturnType<typeof pose>|undefined;
  gizmo.addEventListener("dragging-changed",e=>{orbit.enabled=!e.value;});
  gizmo.addEventListener("mouseDown",()=>{if(get()) initialPose=pose(get()!.node);});
  gizmo.addEventListener("mouseUp",()=>{if(get()&&initialPose) record(get()!.node,initialPose);initialPose=undefined;});
  gizmo.addEventListener("change",draw);orbit.addEventListener("change",draw);
  const ray=new T.Raycaster();
  let down:T.Vector2|null=null;
  canvas.addEventListener("pointerdown",e=>{down=gizmo.dragging?null:new T.Vector2(e.clientX,e.clientY);});
  canvas.addEventListener("pointerup",e=>{
    if(!down||down.distanceTo(new T.Vector2(e.clientX,e.clientY))>4||e.button!==0) return;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera);
    if(path){
      const r=ray.ray.clone().applyMatrix4(guidelines.matrix.clone().invert());
      const y=path.points.at(-1)?.[1]??grid.position.y+path.thickness!;
      const hit=r.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-y),new T.Vector3());
      if(!hit||path.points.length>=40)return;
      if(snapped){hit.x=Math.round(hit.x*10)/10;hit.z=Math.round(hit.z*10)/10;}
      if(hit.toArray().some(v=>Math.abs(v)>200)||path.points.length&&hit.distanceTo(new T.Vector3(...path.points.at(-1)!))<.0001)return;
      showPath({...path,points:[...path.points,hit.toArray()]});return;
    }
    const hits=ray.intersectObjects([...entries.values()].filter(e=>e.surface.visible).map(e=>e.surface),true);
    let obj:T.Object3D|null=hits[0]?.object??null;
    while(obj&&entries.get(obj.name)?.node!==obj) obj=obj.parent;
    if(obj||!isolated){selected=obj?.name??"";refresh();}
  });
  function add(e:Entry){
    if(disposed) {release([e.node]);return;}
    if(total+e.triangles>maxTriangles||entries.size>=480) throw Error("Scene limit reached. Reduce triangles or remove parts.");
    const id=e.node.name;
    all.add(e);
    const redo=()=>{root.add(e.node);entries.set(id,e);selected=id;total+=e.triangles;};
    const undo=()=>{root.remove(e.node);entries.delete(id);selected="";isolated=false;total-=e.triangles;};
    redo();commit({undo,redo,keep:[e]});
  }
  function unique(label:string){let id=label;while(entries.has(id)) id=label+"-"+(++serial);return id;}
  fit();refresh();
  return {
    select(id:string){if(!id||entries.has(id)){selected=id;if(!id) isolated=false;refresh();}},
    mode(mode:Mode){gizmo.setMode(mode);draw();},
    snap(on:boolean){snapped=on;gizmo.setTranslationSnap(on ? 0.1 : null);gizmo.setScaleSnap(on ? 0.1 : null);gizmo.setRotationSnap(on?Math.PI/12:null);},
    space(local:boolean){gizmo.setSpace(local?"local":"world");draw();},
    startPath(edit=false){
      if(path)return;
      editing=edit?get():undefined;
      const p=editing?.part;
      const road=p?.type!=="tube";
      if(edit&&(!p?.points||!["ribbon","tube"].includes(p.type)||p.points.length>40)){editing=undefined;throw Error("Select an editable road or tube.");}
      isolated=false;
      if(!editing)selected="";
      showPath({id:p?.id??unique("road"),kind:road?"road":"tube",width:(p?.size?.[0]??1)*(road?1:2),
        thickness:road?p?.size?.[1]??.12:.12,color:p?.color,points:structuredClone(p?.points??[]) as SplineOptions["points"]});
    },
    updatePath(next:SplineOptions){
      if(!path||next.id!==path.id)throw Error("Start a spline first.");
      splinePart({...next,points:next.points.length<2?[[0,0,0],[1,0,0]]:next.points});
      if(next.points.some(p=>p.length!==3||p.some(n=>!Number.isFinite(n)||Math.abs(n)>200)))throw Error("Invalid control point");
      showPath(structuredClone(next));
    },
    cancelPath(){showPath();},
    finishPath(){
      if(!path)throw Error("Start a spline first");
      const part=splinePart(path);
      if(editing?.part&&editing.surface instanceof T.Mesh){
        const item=editing,mesh=editing.surface,previous=editing.part;
        const next={...previous,...part}, geo=geometry(next);
        const n=(geo.index??geo.getAttribute("position")).count/3;
        if(total+n-item.triangles>maxTriangles)throw Error("Scene limit reached");
        const replace=(p:Scene3DPart)=>{
          total-=item.triangles;item.part=p;mesh.geometry=geometry(p);
          item.triangles=(mesh.geometry.index??mesh.geometry.getAttribute("position")).count/3;
          total+=item.triangles;selected=item.node.name;
        };
        replace(next);showPath();commit({undo:()=>replace(previous),redo:()=>replace(next)});
      }else{
        add(make(part));showPath();fit();
      }
    },
    parent(id:string){
      const e=get(),before=e?.node.parent,target=id?entries.get(id)?.node:root;
      if(!e||!before||!target||target===before)return;
      if(e.node.getObjectById(target.id))throw Error("A part cannot be parented to itself or its descendants.");
      const owner=entries.get(id)?.part;
      if(owner?.role==="ground"||e.part?.role==="ground"&&id)throw Error("Keep ground separate from moving assemblies.");
      if(owner?.entity&&e.part?.entity&&owner.entity.split("/")[0]!==e.part.entity.split("/")[0])throw Error("Parts belong to separate assemblies.");
      let depth=0;for(let n:T.Object3D|null=target;n&&n!==root;n=n.parent)depth++;
      e.node.traverse(obj=>{
        if(entries.get(obj.name)?.node!==obj)return;
        let level=depth;for(let n:T.Object3D|null=obj;n&&n!==e.node;n=n.parent)level++;
        if(level>8)throw Error("Hierarchy exceeds eight levels.");
      });
      const old=pose(e.node);e.node.updateWorldMatrix(true,false);
      const world=e.node.matrixWorld.clone();
      const attach=(p:T.Object3D,at:ReturnType<typeof pose>)=>{p.add(e.node);restore(e.node,at);selected=e.node.name;};
      target.attach(e.node);e.node.updateWorldMatrix(true,false);
      if(world.elements.some((x,i)=>Math.abs(x-e.node.matrixWorld.elements[i]!)>1e-5)){
        attach(before,old);throw Error("Cannot preserve pose under nonuniform scale.");
      }
      const changed=pose(e.node);
      commit({undo:()=>attach(before,old),redo:()=>attach(target,changed)});
    },
    isolate(){if(get()){isolated=!isolated;refresh();}},
    fit,
    set(field:"position"|"scale"|"rotation",axis:"x"|"y"|"z",value:number){
      const obj=get()?.node;
      if(!obj||!Number.isFinite(value)||Math.abs(value)>1e7) return;
      const previous=pose(obj);
      obj[field][axis]=field==="rotation"?T.MathUtils.degToRad(value):value;
      record(obj,previous);
    },
    remove(){
      const item=get(),parent=item?.node.parent;
      if(!item||!parent) return;
      const gone=[...entries.values()].filter(e=>item.node.getObjectById(e.node.id));
      const undo=()=>{
        parent.add(item.node);
        for(const e of gone){entries.set(e.node.name,e);total+=e.triangles;}
        selected=item.node.name;
      };
      const redo=()=>{
        parent.remove(item.node);
        for(const e of gone){entries.delete(e.node.name);total-=e.triangles;}
        isolated=false;selected="";
      };
      redo();commit({undo,redo,keep:gone});
    },
    ground(){
      const node=get()?.node;
      if(!node) return;
      const previous=pose(node),world=node.getWorldPosition(new T.Vector3());
      world.y-=new T.Box3().setFromObject(node,true).min.y;
      node.position.copy(node.parent!.worldToLocal(world));record(node,previous);
    },
    add(type:"box"|"sphere"|"cylinder"){
      const id=unique(type),bounds=new T.Box3().setFromObject(root);
      const entry=make({type,id,color:"#d2e2e8",size:type==="sphere"?[.5]:type==="cylinder"?[.5,.5,1]:[1,1,1]});
      entry.node.position.set(bounds.isEmpty()?0:bounds.max.x+.75,bounds.isEmpty()?.5:bounds.min.y+.5,0);add(entry);fit();
    },
    async import(file:File){
      const surface=await readAsset(file);
      let triangles=0;
      surface.traverse(o=>{if(o instanceof T.Mesh) triangles+=(o.geometry.index??o.geometry.getAttribute("position")).count/3*(o instanceof T.InstancedMesh?o.count:1);});
      const bounds=new T.Box3().setFromObject(surface),center=bounds.getCenter(new T.Vector3());
      if(!triangles||!Number.isFinite(bounds.getSize(new T.Vector3()).length())||bounds.isEmpty()){
        release([surface]);throw Error("No finite mesh in this file.");
      }
      const node=new T.Group();node.name=unique(file.name);
      const current=new T.Box3().setFromObject(root);
      surface.position.sub(center);node.add(surface);
      node.position.set(current.isEmpty()?0:current.max.x+(bounds.max.x-center.x)+.3,(current.isEmpty()?0:current.min.y)+center.y-bounds.min.y,0);
      try{add({node,surface,triangles});}catch(error){release([surface]);throw error;}
      if(!disposed) fit();
    },
    undo(){const c=past.pop();if(c){c.undo();future.push(c);refresh();}},
    redo(){const c=future.pop();if(c){c.redo();past.push(c);refresh();}},
    async glb(){
      const {GLTFExporter}=await import("three/examples/jsm/exporters/GLTFExporter.js");
      root.updateMatrixWorld(true);
      return new GLTFExporter().parseAsync(root,{binary:true,onlyVisible:false}) as Promise<ArrayBuffer>;
    },
    snapshot():Scene3DSpec{
      root.updateMatrixWorld(true);
      const parts=[...entries.values()].map(({node,surface,part})=>{
        if(!part) throw Error("Use GLB to include imported geometry.");
        const {rot,at,span,axis,attach,roll,level,...base}=part;
        const pos=new T.Vector3(),q=new T.Quaternion(),sc=new T.Vector3();
        surface.matrixWorld.decompose(pos,q,sc);
        const recomposed=new T.Matrix4().compose(pos,q,sc);
        if(sc.toArray().some(x=>Math.abs(x)<.01||Math.abs(x)>50.00001)||pos.toArray().some(x=>Math.abs(x)>200)||
           recomposed.elements.some((x,i)=>Math.abs(x-surface.matrixWorld.elements[i]!)>1e-5))
          throw Error("Transform exceeds scene bounds or includes shear. Use GLB.");
        let depth=0;for(let n=node.parent;n&&n!==root;n=n.parent)depth++;
        const anim=base.anim&&!base.anim.inherited?{...base.anim}:undefined;
        if(anim){
          delete anim.axisVec;
          if(anim.pivot){
            const old=frames.get(part.id)!;
            anim.pivot=new T.Vector3(...anim.pivot).sub(new T.Vector3(...old.pos))
              .applyQuaternion(new T.Quaternion(...old.quat).invert()).applyQuaternion(q).add(pos).toArray();
          }
        }
        return {...base,anim,parent:parentId(node)||undefined,level:depth,pos:pos.toArray(),quat:q.toArray(),scale:sc.toArray()};
      });
      const out=normalizeScene3DReport({...spec,graph:undefined,recipe:undefined,parts,space:"local"});
      if(!out.spec||out.spec.parts?.length!==parts.length||out.repairs.some(r=>r.kind==="lost")) throw Error("This scene cannot round-trip as Netra JSON. Use GLB.");
      return out.spec;
    },
    destroy(){
      disposed=true;cancelAnimationFrame(frame);observer.disconnect();gizmo.dispose();orbit.dispose();
      release([...all].map(e=>e.node));release([box,grid,guidelines]);light.dispose();renderer.dispose();canvas.remove();
      all.clear();entries.clear();cache.clear();past.length=future.length=0;
    },
  };
}
export type Studio = ReturnType<typeof createStudio>;
