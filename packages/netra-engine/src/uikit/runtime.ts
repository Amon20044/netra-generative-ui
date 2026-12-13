/**
 * The Netra UI kit runtime (plain ES5 in a string, no dependencies, ~12 KB). Upgrades server-rendered components in place:
 * tabs (roving focus), tables (sort, search, pages), forms (submit becomes a follow-up question), chart tooltips, and the flowchart
 * (layered layout with square connectors, branch buses and side loops, view tabs, and an editor: drag, rename, add, connect, recolour,
 * delete, export). Exposed as `window.NXK` for scripts: `NXK.flow(el).view(1)`, `NXK.flow(el).highlight(["a","b"])`, `NXK.init()`.
 */
import { nxkCalc, nxkCalcPath, nxkFormat } from "./calc.js";
import { LAB_RUNTIME } from "./lab.js";

export const UIKIT_RUNTIME = String.raw`(function(){
if(window.NXK)return;
var reduced=false;try{reduced=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
var SVGNS="http://www.w3.org/2000/svg",uid=0;
/* One event model: a bubbling "nxk-action" DOM event where the component lives, plus the artifact postMessage when framed. */
function post(action,payload,el){var d={action:action,payload:payload};
  try{(el&&el.isConnected?el:document).dispatchEvent(new CustomEvent("nxk-action",{bubbles:true,composed:true,detail:d}))}catch(e){}
  if(parent!==window){try{parent.postMessage({type:"netra-artifact:action",action:action,payload:payload},"*")}catch(e){}}}
function all(r,s){return [].slice.call(r.querySelectorAll(s))}
function r1(n){return Math.round(n*10)/10}
function mk(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}

/* ---------------------------------------------------------------- tabs */
function tabs(root){if(root.__k)return;root.__k=1;root.setAttribute("data-ready","");
  var list=all(root,":scope > .nxk-tablist [role=tab]"),panels=all(root,":scope > .nxk-tabpanel");
  function sel(i,focus){list.forEach(function(t,k){t.setAttribute("aria-selected",String(k===i));t.tabIndex=k===i?0:-1});panels.forEach(function(p,k){if(k===i)p.removeAttribute("data-hidden");else p.setAttribute("data-hidden","")});if(focus)list[i].focus()}
  list.forEach(function(t,i){t.addEventListener("click",function(){sel(i)});t.addEventListener("keydown",function(e){var d=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;if(e.key==="Home"){sel(0,true);e.preventDefault()}else if(e.key==="End"){sel(list.length-1,true);e.preventDefault()}else if(d){sel((i+d+list.length)%list.length,true);e.preventDefault()}})})}

/* ---------------------------------------------------------------- table */
function table(root){if(root.__k)return;root.__k=1;root.setAttribute("data-ready","");
  var tb=root.querySelector("tbody");if(!tb)return;var rows=all(tb,"tr"),size=+root.getAttribute("data-page-size")||10,page=0,q="";
  var info=root.querySelector("[data-pageinfo]"),count=root.querySelector("[data-count]"),pagers=all(root,"[data-page]");
  function shown(){return rows.filter(function(r){return !r.hasAttribute("data-filtered")})}
  function paint(){var v=shown(),pages=Math.max(1,Math.ceil(v.length/size));if(page>=pages)page=pages-1;if(page<0)page=0;
    rows.forEach(function(r){r.removeAttribute("data-page-hidden")});v.forEach(function(r,i){if(i<page*size||i>=(page+1)*size)r.setAttribute("data-page-hidden","")});
    if(info)info.textContent=(page+1)+" / "+pages;if(count)count.textContent=(q?v.length+" of "+rows.length:rows.length)+" row"+(rows.length===1?"":"s");
    pagers.forEach(function(b){var d=+b.getAttribute("data-page");b.disabled=d<0?page===0:page>=pages-1});
    if(q&&!v.length){if(!root.__empty){root.__empty=mk("div","nxk-muted","No rows match.");root.__empty.style.cssText="padding:16px;text-align:center;font-size:13px";tb.parentNode.parentNode.appendChild(root.__empty)}}else if(root.__empty){root.__empty.remove();root.__empty=null}}
  var input=root.querySelector(".nxk-search input");
  if(input)input.addEventListener("input",function(){q=input.value.trim().toLowerCase();rows.forEach(function(r){if(!q||r.textContent.toLowerCase().indexOf(q)!==-1)r.removeAttribute("data-filtered");else r.setAttribute("data-filtered","")});page=0;paint()});
  pagers.forEach(function(b){b.addEventListener("click",function(){page+=+b.getAttribute("data-page");paint()})});
  all(root,"th[data-col]").forEach(function(th){var b=th.querySelector("button");if(!b)return;b.addEventListener("click",function(){
    var col=+th.getAttribute("data-col"),dir=th.getAttribute("aria-sort")==="ascending"?"descending":"ascending",numeric=th.style.textAlign==="right";
    all(root,"th[data-col]").forEach(function(o){o.setAttribute("aria-sort","none")});th.setAttribute("aria-sort",dir);
    rows.sort(function(a,b2){var x=(a.children[col]||{}).getAttribute?a.children[col].getAttribute("data-v")||"":"",y=(b2.children[col]||{}).getAttribute?b2.children[col].getAttribute("data-v")||"":"";
      if(x===""&&y!=="")return 1;if(y===""&&x!=="")return -1;var nx=parseFloat(x),ny=parseFloat(y),c=numeric&&!isNaN(nx)&&!isNaN(ny)?nx-ny:x.localeCompare(y,undefined,{numeric:true,sensitivity:"base"});return dir==="ascending"?c:-c});
    rows.forEach(function(r){tb.appendChild(r)});page=0;paint()})});
  paint()}

/* ---------------------------------------------------------------- form and live calculator */
var nxkCalc=${nxkCalc.toString()};
var nxkFormat=${nxkFormat.toString()};
var nxkCalcPath=${nxkCalcPath.toString()};
function fmtOf(el){try{return JSON.parse(el.getAttribute("data-fmt")||"{}")}catch(e){return {}}}
function form(f){if(f.__k)return;f.__k=1;
  var outs=all(f,"output[data-expr]"),plot=f.querySelector("[data-nxk-calc-chart]");
  function vars(){var v={};all(f,"input,select,textarea").forEach(function(el){if(!el.name||(el.type==="radio"&&!el.checked))return;var x=el.type==="checkbox"?(el.checked?1:0):parseFloat(String(el.value).replace(/[,\s$€£¥%]/g,""));v[el.name]=isFinite(x)?x:0});return v}
  function ev(src,v){try{return nxkCalc(src,v)}catch(e){return NaN}}
  function recalc(){if(!outs.length&&!plot)return;var v=vars();
    outs.forEach(function(o){var x=ev(o.getAttribute("data-expr"),v),nm=o.getAttribute("data-name");if(nm)v[nm]=x;var t=nxkFormat(x,fmtOf(o));if(o.textContent!==t){o.textContent=t;if(!reduced&&o.animate)o.animate([{opacity:.55},{opacity:1}],{duration:180})}});
    if(plot){var xn=plot.getAttribute("data-x")||"x",a=ev(plot.getAttribute("data-from")||"0",v),b=ev(plot.getAttribute("data-to")||"10",v),ys=[],N=48;
      for(var k=0;k<N;k++){var w={};for(var key in v)w[key]=v[key];w[xn]=a+(b-a)*k/(N-1);ys.push(isFinite(a)&&isFinite(b)?ev(plot.getAttribute("data-expr"),w):NaN)}
      var p=nxkCalcPath(ys,320,120),L=plot.querySelector(".nxk-calc-line"),A=plot.querySelector(".nxk-calc-area"),E=plot.querySelector("[data-end]"),B=plot.querySelector("[data-b]");
      if(L)L.setAttribute("d",p.line);if(A)A.setAttribute("d",p.area);if(E)E.textContent=nxkFormat(ys[N-1],fmtOf(plot));if(B&&!B.getAttribute("data-fixed"))B.textContent=nxkFormat(b,{})}}
  all(f,"input[type=range]").forEach(function(r){var o=r.parentNode.querySelector("output");function paint(){var mn=+r.min||0,mx=+r.max||100;r.style.setProperty("--p",(mx>mn?(r.value-mn)/(mx-mn)*100:0)+"%");if(o)o.textContent=o.hasAttribute("data-fmt")?nxkFormat(+r.value,fmtOf(o)):r.value}r.addEventListener("input",paint);paint()});

  f.addEventListener("input",recalc);f.addEventListener("change",recalc);
  f.addEventListener("submit",function(e){e.preventDefault();var tpl=f.getAttribute("data-ask")||"",used=false,lines=[];
    all(f,"input,select,textarea").forEach(function(el){if(!el.name||(el.type==="radio"&&!el.checked))return;var v=el.type==="checkbox"?(el.checked?"yes":"no"):String(el.value).trim(),fs=el.type==="radio"?el.closest("fieldset"):null,lab=fs?fs.querySelector("legend"):el.closest("label"),sp=lab&&!fs?lab.querySelector("span"):null,name=fs&&lab?lab.textContent.trim():sp&&sp.firstChild?sp.firstChild.textContent.trim():el.name;
      if(tpl.indexOf("{"+el.name+"}")!==-1){used=true;tpl=tpl.split("{"+el.name+"}").join(v)}lines.push("- "+name+": "+v)});
    outs.forEach(function(o){var r=o.closest(".nxk-result"),l=r&&r.querySelector(".nxk-result-label");lines.push("- "+(l?l.textContent:"Result")+": "+o.textContent)});
    var text=(tpl||"Here are my choices.")+(used?"":"\n"+lines.join("\n"));post("ask",{text:text},f)})}

/* ---------------------------------------------------------------- one-time code: one real input, boxes that show it */
function otp(w){if(w.__k)return;w.__k=1;var inp=w.querySelector("input"),slots=all(w,".nxk-otp-slot"),n=slots.length,alnum=w.hasAttribute("data-alnum");if(!inp||!n)return;
  function clean(v){v=String(v||"");return (alnum?v.replace(/[^a-z0-9]/gi,"").toUpperCase():v.replace(/\D/g,"")).slice(0,n)}
  function paint(){var v=clean(inp.value);if(v!==inp.value)inp.value=v;var focus=document.activeElement===inp,at=Math.min(v.length,n-1);
    slots.forEach(function(s,i){s.textContent=v.charAt(i);if(v.charAt(i))s.setAttribute("data-filled","");else s.removeAttribute("data-filled");if(focus&&i===at)s.setAttribute("data-active","");else s.removeAttribute("data-active")});
    if(v.length===n)w.setAttribute("data-complete","");else w.removeAttribute("data-complete")}
  function end(){var l=inp.value.length;try{inp.setSelectionRange(l,l)}catch(e){}}
  inp.addEventListener("input",paint);inp.addEventListener("focus",function(){end();paint()});inp.addEventListener("blur",paint);
  inp.addEventListener("click",end);inp.addEventListener("keyup",paint);inp.addEventListener("select",end);
  w.setAttribute("data-ready","");paint()}

/* ---------------------------------------------------------------- carousel */
function carousel(c){if(c.__k)return;c.__k=1;var tr=c.querySelector(".nxk-car-track");if(!tr)return;
  var picks=all(c,"[data-go]"),prev=c.querySelector('[data-dir="-1"]'),next=c.querySelector('[data-dir="1"]'),num=c.querySelector(".nxk-car-count b"),cur=-1,raf=0;
  function slides(){return all(tr,".nxk-car-slide")}
  function at(){var sl=slides(),best=0,bd=1e9;sl.forEach(function(s,i){var d=Math.abs(s.offsetLeft-tr.offsetLeft-tr.scrollLeft);if(d<bd){bd=d;best=i}});return best}
  function mark(){raf=0;var i=at(),n=slides().length;if(i===cur)return;cur=i;
    picks.forEach(function(p,k){if(k===i){p.setAttribute("data-on","");p.setAttribute("aria-current","true")}else{p.removeAttribute("data-on");p.removeAttribute("aria-current")}});
    var on=picks[i];if(on&&on.parentNode&&on.parentNode.scrollWidth>on.parentNode.clientWidth){var pr=on.parentNode;pr.scrollTo({left:on.offsetLeft-pr.offsetLeft-(pr.clientWidth-on.clientWidth)/2,behavior:reduced?"auto":"smooth"})}
    if(num)num.textContent=String(i+1);if(prev)prev.disabled=i<=0;if(next)next.disabled=i>=n-1;
    all(tr,".nxk-car-media").forEach(function(m,k){if(k===i)m.setAttribute("data-on","");else m.removeAttribute("data-on")})}
  function go(i){var sl=slides(),s=sl[Math.max(0,Math.min(sl.length-1,i))];if(s)tr.scrollTo({left:s.offsetLeft-tr.offsetLeft,behavior:reduced?"auto":"smooth"})}
  all(c,"[data-dir]").forEach(function(b){b.addEventListener("click",function(){go(at()+(+b.getAttribute("data-dir")))})});
  picks.forEach(function(p){p.addEventListener("click",function(){go(+p.getAttribute("data-go"))})});
  tr.addEventListener("keydown",function(e){if(e.key==="ArrowRight"){e.preventDefault();go(at()+1)}else if(e.key==="ArrowLeft"){e.preventDefault();go(at()-1)}else if(e.key==="Home"){e.preventDefault();go(0)}else if(e.key==="End"){e.preventDefault();go(1e3)}});
  tr.addEventListener("scroll",function(){if(!raf)raf=requestAnimationFrame(mark)},{passive:true});
  // A picture that fails to load shows its description instead of a broken-image icon.
  all(tr,".nxk-car-media img").forEach(function(im){function bad(){var f=im.parentNode;f.setAttribute("data-broken","");f.setAttribute("data-alt",im.getAttribute("alt")||"")}if(im.complete&&im.naturalWidth===0&&im.getAttribute("src"))bad();else im.addEventListener("error",bad)});
  picks.forEach(function(p){var im=p.querySelector("img");if(!im)return;function bad(){p.setAttribute("data-broken","")}if(im.complete&&im.naturalWidth===0&&im.getAttribute("src"))bad();else im.addEventListener("error",bad)});
  mark()}

/* ---------------------------------------------------------------- chart tooltips */
function chart(fig){if(fig.__k)return;fig.__k=1;var tip=null;all(fig,"title").forEach(function(t){t.remove()});
  fig.addEventListener("pointermove",function(e){var t=e.target&&e.target.closest?e.target.closest("[data-tip]"):null;if(!t||!fig.contains(t)){if(tip)tip.style.opacity="0";return}
    if(!tip){tip=mk("div","nxk-tip");fig.appendChild(tip)}tip.textContent=t.getAttribute("data-tip");var fr=fig.getBoundingClientRect(),x=e.clientX-fr.left,w=tip.offsetWidth/2+6;tip.style.left=Math.max(w,Math.min(fr.width-w,x))+"px";tip.style.top=(e.clientY-fr.top)+"px";tip.style.opacity="1"});
  fig.addEventListener("pointerleave",function(){if(tip)tip.style.opacity="0"})}

/* ---------------------------------------------------------------- flowchart */
function ortho(P,r){var Q=[P[0]];for(var i=1;i<P.length;i++){var a=Q[Q.length-1],b=P[i];if(Math.abs(a[0]-b[0])<.5&&Math.abs(a[1]-b[1])<.5)continue;Q.push(b)}
  var d="M"+r1(Q[0][0])+" "+r1(Q[0][1]);for(var k=1;k<Q.length;k++){var p=Q[k-1],c=Q[k],n=Q[k+1];if(!n){d+="L"+r1(c[0])+" "+r1(c[1]);break}
    var l1=Math.hypot(c[0]-p[0],c[1]-p[1])||1,l2=Math.hypot(n[0]-c[0],n[1]-c[1])||1,rr=Math.min(r,l1/2,l2/2);
    d+="L"+r1(c[0]-(c[0]-p[0])/l1*rr)+" "+r1(c[1]-(c[1]-p[1])/l1*rr)+"Q"+r1(c[0])+" "+r1(c[1])+" "+r1(c[0]+(n[0]-c[0])/l2*rr)+" "+r1(c[1]+(n[1]-c[1])/l2*rr)}return d}

function flow(fig){if(fig.__k){fig.__k.layout();return fig.__k}
  var spec={};try{spec=JSON.parse(fig.getAttribute("data-spec")||"{}")}catch(e){}
  var stage=fig.querySelector(".nxk-flow-stage"),scroll=fig.querySelector(".nxk-flow-scroll");if(!stage)return null;
  var nodes={},order=[];all(stage,".nxk-fnode").forEach(function(el){var id=el.getAttribute("data-id");nodes[id]=el;order.push(id)});
  var meta={};(spec.nodes||[]).forEach(function(n){meta[n.id]=n});
  var edges=(spec.edges||[]).filter(function(e){return nodes[e.from]&&nodes[e.to]});
  var views=spec.views||[],dir="down",manual={},view=-1,editing=false,sel=null,selEdge=null,connectFrom=null,rank={},R={},bands=[];
  fig.setAttribute("data-dir","down");var mid="nxka"+(++uid);
  var svg=document.createElementNS(SVGNS,"svg");svg.setAttribute("class","nxk-fedges");svg.setAttribute("aria-hidden","true");stage.insertBefore(svg,stage.firstChild);
  var deco=[];fig.setAttribute("data-ready","");

  function computeRanks(){var out={},indeg={};order.forEach(function(i){out[i]=[];indeg[i]=0;rank[i]=Math.max(0,Math.min(48,Math.trunc(meta[i]&&meta[i].rank||0)))});
    var state={};function dfs(u){state[u]=1;edges.forEach(function(e){if(e.from!==u)return;if(state[e.to]===1){e.back=true;return}e.back=false;if(!state[e.to])dfs(e.to)});state[u]=2}
    order.forEach(function(i){if(!state[i])dfs(i)});
    edges.forEach(function(e){if(!e.back&&e.from!==e.to){out[e.from].push(e.to);indeg[e.to]++}});
    var q=order.filter(function(i){return !indeg[i]});while(q.length){var u=q.shift();out[u].forEach(function(v){rank[v]=Math.max(rank[v],rank[u]+1);if(--indeg[v]===0)q.push(v)})}
    // A source with children sits just above its nearest child (no dangling nodes at the top).
    order.forEach(function(i){var hasIn=edges.some(function(e){return e.to===i&&!e.back});if(!hasIn&&out[i].length){var m=Math.min.apply(null,out[i].map(function(c){return rank[c]}));rank[i]=Math.max(rank[i],m-1)}});
    // Explicit ranks are lower bounds. Children must still follow their parents.
    var used=[];order.forEach(function(i){if(used.indexOf(rank[i])===-1)used.push(rank[i])});used.sort(function(a,b){return a-b});order.forEach(function(i){rank[i]=used.indexOf(rank[i])});
    var L=[];order.forEach(function(i){(L[rank[i]]=L[rank[i]]||[]).push(i)});
    // Children follow their parents' order (stable: ties keep the author's order).
    var pos={};function idx(){L.forEach(function(l){l.forEach(function(i,k){pos[i]=k})})}idx();
    for(var r=1;r<L.length;r++){var bc={};L[r].forEach(function(i){var ps=edges.filter(function(e){return e.to===i&&!e.back&&rank[e.from]===r-1}).map(function(e){return pos[e.from]});bc[i]=ps.length?ps.reduce(function(a,b){return a+b},0)/ps.length:pos[i]});
      var dec={};L[r].forEach(function(i,k){dec[i]=k});L[r].sort(function(a,b){return bc[a]-bc[b]||dec[a]-dec[b]});idx()}
    return L}

  function layout(shrink){
    deco.forEach(function(d){d.remove()});deco=[];while(svg.firstChild)svg.removeChild(svg.firstChild);
    var cs=getComputedStyle(scroll),padX=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0),L=computeRanks(),avail=Math.max(240,scroll.clientWidth-padX-2-(shrink||0)),narrow=avail<520,gapC=narrow?8:16,pad=4,minCol=narrow?96:140;
    var widest=Math.max.apply(null,L.map(function(l){return l.length}));
    var W=Math.max(avail,widest*minCol+(widest-1)*gapC);
    order.forEach(function(i){var el=nodes[i];el.style.position="absolute";el.style.left="0";el.style.top="0";el.style.margin="0";el.style.width="";el.style.minHeight="";el.style.maxWidth=""});
    var size={};
    L.forEach(function(l){var k=l.length;
      if(k>1){var cw=Math.min(280,Math.max(minCol,(W-(k-1)*gapC)/k));l.forEach(function(i){var s=nodes[i].getAttribute("data-size");if(s==="full")nodes[i].style.maxWidth="none";nodes[i].style.width=(s==="full"?W:cw)+"px"})}
      else{var el=nodes[l[0]],s=el.getAttribute("data-size");if(s==="full"){el.style.maxWidth="none";el.style.width=W+"px"}else if(s==="wide"){el.style.maxWidth="none";el.style.width=Math.min(W,Math.max(320,W*.62))+"px"}else{el.style.maxWidth=Math.min(W,440)+"px";el.style.width="max-content";var nw=el.offsetWidth;el.style.width=Math.min(Math.min(W,440),Math.max(narrow?160:200,nw))+"px";el.style.maxWidth=""}}});
      order.forEach(function(i){size[i]={w:nodes[i].offsetWidth,h:nodes[i].offsetHeight}});
      L.forEach(function(l){if(l.length>1){var h=Math.max.apply(null,l.map(function(i){return size[i].h}));l.forEach(function(i){nodes[i].style.minHeight=h+"px";size[i].h=h})}})
    // main-axis gaps: room for labels between ranks
    var labelled=function(r){return edges.some(function(e){return e.label&&!e.back&&rank[e.from]===r})};
    var cursor=pad;bands=[];
    L.forEach(function(l,r){var thick=Math.max.apply(null,l.map(function(i){return size[i].h}));
      var total=l.reduce(function(s,i){return s+size[i].w},0)+(l.length-1)*gapC,c=(W-total)/2;
      // Each box wants to sit under its parents (the mean of their centres). A pooled least-squares fit keeps the row's order and
      // gaps (pool-adjacent-violators), so siblings centre under a shared parent and a lone child sits right under its own.
      var off=0,blocks=[];
      l.forEach(function(i){var ps=r?edges.filter(function(e){return e.to===i&&!e.back&&rank[e.from]<r&&R[e.from]}).map(function(e){return R[e.from].x+R[e.from].w/2}):[];
        var want=ps.length?ps.reduce(function(a,b){return a+b},0)/ps.length-size[i].w/2:c+off;
        blocks.push({v:want-off,w:ps.length?1:.05,n:1});off+=size[i].w+gapC;
        while(blocks.length>1&&blocks[blocks.length-2].v>blocks[blocks.length-1].v){var b2=blocks.pop(),b1=blocks.pop();blocks.push({v:(b1.v*b1.w+b2.v*b2.w)/(b1.w+b2.w),w:b1.w+b2.w,n:b1.n+b2.n})}});
      var room=Math.max(0,W-total),sx0=[];blocks.forEach(function(b){for(var q=0;q<b.n;q++)sx0.push(total>W?c:Math.max(0,Math.min(room,b.v)))});
      off=0;l.forEach(function(i,k){R[i]={x:sx0[k]+off,y:cursor+(thick-size[i].h)/2,w:size[i].w,h:size[i].h};off+=size[i].w+gapC});
      bands[r]={start:cursor,end:cursor+thick};cursor+=thick+(r<L.length-1?(labelled(r)?(narrow?60:72):(narrow?32:44)):0)});
    order.forEach(function(i){if(manual[i]){R[i].x=manual[i].x;manual[i].y=R[i].y}nodes[i].style.transform="translate("+r1(R[i].x)+"px,"+r1(R[i].y)+"px)"});
    var maxX=0,maxY=0;order.forEach(function(i){maxX=Math.max(maxX,R[i].x+R[i].w);maxY=Math.max(maxY,R[i].y+R[i].h)});
    var lanes=route();
    stage.style.width=Math.ceil(Math.max(W,maxX+lanes.x+pad))+"px";stage.style.height=Math.ceil(Math.max(maxY,cursor)+lanes.y+pad)+"px";
    svg.setAttribute("width",stage.style.width.replace("px",""));svg.setAttribute("height",stage.style.height.replace("px",""));
    // Side lanes (loops, dashed links) sit outside the nodes: if they push past the frame, give the nodes less room once.
    var over=parseFloat(stage.style.width)-(scroll.clientWidth-padX);
    if(!shrink&&over>1&&W===avail&&!Object.keys(manual).length){layout(Math.ceil(over)+2);return}
    if(view>=0)applyView()}

  function route(){
    var defs=document.createElementNS(SVGNS,"defs");defs.innerHTML='<marker id="'+mid+'" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.5L9 5L1 8.5z" fill="context-stroke" stroke="none"/></marker>';svg.appendChild(defs);
    var laneN={right:0,left:0,below:0},extraX=0,extraY=0,anyManual=Object.keys(manual).length>0;
    function cx(r){return r.x+r.w/2}function cy(r){return r.y+r.h/2}
    function spans(r,v,axis){return axis==="x"?v>=r.x+14&&v<=r.x+r.w-14:v>=r.y+10&&v<=r.y+r.h-10}
    function blocked(x,y0,y1,skip){return order.some(function(i){if(skip.indexOf(i)!==-1)return false;var r=R[i];return x>r.x-6&&x<r.x+r.w+6&&r.y<Math.max(y0,y1)&&r.y+r.h>Math.min(y0,y1)})}
    var rightmost=Math.max.apply(null,order.map(function(i){return R[i].x+R[i].w})),chanN=0;
    // A link that skips rows drops from the bottom of its box, runs down the nearest clear gap between the boxes in between, and
    // enters its target from the top (never sideways through a sibling).
    function channel(e,A,B){var rf=rank[e.from],rt=rank[e.to];if(!bands[rf+1]||!bands[rt-1])return null;
      var sx=cx(A),tx=cx(B),g1=bands[rf].end+(bands[rf+1].start-bands[rf].end)*.38,g2=bands[rt-1].end+(bands[rt].start-bands[rt-1].end)*.62;
      var cands=[sx,tx],lo=1e9,hi=-1e9;order.forEach(function(i){if(rank[i]>rf&&rank[i]<rt){var q=R[i];cands.push(q.x-10,q.x+q.w+10);lo=Math.min(lo,q.x);hi=Math.max(hi,q.x+q.w)}});
      if(hi>lo){cands.push(hi+20+chanN*12);if(lo-20>2)cands.push(lo-20-chanN*12)}
      var best=null,cost=1e9;cands.forEach(function(x){if(x<2||blocked(x,g1,g2,[e.from,e.to]))return;var k=Math.abs(x-sx)+Math.abs(x-tx);if(k<cost-.5){cost=k;best=x}});
      if(best===null)return null;if(best>rightmost){chanN++;extraX=Math.max(extraX,best+14-rightmost)}
      return{P:[[sx,A.y+A.h],[sx,g1],[best,g1],[best,g2],[tx,g2],[tx,B.y]],lab:[tx,(g2+B.y)/2]}}
    edges.forEach(function(e){var A=R[e.from],B=R[e.to],P,lab=null,vertical=false;
      var adjacent=!e.back&&rank[e.to]===rank[e.from]+1,same=rank[e.to]===rank[e.from]&&!e.back,manualPair=anyManual&&(manual[e.from]||manual[e.to]);
      var chan=!manualPair&&!e.back&&!e.side&&rank[e.to]>rank[e.from]+1&&!(spans(B,cx(A),"x")&&!blocked(cx(A),A.y+A.h,B.y,[e.from,e.to]))?channel(e,A,B):null;
      if(!manualPair&&!e.side&&adjacent){var sx=cx(A),sy=A.y+A.h,tx=cx(B),ty=B.y,my=(bands[rank[e.from]].end+bands[rank[e.to]].start)/2;
        if(spans(B,sx,"x"))P=[[sx,sy],[sx,ty]];else if(spans(A,tx,"x"))P=[[tx,sy],[tx,ty]];else P=[[sx,sy],[sx,my],[tx,my],[tx,ty]];
        lab=[P[P.length-1][0],(P[P.length-2][1]+ty)/2]}
      else if(!manualPair&&same){var left=cx(A)<cx(B);var yy=cy(A);P=[[left?A.x+A.w:A.x,yy],[left?B.x:B.x+B.w,yy]];lab=[(P[0][0]+P[1][0])/2,yy-12]}
      else if(!manualPair&&!e.back&&!e.side&&spans(B,cx(A),"x")&&!blocked(cx(A),A.y+A.h,B.y,[e.from,e.to])){P=[[cx(A),A.y+A.h],[cx(A),B.y]];lab=[cx(A),(A.y+A.h+B.y)/2]}
      else if(manualPair){// free layout: choose the facing sides
        if(B.y>=A.y+A.h+12){var m1=(A.y+A.h+B.y)/2;P=[[cx(A),A.y+A.h],[cx(A),m1],[cx(B),m1],[cx(B),B.y]];lab=[cx(B),(m1+B.y)/2]}
        else if(B.y+B.h<=A.y-12){var m2=(B.y+B.h+A.y)/2;P=[[cx(A),A.y],[cx(A),m2],[cx(B),m2],[cx(B),B.y+B.h]];lab=[cx(B),(m2+B.y+B.h)/2]}
        else if(B.x>=A.x+A.w+12){var m3=(A.x+A.w+B.x)/2;P=[[A.x+A.w,cy(A)],[m3,cy(A)],[m3,cy(B)],[B.x,cy(B)]];lab=[m3,(cy(A)+cy(B))/2]}
        else if(B.x+B.w<=A.x-12){var m4=(B.x+B.w+A.x)/2;P=[[A.x,cy(A)],[m4,cy(A)],[m4,cy(B)],[B.x+B.w,cy(B)]];lab=[m4,(cy(A)+cy(B))/2]}
        else{var lx0=Math.max(A.x+A.w,B.x+B.w)+24;P=[[A.x+A.w,cy(A)],[lx0,cy(A)],[lx0,cy(B)],[B.x+B.w,cy(B)]];lab=[lx0,(cy(A)+cy(B))/2];vertical=true}}
      else if(chan){P=chan.P;lab=chan.lab}
      else{// side lane: loops, skips and feedback routes run outside the stack
        var side=e.side==="left"?"left":"right",y0=Math.min(A.y,B.y),y1=Math.max(A.y+A.h,B.y+B.h),k=laneN[side]++;
        var edge=order.filter(function(i){var r=R[i];return r.y<y1&&r.y+r.h>y0}).reduce(function(m,i){return side==="right"?Math.max(m,R[i].x+R[i].w):Math.min(m,R[i].x)},side==="right"?0:1e9);
        var lx=side==="right"?edge+22+k*16:edge-22-k*16;if(side==="right")extraX=Math.max(extraX,lx+14-(Math.max.apply(null,order.map(function(i){return R[i].x+R[i].w}))));
        var ax2=side==="right"?A.x+A.w:A.x,bx2=side==="right"?B.x+B.w:B.x;P=[[ax2,cy(A)],[lx,cy(A)],[lx,cy(B)],[bx2,cy(B)]];lab=[lx+(side==="right"?10:-10),(cy(A)+cy(B))/2];vertical=true}
      var d=ortho(P,8),p=document.createElementNS(SVGNS,"path");p.setAttribute("d",d);p.setAttribute("class","nxk-fedge");if(e.style==="dashed"||e.back)p.setAttribute("data-dashed","");
      if(e.kind!=="line")p.setAttribute("marker-end","url(#"+mid+")");if(e.kind==="both")p.setAttribute("marker-start","url(#"+mid+")");
      if(!reduced&&!fig.__drawn){p.setAttribute("pathLength","1");p.style.strokeDasharray="1";p.style.strokeDashoffset="1";p.style.transition="stroke-dashoffset .7s cubic-bezier(.2,.7,.2,1) "+(rank[e.from]*90)+"ms";(function(pp,dashed){requestAnimationFrame(function(){requestAnimationFrame(function(){pp.style.strokeDashoffset="0";setTimeout(function(){pp.removeAttribute("pathLength");pp.style.strokeDasharray="";pp.style.strokeDashoffset="";pp.style.transition=""},900)})})})(p)}
      p.__e=e;svg.appendChild(p);e.p=p;
      var hit=document.createElementNS(SVGNS,"path");hit.setAttribute("d",d);hit.setAttribute("class","nxk-fedge-hit");hit.__e=e;svg.appendChild(hit);
      if(selEdge===e)p.setAttribute("data-sel","");
      if(e.label&&lab){var lb=mk("span","nxk-flabel",e.label);if(vertical)lb.setAttribute("data-vertical","");lb.style.left=r1(lab[0])+"px";lb.style.top=r1(lab[1])+"px";stage.appendChild(lb);deco.push(lb)}});
    fig.__drawn=true;return{x:extraX,y:extraY}}

  function applyView(){var v=views[view];if(!v){fig.removeAttribute("data-view");order.forEach(function(i){nodes[i].removeAttribute("data-on")});return}
    fig.setAttribute("data-view",String(view));var on={};(v.on||[]).forEach(function(i){on[i]=1});
    order.forEach(function(i){if(on[i])nodes[i].setAttribute("data-on","");else nodes[i].removeAttribute("data-on")});
    edges.forEach(function(e){if(!e.p)return;if(on[e.from]&&on[e.to])e.p.setAttribute("data-on","");else e.p.removeAttribute("data-on")});
    all(fig,".nxk-seg [role=tab]").forEach(function(t,k){t.setAttribute("aria-selected",String(k===view));t.tabIndex=k===view?0:-1});
    var info=fig.querySelector("[data-flow-info]");if(info){info.textContent="";var stats=v.stats&&v.stats.length?v.stats:[{label:"Active parts",value:String((v.on||[]).length)}];
      stats.forEach(function(s){var b=mk("div","nxk-kpi");b.appendChild(mk("span",null,s.label));b.appendChild(mk("b",null,s.value));info.appendChild(b)});
      if(v.note){var nb=mk("div","nxk-kpi");nb.appendChild(mk("span",null,"Example"));nb.appendChild(mk("p",null,v.note));info.appendChild(nb)}
      info.style.gridTemplateColumns="repeat("+Math.min(4,stats.length)+",auto) 1fr"}}
  function setView(i){view=i;applyView()}
  all(fig,".nxk-seg [role=tab]").forEach(function(t,k){t.addEventListener("click",function(){setView(k)});t.addEventListener("keydown",function(e){var d=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;if(d){e.preventDefault();var n=(k+d+views.length)%views.length;setView(n);all(fig,".nxk-seg [role=tab]")[n].focus()}})});

  /* ---- editor ---- */
  var editBtn=fig.querySelector('[data-flow="edit"]'),bar=null;
  function snapshot(){return{dir:dir,nodes:order.map(function(i){var el=nodes[i],o={id:i,title:(el.querySelector(".nxk-fnode-title")||{}).textContent||""},t=el.querySelector(".nxk-fnode-text"),ey=el.querySelector(".nxk-fnode-eyebrow"),tone=el.getAttribute("data-tone"),chips=all(el,".nxk-fnode-chips span").map(function(c){return c.textContent});if(t)o.text=t.textContent;if(ey)o.eyebrow=ey.textContent;if(tone)o.tone=tone;if(chips.length)o.chips=chips;if(manual[i])o.at=[Math.round(manual[i].x),Math.round(manual[i].y)];return o}),edges:edges.map(function(e){var o={from:e.from,to:e.to};if(e.label)o.label=e.label;if(e.style)o.style=e.style;return o}),views:views}}
  var changeT=null;function changed(){clearTimeout(changeT);changeT=setTimeout(function(){post("diagram-change",{spec:snapshot()},fig)},400)}
  function select(id){sel=id;selEdge=null;order.forEach(function(i){if(i===id)nodes[i].setAttribute("data-sel","");else nodes[i].removeAttribute("data-sel")});edges.forEach(function(e){if(e.p)e.p.removeAttribute("data-sel")});syncBar()}
  function selectEdge(e){sel=null;selEdge=e;order.forEach(function(i){nodes[i].removeAttribute("data-sel")});edges.forEach(function(x){if(x.p){if(x===e)x.p.setAttribute("data-sel","");else x.p.removeAttribute("data-sel")}});syncBar()}
  function tool(label,icon,fn,title){var b=mk("button","nxk-tool");b.type="button";b.innerHTML=icon;b.appendChild(mk("span",null,label));if(title)b.title=title;b.addEventListener("click",fn);return b}
  var I={plus:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',link:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/></svg>',del:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',grid:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="8.5" y="14" width="7" height="7" rx="1.5"/></svg>',copy:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>'};
  var tAdd,tLink,tDel,hint,swatches=[];
  function buildBar(){bar=mk("div","nxk-flow-edit");
    tAdd=tool("Add",I.plus,function(){addNode()},"Add a step (after the selected one)");tLink=tool("Connect",I.link,function(){if(!sel)return;connectFrom=sel;fig.setAttribute("data-connecting","");hint.textContent="Click the step to connect to · Esc to cancel"},"Connect the selected step to another");
    tDel=tool("Delete",I.del,function(){remove()},"Delete the selection");bar.appendChild(tAdd);bar.appendChild(tLink);bar.appendChild(tDel);
    [["","Default"],["primary","Accent"],["info","Blue"],["good","Green"],["warn","Amber"],["bad","Red"]].forEach(function(t){var s=mk("button","nxk-swatch");s.type="button";s.title=t[1]+" colour";s.setAttribute("aria-label",t[1]+" colour");s.style.background=t[0]?"var(--k-"+t[0]+")":"color-mix(in srgb,var(--k-fg) 30%,transparent)";s.addEventListener("click",function(){if(!sel)return;if(t[0])nodes[sel].setAttribute("data-tone",t[0]);else nodes[sel].removeAttribute("data-tone");changed()});swatches.push(s);bar.appendChild(s)});
    bar.appendChild(tool("Tidy",I.grid,function(){manual={};layout();changed()},"Auto-arrange"));
    bar.appendChild(tool("Copy JSON",I.copy,function(){var txt=JSON.stringify(snapshot(),null,2);var done=function(ok){hint.textContent=ok?"Copied the diagram as JSON":"Select and copy the JSON below";if(!ok){var ta=mk("textarea");ta.value=txt;ta.style.cssText="width:100%;height:140px;font:12px ui-monospace,monospace;margin-top:6px;background:transparent;color:inherit;border:1px solid var(--k-line);border-radius:8px;padding:8px";bar.appendChild(ta);ta.select()}};try{navigator.clipboard.writeText(txt).then(function(){done(true)},function(){done(false)})}catch(e){done(false)}},"Copy the diagram as JSON"));
    hint=mk("span","nxk-flow-hint","Drag sideways · double-click to rename");bar.appendChild(hint);
    fig.insertBefore(bar,scroll);syncBar()}
  function syncBar(){if(!bar)return;tLink.disabled=!sel;tDel.disabled=!sel&&!selEdge;swatches.forEach(function(s){s.disabled=!sel})}
  function addNode(){var n=1;while(nodes["n"+n])n++;var id="n"+n,el=mk("div","nxk-fnode");el.setAttribute("data-id",id);el.tabIndex=0;var t=mk("div","nxk-fnode-title","New step");t.setAttribute("data-edit","title");el.appendChild(t);stage.appendChild(el);nodes[id]=el;order.push(id);wire(el);
    if(sel){edges.push({from:sel,to:id});if(Object.keys(manual).length||manual[sel]){var s=R[sel];manual[id]={x:s.x,y:s.y+s.h+56}}}
    layout();select(id);rename(t);changed()}
  function remove(){if(selEdge){edges.splice(edges.indexOf(selEdge),1);selEdge=null}else if(sel){var id=sel;edges=edges.filter(function(e){return e.from!==id&&e.to!==id});nodes[id].remove();delete nodes[id];delete manual[id];order.splice(order.indexOf(id),1);views.forEach(function(v){v.on=(v.on||[]).filter(function(x){return x!==id})});sel=null}else return;layout();syncBar();changed()}
  function rename(t){if(!editing)return;t.contentEditable="true";t.focus();try{var rg=document.createRange();rg.selectNodeContents(t);var s=getSelection();s.removeAllRanges();s.addRange(rg)}catch(e){}
    var end=function(){t.contentEditable="false";t.removeEventListener("blur",end);t.removeEventListener("keydown",key);if(!t.textContent.trim())t.textContent="Untitled";layout();changed()};
    var key=function(e){if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();t.blur()}else if(e.key==="Escape"){t.blur()}e.stopPropagation()};t.addEventListener("blur",end);t.addEventListener("keydown",key)}
  function wire(el){var id=el.getAttribute("data-id");
    el.addEventListener("pointerdown",function(e){if(!editing||e.button!==0||el.querySelector("[contenteditable=true]"))return;var cur=el.getAttribute("data-id");
      if(connectFrom){if(connectFrom!==cur&&!edges.some(function(x){return x.from===connectFrom&&x.to===cur}))edges.push({from:connectFrom,to:cur});connectFrom=null;fig.removeAttribute("data-connecting");hint.textContent="Drag sideways · double-click to rename";layout();changed();return}
      select(cur);var r=R[cur],sx=e.clientX,sy=e.clientY,ox=r.x,oy=r.y,moved=false;el.setPointerCapture(e.pointerId);
      function mv(ev){var dx=ev.clientX-sx,dy=ev.clientY-sy;if(!moved&&Math.abs(dx)+Math.abs(dy)<4)return;if(!moved){moved=true;el.classList.add("nxk-drag");order.forEach(function(i){if(!manual[i])manual[i]={x:R[i].x,y:R[i].y}})}
        manual[cur]={x:Math.max(0,Math.round((ox+dx)/4)*4),y:oy};R[cur].x=manual[cur].x;R[cur].y=manual[cur].y;el.style.transform="translate("+R[cur].x+"px,"+R[cur].y+"px)";deco.forEach(function(d){d.remove()});deco=[];while(svg.firstChild)svg.removeChild(svg.firstChild);route()}
      function up(){el.removeEventListener("pointermove",mv);el.removeEventListener("pointerup",up);el.removeEventListener("pointercancel",up);el.classList.remove("nxk-drag");if(moved){layout();changed()}}
      el.addEventListener("pointermove",mv);el.addEventListener("pointerup",up);el.addEventListener("pointercancel",up)});
    el.addEventListener("dblclick",function(e){if(!editing)return;var t=e.target.closest("[data-edit]")||el.querySelector(".nxk-fnode-title");if(t)rename(t)});
    el.addEventListener("keydown",function(e){if(!editing)return;if(e.key==="Enter"){e.preventDefault();rename(el.querySelector(".nxk-fnode-title"))}})}
  order.forEach(function(i){wire(nodes[i])});
  svg.addEventListener("pointerdown",function(e){if(!editing)return;var h=e.target.__e;if(h){e.stopPropagation();selectEdge(h)}});
  stage.addEventListener("pointerdown",function(e){if(editing&&e.target===stage){select(null)}});
  fig.addEventListener("keydown",function(e){if(!editing||(e.target&&e.target.isContentEditable))return;if(e.key==="Delete"||e.key==="Backspace"){if(sel||selEdge){e.preventDefault();remove()}}else if(e.key==="Escape"){connectFrom=null;fig.removeAttribute("data-connecting");select(null)}});
  if(editBtn)editBtn.addEventListener("click",function(){editing=!editing;editBtn.setAttribute("aria-pressed",String(editing));if(editing){fig.setAttribute("data-editing","");if(!bar)buildBar()}else{fig.removeAttribute("data-editing");fig.removeAttribute("data-connecting");connectFrom=null;select(null)}});

  var api={layout:layout,view:function(i){setView(i)},highlight:function(ids){views.push({label:"",on:ids||[]});setView(views.length-1);views.pop()},spec:snapshot,edit:function(on){if(!!on!==editing&&editBtn)editBtn.click()}};
  fig.__k=api;layout();if(views.length)setView(0);
  try{var last=scroll.clientWidth,tm=null;new ResizeObserver(function(){if(Math.abs(scroll.clientWidth-last)<2)return;last=scroll.clientWidth;clearTimeout(tm);tm=setTimeout(layout,60)}).observe(scroll)}catch(e){}
  try{document.fonts&&document.fonts.ready.then(function(){layout()})}catch(e){}
  return api}

function init(root){root=root||document;
  all(root,"[data-nxk-tabs]").forEach(tabs);all(root,"[data-nxk-otp]").forEach(otp);all(root,"[data-nxk-table]").forEach(table);all(root,"[data-nxk-form]").forEach(form);all(root,"[data-nxk-carousel]").forEach(carousel);
  all(root,".nxk-chart").forEach(chart);all(root,"[data-nxk-flow]").forEach(function(f){if(!f.__k)flow(f)})}
/* Custom code shown inline runs in a sandboxed frame that reports its height; size the frame to fit. */
window.addEventListener("message",function(e){var d=e.data;if(!d||d.type!=="nxk-frame-size"||typeof d.h!=="number"||d.h<1)return;all(document,"iframe.nxk-frame").forEach(function(f){if(f.contentWindow===e.source)f.style.height=Math.max(24,Math.min(6000,d.h))+"px"})});
/* Copy buttons on code blocks: the code's text, never its markup. */
document.addEventListener("click",function(e){var b=e.target&&e.target.closest&&e.target.closest(".nxk [data-nxk-copy]");if(!b)return;var fig=b.closest(".nxk-code"),c=fig&&fig.querySelector("pre code");if(!c)return;var lab=b.querySelector("span"),done=function(ok){if(lab){lab.textContent=ok?"Copied":"Select to copy";setTimeout(function(){lab.textContent="Copy"},1600)}b.setAttribute("data-done",ok?"1":"0")};try{navigator.clipboard.writeText(c.textContent||"").then(function(){done(true)},function(){done(false)})}catch(x){done(false)}});
/* Buttons with data-nx-action work inline too. Inside a Netra frame the frame's own helper (window.NX) already handles them. */
document.addEventListener("click",function(e){if(window.NX)return;var b=e.target&&e.target.closest&&e.target.closest(".nxk [data-nx-action]");if(!b||b.disabled)return;var a=b.getAttribute("data-nx-action");
  if(a==="ask"){e.preventDefault();post("ask",{text:b.getAttribute("data-nx-text")||(b.textContent||"").trim()},b)}else if(a==="emit"){post("emit",{name:b.getAttribute("data-nx-name")||"",value:b.getAttribute("data-nx-value")},b)}});
window.NXK={init:init,flow:function(el){el=typeof el==="string"?document.querySelector(el):el;return el?flow(el):null},post:post};
var pending=false;function later(){if(pending)return;pending=true;requestAnimationFrame(function(){pending=false;init()})}
function boot(){init();try{new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;for(var j=0;j<a.length;j++){var n=a[j];if(n.nodeType===1&&(n.matches("[data-nxk-tabs],[data-nxk-table],[data-nxk-form],[data-nxk-carousel],.nxk-chart,[data-nxk-flow],[data-nxk-otp]")||n.querySelector("[data-nxk-tabs],[data-nxk-table],[data-nxk-form],[data-nxk-carousel],.nxk-chart,[data-nxk-flow],[data-nxk-otp]"))){later();return}}}}).observe(document.body,{childList:true,subtree:true})}catch(e){}}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
${LAB_RUNTIME}`;
