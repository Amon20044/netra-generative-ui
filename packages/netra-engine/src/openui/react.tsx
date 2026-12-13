"use client";

import { Series, Diagram, VISUAL_CSS } from "./visuals.js";
import { NetraUi } from "../uikit/react.js";
import { useId, useState, type ReactNode } from "react";
import type { NetraBlock, NetraLesson, NetraExtension } from "./index.js";

type Data<K extends NetraBlock["kind"]> = Extract<NetraBlock, {kind:K}>["data"];
export type SceneBlock = Extract<NetraBlock,{kind:"Model"|"Gears"|"Assembly"}>;

// All repeated styles belong to the host. Emit once per page, outside streamed blocks.
export const OPENUI_CSS = VISUAL_CSS + `
.nui-lesson{--nui-border:color-mix(in srgb,currentColor 16%,transparent);--nui-accent:var(--nx-primary,#df8965);overflow-wrap:anywhere;line-height:1.55;font-variant-numeric:tabular-nums}
.nui-lesson :where(p,figure,h2){margin:1.35em 0}
.nui-lesson h2{font-size:1.36em;font-weight:600;letter-spacing:-.025em}
.nui-lesson p{max-width:76ch;white-space:pre-wrap;font-size:1.08em;line-height:1.7}
.nui-lesson figure{padding:clamp(14px,3vw,24px);border:1px solid var(--nui-border);border-radius:18px;background:color-mix(in srgb,currentColor 3%,transparent)}
.nui-lesson figcaption{font-weight:600;font-size:1.08em;margin-bottom:1em}
.nui-lesson small{display:block;font-size:.9em;opacity:.78;margin-top:.9em}
.nui-grid{display:grid;gap:1em;grid-template-columns:repeat(auto-fit,minmax(min(12em,100%),1fr))}
.nui-grid div{border-top:2px solid var(--nui-accent);padding:.65em 0}
.nui-grid strong,.nui-flow strong{display:block;margin-bottom:.32em}
.nui-table{overflow-x:auto;margin:1em 0}
.nui-table table{width:100%;text-align:left;border-collapse:collapse}
.nui-table :is(td,th){padding:.7em;min-width:6em;border-bottom:1px solid var(--nui-border)}
.nui-bars{display:grid;grid-template-columns:fit-content(30%) minmax(2em,1fr) fit-content(27%);align-items:center;gap:.6em 1em;font-size:.92em}
.nui-bars span:nth-child(3n){text-align:right}
.nui-bars i{background:color-mix(in srgb,currentColor 7%,transparent);height:6px;border-radius:6px}
.nui-bars b{display:block;position:relative;height:100%;border-radius:inherit;background:var(--nui-bar,#849db9)}
.nui-bars b[data-negative=true]{background:var(--nui-accent)}
.nui-lesson svg{display:block;width:100%;overflow:visible}
.nui-flow{overflow-x:auto;padding:5px}
.nui-flow section{display:grid;gap:36px}
.nui-lesson .nui-flow button{display:block;position:relative;background:transparent;text-align:center;border:2px solid var(--ink);border-radius:13px;color:inherit;font:inherit;white-space:normal;overflow-wrap:anywhere;padding:1em .45em;cursor:pointer}
.nui-flow strong{color:var(--ink)}
.nui-lesson .nui-flow button[aria-pressed=true]{background:color-mix(in srgb,var(--ink) 12%,transparent)}
.nui-flow button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.nui-flow em{position:absolute;top:50%;left:100%;width:39px;transform:translateY(-50%);font-size:1.45em;font-style:normal}
.nui-flow[data-sketch=true] button{border-radius:12% 7% 9% 5% / 7% 13% 4% 12%;box-shadow:2px -1px 0 var(--ink)}
.nui-flow[data-sketch=true] em{transform:translateY(-50%) rotate(-6deg)}
.nui-flow[data-sketch=true] strong{font-family:"Chalkboard SE","Segoe Print",cursive;font-size:1.12em}
.nui-lesson .nui-steps{list-style:none;margin:1em 0 0;padding:0;display:grid;gap:.5em}
.nui-steps li{border-left:3px solid var(--nui-border);padding-left:.8em}
.nui-steps li[data-on=true]{border-color:var(--nui-accent)}
.nui-steps b{font-weight:600;margin-right:.7em}
.nui-plot{margin:1em auto;max-width:700px;color:var(--nui-bar,#849db9)}
.nui-plot input{display:block;width:100%;accent-color:var(--nui-accent)}
`;

function Chart({ data, line }: {data:Data<"Bars">; line:boolean}) {
  const {values, labels, unit, title, caption} = data;
  const [cursor, setCursor] = useState(0);
  const name = (i:number) => typeof labels === "string" ? labels + " " + (i+1) : labels[i];
  const low = Math.min(0,...values), range = Math.max(0,...values)-low || 1;
  const x = (i:number) => values.length === 1 ? 300 : 12+576*i/(values.length-1);
  const y = (v:number) => 162-146*(v-low)/range;
  return <figure><figcaption>{title}</figcaption>
    {line ? <>
      <div className="nui-plot">
        <svg viewBox="0 0 600 178" aria-hidden="true">
          <path d={`M12 ${y(0)}H588`} stroke="currentColor" opacity=".38"/>
          <polyline points={values.map((v,i) => x(i)+","+y(v)).join(" ")} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/>
          <circle cx={x(cursor)} cy={y(values[cursor]!)} r="7" fill="var(--nui-accent)" />
        </svg>
        <input aria-label={title} aria-valuetext={name(cursor)+" "+values[cursor]+unit} type="range" min={0} max={values.length-1} value={cursor} onChange={e=>setCursor(e.target.valueAsNumber)}/>
      </div>
      <output>{name(cursor)} · {values[cursor]}{unit}</output>
      <details><summary>All values</summary>{values.map((v,i)=><div key={i}>{name(i)} · {v}{unit}</div>)}</details>
    </> : <div className="nui-bars">{values.flatMap((v,i)=>[
      <span key={"n"+i}>{name(i)}</span>,
      <i key={"b"+i} aria-hidden="true"><b data-negative={v<0} style={{left:(Math.min(0,v)-low)*100/range+"%",width:Math.abs(v)*100/range+"%"}}/></i>,
      <span key={"v"+i}>{v}{unit}</span>
    ])}</div>}
    {caption && <small>{caption}</small>}
  </figure>;
}

function Flow({data}:{data:Data<"Flow">}) {
  const {nodes,edges,style,title}=data;
  const [selected,select]=useState(0);
  const marker=useId().replace(/:/g,"");
  const sketch=style==="sketch";
  const arcs=edges.filter(([a,b])=>b!==a+1);
  const center=(i:number)=> (i-1)*186+75;
  const width=nodes.length*186-36;
  return <figure><figcaption>{title}</figcaption>
    <div className="nui-flow" data-sketch={sketch}>
      <div style={{minWidth:width}}>
        <section style={{gridTemplateColumns:`repeat(${nodes.length},minmax(0,1fr))`}}>
          {nodes.map(([name,description],i)=>{
            const ink=["#50bb8d","#f36f65","#eda949","#819dd8"][i%4];
            return <button key={i} type="button" aria-pressed={selected===i+1} style={{"--ink":ink} as React.CSSProperties}
              onClick={()=>select(selected===i+1?0:i+1)}>
              <strong>{name}</strong>{description}
              {edges.some(([a,b])=>a===i+1 && b===a+1) && <em aria-hidden="true">⟶</em>}
            </button>;
          })}
        </section>
        {arcs.length>0 && <svg viewBox={`0 0 ${width} ${arcs.length*18+17}`} aria-hidden="true">
          <defs><marker id={marker} markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="none" stroke="currentColor"/></marker></defs>
          {arcs.map(([a,b],i)=>{
            const depth=14+i*18, from=center(a)+14, to=center(b)-14;
            return <path key={i} d={sketch ? `M${from} 1 Q${from+3} ${depth} ${from} ${depth} Q${(from+to)/2} ${depth+4} ${to} ${depth} L${to} 4` : `M${from} 1 V${depth} H${to} V4`} markerEnd={`url(#${marker})`} stroke={selected===a?"var(--nui-accent)":"currentColor"} fill="none" strokeWidth="1.7" opacity={selected && selected!==a ? .32 : .8}/>;
          })}
        </svg>}
      </div>
    </div>
    <ul className="nui-steps">{edges.map(([a,b,label],i)=><li key={i} data-on={selected===a}><b>{nodes[a-1]![0]} → {nodes[b-1]![0]}</b>{label}</li>)}</ul>
  </figure>;
}

type Slots = {bindings?:import("../uikit/bindings.js").UiBindings; scene?:(b:SceneBlock)=>ReactNode; extension?:(b:NetraExtension)=>ReactNode; onAsk?:(text:string)=>void};
export function LessonBlock({block,scene,extension,onAsk,bindings}:{block:NetraBlock} & Slots) {
  switch(block.kind) {
    // Predefined: native components from data. Custom: the model's code, always inside a sandboxed frame.
    case "Ui": return <NetraUi spec={block.data.spec} onAsk={onAsk} bindings={bindings}/>;
    case "Custom": return <figure><figcaption>{block.data.title}</figcaption><NetraUi spec={{type:"Html",title:block.data.title,html:block.data.html,css:block.data.css,js:block.data.js}} onAsk={onAsk} bindings={bindings}/></figure>;
    case "Gears": case "Assembly": case "Model": return <>{scene?.(block) ?? <p>3D viewer unavailable</p>}</>;
    case "Extension": return <>{extension?.(block) ?? <p>Missing renderer for {block.name}</p>}</>;
    case "Heading": return <h2>{block.data.text}</h2>;
    case "Note": return <p>{block.data.text}</p>;
    case "Bars": case "Line": return <Chart data={block.data} line={block.kind==="Line"}/>;
    case "Flow": return <Flow data={block.data}/>;
    case "Series": return <Series data={block.data}/>;
    case "Diagram": return <Diagram data={block.data}/>;
    case "Grid": return <figure><figcaption>{block.data.title}</figcaption><div className="nui-grid">
      {block.data.items.map(([key,value],i)=><div key={i}><strong>{key}</strong>{value}</div>)}
    </div></figure>;
    case "Sketch": return <figure><figcaption>{block.data.title}</figcaption>
      <svg className="nui-plot" role="img" aria-label={block.data.caption || block.data.title} viewBox="-2 -2 104 64">
        {block.data.strokes.map((stroke,i)=><g key={i} stroke={i%2?"var(--nui-accent)":"currentColor"} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <polyline points={stroke.join(" ")} strokeWidth=".65"/>
          <polyline points={stroke.map(([x,y],j)=>[x+.36*Math.cos(j),y+.49*Math.sin(j+1)]).join(" ")} opacity=".48" strokeWidth=".29"/>
        </g>)}
      </svg><small>{block.data.caption}</small></figure>;
    case "Sheet": return <div className="nui-table"><table>
      <thead><tr>{block.data.columns.map((v,i)=><th scope="col" key={i}>{v}</th>)}</tr></thead>
      <tbody>{block.data.rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{String(v)}</td>)}</tr>)}</tbody>
    </table></div>;
  }
}

export function LessonView({lesson,scene,extension,onAsk,bindings}:{lesson:NetraLesson} & Slots) {
  return <article className="nui-lesson"><h1>{lesson.title}</h1>
    {lesson.blocks.map(block=><LessonBlock key={block.kind+":"+block.id} block={block} scene={scene} extension={extension} onAsk={onAsk} bindings={bindings}/>)}
  </article>;
}
