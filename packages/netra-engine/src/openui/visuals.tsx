"use client";
import {useEffect, useId, useRef, useState} from "react";
import type {NetraBlock} from "./index.js";

type Props<K> = {data:Extract<NetraBlock,{kind:K}>["data"]};
const inks=["var(--nui-accent)","var(--nx-accent,#6a9bcc)","var(--nui-positive,#46aa89)","var(--nui-violet,#ab8ad3)","var(--nui-gold,#deac50)"];

export const VISUAL_CSS = `
.nui-lesson .nui-series,.nui-lesson .nui-map{background:var(--nx-surface,color-mix(in srgb,currentColor 4%,transparent));border-radius:var(--nx-radius,18px)}
.nui-series header,.nui-map header,.nui-values{display:flex;flex-wrap:wrap;gap:.7em 1.25em;align-items:baseline}
.nui-series header,.nui-map header{justify-content:space-between;margin-bottom:1em}
.nui-lesson header figcaption{margin:0}
.nui-values span{display:flex;gap:.55em;align-items:center;font-size:.9em}
.nui-values i{border-radius:50%;width:.66em;height:.66em}
.nui-values b{font-weight:600}
.nui-series output,.nui-map header small{font-size:.85em;color:var(--nui-accent);margin:0}
.nui-series svg{margin:.8em 0;touch-action:pan-y}
.nui-series input{display:block;width:100%;accent-color:var(--nui-accent);margin:0;cursor:ew-resize}
.nui-series footer{display:flex;justify-content:space-between;gap:1em;opacity:.7;font-size:.78em}
.nui-map-scroll{max-width:100%;overflow:auto}
.nui-map-grid{display:grid;gap:18px 62px;position:relative;padding:6px;width:max-content;min-width:100%;box-sizing:border-box}
.nui-map-grid section{display:grid;gap:24px;align-content:center}
.nui-map-grid button{min-width:0;display:block;background:transparent;color:inherit;padding:0;border:1px solid var(--nui-border);border-radius:10px;text-align:left;cursor:pointer;font:inherit;overflow:hidden}
.nui-map-grid button:is(:hover,:focus-visible,[aria-pressed=true]){border-color:var(--nui-accent);outline-offset:2px}
.nui-map-grid strong,.nui-map-grid span{display:block;padding:.48em .78em;font-size:.86em}
.nui-map-grid strong{background:color-mix(in srgb,var(--nx-accent,#6a9bcc) 15%,transparent)}
.nui-map-grid button[aria-pressed=true] strong{background:color-mix(in srgb,var(--nui-accent) 22%,transparent)}
.nui-map-grid span{border-top:1px solid var(--nui-border)}
.nui-map-grid[data-mode=er] span{font-family:ui-monospace,monospace;font-size:.79em}
.nui-map-grid svg{position:absolute;inset:0;height:100%;pointer-events:none}
.nui-map .nui-steps li{font-size:.88em}
.nui-map li[data-dim=true]{opacity:.5}
`;

export function Series({data}:{data:Props<"Series">["data"]}) {
  const {lines,title,unit,labels,caption}=data;
  const last=lines[0]![1].length-1;
  const [index,set]=useState(last);
  const at=Math.min(index,last);
  const all=lines.flatMap(([,vs])=>vs);
  const low=Math.min(...all),high=Math.max(...all);
  const format=(v:number)=>Number(v.toPrecision(4))+unit;
  const name=(i:number)=>typeof labels==="string"?labels+" "+(i+1):labels[i];
  const x=(i:number)=>72+i*508/last;
  const y=(v:number)=>high===low?109:196-(v-low)/(high-low)*174;
  return <figure className="nui-series">
    <header><figcaption>{title}</figcaption><output>{name(at)}</output></header>
    <div className="nui-values">{lines.map(([key,vs],k)=><span key={key}><i style={{background:inks[k]}}/>{key}<b>{vs[at]}{unit}</b></span>)}</div>
    <svg viewBox="0 0 600 218" aria-hidden="true" onPointerMove={e=>{
      const box=e.currentTarget.getBoundingClientRect();
      set(Math.max(0,Math.min(last,Math.round(((e.clientX-box.left)/box.width*600-72)*last/508))));
    }}>
      {(high===low?[low]:[high,(high+low)/2,low]).map((v,i)=><g key={i}>
        <text x="60" y={y(v)+5} textAnchor="end" fill="currentColor" fontSize="15" opacity=".72">{format(v)}</text>
        <path d={`M72 ${y(v)}H580`} stroke="currentColor" opacity=".14" strokeDasharray="3 5"/>
      </g>)}
      <path d={`M${x(at)} 10V206`} stroke="currentColor" opacity=".45" strokeDasharray="4 4"/>
      {lines.map(([key,vs],k)=><g key={key} stroke={inks[k]} fill="none">
        <polyline points={vs.map((v,i)=>x(i)+","+y(v)).join(" ")} strokeWidth="3.5" strokeLinejoin="round" strokeDasharray={k%2?"9 4":undefined}/>
        <circle cx={x(at)} cy={y(vs[at]!)} r="5" strokeWidth="3" fill="var(--nx-surface,#222)"/>
      </g>)}
    </svg>
    <input type="range" aria-label={title} aria-valuetext={name(at)+" "+lines.map(([k,v])=>k+" "+v[at]+unit).join(", ")} min={0} max={last} value={at} onChange={e=>set(e.currentTarget.valueAsNumber)}/>
    <footer><span>{name(0)}</span><span>{name(last)}</span></footer>
    {caption && <small>{caption}</small>}
    <details><summary>All values</summary><div className="nui-table"><table><thead><tr><th>Point</th>{lines.map(([k])=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{lines[0]![1].map((_,i)=><tr key={i}><th scope="row">{name(i)}</th>{lines.map(([k,v])=><td key={k}>{v[i]}{unit}</td>)}</tr>)}</tbody></table></div></details>
  </figure>;
}

export function Diagram({data}:Props<"Diagram">) {
  const {title,mode,nodes,edges}=data;
  const [selected,select]=useState(0);
  const [paths,setPaths]=useState<string[]>([]);
  const grid=useRef<HTMLDivElement>(null);
  const marker=useId().replace(/:/g,"");
  // Each forward edge advances a layer. Back-edges and skips use the lower routing lanes.
  const levels=nodes.map(()=>0);
  for(let i=1;i<=nodes.length;i++) for(const [a,b] of edges) if(a===i && b>a) levels[b-1]=Math.max(levels[b-1]!,levels[a-1]!+1);
  const columns=Math.max(...levels)+1;
  const lanes=edges.filter(([a,b])=>levels[b-1]!==levels[a-1]!+1).length;
  useEffect(()=>{
    const el=grid.current;
    if(!el) return;
    const items=Array.from(el.querySelectorAll("button"));
    const layout=()=>{
      const bounds=el.getBoundingClientRect();
      let lane=0;
      setPaths(edges.map(([a,b])=>{
        const from=el.querySelector<HTMLButtonElement>('[data-node="'+a+'"]')!.getBoundingClientRect();
        const to=el.querySelector<HTMLButtonElement>('[data-node="'+b+'"]')!.getBoundingClientRect();
        const x=from.right-bounds.left,y=from.top+from.height/2-bounds.top;
        const ex=to.left-bounds.left,ey=to.top+to.height/2-bounds.top;
        if(ex>x && ex-x<80) return `M${x} ${y} C${x+33} ${y} ${ex-33} ${ey} ${ex-5} ${ey}`;
        const floor=bounds.height-10-14*lane++;
        return `M${x} ${y} h12 V${floor} H${ex-14} V${ey} H${ex-5}`;
      }));
    };
    const observer=new ResizeObserver(layout);
    observer.observe(el);items.forEach(item=>observer.observe(item));
    return ()=>observer.disconnect();
  },[edges]);
  const active=(a:number,b:number)=>!selected || selected===a || selected===b;
  return <figure className="nui-map">
    <header><figcaption>{title}</figcaption><small>{mode==="er"?"Entity relationships":"System architecture"}</small></header>
    <div className="nui-map-scroll" tabIndex={0} role="region" aria-label={title}>
      <div className="nui-map-grid" data-mode={mode} ref={grid}
        style={{gridTemplateColumns:`repeat(${columns},minmax(156px,1fr))`,paddingInline:lanes?20:5,paddingBottom:lanes*14+12}}>
        {Array.from({length:columns},(_,col)=><section key={col}>
          {nodes.map(([key,fields],i)=>levels[i]===col && <button type="button" key={key} data-node={i+1}
            aria-pressed={selected===i+1} onClick={()=>select(selected===i+1?0:i+1)}>
            <strong>{key}</strong>{fields.map((field,j)=><span key={j}>{field}</span>)}
          </button>)}
        </section>)}
        <svg aria-hidden="true">
          <defs><marker id={marker} markerWidth="7" markerHeight="7" refX="4" refY="3" orient="auto"><path d="M0 0L5 3L0 6" fill="none" stroke="var(--nui-accent)" strokeWidth="1.5"/></marker></defs>
          {edges.map(([a,b],i)=><path key={i} d={paths[i]} fill="none" stroke="var(--nui-accent)" strokeWidth="1.8" markerEnd={`url(#${marker})`} opacity={active(a,b)?.92:.18}/>)}
        </svg>
      </div>
    </div>
    <ul className="nui-steps">{edges.map(([a,b,label],i)=><li key={i} data-dim={!active(a,b)} data-on={!!selected && active(a,b)}><b>{nodes[a-1]![0]} → {nodes[b-1]![0]}</b>{label}</li>)}</ul>
  </figure>;
}
