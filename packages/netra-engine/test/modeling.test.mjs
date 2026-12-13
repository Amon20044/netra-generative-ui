import test from 'node:test';
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {meshScene,modifyMesh,topology,generateShape} from '../dist/geometry/index.js';
import {createSceneTools,openAITools,anthropicTools} from '../dist/tools/index.js';
import {normalizeScene3DReport,SceneDocument,sceneGraph} from '../dist/three/index.js';
import {createNetraOpenUI,sceneForBlock,expects3D} from '../dist/openui/index.js';

const mesh=part=>meshScene({parts:[{id:'p',...part}]})[0];
const near=(a,b,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
const profile=[[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]];
const sweep={kind:'sweep',path:[[0,0,0],[0,0,2],[0,0,4]],profile};

test('generator lengths and volumes come from arbitrary geometry, including a concave profile',()=>{
  for(let i=1;i<=15;i++){
    const d=(i+.5)/5;
    const solid=mesh({type:'polymesh',generator:{...sweep,profile:i%2?profile:[...profile].reverse(),path:[[0,0,0],[d,-2*d,3*d]]}});
    const t=topology(solid);
    assert.equal(t.closed,true);
    near(t.signedVolume,3*Math.sqrt(14)*d,.0001);
  }
  const loft=mesh({type:'polymesh',generator:{kind:'loft',sections:[{z:0,profile},{z:6,profile:profile.map(([x,y])=>[x*2,y*2])}]}});
  near(topology(loft).signedVolume,42);
  assert.throws(()=>generateShape({...sweep,path:[[0,0,0],[0,0,0]]}));
  assert.throws(()=>generateShape({...sweep,profile:[[0,0],[1,1],[1,0],[0,1]]}));
  assert.throws(()=>generateShape({kind:'loft',sections:[{z:0,profile},{z:1,profile:profile.slice(0,3)}]}));
});
test('thread handedness reverses phase around the axis, with bounded triangle work',()=>{
  const pitch=.5,thread={kind:'thread',radius:2,depth:.25,length:1,pitch};
  const make=left=>mesh({type:'polymesh',generator:{...thread,left}});
  const a=make(false),b=make(true);
  assert.ok(topology(a).closed && topology(b).closed);
  near(topology(a).signedVolume,topology(b).signedVolume);
  const radius=([x,y])=>Math.hypot(x,y);
  near(radius(a.vertices[32+4]),2);
  const at=(mesh,angle)=>mesh.vertices.slice(32,64).find(([x,y])=>Math.abs(Math.atan2(y,x)-angle)<1e-5);
  near(radius(at(b,-Math.PI/4)),2);
  assert.ok(radius(at(b,Math.PI/4))<1.9);
  assert.throws(()=>generateShape({...thread,pitch:.005,length:60}));
});
test('edited frustum keeps top/bottom radii, cap winding, point extrusions and transforms',()=>{
  const m=mesh({type:'cylinder',size:[.8,1,2],edit:[{op:'extrude',faces:{tag:'top'},distance:.5,scale:0}]});
  const t=topology(m);
  assert.ok(t.closed);
  near(t.signedVolume,8*Math.sin(2*Math.PI/16)*(2*(1+.8+.64)/3+.5*.64/3));
  const block=mesh({type:'box',edit:[{op:'transform',faces:{tag:'top'},by:[1,2,0]}]});
  near(topology(block).signedVolume,3);
  assert.deepEqual(block.bounds,[[-.5,-.5,-.5],[1.5,2.5,.5]]);
});
test('default dimensions and axes survive the implicit path',()=>{
  for(const type of ['sphere','torus','box','cylinder','pipe']){
    const a=mesh({type}),b=mesh({type,modifiers:[{mod:'scale',by:[1,1,1]}]});
    a.bounds.flat().forEach((x,i)=>near(x,b.bounds.flat()[i],.004));
  }
});
test('blind recesses entering either face have correct depth, closed floors and outward normals',()=>{
  for(const y of [-1,1]) for(const dx of [-1.1,0,.6]){
    const [m]=meshScene({parts:[{id:'a',type:'box',size:[4,2,6],bevel:0},{id:'b',type:'box',size:[1,1,2],pos:[dx,y,0],bevel:0}],ops:[{op:'subtract',of:'a',with:'b'}]});
    const t=topology(m);assert.ok(t.closed);near(t.signedVolume,47);
    assert.ok(m.vertices.some(v=>Math.abs(v[1]-y*.5)<1e-6));
  }
});
test('solidify seals sheet boundaries, decimation preserves orientation, input is unchanged',()=>{
  const sheet=mesh({type:'plane',size:[2,3]});
  const thick=modifyMesh(sheet,[{op:'solidify',thickness:.2}]);
  assert.ok(topology(thick).closed);near(topology(thick).signedVolume,1.2);
  const ring=modifyMesh(mesh({type:'ring',size:[.4,.8]}),[{op:'solidify',thickness:.2}]);
  assert.ok(topology(ring).closed);near(topology(ring).signedVolume,16*Math.sin(Math.PI/16)*.2*(.64-.16));
  const sphere=mesh({type:'sphere'}),saved=structuredClone(sphere);
  const edited=modifyMesh(sphere,[{op:'weld'},{op:'decimate',ratio:.5},{op:'smooth',iterations:2}]);
  assert.deepEqual(sphere,saved);
  assert.ok(topology(edited).closed && topology(edited).signedVolume>3.5);
  assert.ok(edited.faces.length<sphere.faces.length*.6);
  assert.throws(()=>modifyMesh(sphere,[{op:'solidify',thickness:.2}]));
});
test('OpenUI assembly accepts generated parts with edit history, rejects invalid generators and destructive repeats',()=>{
  const part={type:'polymesh',size:[],id:'beam',pos:[0,0,0],generator:sweep};
  const read=p=>createNetraOpenUI().push('root = Lesson("Demo",[a])\na = Assembly("iso","perspective",'+JSON.stringify([p])+',[])',true);
  assert.ok(expects3D('Build a mesh'));assert.ok(!expects3D('2D only, describe a mesh'));
  const frame=read(part);assert.deepEqual(frame.errors,[]);
  const doc=new SceneDocument(sceneForBlock(frame.lesson.blocks[0]));
  assert.equal(sceneGraph(doc.spec).parts[0].vertices,undefined);
  const patch=[{op:'update',id:'beam',set:{generator:{...sweep,path:[[0,0,0],[0,0,8]]}}}];
  assert.equal(doc.apply(patch,{validate:()=>['Mount is too long']}).status,'failed');
  assert.equal(doc.rev,0);assert.ok(!doc.canUndo);
  assert.ok(doc.apply(patch,{opId:'one'}).ok);
  assert.ok(doc.apply(patch,{opId:'one'}).ok);assert.equal(doc.rev,1);
  near(topology(meshScene(doc.spec)[0]).signedVolume,24);
  doc.undo();near(topology(meshScene(doc.spec)[0]).signedVolume,12);
  assert.ok(read({...part,generator:{...sweep,path:[[0,0,0]]}}).errors.length);
});
test('tool sessions isolate documents, reject stale/invalid batches and retain editable parameters',()=>{
  const a=createSceneTools(),b=createSceneTools();
  assert.deepEqual(openAITools.map(t=>t.function.name),anthropicTools.map(t=>t.name));
  assert.equal(b.call('scene_read').ok,false);
  assert.equal(a.call('scene_create',{scene:{parts:[{type:'proc',id:'unsafe',code:'bad'}]}}).ok,false);
  assert.equal(a.call('scene_create',{scene:{parts:[{type:'plane',id:'plate'}]}}).ok,true);
  assert.ok(a.call('scene_mesh',{revision:0,id:'plate',steps:[{op:'solidify',thickness:.25}]}).ok);
  const batch={revision:1,patches:[{op:'delete',id:'plate'},{op:'delete',id:'missing'}]};
  assert.equal(a.call('scene_patch',batch).ok,false);
  assert.equal(a.snapshot.parts[0].id,'plate');
  assert.equal(a.call('scene_generate',{revision:0,id:'rail',generator:sweep}).error,'conflict');
  assert.equal(a.call('scene_generate',{revision:1,id:'rail',generator:sweep}).ok,true);
  assert.deepEqual(a.call('scene_read',{ids:['rail']}).result.parts[0].generator,sweep);
  assert.equal(a.call('scene_inspect').result.totals.parts,2);
  assert.ok(a.call('scene_section',{id:'rail',axis:'z',at:1}).ok);
  assert.ok(a.call('scene_clearance',{a:'plate',b:'rail'}).ok);
  assert.equal(a.call('scene_history',{action:'undo',revision:2}).parts,1);
  assert.equal(a.call('scene_history',{action:'redo',revision:3}).parts,2);
  assert.equal(b.snapshot,null);
});
test('MCP stdio negotiates, enforces revisions and exposes real GLB bytes as a resource',async()=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../bin/netra-mcp.mjs',import.meta.url))]);
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  let id=0;
  async function send(method,params={}){
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    const response=JSON.parse((await lines.next()).value);
    assert.equal(response.id,id);return response;
  }
  try{
    assert.ok((await send('tools/list')).error);
    assert.equal((await send('initialize',{protocolVersion:'2025-11-25'})).result.protocolVersion,'2025-11-25');
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    assert.equal((await send('tools/list')).result.tools.length,openAITools.length+3);
    const search=await send('tools/call',{name:'ui_search',arguments:{query:'flow chart'}});
    assert.match(search.result.content[0].text,/^\/ui\/core\/Flowchart/);
    const call=async(name,args)=>JSON.parse((await send('tools/call',{name,arguments:args})).result.content[0].text);
    assert.ok((await call('scene_create',{scene:{parts:[{type:'box',id:'木',bevel:0}]}})).ok);
    assert.equal((await call('scene_history',{revision:2,action:'undo'})).error,'conflict');
    const data=await call('scene_export',{format:'glb'});
    const resource=await send('resources/read',{uri:data.result.uri});
    assert.equal(Buffer.from(resource.result.contents[0].blob,'base64').toString('ascii',0,4),'glTF');
  } finally{ child.stdin.end();child.kill(); }
});
test('side notches work on all four edges, including cutters off the centreline',()=>{
  for(const sign of [-1,1]) for(const axis of [0,2]) for(const offset of [.2,-.1]){
    const pos=[.3,0,-.1];pos[axis]=sign*(2+offset);
    const [m]=meshScene({parts:[{id:'a',type:'box',size:[4,2,4],bevel:0},{id:'b',type:'box',size:[1,3,1],pos,bevel:0}],ops:[{op:'subtract',of:'a',with:'b'}]});
    const t=topology(m);assert.ok(t.closed);near(t.signedVolume,32-2*(.5-offset));
  }
});
test('through holes rotate to each principal axis without changing surrounding stock',()=>{
  for(const [axis,rot] of [[0,[0,0,90]],[1,[0,0,0]],[2,[90,0,0]]]){
    const size=[3,4,5];
    const [m]=meshScene({parts:[{id:'a',type:'box',size,bevel:0},{id:'b',type:'cylinder',size:[.3,.3,6],rot}],ops:[{op:'subtract',of:'a',with:'b'}]});
    const t=topology(m);assert.ok(t.closed);near(t.signedVolume,60-size[axis]*Math.PI*.09,.011);
    assert.deepEqual(m.bounds,[size.map(x=>-x/2),size.map(x=>x/2)]);
  }
});
test('a generated sweep accepts a local twist in radians per unit and rehydrates once',()=>{
  const part={id:'post',type:'polymesh',pos:[0,0,0],size:[],generator:{...sweep,path:[[0,0,0],[0,.5,0],[0,1,0]]},modifiers:[{mod:'twist',k:Math.PI/2}]};
  const frame=createNetraOpenUI().push('root = Lesson("Shape",[s])\ns = Assembly("iso","perspective",'+JSON.stringify([part])+',[])',true);
  assert.deepEqual(frame.errors,[]);
  const spec=sceneForBlock(frame.lesson.blocks[0]);
  const vertex=spec.parts[0].vertices[2*profile.length+1];
  near(vertex[0],0);near(vertex[1],1);near(vertex[2],-2);
  assert.deepEqual(normalizeScene3DReport(spec).spec.parts[0].vertices,spec.parts[0].vertices);
});
test('agents compute closed form, numerical and linear results without executing code',()=>{
  const t=createSceneTools();
  const r=t.call('scene_math',{queries:[
    {op:'formula',expr:'pi*r^2',vars:{r:3}},
    {op:'integrate',expr:'sin(x)',from:0,to:Math.PI},
    {op:'root',expr:'x^2-2',from:0,to:4},
    {op:'rotate',a:[2,1,0],origin:[1,1,0],degrees:90,axis:[0,0,5]},
    {op:'solve',matrix:[[0,2],[3,1]],rhs:[4,5]},
    {op:'stats',values:[1,3,5]},
  ]});
  assert.ok(r.ok,r.error);
  near(r.result[0],Math.PI*9);near(r.result[1],2);near(r.result[2],Math.sqrt(2));
  assert.deepEqual(r.result[3],[1,2,0]);assert.deepEqual(r.result[4],[1,2]);assert.equal(r.result[5].mean,3);
  for(const expr of ['1/0','r+3','constructor(1)','sqrt(-1)','eval(1)']) assert.equal(t.call('scene_math',{queries:[{op:'formula',expr}]}).ok,false);
});
test('one agent placement request aligns parented parts in order and rolls back impossible constraints',()=>{
  const t=createSceneTools();
  assert.ok(t.call('scene_create',{scene:{space:'local',parts:[
    {type:'box',id:'base',size:[4,1,4],role:'ground'},
    {type:'box',id:'frame',pos:[3,1,2],rot:[0,0,90],entity:'robot'},
    {type:'sphere',id:'tip',parent:'frame',size:[.25],rot:[0,0,-90],pos:[2,0,0]},
    {type:'box',id:'cover',size:[.5,.2,.5],entity:'lid'}]}}).ok);
  const move={revision:0,placements:[{id:'tip',anchor:'bottom',to:'@base.top'},{id:'cover',anchor:'bottom',to:'@tip.top',offset:[0,.5,0]}]};
  const ok=t.call('scene_place',move);assert.ok(ok.ok,ok.error);assert.equal(ok.revision,1);
  const dist=t.call('scene_math',{queries:[{op:'distance',a:'@tip.bottom',b:'@base.top'},{op:'distance',a:'@cover.bottom',b:'@tip.top'}]});
  near(dist.result[0],0);near(dist.result[1],.5);
  const before=t.snapshot;
  assert.equal(t.call('scene_place',{revision:1,placements:[{id:'cover',to:[4,4,4]},{id:'tip',to:'@missing.top'}]}).ok,false);
  assert.deepEqual(t.snapshot,before);
  assert.equal(t.call('scene_history',{revision:1,action:'undo'}).ok,true);
});
