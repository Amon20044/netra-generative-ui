#!/usr/bin/env node
/** One in-memory Netra document per stdio session. No listener or model credentials. */
import {createSceneTools,sceneTools} from '../dist/tools/index.js';
import {uiCatalogTools,callUiCatalogTool} from '../dist/uikit/tree.js';
import {randomUUID} from 'node:crypto';
import {readFileSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const argv=process.argv.slice(2);
if(argv.length && (argv[0]!=='--output-dir'||argv.length!==2)) {
  console.error('Usage: netra-mcp [--output-dir <existing directory>]');
  process.exit(2);
}
const directory=argv[1]?realpathSync(argv[1]):undefined;
if(directory&&!statSync(directory).isDirectory()) throw Error('Expected an existing output directory');
const files=new Map();
const session=createSceneTools({output({filename,data,mime}) {
  const bytes=Buffer.from(data);
  if(bytes.length>16*1024*1024) throw Error('Export exceeds 16 MiB');
  const key=randomUUID()+'-'+filename;
  if(directory){
    const path=join(directory,key);
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
    return {path,mime,bytes:bytes.length};
  }
  const uri='netra://exports/'+key;
  if(files.size>=4) files.delete(files.keys().next().value);
  files.set(uri,{uri,name:filename,mimeType:mime,bytes});
  return {uri,mime,bytes:bytes.length};
}});
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
let ready=false;
function handle(r){
  const id=r?.id??null;
  const fail=(code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
  const ok=result=>({jsonrpc:'2.0',id,result});
  if(r?.jsonrpc!=='2.0'||typeof r.method!=='string'||(id!==null&&!['string','number'].includes(typeof id))) return fail(-32600,'Invalid request');
  if(id===null) return;
  const p=r.params??{};
  if(r.method==='ping') return ok({});
  if(r.method==='initialize'){
    if(ready||typeof p.protocolVersion!=='string') return fail(-32602,'Invalid initialize');
    ready=versions.includes(p.protocolVersion)?p.protocolVersion:versions[0];
    return ok({protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],
      serverInfo:{name:'netra-mcp',version},capabilities:{tools:{},resources:{}},
      instructions:'Use scene_create once per sceneId. Repeat that key on every call. scene_list shows revisions. Use scene_rig for assemblies. Read the revision before an atomic edit. Inspect before export. In-memory exports expire after four more exports or exit.'});
  }
  if(!ready) return fail(-32002,'Initialize first');
  switch(r.method){
    case 'tools/list': return ok({tools:[...sceneTools,...uiCatalogTools]});
    case 'tools/call': {
      if(uiCatalogTools.some(t=>t.name===p.name)){
        const args=p.arguments??{}, key=p.name==='ui_search'?'query':'path';
        if(typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>k!==key)
          || !(p.name==='ui_ls'&&args.path===undefined||typeof args[key]==='string'&&args[key].trim()))return fail(-32602,'Invalid '+key);
        return ok({content:[{type:'text',text:callUiCatalogTool(p.name,args)}]});
      }
      if(!sceneTools.some(t=>t.name===p.name)) return fail(-32602,'Unknown tool');
      const data=session.call(p.name,p.arguments),text=JSON.stringify(data);
      const content=[{type:'text',text}];
      const file=files.get(data.result?.uri);
      if(file&&['2025-06-18','2025-11-25'].includes(ready)) content.push({type:'resource_link',uri:file.uri,name:file.name,mimeType:file.mimeType});
      return ok({content,isError:!data.ok});
    }
    case 'resources/list':return ok({resources:[...files.values()].map(({uri,name,mimeType})=>({uri,name,mimeType}))});
    case 'resources/read': {
      const file=files.get(p.uri);
      return file?ok({contents:[{uri:file.uri,mimeType:file.mimeType,blob:file.bytes.toString('base64')}]}):fail(-32002,'Unknown or expired export');
    }
    case 'resources/templates/list':return ok({resourceTemplates:[]});
    default:return fail(-32601,'Unknown method');
  }
}
async function write(r){
  if(r&&!process.stdout.write(JSON.stringify(r)+'\n')) await once(process.stdout,'drain');
}
let buffer='',overflow=false;
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin){
  const lines=chunk.split('\n');
  for(let i=0;i<lines.length;i++){
    if(!overflow) buffer+=lines[i];
    if(buffer.length>540000){overflow=true;buffer='';}
    if(i===lines.length-1) break;
    if(overflow) await write({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Request too large'}});
    else if(buffer.trim()){
      let reply;
      try { reply=handle(JSON.parse(buffer)); }
      catch { reply={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}}; }
      await write(reply);
    }
    buffer='';overflow=false;
  }
}
