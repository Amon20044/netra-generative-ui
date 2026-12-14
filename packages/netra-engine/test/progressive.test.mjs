import test from "node:test";
import assert from "node:assert/strict";
import { ProgressiveUi } from "netra-engine/parser";
import { streamFlowFromTextStream } from "netra-engine/server";
import { TemplateRegistry } from "netra-engine";
import { builtinSources } from "../dist/templates/builtins.js";
import { normalizeUi } from "netra-engine/ui";

test("all split boundaries yield the same complete children and preserve escaped data",()=>{
  for(const v of [
    ["Stack",["Stat",'Ω " ]{}',0],["Table",["Stat","B"],[[1,2],[3,4]]]],
    {type:"Grid",cols:2,children:[{type:"Stat",value:12,label:"A"},{type:"Stat",value:0,label:"B"}]},
    {type:"Dashboard",kpis:[["A",21],["B",13]]},
  ]){
    const text=JSON.stringify(v);
    for(let i=0;i<=text.length;i++){
      const p=new ProgressiveUi();
      p.push(text.slice(0,i));p.push(text.slice(i));
      assert.deepEqual(normalizeUi(p.take()),normalizeUi(v));
      assert.equal(p.stats.scanned,text.length);assert.equal(p.take(),undefined);
    }
  }
});
test("no partial, action or custom markup promotion, no nested rows as UI",()=>{
  const p=new ProgressiveUi();
  p.push('["Stack",["Html","<script>"],["Button","A","B"],["Missing",1],["Stat","A"');
  assert.equal(p.take(),undefined);
  p.push(',2],["Stat","B",4]');
  assert.deepEqual(p.take().children,[["Stat","A",2],["Stat","B",4]]);
  const q=new ProgressiveUi();q.push('{"type":"Table","rows":[["Stat","A",1]]}');
  assert.equal(q.take(),undefined);
});
test("flow sends a real sanitized snapshot before close and commits once with the complete source",async()=>{
  const events=[];
  async function* stream(){
    yield '<netra-ui use="ui">["Stack",["Stat","Value",42]';
    assert.match(events.find(e=>e.type==="artifact_snapshot").html,/42/);
    yield ',["Stat","Next",17]]</netra-ui>';
  }
  const result=await streamFlowFromTextStream({textStream:stream(),sanitize:{},registry:new TemplateRegistry(builtinSources())},e=>events.push(e));
  assert.equal(result.artifactIds.length,1);
  assert.equal(events.filter(e=>e.type==="artifact_start").length,1);
  const done=events.filter(e=>e.type==="artifact_done");
  assert.equal(done.length,1);
  assert.equal(done[0].source.data.length,3);assert.match(done[0].html,/Next/);
});
test("a discarded prefix is removed from the stream",async()=>{
  const events=[];
  async function* stream(){
    yield '<netra-ui use="ui">["Stack",["Stat","Value",42]';
    yield ',["Text","'+ "x".repeat(80)+'"]]</netra-ui>';
  }
  const result=await streamFlowFromTextStream({flowParser:{maxJsonChars:60},textStream:stream(),sanitize:{},registry:new TemplateRegistry(builtinSources())},e=>events.push(e));
  assert.equal(result.artifactIds.length,0);
  assert.equal(events.filter(e=>e.type==="artifact_remove").length,1);
});

test("children written as one list argument preview as each closes; containers and their arguments come from the catalogue", () => {
  const feed = (value) => { const p = new ProgressiveUi(); const seen = []; for (const ch of JSON.stringify(value)) { p.push(ch); const v = p.take(); if (v) seen.push(v); } return seen; };
  // ["Stack", gap, align, [children]]: the first child shows long before the list closes
  const stack = feed(["Stack", null, "start", [["Heading", "Quiz", "1"], ["Text", "Answer all", "muted"], ["Stat", "Score", "0/5"]]]);
  assert.ok(stack.length >= 2);
  assert.deepEqual(stack[0], { type: "Stack", align: "start", children: [["Heading", "Quiz", "1"]] });
  // a container's scalar arguments are named by its signature
  assert.equal(feed(["Card", "Plan", "Monthly", ["Stat", "Cost", "$12"]]).at(-1).title, "Plan");
  // a root list whose first item is a container is read as that container; a sibling after it waits for commit
  const wrapped = feed([["Stack", null, null, ["Heading", "Laptops", "2"], ["Text", "Three laptops"]], ["Text", "after"]]);
  assert.deepEqual(wrapped[0], { type: "Stack", children: [["Heading", "Laptops", "2"]] });
  assert.deepEqual(wrapped.at(-1).children, [["Heading", "Laptops", "2"], ["Text", "Three laptops"]]);
  // a container that also takes data lists (a Lab's controls) waits for commit, so data is never shown as children
  assert.equal(feed(["Lab", "Pendulum", "function draw(){}", [["len", "Length", "slider", [1, 5, 1]]], [["t", "Time"]], ["Text", "x"]]).length, 0);
});
