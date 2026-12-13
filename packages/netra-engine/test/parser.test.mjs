import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { StreamingFlowParser, parseFlow } from "netra-engine/parser";
import { TemplateRegistry, builtinSources, streamFlowFromTextStream } from "netra-engine/server";
import { createUiCatalog } from "netra-engine/ui";
import { rng, int, pick } from "./support/helpers.mjs";

const spec = { rows: [["January", 1000]], type: "Table" };
const table = JSON.stringify(spec);
const wrapped = '<netra-ui title="Revenue">' + table + '</netra-ui>';
function stream(parts, opts) {
  const p = new StreamingFlowParser(opts);
  const events = [];
  function push(e) {
    const last = events.at(-1);
    if ((e.kind === "body" || e.kind === "text") && last?.kind === e.kind) last.delta += e.delta;
    else events.push(e);
  }
  for (const chunk of parts) p.feed(chunk).forEach(push);
  p.flush().forEach(push);
  assert.deepEqual(p.flush(), []);
  assert.equal(p.open, false);
  assert.equal(events.filter(e => e.kind === "open").length, events.filter(e => e.kind === "close").length);
  return { events, diagnostics: p.diagnostics, stats: p.stats };
}
const bytes = (s, k) => Array.from({length: Math.ceil(s.length/k)}, (_, i) => s.slice(i*k,i*k+k));
const text = result => result.events.filter(e=>e.kind === "text").map(e=>e.delta).join("");
const blocks = result => result.events.filter(e=>e.kind === "open");

test("parser subpath works in CJS without pulling React, providers, the renderer or Cloudflare", () => {
  const require = createRequire(import.meta.url);
  const before = new Set(Object.keys(require.cache));
  const cjs = require("netra-engine/parser");
  assert.deepEqual(cjs.parseFlow(wrapped), parseFlow(wrapped));
  for (const file of Object.keys(require.cache)) if (!before.has(file))
    assert.doesNotMatch(file, /node_modules\/react|uikit\/render|server\/|cloudflare|three\/engine/);
});

test("missing use waits for a complete registered spec, then opens once with the original attributes", () => {
  const p = new StreamingFlowParser();
  assert.deepEqual(p.feed('<netra-ui title="Revenue > costs" id="a">\n{"rows":[["Jan",12]],'), []);
  assert.equal(p.open,true);
  const e = [...p.feed('"type":"table"}'),...p.feed("</netra-ui>"),...p.flush()];
  assert.deepEqual(e.map(x=>x.kind), ["open","body","close"]);
  assert.deepEqual(e[0].attrs, { title:"Revenue > costs", id:"a", use:"ui" });
  assert.equal(p.diagnostics[0].code, "missing-use");
  assert.equal(p.diagnostics[0].start, 42);
});

test("missing wrappers, arbitrary order, tuple form and consecutive visuals", () => {
  const input = table + wrapped + '["Text","Done."]' + '{"text":"Hi","type":"text"}';
  const r = stream(bytes(input,1));
  assert.deepEqual(blocks(r).map(b=>b.attrs.use), ["ui","ui","ui","ui"]);
  assert.deepEqual(r.diagnostics.map(d=>d.code), ["missing-wrapper","missing-use","missing-wrapper","missing-wrapper"]);
  assert.equal(text(r),"");
  assert.equal(text(stream([table],{recoverBare:false})), table);
});

test("every token boundary, unicode, escapes, nested values and literal delimiters", () => {
  const msg = '夏 🧩 👨‍👩‍👧‍👧 \\ "}}] </netra-ui> <netra-ui use="ui"> {"x":42}';
  const json = JSON.stringify({children:[["Text",msg],{type:"Card",children:[spec]}],title:"t",type:"Stack"});
  const s = 'Start: ' + json + '\n<NETRA_UI title="A > B">' + json + '</netra_ui >' +
    '<netra-ui use="callout">' + JSON.stringify({text:msg}) + '</netra-ui>Tail';
  const ref=stream([s]);
  assert.equal(blocks(ref).length,3);
  assert.equal(text(ref),"Start: \nTail");
  assert.equal(JSON.parse(ref.events.filter(e=>e.kind==="body")[1].delta).children[0][1],msg);
  for(let i=0;i<=s.length;i++) assert.deepEqual(stream([s.slice(0,i),s.slice(i)]),ref,"split "+i);
  assert.deepEqual(stream(bytes(s,1)),ref);
});

test("Markdown examples, inline code, links, prose data and tags inside code are literal", () => {
  for (const s of [
    '\x60\x60\x60json\n'+table+'\n'+wrapped+'\n\x60\x60\x60',
    '  ~~~~html\n'+wrapped+'\n~~~\n'+table+'\n  ~~~~\n',
    'Text: \x60'+wrapped+'\x60\n\x60\x60'+table+'\x60\x60',
    '[read more](https://example.org)\n    '+table, '{"value":5,"type":"number"}',
    '{"name":"Ada","type":"user"}','{"type":"Unregistered","rows":[1]}', 'Price like '+table+' belongs to prose.',
  ]) {
    const parsed = stream(bytes(s,1));
    assert.equal(blocks(parsed).length,0,s);
    assert.equal(text(parsed),s);
  }
});
test("explicit renderers, bindings, edits, template bodies and HTML are not reclassified", () => {
  for (const attr of ['use="callout"','use="scene3d"','edit="canvas"','source="data.month"','data=\'{"x":1}\'']) {
    const p = new StreamingFlowParser();
    assert.equal(p.feed('<netra-ui '+attr+'>')[0].kind, "open");
    assert.equal(p.feed(table)[0].delta,table);
    assert.equal(p.feed("</netra-ui>")[0].reconciled,false);
    assert.deepEqual(p.diagnostics,[]);
  }
  const html='<div>Text</div><script>const x="</netra-ui>";</script><style>.a{color:red}</style>';
  const src='<netra-ui>'+html+'</netra-ui><netra-template id="c">{{x}}</netra-template>';
  assert.deepEqual(parseFlow(src).map(s=>s.content),[html,"{{x}}"]);
  assert.deepEqual(stream([src]),stream(bytes(src,1)));
});

test("safe incomplete structures reconcile exactly once, unfinished edits never become new UI", () => {
  const raw = '<netra-ui title="cut">{"type":"Table","rows":[["Å",12]';
  const r = stream(bytes(raw,1));
  assert.equal(blocks(r).length,1);
  assert.deepEqual(JSON.parse(r.events[1].delta).rows,[["Å",12]]);
  assert.equal(r.events.at(-1).reconciled,true);
  assert.equal(blocks(stream(['<netra-ui title="cut'])).length,0);
  assert.equal(blocks(stream(['<netra-ui edit="a">[{"op":"set"']))[0].attrs.use, undefined);
  assert.deepEqual(parseFlow('<netra-ui>'+table+'\nNext.').map(s=>s.type),['ui','text']);
});

test("unknown, invalid and executable JSON stay data even inside a wrapper", () => {
  for (const data of [
    '{"type":"Lookup","value":"x"}','{"type":"Table","rows":"wrong"}','{"type":"Stat"}',
    '{"type":"Card","children":[{"type":"Unregistered"}]}','{"type":"Text","text":"a","__proto__":{"polluted":true}}',
    '{"type":"Text","text":"a","props":{"constructor":{"prototype":{}}}}',
    '{"type":"Text","text":"a","onClick":"call()"}',
    '{"type":"Html","html":"<script>alert(1)</script>"}',
    '["Stack",["Button","Go","open it"]]','{"type":"Form","fields":[],"submit":{"ask":"send"}}',
    '{"type":"Image","src":"javascript:alert(1)","alt":"go"}',
    '{"type":"Text","text":"safe","children":[["Lab","run","call()"]]}',
  ]) {
    for(const source of [data,'<netra-ui>'+data+'</netra-ui>']){
      const r=stream(bytes(source,1));
      assert.equal(blocks(r).length,0,data);
      assert.equal(text(r),data);
    }
  }
  assert.equal(Object.prototype.polluted,undefined);
});

test("custom registries use argument schemas and aliases without changing other requests", () => {
  const catalog=createUiCatalog([{name:"PriceCard",aliases:["rate"],args:[{name:"amount",type:"number",req:true}]}]);
  const s='{"amount":12,"type":"rate"}';
  assert.equal(parseFlow(s,{catalog})[0].attrs.use,"ui");
  assert.equal(parseFlow(s)[0].type,"text");
  assert.equal(parseFlow(s.replace("12",'"12"'),{catalog})[0].type,"text");
});

test("size, nesting, tag and diagnostic budgets are enforced independently of chunking", () => {
  const huge=JSON.stringify({type:"Text",text:'x'.repeat(3000)+'</netra-ui>'+wrapped});
  const deep='{"type":"Stack","children":'+'['.repeat(3000)+table+']'.repeat(3000)+'}';
  for (const [v,code] of [[huge,'size-limit'],[deep,'depth-limit']]){
    for(const tag of ['<netra-ui>','<netra-ui use="ui">']){
      const input=tag+v+'</netra-ui>'+wrapped;
      const opts={maxDepth:5,maxJsonChars:128};
      const r=stream(bytes(input,1),opts);
      assert.deepEqual(r,stream([input],opts));
      assert.equal(r.diagnostics[0].code,code);
      assert.equal(parseFlow(input,opts).length,1);
      assert.ok(r.stats.peakBuffered<=128);
    }
  }
  const hugeTag = '<netra-ui title="'+'z'.repeat(1000)+'"></netra-ui>';
  assert.equal(stream([hugeTag],{maxTagChars:32}).diagnostics[0].code,'tag-limit');
  const seen=[];
  const r=stream([wrapped.repeat(20)],{maxDiagnostics:2,onDiagnostic:d=>{seen.push(d);throw Error("ignore") }});
  assert.equal(r.diagnostics.length,2);
  assert.equal(seen.length,20);
  assert.equal(blocks(r).length,20);
});
test("streamed UI yields one completed table, even without column headers or use", async () => {
  const events=[],reports=[];
  const send=async function*(){yield* bytes(wrapped,1)};
  await streamFlowFromTextStream({textStream:send(),registry:new TemplateRegistry(builtinSources()),sanitize:{allowScripts:true},snapshotIntervalMs:0,flowParser:{onDiagnostic:d=>reports.push(d)}},e=>events.push(e));
  const done=events.filter(e=>e.type==="artifact_done");
  assert.equal(done.length,1);
  assert.equal(events.filter(e=>e.type==="artifact_start").length,1);
  assert.match(done[0].html, /<table/);
  assert.match(done[0].html,/January/);
  assert.doesNotMatch(done[0].html,/"rows":/);
  assert.equal(reports[0].code,"missing-use");
});

test("seeded property tests compare generated structures, batches and random chunkings", () => {
  for(let seed=1;seed<=350;seed++){
    const rand=rng(seed);
    const atom=()=>pick(rand,['x','🚲','"\\','🧪\n¿?','</netra-ui>','[{}]','<netra-ui>','\\u0041'])+int(rand,1,9999);
    const node=d=>d ? {children:Array.from({length:int(rand,1,3)},()=>node(d-1)),type:pick(rand,["Stack","Grid","Card"])} :
      pick(rand,[{type:"Text",text:atom()},{text:atom(),type:"Text"},["Text",atom()],{type:"Table",rows:[[atom(),atom()]]}]);
    const obj=node(int(rand,1,3)),json=JSON.stringify(obj);
    const raw=seed%2?json:'<netra-ui>'+json+'</netra-ui>';
    const reference=stream([raw]);
    assert.deepEqual(JSON.parse(parseFlow(raw)[0].content),obj);
    assert.equal(blocks(reference).length,1,'seed '+seed);
    const pieces=[];
    for(let i=0;i<raw.length;){const j=i+int(rand,1,26);pieces.push(raw.slice(i,j));i=j;}
    assert.deepEqual(stream(pieces),reference,'seed '+seed);
    assert.equal(reference.stats.jsonSteps,json.length);
    assert.deepEqual(stream(bytes(raw,1)),reference,'single units '+seed);
  }
});

test("repairs only structural commas and bounds diagnostics to the exact JSON span", () => {
  const input='{"type":"Text","text":"Keep ,} and ,]",}';
  const r=stream(bytes(input,1));
  assert.equal(JSON.parse(r.events.find(e=>e.kind==="body").delta).text,"Keep ,} and ,]");
  assert.equal(r.diagnostics[0].end,input.length);
  assert.equal(parseFlow('{"type":"Table","rows":[["Button",1],["HTML",2]]}')[0].type,"ui");
  assert.equal(parseFlow('<netra-ui>{wrong: "bad"}</netra-ui>')[0].type,"text");
  for (const data of [{type:"Dashboard",kpis:12},{type:"Bento",cells:[{}]},{type:"TopSplit",left:{type:"Unknown"}}])
    assert.equal(parseFlow(JSON.stringify(data))[0].type,"text");
});
