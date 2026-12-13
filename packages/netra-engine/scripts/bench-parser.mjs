import { performance } from "node:perf_hooks";
import { StreamingFlowParser } from "netra-engine/parser";
import assert from "node:assert/strict";
const run=(input,width)=>{
  const parser=new StreamingFlowParser();
  let opens=0;
  const start=performance.now();
  for(let i=0;i<input.length;i+=width){
    const events=parser.feed(input.slice(i,i+width));
    for(const e of events) if(e.kind==="open") opens++;
  }
  parser.flush();
  const ms=performance.now()-start;
  assert.equal(opens,1);
  assert.equal(parser.stats.jsonSteps,input.length);
  return {ms, ...parser.stats};
};
const make=n=>JSON.stringify({text:'a'.repeat(n-25),type:'Text'});
for(let i=0;i<6;i++)run(make(8192),1);
const results=[];
for(const size of [10_000,50_000,100_000,250_000,500_000]){
  const input=make(size);
  for(const width of [1,64]){
    const runs=Array.from({length:5},()=>run(input,width)).sort((a,b)=>a.ms-b.ms);
    const {ms,jsonSteps,peakBuffered}=runs[2];
    results.push({chars:input.length,chunk:width,medianMs:+ms.toFixed(2),jsonSteps,peakBuffered});
  }
}
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,runs:5,results},null,2));
