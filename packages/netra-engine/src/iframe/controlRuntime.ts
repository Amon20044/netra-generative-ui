/**
 * Runs inside every script-enabled artifact frame, before any generated script.
 *
 *  1. MOTION CONTROL. A virtual clock: `performance.now()` and the timestamp given to `requestAnimationFrame` callbacks are scaled by the host's
 *     speed setting, and CSS animations/transitions get the same `playbackRate`. So one slider slows down (or speeds up) everything that moves:
 *     NX tweens, 3D scenes, games, hand-written rAF loops, keyframes. "Reduce motion" collapses CSS animation and stops 3D auto-motion.
 *     The host sends `{ nxMotion: { speed, reduce } }` with `postMessage`.
 *  2. THE REVIEWER'S EYES. The host can ask `{ nxProbe: { id, clicks, bg } }` of a hidden copy of the frame. The probe reports what a person would
 *     notice: script errors, horizontal overflow, clipped or tiny text, low contrast, a blank page, whether anything moves, and (with `clicks`)
 *     which controls do nothing when used. It answers with `{ nxReport: { id, issues, metrics } }`.
 *  3. POPOVERS STAY ON SCREEN. A tooltip, card or menu the page shows on hover or focus (absolute or fixed) that spills past the frame
 *     edge is moved back inside (CSS \`translate\`, so the page's own transforms are untouched) and never wider than the frame.
 */
export const CONTROL_RUNTIME = `
(function(){
if(window.__nxCtl)return;window.__nxCtl=1;
var rn=performance.now.bind(performance),raf=window.requestAnimationFrame.bind(window);
var speed=1,virt=0,last=rn(),rafCalls=0,errors=[];
function vnow(){var r=rn();virt+=(r-last)*speed;last=r;return virt}
try{performance.now=vnow}catch(e){}
window.requestAnimationFrame=function(cb){rafCalls++;return raf(function(){cb(vnow())})};
window.addEventListener("error",function(e){errors.push(String((e&&e.message)||"error").slice(0,160))});
window.addEventListener("unhandledrejection",function(e){errors.push(String((e&&e.reason&&e.reason.message)||e.reason||"rejected promise").slice(0,160))});
var st=document.createElement("style");st.textContent=".nx-reduce *,.nx-reduce *::before,.nx-reduce *::after{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}";
(document.head||document.documentElement).appendChild(st);
function rate(){try{document.getAnimations().forEach(function(a){a.updatePlaybackRate(Math.max(speed,.05))})}catch(e){}}
["animationstart","transitionrun"].forEach(function(n){document.addEventListener(n,function(){Promise.resolve().then(rate)},true)});
function motion(m){
  var s=Number(m&&m.speed);speed=isFinite(s)?Math.min(4,Math.max(.1,s)):1;
  document.documentElement.classList.toggle("nx-reduce",!!(m&&m.reduce));
  rate();
}
function lum(c){function f(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)}return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])}
function rgba(s){var m=/rgba?\\(([^)]+)\\)/.exec(s||"");if(!m)return null;var p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return[p[0],p[1],p[2],p.length>3?p[3]:1]}
function bgOf(el,host){for(var e=el;e&&e.nodeType===1;e=e.parentElement){var c=rgba(getComputedStyle(e).backgroundColor);if(c&&c[3]>.5)return c}return host}
function label(el){return String(el.getAttribute("aria-label")||el.textContent||el.id||el.tagName).replace(/\\s+/g," ").trim().slice(0,40)}
function probe(cfg,src){
  var issues=[],t0=rn();
  function add(rule,message,severity){if(issues.length<24)issues.push({rule:rule,severity:severity||"warn",message:message})}
  var body=document.body,text=(body&&body.innerText||"").trim();
  if(!text&&!document.querySelector("canvas,svg,img,video,iframe,input,table,.nx3d"))add("blank","the page renders nothing","error");
  if(errors.length)add("runtime-error","JavaScript error while running: "+errors[0],"error");
  var de=document.documentElement;
  if(de.scrollWidth>window.innerWidth+2)add("horizontal-overflow","content is "+(de.scrollWidth-window.innerWidth)+"px wider than its frame (it is cut off or scrolls sideways)");
  var host=rgba(cfg.bg)||[255,255,255,1],tiny=0,low=0,clip=0,sample=[],els=body?body.querySelectorAll("*"):[];
  for(var i=0;i<els.length&&i<700;i++){
    var el=els[i],cs=getComputedStyle(el);if(cs.display==="none"||cs.visibility==="hidden"||+cs.opacity===0)continue;
    var own="";for(var k=0;k<el.childNodes.length;k++)if(el.childNodes[k].nodeType===3)own+=el.childNodes[k].nodeValue;own=own.trim();
    var r=el.getBoundingClientRect();
    if(own&&r.width>0&&r.height>0){
      if(parseFloat(cs.fontSize)<11)tiny++;
      var fg=rgba(cs.color),bg=bgOf(el,host);
      if(fg&&bg){var a=lum(fg)+.05,b=lum(bg)+.05,ratio=a>b?a/b:b/a;if(ratio<3&&fg[3]>.4){low++;if(sample.length<2)sample.push(own.slice(0,24))}}
    }
    if(r.width>0&&(r.right>window.innerWidth+6||r.left<-6)){var sc=false;for(var p=el.parentElement;p&&p!==body;p=p.parentElement){var o=getComputedStyle(p).overflowX;if(o==="auto"||o==="scroll"||o==="hidden"){sc=true;break}}if(!sc&&cs.position!=="fixed")clip++}
  }
  if(tiny>2)add("tiny-text",tiny+" pieces of text are smaller than 11px");
  if(low>0)add("low-contrast",low+" pieces of text are hard to read against their background ("+sample.join(", ")+")");
  if(clip>0)add("clipped",clip+" elements run past the edge of the frame");
  // layout: big empty gaps inside a card (content spread out to fill a stretched column) and side-by-side columns of very different heights
  var gapAt=null,uneven=null,dsc=function(e){return e.tagName.toLowerCase()+(e.id?"#"+e.id:e.classList&&e.classList[0]?"."+e.classList[0]:"")};
  for(var gi=0;gi<els.length&&gi<700&&!(gapAt&&uneven);gi++){
    var g=els[gi];if(!g.children||g.children.length<2||g.namespaceURI==="http://www.w3.org/2000/svg")continue;
    var gr=g.getBoundingClientRect();if(gr.height<180||gr.width<160)continue;
    var rs=[].slice.call(g.children).filter(function(c){var c2=getComputedStyle(c);if(c2.position==="absolute"||c2.position==="fixed"||c2.display==="none")return false;var x=c.getBoundingClientRect();return x.width>0&&x.height>0}).map(function(c){return c.getBoundingClientRect()}).sort(function(a,b){return a.top-b.top});
    if(rs.length<2)continue;
    if(!gapAt)for(var q=1;q<rs.length;q++){var above=-1e9;for(var w=0;w<q;w++)if(rs[w].left<rs[q].right-2&&rs[w].right>rs[q].left+2&&rs[w].bottom>above)above=rs[w].bottom;var gp=rs[q].top-above;if(above>-1e9&&gp>Math.max(56,gr.height*.16)){gapAt={gap:Math.round(gp),where:dsc(g)};break}}
    var row=rs.filter(function(x){return Math.abs(x.top-rs[0].top)<6});
    if(!uneven&&row.length>=2){var hs=row.map(function(x){return x.height}),mx=Math.max.apply(null,hs),mn=Math.min.apply(null,hs);if(mx-mn>Math.max(120,mx*.45))uneven={a:Math.round(mx),b:Math.round(mn),where:dsc(g)}}
  }
  if(gapAt)add("layout-gap","a "+gapAt.gap+"px empty gap inside "+gapAt.where+": content is spread out to fill a stretched column");
  if(uneven)add("uneven-columns","side-by-side columns in "+uneven.where+" are "+uneven.a+"px and "+uneven.b+"px tall: the shorter one leaves a large empty area");
  var ctl=body?[].slice.call(body.querySelectorAll("button,[role=button],[role=tab],input[type=range],input[type=checkbox],input[type=radio],select,summary,a[href^='#']")).filter(function(e){var r=e.getBoundingClientRect();return r.width>0&&r.height>0&&!e.disabled}):[];
  var dead=[],idx=0,animated=false,views=[],thumbs=[],keyframes=[],keyThumbs=[],pendingMotion=[];
  function look3d(done){
    var hosts=[].slice.call(document.querySelectorAll(".nx3d")),t1=rn();
    if(!hosts.length){done();return}
    (function wait(){
      var pending=hosts.some(function(h){return !h.hasAttribute("data-nx3d-ready")&&!h.hasAttribute("data-nx3d-failed")});
      if(pending&&rn()-t1<(cfg.wait3d||15000)){setTimeout(wait,200);return}
      try{
        var scenes=(window.NX3D&&window.NX3D.scenes)||[];
        if(!scenes.length||hosts.some(function(h){return h.hasAttribute("data-nx3d-failed")}))add("3d-failed","a 3D scene did not start (the engine or the scene description failed)","error");
        scenes.forEach(function(sc,si){
          if(!sc||!sc.ready||!sc.snapshot)return;
          var seen=[],who=(sc.spec&&sc.spec.title?"'"+sc.spec.title+"' ":"");
          // six angles: what the model looks like from every side
          if(cfg.thumbs&&sc.sheet){try{var sh=sc.sheet({cell:220});if(sh&&sh.png)thumbs.push(sh.png)}catch(e){}}
          ["iso","front","back","side","left","top"].forEach(function(v){var s=sc.snapshot(v,160);seen.push(s);views.push({scene:si,view:v,coverage:+(s.coverage||0).toFixed(3),cropped:!!s.cropped,colours:s.colours||0});if(cfg.thumbs&&s.png&&thumbs.length<7)thumbs.push(s.png)});
          var best=Math.max.apply(null,seen.map(function(s){return s.coverage||0})),iso=seen[0];
          if(best<.004)add("3d-blank","the 3D scene "+who+"draws nothing visible from any side","error");
          else{
            seen.forEach(function(s){if(s.cropped&&s.view==="iso")add("3d-cropped","the model is cut off by the frame at the default view","warn")});
            if(iso&&iso.coverage<.012)add("3d-tiny","the model is tiny in its frame ("+Math.round(iso.coverage*1000)/10+"% of the area)","warn");
            if(iso&&iso.colours<2)add("3d-flat","the model is a single flat colour from the default view","warn");
            var thin=seen.filter(function(s){return (s.coverage||0)<best*0.12});
            if(thin.length&&thin.length<seen.length)add("3d-paper-thin","from the "+thin.map(function(s){return s.view}).join(" and ")+" view the model almost disappears (it is flat as paper in that direction: check thicknesses and orientation)","warn");
          }
          // keyframes: the animation as a viewer sees it while it plays (camera follow applied), at up to six key times, with positions
          if(sc.timeline&&sc.timeline.sample&&cfg.keyframes!==false){
            try{
              var kt=sc.timeline.keyTimes||[],pick=[];
              if(kt.length<=6)pick=kt.slice();else for(var q=0;q<6;q++)pick.push(kt[Math.round(q*(kt.length-1)/5)]);
              var frames=pick.map(function(t){return sc.timeline.sample(t,160)}).filter(function(f){return f&&!f.error&&f.groups});
              var lost=frames.filter(function(f){return f.total&&f.onScreen<f.total}).slice(0,2);
              lost.forEach(function(f){var off=Object.keys(f.groups).filter(function(g){return !f.groups[g].onScreen});add("3d-keyframe-offscreen","at "+f.t+"s "+off.slice(0,4).join(", ")+(off.length>4?" and "+(off.length-4)+" more":"")+" "+(off.length===1?"is":"are")+" out of view ("+off.slice(0,3).map(function(g){return g+" at ("+f.groups[g].c.join(", ")+")"}).join("; ")+"): add a camera track that follows the moving part with an offset, or keep it in frame","warn")});
              var sunk=frames.filter(function(f){return Object.keys(f.groups).some(function(g){return f.groups[g].underground})}).slice(0,1);
              sunk.forEach(function(f){var ug=Object.keys(f.groups).filter(function(g){return f.groups[g].underground});add("3d-keyframe-underground","at "+f.t+"s "+ug.slice(0,3).join(", ")+" "+(ug.length===1?"sinks":"sink")+" below the ground","warn")});
              if(frames.length>1&&JSON.stringify(frames[0].groups)===JSON.stringify(frames[frames.length-1].groups))add("3d-keyframe-static","the timeline has keys but nothing moves between "+frames[0].t+"s and "+frames[frames.length-1].t+"s (track targets must be group or part ids that exist)","warn");
              keyframes.push({scene:si,frames:frames.map(function(f){return {t:f.t,onScreen:f.onScreen,total:f.total,groups:f.groups}})});
              if(cfg.thumbs)frames.forEach(function(f){if(f.png&&keyThumbs.length<6)keyThumbs.push(f.png)});
            }catch(e){add("3d-keyframe-error","sampling the animation threw: "+String(e&&e.message||e).slice(0,100),"warn")}
          }
          // interactions, exercised for real
          if(cfg.interact3d){
            try{
              var nodes=sc.nodes||{},ids=Object.keys(nodes);
              var snap=function(){if(sc.root)sc.root.updateMatrixWorld(true);return ids.map(function(k){var n=nodes[k],m=n.userData&&n.userData.mesh;if(!m)return"";m.updateMatrixWorld(true);var e=m.matrixWorld.elements;return e[12].toFixed(3)+","+e[13].toFixed(3)+","+e[14].toFixed(3)+","+e[0].toFixed(3)+","+e[5].toFixed(3)}).join("|")};
              if(sc.groups&&Object.keys(sc.groups).length>1&&sc.setExplode){var a=snap();sc.setExplode(1);var b=snap();sc.setExplode(0);if(a===b)add("3d-explode-dead","Explode does not move any part","warn")}
              var moving=ids.some(function(k){var n=nodes[k];return n.userData&&n.userData.anim})||(sc.spec&&sc.spec.timeline&&!(sc.spec.steps&&sc.spec.steps.length));
              if(moving)pendingMotion.push({sc:sc,who:who,before:snap(),snap:snap});
              if(sc.story&&sc.story.goto){var cap=sc.host.querySelector(".nx-story-cap"),s0=cap&&cap.getAttribute("data-step");sc.story.goto(1);var s1=cap&&cap.getAttribute("data-step");if(cap&&s0===s1&&sc.spec&&sc.spec.steps&&sc.spec.steps.length>1)add("3d-story-stuck","the narrated steps do not advance","warn");sc.story.goto(0)}
            }catch(e){add("3d-interaction-error","a 3D interaction threw: "+String(e&&e.message||e).slice(0,100),"error")}
          }
        });
      }catch(e){add("3d-failed","the 3D check could not run: "+String(e&&e.message||e).slice(0,80),"warn")}
      if(!pendingMotion.length){done();return}
      setTimeout(function(){pendingMotion.forEach(function(p){try{if(p.snap()===p.before)add("3d-static","the scene "+p.who+"should move (it has animation) but nothing moved","warn")}catch(e){}});done()},700);
    })();
  }
  function finish(){
    try{animated=document.getAnimations().length>0||rafCalls>3}catch(e){animated=rafCalls>3}
    if(cfg.clicks&&ctl.length&&dead.length)add("dead-control",dead.length+" of "+Math.min(ctl.length,8)+" controls do nothing when used: "+dead.slice(0,3).join(", "));
    look3d(function(){
      var m={controls:ctl.length,dead:dead.length,animated:animated||views.length>0,textLength:text.length,errors:errors.length,ms:Math.round(rn()-t0),views:views,keyframes:keyframes};
      try{src.postMessage({nxReport:{id:cfg.id,issues:issues,metrics:m,thumbs:thumbs,keyThumbs:keyThumbs}},"*")}catch(e){}
    });
  }
  function next(){
    if(!cfg.clicks||idx>=Math.min(ctl.length,8)){finish();return}
    var el=ctl[idx++],changed=false,was=el.checked&&el.type==="radio"||el.getAttribute("aria-pressed")==="true"||el.getAttribute("aria-selected")==="true"||el.options&&el.options.length<2,mo=new MutationObserver(function(){changed=true});
    mo.observe(document.documentElement,{attributes:true,childList:true,subtree:true,characterData:true});
    var before=0;try{before=document.getAnimations().length}catch(e){}
    try{if(el.type==="range"){el.value=String(Number(el.value)+(Number(el.step)||1)*Math.max(1,Math.round((el.max-el.min)/10)));el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}else if(el.tagName==="SELECT"){el.selectedIndex=(el.selectedIndex+1)%el.options.length;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}else el.click()}catch(e){errors.push(String(e.message||e).slice(0,120))}
    setTimeout(function(){var after=0;try{after=document.getAnimations().length}catch(e){}if(/^(SUMMARY|A)$/.test(el.tagName)||was)changed=true;if(!changed&&after===before)dead.push(label(el));mo.disconnect();next()},220);
  }
  setTimeout(next,cfg.settle||700);
}
window.addEventListener("message",function(e){var d=e.data;if(!d||typeof d!=="object")return;if(d.nxMotion)motion(d.nxMotion);else if(d.nxProbe)probe(d.nxProbe,e.source||window.parent)});
function fp(r){if(!r||!r.querySelectorAll)return;var W=document.documentElement.clientWidth||innerWidth;[r].concat([].slice.call(r.querySelectorAll("*"),0,240)).forEach(function(e){var c=getComputedStyle(e);if(c.position!="absolute"&&c.position!="fixed"||c.display=="none"||c.visibility=="hidden"||c.opacity<.05)return;var p=e.__s||0,b=e.getBoundingClientRect();if(!b.width)return;if(b.width>W-12){e.style.maxWidth=W-12+"px";e.style.whiteSpace="normal";b=e.getBoundingClientRect()}var d=0;if(b.right-p>W-6)d=W-6-b.right+p;if(b.left-p+d<6)d=6-b.left+p;if(Math.abs(d-p)>.5){e.__s=d;e.style.translate=d?Math.round(d)+"px 0":""}})}
["mouseover","focusin"].forEach(function(n){document.addEventListener(n,function(e){var r=e.target&&e.target.parentElement;raf(function(){fp(r)});setTimeout(fp,180,r);setTimeout(fp,420,r)},true)});
})();
`;

export const CONTROL_RUNTIME_TAG = `<script data-nx-control>${CONTROL_RUNTIME}</script>`;
