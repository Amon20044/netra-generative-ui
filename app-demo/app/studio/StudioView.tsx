'use client';

import {useEffect,useRef,useState} from 'react';
import type {Mode,Studio,StudioState} from 'netra-engine/studio';
import {Spline,Play,Box,ChevronDown,ChevronRight,Download,Focus,Magnet,Maximize,Move3d,Rotate3d,Scale3d,Undo2,Redo2,Upload,Plus,Trash2,ArrowDownToLine,Scan} from 'lucide-react';
import {NetraLogo} from '../components/NetraLogo';
import {sample} from './sample';
import {requestHeaders} from '../lib/connection';
import {loadProvider,loadSharedModel,loadUnlockToken} from '../lib/sessions';
import css from './studio.module.css';

const modes=[[Move3d,'Move','translate','G'],[Rotate3d,'Rotate','rotate','R'],[Scale3d,'Scale','scale','S']] as const;
const key='netra.studio.source';
const studioSession=()=>{
  let id=sessionStorage.getItem('netra.studio.session');
  if(!id){id='studio-'+crypto.randomUUID();sessionStorage.setItem('netra.studio.session',id);}
  return id;
};
export function StudioView({assistant=true}:{assistant?:boolean}){
  const host=useRef<HTMLDivElement>(null);
  const engine=useRef<Studio|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const [state,setState]=useState<StudioState>();
  const [mode,setMode]=useState<Mode>('translate');
  const [snap,setSnap]=useState(false);
  const [local,setLocal]=useState(false);
  const [error,fail]=useState("");
  const [title,setTitle]=useState("Axial impeller");
  const [menu,showMenu]=useState(false);
  const [loading,setLoading]=useState(false);
  const [preview,setPreview]=useState("");
  const [ask,setAsk]=useState("");
  const [proposal,setProposal]=useState<{scene:unknown;summary:string;before:unknown}>();
  const [previous,setPrevious]=useState<unknown>();
  const [scene,load]=useState<unknown>();
  useEffect(()=>{
    let stop=false;
    void import('netra-engine/studio').then(({createStudio})=>{
      if(stop||!host.current) return;
      const source=scene??(new URLSearchParams(window.location.search).has('source')?JSON.parse(sessionStorage.getItem(key)||"null"):sample);
      if(!source) throw Error("This lesson is no longer in this tab.");
      const editor=createStudio(host.current,source,setState);
      engine.current=editor;
      setTitle(typeof source.title==="string"?source.title:"Untitled assembly");
      setMode("translate");setSnap(false);setLocal(false);fail("");
    }).catch(e=>{if(!stop)fail(e.message)});
    return ()=>{stop=true;engine.current?.destroy();engine.current=null;};
  },[scene]);
  function run(fn:()=>void){
    try{fail("");fn();}catch(e){fail(e instanceof Error?e.message:"Could not make edit");}
  }
  async function play(source?:unknown){
    try{
      const data=source??engine.current?.snapshot();
      const {build3dHead}=await import("netra-engine/three");
      const encoded=JSON.stringify(data).replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;");
      setPreview('<head>'+build3dHead()+'</head><body style="color:#eee;background:#181b20"><div class="nx3d" data-nx3d="1" data-spec="'+encoded+'"></div></body>');
    }catch(e){fail(e instanceof Error?e.message:"Cannot preview");}
  }
  async function requestEdit(){
    if(loading||!ask.trim())return;
    try{
      setLoading(true);fail("");
      const before=engine.current?.snapshot();
      // Same payer as chat: the visitor's own key (BYOK) or Netra's free OpenCode model.
      const headers={"Content-Type":"application/json",...requestHeaders(loadProvider(),studioSession(),loadUnlockToken(),loadSharedModel())};
      const res=await fetch("/api/studio",{method:"POST",headers,body:JSON.stringify({prompt:ask,scene:before,selected:state?.selected})});
      const result=await res.json();
      if(!res.ok)throw Error(result.error||"No valid edit");
      if(JSON.stringify(engine.current?.snapshot())!==JSON.stringify(before))throw Error("The assembly changed. Ask again on the current revision.");
      setProposal({...result,before});await play(result.scene);
    }catch(e){fail(e instanceof Error?e.message:"Cannot plan edit");}
    finally{setLoading(false);}
  }
  function tool(m:Mode){setMode(m);engine.current?.mode(m);}
  useEffect(()=>{
    const keyboard=(e:KeyboardEvent)=>{
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.altKey)return;
      const ed=engine.current,k=e.key.toLowerCase();
      if(preview){if(k==="escape"){setPreview("");setProposal(undefined);}return;}
      if(state?.path){
        if(k==="escape")ed?.cancelPath();
        if(k==="enter"&&state.path.points.length>=2)run(()=>ed?.finishPath());
        return;
      }
      if(e.ctrlKey||e.metaKey){
        if(k==='z'){e.preventDefault();if(e.shiftKey)ed?.redo();else ed?.undo();}
        return;
      }
      if(k==='escape'){ed?.select("");showMenu(false);}
      if(k==='f')ed?.fit(true);
      for(const m of modes) if(k===m[3].toLowerCase()) tool(m[2]);
    };
    window.addEventListener('keydown',keyboard);
    return ()=>window.removeEventListener('keydown',keyboard);
  },[preview,state]);
  async function bring(file?:File) {
    if(!file||loading||state?.path||preview) return;
    fail("");setLoading(true);
    try{
      if(file.name.toLowerCase().endsWith(".json")){
        if(file.size>2_000_000) throw Error("Scene JSON exceeds 2 MB.");
        const input=JSON.parse(await file.text());
        const {normalizeScene3DReport}=await import("netra-engine/three");
        const report=normalizeScene3DReport(input);
        if(!report.spec?.parts?.length||report.repairs.some(r=>r.kind==="lost")||report.spec.parts.some(p=>p.link||["proc","stream"].includes(p.type))) throw Error("Choose an editable Netra assembly.");
        if(!state?.undo||window.confirm("Open this scene and discard unsaved edits?")) load(input);
      }else await engine.current?.import(file);
    }catch(e){fail(e instanceof Error?e.message:"Could not open model");}
    finally{setLoading(false);}
  }
  async function save(kind:'glb'|'json'){
    const ed=engine.current;
    if(!ed)return;
    try{
      fail("");
      const binary=kind==='glb';
      const data=binary?await ed.glb():JSON.stringify(ed.snapshot());
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data],{type:binary?"model/gltf-binary":"application/json"}));
      link.download="netra-scene."+kind;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),20000);
    }catch(e){fail(e instanceof Error?e.message:"Could not export");}
  }
  const ed=()=>engine.current;
  const picked=state?.selected;
  const path=state?.path;
  function changePath(patch:Partial<NonNullable<StudioState["path"]>>){if(path)run(()=>ed()?.updatePath({...path,...patch}));}
  const depth=(parent?:string):number=>parent?1+depth(state?.objects.find(o=>o.id===parent)?.parent):0;
  return <main className={css.studio} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void bring(e.dataTransfer.files[0]);}}>
    <header>
      <a href="/docs/geometry"><NetraLogo size={24} title=""/> Studio</a><ChevronRight size={14}/><h1>{title}</h1>
      <div className={css.spacer}/>
      <input type="file" ref={fileInput} accept=".json,.glb,.obj,.stl" hidden onChange={e=>{void bring(e.target.files?.[0]);e.target.value='';}}/>
      <button disabled={!state||loading||!!path} title="Open Netra JSON, or add a GLB, STL or OBJ" onClick={()=>fileInput.current?.click()}><Upload/>{loading?"Opening…":"Import"}</button>
      {state?.native&&!!state.objects.length&&!path&&<button title="Save editable Netra scene" onClick={()=>save("json")}>JSON</button>}
      <button className={css.primary} disabled={!state?.objects.length||!!path} onClick={()=>save("glb")}><Download/>Export GLB</button>
    </header>
    <div className={css.layout}>
      <section className={css.stage}>
        <div ref={host} className={css.host}/>
        {!path&&<nav className={css.toolbar} aria-label="Edit model">
          {modes.map(([Icon,label,m,shortcut])=><button key={m} title={label+" ("+shortcut+")"} aria-label={label} aria-pressed={m===mode} onClick={()=>tool(m)}><Icon/><span>{label}</span></button>)}
          <i/>
          <button title="Draw a spline" aria-label="Spline" onClick={()=>run(()=>ed()?.startPath())}><Spline/><span>Spline</span></button>
          <button title="Preview motion" disabled={!state?.native||!state.objects.length} onClick={()=>void play()}><Play/></button>
          <button title="Snap move and scale by 0.1, rotation by 15°" aria-pressed={snap} aria-label="Snap" onClick={()=>{ed()?.snap(!snap);setSnap(!snap);}}><Magnet/></button>
          <button title="Change gizmo axes" onClick={()=>{ed()?.space(!local);setLocal(!local);}}>{local?'Local':'World'}</button>
          <i/>
          <button title="Undo" disabled={!state?.undo} onClick={()=>ed()?.undo()}><Undo2/></button>
          <button title="Redo" disabled={!state?.redo} onClick={()=>ed()?.redo()}><Redo2/></button>
        </nav>}
        {path&&<div className={css.pathbar}>
          <select aria-label="Spline shape" value={path.kind} onChange={e=>changePath({kind:e.target.value as typeof path.kind})}><option value="road">Road</option><option value="tube">Tube</option></select>
          <strong>{path.points.length} / 40</strong>
          <button title="Remove last point" disabled={!path.points.length} onClick={()=>changePath({points:path.points.slice(0,-1)})}><Undo2/></button>
          <button onClick={()=>ed()?.cancelPath()}>Cancel</button>
          <button className={css.primary} disabled={path.points.length<2} onClick={()=>run(()=>ed()?.finishPath())}>Finish</button>
        </div>}
        <div className={css.controls}>
          <button onClick={()=>ed()?.fit()} title="Fit all"><Maximize/></button>
          <button onClick={()=>ed()?.fit(true)} disabled={!picked} title="Frame selection (F)"><Focus/></button>
          <button onClick={()=>ed()?.isolate()} disabled={!picked} aria-pressed={state?.isolated} title="Isolate selection"><Scan/></button>
        </div>
        {error&&<div className={css.error} role="alert">{error} <button onClick={()=>state?fail(""):load({...sample})}>{state?"Dismiss":"Open example"}</button></div>}
        <div className={css.hint}>{path?"Click the grid to add points · Enter to finish":state?'Drag to orbit · Scroll to zoom · Select to edit':'Preparing geometry…'}</div>
      </section>
      <aside>
        <div className={css.heading}><b>Objects</b><small>{state?.objects.length}</small><div className={css.spacer}/>
          <button disabled={!state||!!path} onClick={()=>showMenu(!menu)} aria-expanded={menu}><Plus/> Add <ChevronDown/></button>
          {menu&&<div className={css.menu}>{(['box','sphere','cylinder'] as const).map(kind=><button key={kind} onClick={()=>{run(()=>ed()?.add(kind));showMenu(false);}}>{kind}</button>)}</div>}
        </div>
        {path?<div className={css.points}>
          <b>Control points</b><p>Click on the grid to place two or more points. Change Y to set elevation. Distances are in scene units.</p>
          {path.points.map((point,i)=><div key={i}><span>{i+1}</span>
            {point.map((x,j)=><input key={j+"-"+x} aria-label={"Point "+(i+1)+" "+"XYZ"[j]} type="number" step=".1" defaultValue={+x.toFixed(4)}
              onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} onBlur={e=>{
                const v=e.target.valueAsNumber;
                if(v===+x.toFixed(4))return;
                const points=structuredClone(path.points);points[i][j]=v;
                changePath({points});
              }}/>)}
            <button title="Delete point" onClick={()=>changePath({points:path.points.filter((_,n)=>i!==n)})}><Trash2/></button>
          </div>)}
        </div>:<div className={css.tree}>
          {state?.objects.map(o=><button key={o.id} title={o.id} style={{paddingLeft:10+depth(o.parent)*16}} data-child={!!o.parent} aria-pressed={picked===o.id} onClick={()=>ed()?.select(picked===o.id?'':o.id)}><Box/><span>{o.name}</span></button>)}
        </div>}
        {path?<div className={css.points}>
          {(["width","thickness"] as const).map(k=>path.kind==="tube"&&k==="thickness"?null:<div key={k}><label>{k}</label>
            <input type="number" min=".02" step=".05" max="40" aria-label={k} key={path[k]} defaultValue={path[k]}
              onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} onBlur={e=>changePath({[k]:e.target.valueAsNumber})}/></div>)}
          <div><label>smooth</label>
            <input type="range" min="0" max="1" step=".1" aria-label="Smooth" value={path.smooth??0} onChange={e=>changePath({smooth:e.target.valueAsNumber||undefined})}/></div>
          <div><label>loop</label>
            <input type="checkbox" aria-label="Closed loop" checked={!!path.closed} disabled={path.points.length<3} onChange={e=>changePath({closed:e.target.checked||undefined})}/></div>
          {path.kind==="road"&&<div><label>max grade %</label>
            <input type="number" min="0" max="100" step="1" aria-label="Max grade percent" key={path.maxGrade??"none"} defaultValue={path.maxGrade!==undefined?Math.round(path.maxGrade*100):""} placeholder="any"
              onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} onBlur={e=>{const v=e.target.valueAsNumber;changePath({maxGrade:Number.isFinite(v)&&v>0?Math.min(100,Math.max(.5,v))/100:undefined});}}/></div>}
        </div>:<div className={css.inspector}>
          <div className={css.heading}><b>Transform</b><div className={css.spacer}/>
            <button title="Place bottom on Y = 0" disabled={!picked} onClick={()=>ed()?.ground()}><ArrowDownToLine/></button>
            <button disabled={!picked} title="Remove selection" onClick={()=>ed()?.remove()}><Trash2/></button>
          </div>
          {state&&picked?<><div className={css.parent}><label>Parent <select aria-label="Parent" value={state.parent} onChange={e=>run(()=>ed()?.parent(e.target.value))}>
              <option value="">Scene</option>{state.objects.filter(o=>o.id!==picked).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
            </select></label>
            {state.editablePath&&<button onClick={()=>run(()=>ed()?.startPath(true))}>Edit spline</button>}</div>{(['position','rotation','scale'] as const).map(k=>
            <fieldset key={k}><legend>{k}{k==='rotation'?' · degrees':''}</legend>
              {(['x','y','z'] as const).map((axis,i)=><label key={axis}>{axis.toUpperCase()}<input type="number" step={k==="rotation"?1:.1} key={picked+'-'+state[k][i]}
                aria-label={k+" "+axis} defaultValue={Number(state[k][i].toFixed(4))}
                onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();if(e.key==="Escape"){e.currentTarget.value=String(state[k][i]);e.currentTarget.blur();}}}
                onBlur={e=>{if(e.target.valueAsNumber===Number(state[k][i].toFixed(4)))return;if(!e.target.value||!Number.isFinite(e.target.valueAsNumber)||Math.abs(e.target.valueAsNumber)>1e7||k==="scale"&&Math.abs(e.target.valueAsNumber)<1e-6)e.target.value=String(state[k][i]);else ed()?.set(k,axis,e.target.valueAsNumber);}}/></label>)}
            </fieldset>)}<small>Local values · relative to parent</small></>:<p>Select a part in the viewport or object list to edit its position, rotation and scale.</p>}
          {assistant&&state?.native&&!!state.objects.length&&<form className={css.ask} onSubmit={e=>{e.preventDefault();void requestEdit();}}>
            <input aria-label="Ask Netra" maxLength={1200} placeholder="Ask Netra to edit…" value={ask} onChange={e=>setAsk(e.target.value)}/>
            <button disabled={loading||!ask.trim()}>{loading?"…":"Ask"}</button>
            {previous!==undefined&&<button type="button" onClick={()=>{load(previous);setPrevious(undefined);}}>Revert</button>}
          </form>}
        </div>}
      </aside>
      {preview&&<section className={css.preview} role="dialog" aria-label="Motion preview">
        <div><b>{proposal?.summary??"Motion preview"}</b>
        <button onClick={()=>{setPreview("");setProposal(undefined);}}>Close</button>
        {proposal&&<button className={css.primary} onClick={()=>{load(proposal.scene);setPrevious(proposal.before);setAsk("");setProposal(undefined);setPreview("");}}>Apply edit</button>}</div>
        <iframe sandbox="allow-scripts" title="Motion preview" srcDoc={preview}/>
      </section>}
    </div>
    <footer><span>{state?.triangles.toLocaleString('en-US')??'—'} triangles</span><span>Drop GLB, OBJ, STL or Netra JSON</span><a href="/docs/tools">Agent controls ↗</a></footer>
  </main>;
}
