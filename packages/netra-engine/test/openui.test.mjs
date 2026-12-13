import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetraOpenUI, sceneForBlock } from 'netra-engine/openui';

const source = 'root = Lesson("Gears", [a, b, c])\na = Gears(12, 24, 10)\nb = Note("Twice the teeth → half speed.")\nc = Sheet(["Gear", "RPM"], [["A", 10], ["B", 5]])';
test('OpenUI Lang resolves forward references as complete lines arrive, independent of chunk size', () => {
  const whole = createNetraOpenUI().push(source, true);
  assert.deepEqual(whole.errors, []);
  assert.deepEqual(whole.lesson.blocks.map(b => b.kind), ['Gears', 'Note', 'Sheet']);
  assert.deepEqual(sceneForBlock(whole.lesson.blocks[0]).params, { teeth: 12, driven: 24, rpm: 10 });
  assert.equal(sceneForBlock(whole.lesson.blocks[1]), null);
  for (const size of [1, 7, 19, 101]) {
    const stream = createNetraOpenUI();
    let frame;
    for (let i = 0; i < source.length; i += size) frame = stream.push(source.slice(i, i + size));
    assert.deepEqual(frame.lesson.blocks.map(b => b.kind), ['Gears', 'Note']);
    assert.deepEqual(stream.push('', true), whole);
    assert.throws(() => stream.push('ignored'));
  }
});

test('OpenUI adapter keeps the last valid frame and refuses malformed or unsupported blocks', () => {
  for (const bad of ['Gears(0, 24, 4)', 'Model("no-such-asset")', 'Sheet(["A"], [[1,2]])', 'HTML("<script>")', 'Note("truncated', 'other']) {
    const parser = createNetraOpenUI();
    const before = parser.push('root = Lesson("Biology", [a,b])\na = Model("dna")\n');
    assert.equal(sceneForBlock(before.lesson.blocks[0]).asset, 'dna');
    const after = parser.push('b = ' + bad, true);
    assert.ok(after.errors.length, bad);
    assert.deepEqual(after.lesson, before.lesson, bad);
  }
  assert.throws(() => createNetraOpenUI().push('a'.repeat(32769)), RangeError);
});

test('OpenUI combines data, sketch, flow and bounded building operations', () => {
  const read = text => createNetraOpenUI().push('root = Lesson("Demo", [a])\na = ' + text, true);
  for (const src of ['Bars("T","Retry",[1,2,4,8],"s")', 'Line("T",["A","B"],[-1,0],"")',
    'Sketch("Roof",[[[1,2],[2,3]]],"Two points")', 'Flow("Cycle",[["A","Up"],["B","Down"]],[[1,2,"go"],[2,1,"back"]],"sketch")',
    'Heading("Wheels")', 'Grid("Data",[["A","B"]])']) assert.deepEqual(read(src).errors, [],src);
  const src='Assembly("iso","orthographic",[{id:"hub",type:"sphere",pos:[0,2,0],size:[0.35]},{id:"blade",type:"box",pos:[0,3,0],size:[0.2,2,0.12],modifiers:[{mod:"twist",k:0.3}]},{id:"tire",type:"axle",pos:[0,0,0],size:[0.4,2],velocity:1}],[{op:"radial",of:"blade",axis:"z",count:3,center:[0,2,0]}],[{title:"Move",text:"Axle",focus:["hub"]}])';
  const frame=read(src);
  assert.deepEqual(frame.errors,[]);
  const scene=sceneForBlock(frame.lesson.blocks[0]);
  assert.equal(scene.camera,"orthographic");
  assert.equal(scene.parts.filter(p=>p.type==='sdf').length,3);
  assert.equal(scene.parts.filter(p=>p.group==='wheels').length,2);
  for(const invalid of ['Bars("T",["A"],[1,2],"s")','Flow("Bad",[["A",""],["B",""]],[[1,3,"go"]])',
    src.replace('twist','notreal'),src.replace('of:"blade"','of:"missing"'),src.replace('type:"box"','type:"proc"'),
    src.replace('id:"blade"','id:"hub"'),src.replace('focus:["hub"]','focus:["ghost"]'),src.replace('count:3','count:50000')])
    assert.ok(read(invalid).errors.length,invalid);
});

test('OpenUI writer waits for storage, skips server compute for a connected reader and never retries', async () => {
  const {writeOpenUIRun}=await import('netra-engine/openui');
  const events=[];
  const run=async(connected,body)=>writeOpenUIRun({
    source:(async function* () { events.push('first'); yield 'root = Lesson("Demo",[a])\n'; events.push('second'); yield body; })(),
    writer:{
      async append(n){ await new Promise(r=>setTimeout(r,4)); events.push(n); },
      async finish(result){events.push(result);}
    },
    connected:()=>connected,
    validate:src=>{events.push('validated');return !createNetraOpenUI().push(src,true).errors.length;}
  });
  await run(true,'a = Note("Hi")');
  assert.deepEqual(events,['first',1,'second',2,'complete']);
  events.length=0;
  await run(false,'a = Gears(-1,20,10)');
  assert.deepEqual(events,['first',1,'second',2,'validated','invalid']);
  events.length=0;
  await run(true,'x'.repeat(32769));
  assert.deepEqual(events,['first',1,'second','failed']);
});

test('feature flags gate prompts and validation, a matched rule bypasses the model', async () => {
  const { createOpenUICatalogue } = await import('netra-engine/openui');
  const { z } = await import('zod');
  const c = createOpenUICatalogue({ enabled:['Note'],extensions:{Meter:{props:z.object({level:z.number().min(0).max(100)}),hint:'Percent'}} });
  assert.doesNotMatch(c.prompt,/Assembly|Model\(|Sheet\(/);
  const src='root = Lesson("Demo",[a])\na = ';
  const r=await c.resolve(72,{rules:[n=>src+'Meter('+n+')'],model:()=>assert.fail('Model called')});
  assert.equal(r.via,'rule');
  assert.equal(r.frame.lesson.blocks[0].data.level,72);
  assert.equal(await c.resolve('x',{rules:[],model:false}),null);
  for (const code of ['Model("train")','Meter(130)']) assert.ok(c.reader().push(src+code,true).errors.length);
});

test('early Assembly preview streams complete validated parts before the closing statement', async()=>{
  const {createAssemblyPreview}=await import('netra-engine/openui');
  const feed=createAssemblyPreview();
  assert.equal(feed('root = Lesson("Test",[a])\na = Assembly("iso","perspective",['),undefined);
  assert.deepEqual(feed('{id:"blade",type:"box",size:[1,2,1],pos:[0,0,0]},').parts.map(p=>p.id),['blade']);
  assert.equal(feed('{id:"bad",type:"proc",pos:[1,1,1]}'),undefined);
});

test('Assembly waits for the entire part including nested settings and quoted braces', async () => {
  const { createAssemblyPreview } = await import('netra-engine/openui');
  const feed = createAssemblyPreview();
  const header = 'root = Lesson("Test",[a])\na = Assembly("iso","perspective",[';
  const part = String.raw`{id:"hub",type:"box",size:[1,1,1],pos:[1,2,3],anim:{type:"spin",axis:"x",speed:1},label:"Test \" } ]",color:"#ababab"}`;
  for (const char of header + part.slice(0,-1)) assert.equal(feed(char), undefined);
  assert.equal(feed('}').parts[0].color, '#ababab');
  const two = feed(',{id:"tip",type:"sphere",pos:[0,1,2],size:[1]}],[{op:"mirror",of:"hub",plane:"xy"}])');
  assert.deepEqual(two.parts.map(p => p.id), ['hub','tip']);
  assert.equal(feed('\na = Assembly('), undefined);
});
