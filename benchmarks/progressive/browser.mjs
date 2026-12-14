// Local deterministic replay. No server, provider, network dependency or synthetic success markers.
import {build} from "esbuild";
import {chromium} from "playwright";
import {strict as assert} from "node:assert";
import {writeFileSync} from "node:fs";
const {outputFiles}=await build({stdin:{contents:`
import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {NetraUi} from "netra-engine/ui/react";
import {ProgressiveUi} from "netra-engine/parser";
const root=createRoot(document.querySelector("main"));
let p,raw;
window.reset=()=>{flushSync(()=>root.render(null));p=new ProgressiveUi(); raw="";};
window.feed=(chunk,end,incremental)=>{
  raw+=chunk;
  if(incremental) p.push(chunk);
  const spec=end?JSON.parse(raw):incremental?p.take():null;
  if(spec)flushSync(()=>root.render(React.createElement(NetraUi,{spec,incremental,streaming:!end})));
};`,resolveDir:process.cwd()},bundle:true,write:false,define:{"process.env.NODE_ENV":'"production"'},minify:true});
const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||"chrome",headless:true});
const page=await browser.newPage({viewport:{width:390,height:810}});
await page.route("**/*",r=>r.abort());
const errors=[];
page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.setContent("<main></main>");
 await page.addScriptTag({content:outputFiles[0].text});
 const rows=[];
 for(const width of [390,1280]){
 await page.setViewportSize({width,height:810});
 for(let run=0;run<10;run++)for(const incremental of (run%2?[true,false]:[false,true])){
   rows.push({width,run,incremental,...await page.evaluate(async incremental=>{
    reset();
    const parts=[["Form",[["q","Quantity","number",null,4]],null,"Items",[["Total","q*2"]]],["Stat","Orders",27],["Table",["City","Count"],[["Porto",7]]]];
    const start=performance.now(),time=()=>Math.round((performance.now()-start)*10)/10;
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    let firstUseful=null,firstInteraction=null,mid=null,input=null,score=0,area=0,prior=0;
    for(let i=0;i<parts.length;i++){
      const end=i===parts.length-1;
      feed((i===0?'["Stack",':',')+JSON.stringify(parts[i])+(end?"]":""),end,incremental);
      await frame();
      const main=document.querySelector("main"),visible=node=>node && node.getBoundingClientRect().height>0;
      const el=main.querySelector("input");
      if(visible(el)&&!input){
        if(!main.innerText.includes("Quantity")||main.querySelector("output")?.textContent!=="8")throw Error("empty initial result");
        firstUseful=time();input=el;el.focus(); el.value="6";
        el.dispatchEvent(new Event("input",{bubbles:true}));await frame();
        if(main.querySelector("output").textContent!=="12")throw Error("calculation failed");
        firstInteraction=time();
      }
      if(input&&(input!==el||el.value!=="6"||document.activeElement!==el))throw Error(JSON.stringify({i,incremental,same:input===el,focus:document.activeElement===el,value:el?.value}));
      const n=Number(visible(el))+Number(main.innerText.includes("Orders")&&main.innerText.includes("27"))+Number(visible(main.querySelector("table"))&&main.innerText.includes("Porto"));
      const now=time();area+=score*(now-prior);prior=now;score=n/3;
      if(score>=.5&&mid===null)mid=now;
      if(!end)await new Promise(r=>setTimeout(r,70));
    }
    if(score!==1||!firstInteraction||document.documentElement.scrollWidth>innerWidth)throw Error("incomplete or overflow");
    return {ttfu:firstUseful,ttfi:firstInteraction,t50:mid,t90:prior,complete:prior,utility:area/prior};
   },incremental)});
 }}
 assert.deepEqual(errors,[]);
 const summary=[false,true].map(incremental=>{const group=rows.filter(r=>r.incremental===incremental);
 return {incremental,n:group.length,...Object.fromEntries(["ttfu","ttfi","t50","t90","complete","utility"].map(k=>{
 const v=group.map(r=>r[k]).sort((a,b)=>a-b);
 return [k,[.5,.95,.99].map(q=>+v[Math.ceil(q*v.length)-1].toFixed(3))];
 }))};});
 console.log(summary);
 if(process.argv.includes("--save"))writeFileSync(new URL("browser.json",import.meta.url),JSON.stringify({chrome:browser.version(),percentiles:[50,95,99],summary,rows},null,2)+"\n");
}finally{await browser.close();}
