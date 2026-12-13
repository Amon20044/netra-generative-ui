/**
 * Motion kit: predefined animation primitives for generative UI.
 *
 * Two layers, both injected into the iframe only when a block uses them:
 *
 * 1. `MOTION_CSS`, zero-specificity entrance/ambient animation classes
 *    (`nx-rise-in`, `nx-pop-in`, `nx-stagger`, `nx-draw`, `nx-pulse`, ...) plus
 *    the look of the step player and array visualiser. Works without scripts.
 * 2. `MOTION_RUNTIME`, a ~4KB `window.NX` helper (`NX.player`, `NX.array`,
 *    `NX.tween`, `NX.count`, `NX.sleep`). Needs `allowScripts`. It turns "explain
 *    bubble sort" into a data array plus one render callback, instead of a
 *    hand-written animation engine, which is what makes generated lessons both
 *    shorter (faster) and reliably animated.
 *
 * The runtime is a plain string on purpose: stringifying a function would break
 * under bundlers that wrap functions (e.g. esbuild `keepNames`).
 */

import { SCENES_CSS } from "./scenes.js";

const STAGGER_STEP_MS = 70;
const STAGGER_MAX = 16;

function staggerRules(): string {
  const rules: string[] = [];
  for (let i = 1; i <= STAGGER_MAX; i++) {
    rules.push(`:where(.nx-stagger>:nth-child(${i})){animation-delay:${(i - 1) * STAGGER_STEP_MS}ms}`);
  }
  return rules.join("\n");
}

export const MOTION_CSS = `
@keyframes nx-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes nx-fade{from{opacity:0}to{opacity:1}}
@keyframes nx-pop{0%{opacity:0;transform:scale(.86)}60%{opacity:1;transform:scale(1.04)}100%{transform:scale(1)}}
@keyframes nx-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.7;transform:scale(1.05)}}
@keyframes nx-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@keyframes nx-spin{to{transform:rotate(360deg)}}
@keyframes nx-draw{to{stroke-dashoffset:0}}
@keyframes nx-grow-x{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes nx-slide{from{opacity:0;transform:translateX(-18px)}to{opacity:1;transform:none}}
@keyframes nx-glow{0%,100%{opacity:1}50%{opacity:.6}}
:where(.nx-rise-in){animation:nx-rise .6s cubic-bezier(.2,.7,.2,1) var(--d,0s) both}
:where(.nx-fade-in){animation:nx-fade .6s ease var(--d,0s) both}
:where(.nx-pop-in){animation:nx-pop .55s cubic-bezier(.2,.9,.3,1.2) var(--d,0s) both}
:where(.nx-slide-in){animation:nx-slide .55s cubic-bezier(.2,.7,.2,1) var(--d,0s) both}
:where(.nx-pulse){animation:nx-pulse 1.8s ease-in-out infinite}
:where(.nx-float){animation:nx-float 3.4s ease-in-out infinite}
:where(.nx-spin){animation:nx-spin 1.2s linear infinite}
:where(.nx-glow){animation:nx-glow 2s ease-out infinite}
:where(.nx-draw){stroke-dasharray:1;stroke-dashoffset:1;animation:nx-draw 1.4s ease var(--d,0s) forwards}
:where(.nx-stagger>*){animation:nx-rise .55s cubic-bezier(.2,.7,.2,1) both}
${staggerRules()}
:where(.nx-player){display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-top:12px;font:inherit;font-size:.82rem}
:where(.nx-player button){all:unset;box-sizing:border-box;display:inline-grid;place-items:center;width:34px;height:34px;border-radius:999px;border:1px solid var(--nx-border);background:var(--nx-surface);color:var(--nx-fg);cursor:pointer;font-size:12px;line-height:1;transition:background .15s,transform .15s}
:where(.nx-player button:hover){background:color-mix(in srgb,var(--nx-primary) 22%,transparent)}
:where(.nx-player button:active){transform:scale(.94)}
:where(.nx-player button:focus-visible){outline:2px solid var(--nx-primary);outline-offset:2px}
:where(.nx-player .nx-play){width:40px;height:40px;background:var(--nx-primary);border-color:transparent;color:#fff}
:where(.nx-progress){flex:1 1 90px;min-width:70px;height:6px;border-radius:99px;background:var(--nx-border);overflow:hidden}
:where(.nx-progress i){display:block;height:100%;width:0;border-radius:inherit;background:var(--nx-primary);transition:width .35s ease}
:where(.nx-count){color:var(--nx-muted);font-variant-numeric:tabular-nums;min-width:3.6em;text-align:right}
:where(.nx-speed){display:inline-flex;align-items:center;gap:6px;color:var(--nx-muted)}
:where(.nx-speed input){width:72px;accent-color:var(--nx-primary)}
:where(.nx-caption){min-height:2.6em;margin-top:10px;font-size:.95rem;line-height:1.45;color:var(--nx-fg)}
:where(.nx-array){display:flex;gap:clamp(4px,1.2vw,10px);align-items:flex-end;justify-content:center;padding:14px 4px 4px}
:where(.nx-array.nx-bars){height:190px}
:where(.nx-cell){position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;flex:1 1 0;max-width:64px;min-width:0;height:100%}
:where(.nx-array.nx-boxes .nx-cell){height:auto;justify-content:flex-start;flex:0 0 auto;min-width:46px}
:where(.nx-item){--c:var(--nx-primary);box-sizing:border-box;width:100%;display:grid;place-items:start center;padding-top:5px;border-radius:8px 8px 4px 4px;background:var(--c);color:#fff;font-size:.78rem;font-weight:700;font-variant-numeric:tabular-nums;transition:height .4s cubic-bezier(.3,.8,.3,1),background .25s,transform .3s,opacity .25s;min-height:22px}
:where(.nx-array.nx-boxes .nx-item){place-items:center;padding:0;min-height:46px;height:46px;border-radius:10px;font-size:1rem;background:var(--nx-surface);border:1px solid var(--nx-border);color:var(--nx-fg)}
:where(.nx-hot .nx-item){--c:#d9a441;transform:translateY(-6px)}
:where(.nx-array.nx-boxes .nx-hot .nx-item){background:color-mix(in srgb,#d9a441 30%,transparent);border-color:#d9a441;color:var(--nx-fg)}
:where(.nx-done .nx-item){--c:#788c5d}
:where(.nx-array.nx-boxes .nx-done .nx-item){background:color-mix(in srgb,#788c5d 26%,transparent);border-color:#788c5d;color:var(--nx-fg)}
:where(.nx-mark .nx-item){--c:#6a9bcc}
:where(.nx-array.nx-boxes .nx-mark .nx-item){background:color-mix(in srgb,#6a9bcc 26%,transparent);border-color:#6a9bcc;color:var(--nx-fg)}
:where(.nx-dim .nx-item){opacity:.28}
:where(.nx-idx){font-size:.68rem;color:var(--nx-muted);font-variant-numeric:tabular-nums}
:where(.nx-ptr){min-height:1.1em;font-size:.72rem;font-weight:700;color:var(--nx-accent);letter-spacing:.04em}
@keyframes nx-shimmer{from{background-position:-150% 0}to{background-position:250% 0}}
@keyframes nx-travel{from{offset-distance:0%}to{offset-distance:100%}}
@keyframes nx-blink{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
@keyframes nx-flicker{0%,19%,21%,23%,100%{opacity:1}20%,22%{opacity:.35}60%{opacity:.85}}
:where(.nx-shimmer){animation:nx-pulse-soft 1.8s ease-in-out infinite}
@keyframes nx-pulse-soft{0%,100%{opacity:1}50%{opacity:.45}}
:where(.nx-sweep){position:relative;overflow:hidden}
:where(.nx-sweep::after){content:none}
:where(.nx-travel){offset-path:var(--nx-path,none);offset-rotate:0deg;animation:nx-travel var(--nx-dur,2.6s) linear infinite}
:where(.nx-typing){display:inline-flex;gap:4px;align-items:center}
:where(.nx-typing>i){width:6px;height:6px;border-radius:50%;background:currentColor;animation:nx-blink 1.2s ease-in-out infinite}
:where(.nx-typing>i:nth-child(2)){animation-delay:.15s}
:where(.nx-typing>i:nth-child(3)){animation-delay:.3s}
:where(.nx-neon){color:var(--nx-accent);text-shadow:0 0 6px currentColor,0 0 22px currentColor;animation:nx-flicker 4s linear infinite}
:where(.nx-glowdot){filter:drop-shadow(0 0 6px currentColor)}
:where(.nx-odo){display:inline-flex;height:1em;line-height:1;overflow:hidden;font-variant-numeric:tabular-nums}
:where(.nx-odo-col){display:inline-block;height:1em;overflow:hidden}
:where(.nx-odo-strip){display:flex;flex-direction:column;transition:transform 1s cubic-bezier(.2,.8,.2,1);will-change:transform}
:where(.nx-odo-strip>span){display:block;height:1em;line-height:1}
:where(.nx-chart){width:100%}
:where(.nx-line){position:relative}
:where(.nx-line-count){position:absolute;right:var(--nx-s2);top:0;font-size:1.6rem;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
:where(.nx-bars-h){display:flex;flex-direction:column;gap:var(--nx-s3)}
:where(.nx-bar-row){display:grid;grid-template-columns:minmax(4.5em,max-content) minmax(0,1fr) auto;gap:var(--nx-s3);align-items:center;font-size:.9rem}
:where(.nx-bar-label){white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:13em}
:where(.nx-bar-track){display:block;height:12px;border-radius:99px;background:var(--nx-border);overflow:hidden}
:where(.nx-bar-fill){display:block;height:100%;border-radius:inherit;transform-origin:left;transition:transform .9s cubic-bezier(.2,.8,.2,1);will-change:transform}
:where(.nx-bar-value){font-variant-numeric:tabular-nums;font-weight:600;min-width:3.2em;text-align:right}
:where(.nx-donut){display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:var(--nx-s5)}
:where(.nx-donut-box){position:relative;width:min(220px,60vw);aspect-ratio:1}
:where(.nx-donut-box>svg){width:100%;height:100%}
:where(.nx-slice){transition:transform .35s cubic-bezier(.3,1.4,.4,1);transform-origin:100px 100px}
:where(.nx-slice.nx-pop){transform:scale(1.06)}
:where(.nx-donut-center){position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;pointer-events:none}
:where(.nx-donut-center b){font-size:1.7rem;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
:where(.nx-donut-center span){font-size:.78rem;color:var(--nx-muted);max-width:9ch}
:where(.nx-donut-legend){display:flex;flex-direction:column;gap:var(--nx-s2)}
:where(.nx-legend-item){all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:var(--nx-s2);cursor:pointer;font-size:.88rem;padding:var(--nx-s1) var(--nx-s2);border-radius:8px;color:var(--nx-muted)}
:where(.nx-legend-item>i){width:10px;height:10px;border-radius:3px;display:inline-block}
:where(.nx-legend-item.nx-on){color:var(--nx-fg);background:var(--nx-surface)}
:where(.nx-legend-item:focus-visible){outline:2px solid var(--nx-primary)}
:where(.nx-race){position:relative;width:100%;overflow:hidden}
:where(.nx-race-row){position:absolute;left:0;right:0;top:0;height:32px;display:grid;grid-template-columns:minmax(70px,.8fr) 4fr auto;gap:var(--nx-s3);align-items:center;font-size:.88rem;transition:transform .85s cubic-bezier(.3,.8,.3,1),opacity .4s;will-change:transform}
:where(.nx-race-track){display:block;height:22px;border-radius:6px;overflow:hidden}
:where(.nx-race-fill){display:block;height:100%;border-radius:inherit;transform-origin:left;transition:transform .85s cubic-bezier(.3,.8,.3,1);will-change:transform}
:where(.nx-race-val){font-variant-numeric:tabular-nums;font-weight:600;min-width:3.4em;text-align:right}
:where(.nx-race-year){position:absolute;right:0;bottom:0;font-size:clamp(2rem,9vw,3.4rem);font-weight:800;letter-spacing:-.04em;opacity:.18;pointer-events:none}
:where(html[data-nx-hidden] *){animation-play-state:paused!important}
@keyframes nx-lit-pulse{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--nx-primary) 55%,transparent)}50%{box-shadow:0 0 0 6px transparent}}
:where(.nx-story){display:flex;flex-direction:column;gap:var(--nx-s3);outline:none}
:where(.nx-story-head){display:flex;align-items:center;gap:var(--nx-s3);padding:2px 4px 0 0;box-sizing:border-box}
:where(.nx-story-segs){display:flex;flex:1;gap:var(--nx-s1);min-width:0}
:where(.nx-seg){all:unset;box-sizing:border-box;position:relative;flex:1 1 0;min-width:6px;height:18px;cursor:pointer}
:where(.nx-seg::before){content:"";position:absolute;left:0;right:0;top:7px;height:4px;border-radius:99px;background:var(--nx-border)}
:where(.nx-seg>i){position:absolute;left:0;right:0;top:7px;display:block;height:4px;border-radius:99px;background:var(--nx-primary);transform:scaleX(0);transform-origin:left;will-change:transform}
:where(.nx-seg:focus-visible){outline:2px solid var(--nx-primary);outline-offset:2px}
:where(.nx-story-play){all:unset;box-sizing:border-box;flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;cursor:pointer;color:#fff;background:var(--nx-primary);transition:transform .15s}
:where(.nx-story-play:hover){filter:brightness(1.1)}
:where(.nx-story-play:active){filter:brightness(.92)}
:where(.nx-story-play:focus-visible){outline:2px solid var(--nx-fg);outline-offset:3px}
:where(.nx-story-stage){position:relative;overflow:hidden;border-radius:var(--nx-radius);contain:paint}
:where(.nx-story-world){transform-origin:0 0;transition:transform .9s cubic-bezier(.3,.8,.25,1);will-change:transform;padding:var(--nx-s4);box-sizing:border-box}
:where(.nx-story [data-nx-part]){transition:opacity .45s,transform .45s,box-shadow .45s,border-color .45s}
:where(.nx-story [data-nx-part].nx-dim){opacity:.32}
:where(.nx-story [data-nx-part].nx-lit){border-color:var(--nx-primary);animation:nx-lit-pulse 2s ease-out infinite}
:where(.nx-story-cap){min-height:5.6em;padding:var(--nx-s2) var(--nx-s1)}
:where(.nx-cap-title){font-size:.72rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--nx-primary);margin-bottom:var(--nx-s1)}
:where(.nx-cap-text){margin:0;font-size:1.08rem;line-height:1.55;text-wrap:pretty}
:where(.nx-w){opacity:.34;transition:opacity .18s,color .18s}
:where(.nx-w-on){opacity:1}
:where(.nx-w-cur){opacity:1;color:var(--nx-primary)}
@media (prefers-reduced-motion:reduce){:where(.nx-story-world){transition:none}}
@media (prefers-reduced-motion:reduce){:where([class*="nx-"]){animation-duration:.001ms!important;animation-delay:0s!important;animation-iteration-count:1!important}:where(.nx-draw){stroke-dashoffset:0}}
:where([data-nx-action]){cursor:pointer}
:where([data-nx-action="tab"]){all:unset;box-sizing:border-box;cursor:pointer;padding:8px 14px;border-radius:999px;font-size:.88rem;font-weight:600;color:var(--nx-muted);border:1px solid transparent;transition:background .15s,color .15s}
:where([data-nx-action="tab"][aria-selected="true"]){color:var(--nx-fg);background:var(--nx-surface);border-color:var(--nx-border)}
:where([data-nx-action="tab"]:focus-visible){outline:2px solid var(--nx-primary);outline-offset:2px}
:where([hidden]){display:none!important}
${SCENES_CSS}
`.trim();

export const MOTION_STYLE_TAG = `<style data-nx-motion>${MOTION_CSS}</style>`;

/** The `window.NX` helper. Self-contained ES5-ish JS, no dependencies. */
export const MOTION_RUNTIME = String.raw`(function(){
if(window.NX)return;
var reduced=false;try{reduced=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
function q(s,r){return typeof s==="string"?(r||document).querySelector(s):s}
function el(t,c){var e=document.createElement(t);if(c)e.className=c;return e}
var EASE={linear:function(t){return t},out:function(t){return 1-Math.pow(1-t,3)},inOut:function(t){return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2},spring:function(t){return 1-Math.cos(t*4.5*Math.PI)*Math.exp(-6*t)}};
function sleep(ms){return new Promise(function(r){setTimeout(r,reduced?0:ms)})}
function tween(from,to,ms,fn,ease){
  if(typeof ease==="string")ease=EASE[ease];ease=ease||EASE.out;
  return new Promise(function(done){
    if(reduced||!(ms>0)){fn(to);done();return}
    var t0=performance.now();
    (function f(now){var p=Math.min(1,(now-t0)/ms);fn(from+(to-from)*ease(p));if(p<1)requestAnimationFrame(f);else done()})(t0);
  });
}
function count(target,to,o){
  o=o||{};target=q(target);
  var fmt=o.format||function(v){return Math.round(v).toLocaleString()};
  return tween(o.from||0,to,o.ms||1000,function(v){target.textContent=(o.prefix||"")+fmt(v)+(o.suffix||"")},o.ease);
}
function array(host,values,o){
  host=q(host);o=o||{};
  var mode=o.mode==="boxes"?"boxes":"bars";
  var wrap=el("div","nx-array nx-"+mode);wrap.setAttribute("role","img");host.appendChild(wrap);
  var cells=[];
  function has(list,i){return !!list&&list.indexOf(i)!==-1}
  function draw(vals,st){
    st=st||{};
    var max=1;for(var k=0;k<vals.length;k++)if(+vals[k]>max)max=+vals[k];
    while(cells.length<vals.length){var c=el("div","nx-cell"),it=el("div","nx-item"),ix=el("span","nx-idx"),pt=el("span","nx-ptr");c.appendChild(it);c.appendChild(ix);c.appendChild(pt);wrap.appendChild(c);cells.push({c:c,it:it,ix:ix,pt:pt})}
    while(cells.length>vals.length){wrap.removeChild(cells.pop().c)}
    for(var i=0;i<vals.length;i++){
      var x=cells[i];
      x.c.className="nx-cell"+(has(st.hot,i)?" nx-hot":"")+(has(st.done,i)?" nx-done":"")+(has(st.mark,i)?" nx-mark":"")+(has(st.dim,i)?" nx-dim":"");
      x.it.textContent=String(vals[i]);
      if(mode==="bars")x.it.style.height=Math.max(12,Math.round((+vals[i]/max)*100))+"%";
      x.ix.textContent=o.indices===false?"":String(i);
      var names=[];if(st.pointers)for(var n in st.pointers)if(st.pointers[n]===i)names.push(n);
      x.pt.textContent=names.join(",");
    }
    wrap.setAttribute("aria-label","Array: "+vals.join(", "));
  }
  draw(values,o.state);
  return {draw:draw,el:wrap};
}
// Step callbacks get (step, index, count). Models often treat the first argument as the index, so an object step also behaves like
// its index (steps[step], step+1, string concatenation) while keeping its fields. A failing callback is reported (console + page error, so the
// self-check sees it and the builder fixes it) instead of silently leaving the picture stale.
function stepArg(s,i){if(!s||typeof s!=="object")return s;var a=Object.create({toString:function(){return String(i)},valueOf:function(){return i}});for(var k in s)if(Object.prototype.hasOwnProperty.call(s,k))a[k]=s[k];if(!("index" in a))a.index=i;return a}
function hostCall(name,fn,args){try{return fn.apply(null,args)}catch(e){try{console.error("[NX."+name+"] callback failed: "+(e&&e.message||e))}catch(_){}setTimeout(function(){throw e},0)}}
function player(host,o){
  host=q(host);o=o||{};
  var steps=o.steps||[],n=steps.length,i=0,playing=false,timer=null,speed=1,base=o.ms||900;
  var cap=el("div","nx-caption");cap.setAttribute("aria-live","polite");
  var bar=el("div","nx-player");
  bar.innerHTML='<button type="button" data-a="reset" aria-label="Restart">&#8634;</button><button type="button" data-a="prev" aria-label="Previous step">&#9664;</button><button type="button" data-a="play" class="nx-play" aria-label="Play">&#9654;</button><button type="button" data-a="next" aria-label="Next step">&#9654;&#124;</button><div class="nx-progress"><i></i></div><span class="nx-count"></span><label class="nx-speed">Speed <input type="range" min="0.25" max="3" step="0.25" value="1" aria-label="Speed"></label>';
  host.appendChild(cap);host.appendChild(bar);
  var fill=bar.querySelector(".nx-progress i"),counter=bar.querySelector(".nx-count"),playBtn=bar.querySelector(".nx-play");
  function refresh(){
    fill.style.width=(n>1?i/(n-1)*100:100)+"%";counter.textContent=(i+1)+" / "+n;
    playBtn.innerHTML=playing?"&#10074;&#10074;":"&#9654;";playBtn.setAttribute("aria-label",playing?"Pause":"Play");
  }
  function show(k){
    if(!n)return;
    i=Math.max(0,Math.min(n-1,k));var s=steps[i];
    if(o.render)hostCall("player render",o.render,[stepArg(s,i),i,n]);
    var note=s&&typeof s==="object"?(s.note||s.caption||""):"";
    cap.textContent=note;refresh();
    if(o.onStep)hostCall("player onStep",o.onStep,[stepArg(s,i),i]);
  }
  function schedule(){
    clearTimeout(timer);if(!playing)return;
    timer=setTimeout(function(){
      if(i>=n-1){if(o.loop===false){pause();return}show(0)}else show(i+1);
      schedule();
    },(i>=n-1?1.8:1)*base/speed);
  }
  function play(){if(!n)return;playing=true;if(i>=n-1&&o.loop===false)show(0);refresh();schedule()}
  function pause(){playing=false;clearTimeout(timer);refresh()}
  bar.addEventListener("click",function(ev){
    var b=ev.target.closest&&ev.target.closest("button");if(!b)return;
    var a=b.getAttribute("data-a");
    if(a==="play")playing?pause():play();
    else if(a==="next"){pause();show(i+1)}
    else if(a==="prev"){pause();show(i-1)}
    else if(a==="reset"){show(0)}
  });
  bar.querySelector("input").addEventListener("input",function(ev){speed=+ev.target.value||1;if(playing)schedule()});
  show(0);
  if(o.autoplay!==false&&!reduced&&n>1)play();
  return {play:play,pause:pause,next:function(){show(i+1)},prev:function(){show(i-1)},goto:show,get index(){return i},get playing(){return playing},destroy:function(){pause();bar.remove();cap.remove()}};
}
var NS="http://www.w3.org/2000/svg",PAL=["#d97757","#6a9bcc","#788c5d","#c9a96e","#a58bb5","#5fa8a0","#d9a441","#c9706f","#8b94a6","#9aa86a"],uid=0;
function sv(tag,attrs,parent){var e=document.createElementNS(NS,tag);for(var k in attrs)e.setAttribute(k,attrs[k]);if(parent)parent.appendChild(e);return e}
function hue(s,i){if(typeof i==="number")return PAL[i%PAL.length];var h=0;for(var k=0;k<s.length;k++)h=(h*31+s.charCodeAt(k))|0;return PAL[Math.abs(h)%PAL.length]}
function fmt(v){return Math.abs(v)>=1000?Math.round(v).toLocaleString("en-US"):String(Math.round(v*100)/100)}
function odometer(target,to,o){
  o=o||{};target=q(target);var s=o.format?o.format(to):fmt(to);
  target.textContent="";target.classList.add("nx-odo");target.setAttribute("aria-label",s);
  var strips=[];
  for(var i=0;i<s.length;i++){
    var c=s.charAt(i),col=el("span","nx-odo-col");col.setAttribute("aria-hidden","true");
    if(/[0-9]/.test(c)){var st=el("span","nx-odo-strip");for(var d=0;d<10;d++){var n=el("span");n.textContent=String(d);st.appendChild(n)}col.appendChild(st);strips.push([st,+c,i])}
    else{col.textContent=c;col.className="nx-odo-col nx-odo-sep"}
    target.appendChild(col);
  }
  function go(){strips.forEach(function(x){x[0].style.transitionDelay=(reduced?0:x[2]*60)+"ms";x[0].style.transform="translateY(-"+x[1]+"em)"})}
  if(reduced){strips.forEach(function(x){x[0].style.transition="none"});go()}else requestAnimationFrame(function(){requestAnimationFrame(go)});
}
function typeText(target,text,o){
  o=o||{};target=q(target);var cps=o.cps||38,shown=-1;target.textContent="";
  return new Promise(function(done){
    if(reduced){target.textContent=text;done();return}
    var t0=performance.now();
    (function f(now){var n=Math.min(text.length,Math.floor((now-t0)/1000*cps));if(n!==shown){shown=n;target.textContent=text.slice(0,n)}if(n<text.length)requestAnimationFrame(f);else done()})(t0);
  });
}
function line(host,o){
  host=q(host);o=o||{};var vals=o.values||[],n=vals.length;if(n<2)return null;
  var W=o.width||560,H=o.height||220,P=26,lo=Math.min.apply(null,vals),hi=Math.max.apply(null,vals);
  if(o.zero!==false&&lo>0)lo=0;var span=(hi-lo)||1,sx=(W-2*P)/(n-1);
  var pts=vals.map(function(v,i){return [P+i*sx,H-P-(v-lo)/span*(H-2*P)]});
  var d="M"+pts[0][0]+" "+pts[0][1];
  for(var i=1;i<n;i++){var mx=(pts[i-1][0]+pts[i][0])/2;d+="C"+mx+" "+pts[i-1][1]+","+mx+" "+pts[i][1]+","+pts[i][0]+" "+pts[i][1]}
  var col=o.color||"var(--nx-primary)",id="nxg"+(++uid);
  var wrap=el("div","nx-chart nx-line");host.appendChild(wrap);
  var cnt=null;if(o.counter!==false){cnt=el("div","nx-line-count");wrap.appendChild(cnt)}
  var s=sv("svg",{viewBox:"0 0 "+W+" "+H,width:"100%",role:"img","aria-label":o.label||("Line chart, "+n+" points")},wrap);
  var defs=sv("defs",{},s),g=sv("linearGradient",{id:id,x1:"0",y1:"0",x2:"0",y2:"1"},defs);
  sv("stop",{offset:"0","stop-color":col,"stop-opacity":".35"},g);sv("stop",{offset:"1","stop-color":col,"stop-opacity":"0"},g);
  for(var k=0;k<4;k++){var gy=P+k*(H-2*P)/3;sv("line",{x1:P,x2:W-P,y1:gy,y2:gy,stroke:"var(--nx-border)","stroke-width":"1"},s)}
  var area=sv("path",{d:d+"L"+pts[n-1][0]+" "+(H-P)+"L"+pts[0][0]+" "+(H-P)+"Z",fill:"url(#"+id+")",opacity:"0"},s);
  var path=sv("path",{d:d,fill:"none",stroke:col,"stroke-width":"3","stroke-linecap":"round","stroke-linejoin":"round",pathLength:"1","stroke-dasharray":"1","stroke-dashoffset":"1"},s);
  var head=sv("circle",{r:"5",fill:col,cx:pts[0][0],cy:pts[0][1],class:"nx-glowdot"},s);
  if(o.labels){sv("text",{x:P,y:H-6,fill:"var(--nx-muted)","font-size":"11"},s).textContent=o.labels[0];var t2=sv("text",{x:W-P,y:H-6,fill:"var(--nx-muted)","font-size":"11","text-anchor":"end"},s);t2.textContent=o.labels[n-1]}
  var total=path.getTotalLength();
  function run(){
    return tween(0,1,o.ms||1800,function(t){
      path.setAttribute("stroke-dashoffset",String(1-t));area.setAttribute("opacity",String(Math.max(0,(t-.3)/.7)));
      var p=path.getPointAtLength(total*t);head.setAttribute("cx",p.x);head.setAttribute("cy",p.y);
      if(cnt){var f=t*(n-1),a=Math.floor(f),b=Math.min(n-1,a+1),v=vals[a]+(vals[b]-vals[a])*(f-a);cnt.textContent=(o.prefix||"")+fmt(v)+(o.suffix||"")}
    },"inOut");
  }
  var done=run();
  return {replay:run,done:done,el:wrap};
}
function barChart(host,o){
  host=q(host);o=o||{};var items=o.items||[],mx=1;items.forEach(function(it){if(+it.value>mx)mx=+it.value});
  var wrap=el("div","nx-chart nx-bars-h");host.appendChild(wrap);
  items.forEach(function(it,i){
    var row=el("div","nx-bar-row"),lab=el("span","nx-bar-label"),tr=el("span","nx-bar-track"),fl=el("i","nx-bar-fill"),val=el("span","nx-bar-value");
    lab.textContent=it.label;fl.style.background=it.color||hue(it.label,i);fl.style.transform="scaleX(0)";fl.style.transitionDelay=(reduced?0:i*70)+"ms";
    tr.appendChild(fl);row.appendChild(lab);row.appendChild(tr);row.appendChild(val);wrap.appendChild(row);
    val.textContent=(o.prefix||"")+"0"+(o.suffix||"");
    requestAnimationFrame(function(){requestAnimationFrame(function(){fl.style.transform="scaleX("+Math.max(.02,+it.value/mx)+")";count(val,+it.value,{ms:900,prefix:o.prefix,suffix:o.suffix})})});
  });
  return {el:wrap};
}
function donut(host,o){
  host=q(host);o=o||{};var items=o.items||[],total=0;items.forEach(function(it){total+=Math.max(0,+it.value)});if(!total)return null;
  var R=70,C=2*Math.PI*R,W=26,wrap=el("div","nx-chart nx-donut");host.appendChild(wrap);
  var box=el("div","nx-donut-box");wrap.appendChild(box);
  var s=sv("svg",{viewBox:"0 0 200 200",role:"img","aria-label":o.label||"Donut chart"},box),gr=sv("g",{transform:"rotate(-90 100 100)"},s);
  sv("circle",{cx:100,cy:100,r:R,fill:"none",stroke:"var(--nx-border)","stroke-width":W},gr);
  var cen=el("div","nx-donut-center");box.appendChild(cen);var big=el("b"),sub=el("span");cen.appendChild(big);cen.appendChild(sub);
  var legend=el("div","nx-donut-legend");wrap.appendChild(legend);
  var segs=[],start=0;
  items.forEach(function(it,i){
    var len=Math.max(0,+it.value)/total*C,c=it.color||hue(it.label,i);
    var ci=sv("circle",{cx:100,cy:100,r:R,fill:"none",stroke:c,"stroke-width":W,"stroke-dasharray":"0 "+C,"stroke-dashoffset":-start,class:"nx-slice"},gr);
    var b=el("button");b.type="button";b.className="nx-legend-item";b.innerHTML='<i style="background:'+c+'"></i>';
    var tx=el("span");tx.textContent=it.label+" "+Math.round(len/C*100)+"%";b.appendChild(tx);legend.appendChild(b);
    segs.push({ci:ci,start:start,len:len,b:b,it:it});start+=len;
    b.addEventListener("click",function(){pick(i)});
  });
  function pick(i){segs.forEach(function(x,k){x.ci.classList.toggle("nx-pop",k===i);x.b.classList.toggle("nx-on",k===i)});var x=segs[i];big.textContent=Math.round(x.len/C*100)+"%";sub.textContent=x.it.label}
  big.textContent=o.center||"";sub.textContent=o.centerLabel||"";
  var p=tween(0,1,o.ms||1200,function(t){var drawn=t*C;segs.forEach(function(x){var v=Math.max(0,Math.min(x.len,drawn-x.start));x.ci.setAttribute("stroke-dasharray",v+" "+(C-v))})},"out");
  p.then(function(){var hl=o.highlight;if(hl==null){var m=0;segs.forEach(function(x,k){if(x.len>segs[m].len)m=k});hl=m}pick(hl)});
  return {pick:pick,el:wrap};
}
function race(host,o){
  host=q(host);o=o||{};var frames=o.frames||[],top=o.top||7,RH=38,names={},gmax=1;
  frames.forEach(function(f){f.items.forEach(function(it){names[it.name]=1;if(+it.value>gmax)gmax=+it.value})});
  var stage=el("div","nx-race");stage.style.height=(top*RH)+"px";host.appendChild(stage);
  var year=el("div","nx-race-year");stage.appendChild(year);var rows={},idx=0;
  Object.keys(names).forEach(function(nm){
    var r=el("div","nx-race-row"),lb=el("span","nx-race-name"),tr=el("span","nx-race-track"),fl=el("i","nx-race-fill"),vl=el("span","nx-race-val");
    lb.textContent=nm;fl.style.background=hue(nm);tr.appendChild(fl);r.appendChild(lb);r.appendChild(tr);r.appendChild(vl);r.style.opacity="0";r.style.transform="translateY("+top*RH+"px)";stage.appendChild(r);rows[nm]={r:r,fl:fl,vl:vl};
  });
  function show(i){
    var f=frames[i];if(!f)return;year.textContent=f.label||"";
    var sorted=f.items.slice().sort(function(a,b){return b.value-a.value}),seen={};
    sorted.forEach(function(it,rank){var x=rows[it.name];seen[it.name]=1;if(rank>=top){x.r.style.opacity="0";x.r.style.transform="translateY("+top*RH+"px)";return}x.r.style.opacity="1";x.r.style.transform="translateY("+rank*RH+"px)";x.fl.style.transform="scaleX("+Math.max(.02,it.value/gmax)+")";x.vl.textContent=fmt(+it.value)});
    Object.keys(rows).forEach(function(nm){if(!seen[nm]){rows[nm].r.style.opacity="0"}});
  }
  return player(host,{steps:frames,ms:o.ms||1100,loop:o.loop!==false,render:function(f,i){idx=i;show(i)}});
}
var PLAY_SVG='<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',PAUSE_SVG='<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>',REPLAY_SVG='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';
function story(host,o){
  host=q(host);o=o||{};
  var steps=o.steps||[],n=steps.length;if(!n)return null;
  var wpm=o.wpm||170,zoom=o.zoom||1.35,atRest=true,i=0,playing=false,raf=0,t0=0,dur=1,lastWord=-2,done=false;
  var head=el("div","nx-story-head"),segs=el("div","nx-story-segs"),btn=el("button","nx-story-play"),stage=el("div","nx-story-stage"),world=el("div","nx-story-world"),cap=el("div","nx-story-cap");
  btn.type="button";cap.setAttribute("aria-live","polite");
  while(host.firstChild)world.appendChild(host.firstChild);
  stage.appendChild(world);head.appendChild(segs);head.appendChild(btn);host.appendChild(head);host.appendChild(stage);host.appendChild(cap);
  host.classList.add("nx-story");host.tabIndex=0;
  var fills=[];
  steps.forEach(function(s,k){var b=el("button","nx-seg"),f=el("i");b.type="button";b.setAttribute("aria-label","Step "+(k+1));b.appendChild(f);segs.appendChild(b);fills.push(f);b.addEventListener("click",function(){go(k)})});
  var cur={s:1,x:0,y:0};
  function words(k){var s=steps[k],t=String(s.text||s.note||"");return t.split(/\s+/).filter(Boolean)}
  function stepMs(k){var s=steps[k];return s.ms||Math.max(2400,Math.min(15000,words(k).length*60000/wpm+600))}
  function baseScale(){var W=stage.clientWidth,sw=world.scrollWidth;return sw>W+1?Math.max(.45,W/sw):1}
  function fit(){stage.style.height=Math.max(160,Math.round(world.offsetHeight*baseScale()))+"px"}
  function parts(k){
    var foc=steps[k].focus,sels=foc?(Array.isArray(foc)?foc:[foc]):[],lit=[];
    sels.forEach(function(sel){try{Array.prototype.forEach.call(world.querySelectorAll(sel),function(e){lit.push(e)})}catch(e){}});
    var all=world.querySelectorAll("[data-nx-part]");
    Array.prototype.forEach.call(all,function(e){var on=lit.indexOf(e)!==-1||(lit.length&&lit.some(function(l){return e.contains(l)||l.contains(e)}));e.classList.toggle("nx-lit",on&&lit.length>0);e.classList.toggle("nx-dim",lit.length>0&&!on)});
    lit.forEach(function(e){e.classList.add("nx-lit")});
    return lit;
  }
  function camera(lit){
    var W=stage.clientWidth,wh=world.offsetHeight,ww=Math.max(world.scrollWidth,W),base=baseScale(),S=base,tx=0,ty=0,H=wh*base;
    if(lit.length&&W){
      var prevT=world.style.transition,prevX=world.style.transform;
      world.style.transition="none";world.style.transform="none";
      var wr=world.getBoundingClientRect(),l=1e9,t=1e9,r=-1e9,b=-1e9;
      lit.forEach(function(e){var x=e.getBoundingClientRect();l=Math.min(l,x.left-wr.left);t=Math.min(t,x.top-wr.top);r=Math.max(r,x.right-wr.left);b=Math.max(b,x.bottom-wr.top)});
      world.style.transform=prevX;void world.offsetHeight;world.style.transition=prevT;
      var ew=Math.max(1,r-l),eh=Math.max(1,b-t),cx=(l+r)/2,cy=(t+b)/2;
      // Zoom only into SMALL parts (under ~55% of the stage); big parts already read fine and zooming would crop their neighbours.
      var z=Math.max(1,Math.min(zoom,W*.55/(ew*base),H*.55/(eh*base)));
      S=base*z;tx=W/2-cx*S;ty=H/2-cy*S;
      tx=Math.min(0,Math.max(W-ww*S,tx));ty=Math.min(0,Math.max(H-wh*S,ty));
    }
    world.style.transform="translate3d("+tx+"px,"+ty+"px,0) scale("+S+")";
  }
  function paintCaption(k,upTo){
    var s=steps[k],ws=words(k);
    if(lastWord===-2||cap.getAttribute("data-step")!==String(k)){
      cap.setAttribute("data-step",String(k));cap.textContent="";
      if(s.title){var t=el("div","nx-cap-title");t.textContent=s.title;cap.appendChild(t)}
      var p=el("p","nx-cap-text");ws.forEach(function(w,j){var sp=el("span","nx-w");sp.textContent=w+(j<ws.length-1?" ":"");p.appendChild(sp)});cap.appendChild(p);lastWord=-1;
    }
    var spans=cap.querySelectorAll(".nx-w");
    if(upTo!==lastWord){Array.prototype.forEach.call(spans,function(sp,j){sp.className="nx-w"+(j<upTo?" nx-w-on":"")+(j===upTo?" nx-w-cur":"")});lastWord=upTo}
  }
  function paintBars(p){fills.forEach(function(f,k){f.style.transform="scaleX("+(k<i?1:k===i?p:0)+")"})}
  function enter(k,rest){
    i=Math.max(0,Math.min(n-1,k));done=false;lastWord=-2;
    // At rest (before the first play, and after the last step) a host can show the whole picture instead of step 1 or the last step's focus.
    if(rest&&o.onRest){hostCall("story onRest",o.onRest,[])}else if(o.render)hostCall("story render",o.render,[stepArg(steps[i],i),i,n]);
    var lit=rest&&o.onRest?[]:parts(i);atRest=!!rest;if(o.camera!==false)camera(atRest?[]:lit);
    var ws=words(i).length;paintCaption(i,reduced?ws:-1);paintBars(reduced?1:0);
    dur=stepMs(i);t0=performance.now();if(o.progress&&!rest)hostCall("story progress",o.progress,[i,0])
  }
  function ui(){btn.innerHTML=playing?PAUSE_SVG:(done?REPLAY_SVG:PLAY_SVG);btn.setAttribute("aria-label",playing?"Pause":(done?"Replay":"Play"));host.toggleAttribute("data-playing",playing)}
  function frame(now){
    if(!playing)return;
    var p=Math.min(1,(now-t0)/dur),ws=words(i).length,upTo=Math.min(ws,Math.floor(p*ws*1.04));
    paintCaption(i,upTo);paintBars(p);if(o.progress)hostCall("story progress",o.progress,[i,p])
    if(p>=1){
      if(i>=n-1){playing=false;done=true;paintCaption(i,ws);paintBars(1);fills.forEach(function(f){f.style.transform="scaleX(1)"});if(o.onRest)hostCall("story onRest",o.onRest,[]);ui();return}
      enter(i+1);
    }
    raf=requestAnimationFrame(frame);
  }
  function play(){if(playing)return;if(done||i>=n-1&&dur&&performance.now()-t0>=dur)enter(0);playing=true;t0=performance.now()-(t0?0:0);ui();cancelAnimationFrame(raf);raf=requestAnimationFrame(frame)}
  function pause(){playing=false;cancelAnimationFrame(raf);ui()}
  function go(k){var was=playing;enter(k);if(was){cancelAnimationFrame(raf);raf=requestAnimationFrame(frame)}ui()}
  btn.addEventListener("click",function(){playing?pause():play()});
  // The timeline is also a scrubber (like a media player): drag across the segments, or use the arrow keys on it, to move through the story.
  segs.setAttribute("role","slider");segs.setAttribute("aria-label","Story position");segs.setAttribute("aria-valuemin","0");segs.setAttribute("aria-valuemax",String(n));segs.tabIndex=0;segs.style.touchAction="none";segs.style.cursor="pointer";
  function seek(frac){
    frac=Math.max(0,Math.min(0.9999,frac));var k=Math.floor(frac*n),within=frac*n-k;
    if(k!==i)enter(k);
    dur=stepMs(i);t0=performance.now()-within*dur;done=false;
    var ws=words(i).length;paintCaption(i,Math.min(ws,Math.floor(within*ws*1.04)));paintBars(within);if(o.progress)hostCall("story progress",o.progress,[i,within])
    segs.setAttribute("aria-valuenow",(k+within).toFixed(2));ui();
  }
  var scrubbing=false,wasPlaying=false;
  function fracAt(ev){var r=segs.getBoundingClientRect();return (ev.clientX-r.left)/Math.max(1,r.width)}
  segs.addEventListener("pointerdown",function(ev){scrubbing=true;wasPlaying=playing;if(playing){playing=false;cancelAnimationFrame(raf)}try{segs.setPointerCapture(ev.pointerId)}catch(e){}seek(fracAt(ev));ev.preventDefault()});
  segs.addEventListener("pointermove",function(ev){if(scrubbing)seek(fracAt(ev))});
  function endScrub(){if(!scrubbing)return;scrubbing=false;if(wasPlaying){playing=true;ui();raf=requestAnimationFrame(frame)}else ui()}
  segs.addEventListener("pointerup",endScrub);segs.addEventListener("pointercancel",endScrub);
  segs.addEventListener("keydown",function(ev){if(ev.key==="ArrowRight"){ev.preventDefault();ev.stopPropagation();go(i+1)}else if(ev.key==="ArrowLeft"){ev.preventDefault();ev.stopPropagation();go(i-1)}else if(ev.key==="Home"){ev.preventDefault();go(0)}else if(ev.key==="End"){ev.preventDefault();go(n-1)}});
  host.addEventListener("keydown",function(ev){
    if(ev.target&&ev.target.closest&&ev.target.closest("input,textarea,select"))return;
    if(ev.key===" "){ev.preventDefault();playing?pause():play()}
    else if(ev.key==="ArrowRight")go(i+1);else if(ev.key==="ArrowLeft")go(i-1);
  });
  document.addEventListener("visibilitychange",function(){if(document.hidden&&playing)pause()});
  // A scene with its own camera needs natural height, including wrapped captions and controls.
  if(o.camera!==false){
    try{var ro=new ResizeObserver(function(){fit();camera(atRest?[]:parts(i))});ro.observe(world)}catch(e){}
    fit()
  }
  enter(0,true);ui();
  if(o.autoplay&&!reduced)play();
  return {play:play,pause:pause,goto:go,seek:seek,get index(){return i},get playing(){return playing}};
}
function post(action,payload){try{parent.postMessage({type:"netra-artifact:action",action:action,payload:payload},"*")}catch(e){}}
function payloadOf(t){
  var raw=t.getAttribute("data-nx-payload");
  if(raw){try{var v=JSON.parse(raw);if(v&&typeof v==="object")return v}catch(e){}}
  return {text:t.getAttribute("data-nx-text")||(t.textContent||"").trim(),value:t.getAttribute("data-nx-value")};
}
function target(t){var s=t.getAttribute("data-nx-target");if(!s)return null;try{return document.querySelector(s)}catch(e){return null}}
function groupTabs(g){return Array.prototype.filter.call(document.querySelectorAll('[data-nx-action="tab"]'),function(x){return (x.getAttribute("data-nx-group")||"")===g})}
function activate(tab){
  var tabs=groupTabs(tab.getAttribute("data-nx-group")||"");
  tabs.forEach(function(x){
    var on=x===tab;x.setAttribute("aria-selected",on?"true":"false");x.setAttribute("role","tab");
    var p=target(x);if(p)p.hidden=!on;
  });
}
function initTabs(){
  var seen={};
  Array.prototype.forEach.call(document.querySelectorAll('[data-nx-action="tab"]'),function(t){
    var g=t.getAttribute("data-nx-group")||"";if(seen[g])return;seen[g]=1;
    var tabs=groupTabs(g),pick=tabs.filter(function(x){return x.getAttribute("data-nx-active")==="true"})[0]||tabs[0];
    if(pick)activate(pick);
  });
}
function fallbackCopy(v){var a=document.createElement("textarea");a.value=v;a.style.position="fixed";a.style.opacity="0";document.body.appendChild(a);a.select();try{document.execCommand("copy")}catch(e){}a.remove()}
function copy(t){
  var v=t.getAttribute("data-nx-value");
  if(v==null){var e=target(t);v=e?e.textContent:(t.textContent||"")}
  function done(){
    t.setAttribute("data-nx-copied","");
    var l=t.getAttribute("data-nx-done"),prev=t.innerHTML;if(l)t.textContent=l;
    setTimeout(function(){t.removeAttribute("data-nx-copied");if(l)t.innerHTML=prev},1400);
  }
  try{navigator.clipboard.writeText(v).then(done,function(){fallbackCopy(v);done()})}catch(e){fallbackCopy(v);done()}
}
document.addEventListener("click",function(ev){
  var t=ev.target&&ev.target.closest?ev.target.closest("[data-nx-action]"):null;if(!t)return;
  var a=t.getAttribute("data-nx-action");
  if(a==="tab"){ev.preventDefault();activate(t)}
  else if(a==="toggle"){ev.preventDefault();var e=target(t);if(e){e.hidden=!e.hidden;t.setAttribute("aria-expanded",e.hidden?"false":"true")}}
  else if(a==="copy"){ev.preventDefault();copy(t)}
  else if(a==="ask"){ev.preventDefault();post("ask",payloadOf(t))}
  else if(a==="emit"){ev.preventDefault();post(t.getAttribute("data-nx-event")||"emit",payloadOf(t))}
});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initTabs,{once:true});else initTabs();
document.addEventListener("visibilitychange",function(){document.documentElement.toggleAttribute("data-nx-hidden",document.hidden)});
var geo=(function(){
function r1(n){return Math.round(n*10)/10}
function scale(d0,d1,r0,r1_){var k=(d1-d0)||1,f=function(v){return r0+(v-d0)/k*(r1_-r0)};f.invert=function(y){return d0+(y-r0)/((r1_-r0)||1)*k};return f}
function ticks(a,b,n){n=n||4;var lo=Math.min(a,b),hi=Math.max(a,b);if(lo===hi)return[lo];var st=Math.pow(10,Math.floor(Math.log(( hi-lo)/n)/Math.LN10)),e=(hi-lo)/n/st;st*=e>=7?10:e>=3?5:e>=1.5?2:1;var out=[];for(var v=Math.floor(lo/st)*st;v<=Math.ceil(hi/st)*st+st/2&&out.length<40;v+=st)out.push(+v.toFixed(10));return out}
function fit(vals,w,h,o){o=o||{};var p=o.pad==null?8:o.pad,mn=o.min!=null?o.min:Math.min.apply(null,vals),mx=o.max!=null?o.max:Math.max.apply(null,vals);if(mn===mx){mn-=1;mx+=1}var x=scale(0,Math.max(1,vals.length-1),p,w-p),y=scale(mn,mx,h-p,p);return vals.map(function(v,i){return[x(i),y(v)]})}
function cl(v,a,b){return Math.max(Math.min(a,b),Math.min(Math.max(a,b),v))}
function line(P,smooth){if(!P||!P.length)return"";var d="M"+r1(P[0][0])+" "+r1(P[0][1]);for(var i=0;i<P.length-1;i++){var p0=P[i-1]||P[i],p1=P[i],p2=P[i+1],p3=P[i+2]||p2;if(smooth===false){d+="L"+r1(p2[0])+" "+r1(p2[1]);continue}var c1=[p1[0]+(p2[0]-p0[0])/6,cl(p1[1]+(p2[1]-p0[1])/6,p1[1],p2[1])],c2=[p2[0]-(p3[0]-p1[0])/6,cl(p2[1]-(p3[1]-p1[1])/6,p1[1],p2[1])];d+="C"+r1(c1[0])+" "+r1(c1[1])+" "+r1(c2[0])+" "+r1(c2[1])+" "+r1(p2[0])+" "+r1(p2[1])}return d}
function area(P,base,smooth){if(!P||!P.length)return"";return line(P,smooth)+"L"+r1(P[P.length-1][0])+" "+r1(base)+"L"+r1(P[0][0])+" "+r1(base)+"Z"}
function polar(cx,cy,r,deg){var a=(deg-90)*Math.PI/180;return[cx+r*Math.cos(a),cy+r*Math.sin(a)]}
function arc(cx,cy,r,a0,a1){var s=polar(cx,cy,r,a0),e=polar(cx,cy,r,a1);return"M"+r1(s[0])+" "+r1(s[1])+"A"+r+" "+r+" 0 "+(a1-a0>180?1:0)+" 1 "+r1(e[0])+" "+r1(e[1])}
function donut(vals,cx,cy,r,inner,gap){gap=gap||0;var sum=vals.reduce(function(a,b){return a+Math.max(0,b)},0)||1,a=0;return vals.map(function(v){var sw=Math.max(0,v)/sum*360,a0=a+gap/2,a1=a+sw-gap/2;a+=sw;if(a1<=a0)a1=a0+.01;var o0=polar(cx,cy,r,a0),o1=polar(cx,cy,r,a1),i1=polar(cx,cy,inner,a1),i0=polar(cx,cy,inner,a0),L=a1-a0>180?1:0;return{d:"M"+r1(o0[0])+" "+r1(o0[1])+"A"+r+" "+r+" 0 "+L+" 1 "+r1(o1[0])+" "+r1(o1[1])+"L"+r1(i1[0])+" "+r1(i1[1])+"A"+inner+" "+inner+" 0 "+L+" 0 "+r1(i0[0])+" "+r1(i0[1])+"Z",start:a0,end:a1,share:Math.max(0,v)/sum}})}
function along(p0,p1,p2,t){var u=1-t,x=u*u*p0[0]+2*u*t*p1[0]+t*t*p2[0],y=u*u*p0[1]+2*u*t*p1[1]+t*t*p2[1],dx=2*u*(p1[0]-p0[0])+2*t*(p2[0]-p1[0]),dy=2*u*(p1[1]-p0[1])+2*t*(p2[1]-p1[1]);return{x:x,y:y,angle:Math.atan2(dy,dx)*180/Math.PI}}
function fmt(n,o){o=o||{};if(typeof n!=="number"||!isFinite(n))return String(n);var s=o.compact?n.toLocaleString("en-US",{notation:"compact",maximumFractionDigits:1}):n.toLocaleString("en-US",{maximumFractionDigits:o.decimals==null?(Math.abs(n)<10?1:0):o.decimals});return(o.prefix||"")+s+(o.suffix||"")}
return{scale:scale,ticks:ticks,fit:fit,line:line,area:area,polar:polar,arc:arc,donut:donut,along:along,fmt:fmt}})();
var SVGNS="http://www.w3.org/2000/svg";
function graph(host,opt){host=q(host);if(!host)return null;opt=opt||{};if(host.__nxg){host.__nxg.layout();return host.__nxg}
  host.classList.add("nx-graph");
  var nodes=[].slice.call(host.querySelectorAll("[data-id]")).filter(function(n){var p=n.parentElement&&n.parentElement.closest("[data-id]");return !p||!host.contains(p)});
  var by={};nodes.forEach(function(n){by[n.getAttribute("data-id")]=n});
  var edges=[];String(opt.edges||host.getAttribute("data-edges")||"").split(/[,;\n]+/).forEach(function(s){s=s.trim();if(!s)return;var card="",lab="",m;
    if(s.indexOf("|")>0){card=s.slice(s.indexOf("|")+1).trim();s=s.slice(0,s.indexOf("|"))}if(s.indexOf(":")>0){lab=s.slice(s.indexOf(":")+1).trim();s=s.slice(0,s.indexOf(":"))}
    m=/^(.+?)\s*(<>|~>|--|>)\s*(.+)$/.exec(s);if(!m)return;var a=m[1].trim(),b=m[3].trim();if(!by[a]||!by[b]||a===b)return;edges.push({a:a,b:b,kind:m[2],label:lab,card:card})});
  // Only undirected relationship diagrams may opt into a horizontal view.
  var dirOpt=edges.length&&edges.every(function(e){return e.kind==="--"})?(opt.dir||host.getAttribute("data-dir")||"down"):"down",flow=opt.flow||host.hasAttribute("data-flow");
  var svg=document.createElementNS(SVGNS,"svg");svg.setAttribute("class","nx-gedges");svg.setAttribute("aria-hidden","true");host.insertBefore(svg,host.firstChild);
  var deco=[];
  function layout(){
    deco.forEach(function(d){d.remove()});deco=[];while(svg.firstChild)svg.removeChild(svg.firstChild);
    var W=Math.max(200,host.clientWidth),pad=8,dir=dirOpt==="right"&&W<520?"down":dirOpt;
    var ids=Object.keys(by),out={},inn={};ids.forEach(function(i){out[i]=[];inn[i]=[]});
    var state={},dag=[];function dfs(u){state[u]=1;edges.forEach(function(e){if(e.a!==u)return;if(state[e.b]===1)return;dag.push(e);if(!state[e.b])dfs(e.b)});state[u]=2}
    ids.forEach(function(i){if(!state[i])dfs(i)});dag.forEach(function(e){out[e.a].push(e.b);inn[e.b].push(e.a)});
    var layer={},order=[],indeg={};ids.forEach(function(i){indeg[i]=inn[i].length});var queue=ids.filter(function(i){return !indeg[i]});
    while(queue.length){var u=queue.shift();order.push(u);layer[u]=Math.max.apply(null,[0].concat(inn[u].map(function(p){return layer[p]+1})));out[u].forEach(function(v){if(--indeg[v]===0)queue.push(v)})}
    ids.forEach(function(i){if(layer[i]==null)layer[i]=0});
    var L=[];ids.forEach(function(i){(L[layer[i]]=L[layer[i]]||[]).push(i)});L=L.filter(Boolean);
    var grp=function(i){return by[i].getAttribute("data-group")||""},gi={};ids.forEach(function(i){if(!(grp(i) in gi))gi[grp(i)]=Object.keys(gi).length});
    var pos={};function idx(){L.forEach(function(l){l.forEach(function(i,k){pos[i]=k})})}idx();
    for(var sw=0;sw<4;sw++){for(var li=0;li<L.length;li++){var ref=sw%2?out:inn;L[li].forEach(function(i){var r=ref[i];by[i].__b=r.length?r.reduce(function(s,p){return s+pos[p]},0)/r.length:pos[i]});
      L[li].sort(function(x,y){return gi[grp(x)]-gi[grp(y)]||by[x].__b-by[y].__b});idx()}}
    var perRow=Math.max.apply(null,L.map(function(l){return l.length})),cap=dir==="down"?Math.max(96,Math.min(260,(W-2*pad-(perRow-1)*20)/perRow)):Math.min(240,Math.max(120,(W-2*pad-(L.length-1)*56)/L.length));
    nodes.forEach(function(n){n.style.position="absolute";n.style.left="0";n.style.top="0";n.style.maxWidth=cap+"px";n.style.width=""});
    var sz={};ids.forEach(function(i){var r=by[i].getBoundingClientRect();sz[i]={w:Math.ceil(r.width),h:Math.ceil(r.height)}});
    if(dir==="down"){var NL=[];L.forEach(function(l){var row=[],w=0;l.forEach(function(i){var add=sz[i].w+(row.length?20:0);if(row.length&&w+add>W-2*pad){NL.push(row);row=[];w=0;add=sz[i].w}row.push(i);w+=add});if(row.length)NL.push(row)});L=NL}
    var main=dir==="down"?"h":"w",cross=dir==="down"?"w":"h",gapM=Math.max(48,edges.some(function(e){return e.label||e.card})?68:48),gapC=20,P={},m0=pad+(Object.keys(gi).length>1?22:0),extentC=dir==="down"?W:0;
    L.forEach(function(l){var thick=Math.max.apply(null,l.map(function(i){return sz[i][main]}));
      var c=pad;l.forEach(function(i,k){var want=inn[i].length?inn[i].reduce(function(s,p){return s+P[p].c+sz[p][cross]/2},0)/inn[i].length-sz[i][cross]/2:c;var prev=k?l[k-1]:null,gap=prev&&grp(prev)!==grp(i)?gapC+16:gapC;
        c=Math.max(want,prev?P[prev].c+sz[prev][cross]+gap:pad);P[i]={c:c,m:m0+(thick-sz[i][main])/2}});
      var last=l[l.length-1],right=P[last].c+sz[last][cross],first=P[l[0]].c;
      if(dir==="down"){var span=right-first,shift=span<W-2*pad?(W-span)/2-first:pad-first;if(!l.some(function(i){return inn[i].length}))shift=(W-span)/2-first;if(right+shift>W-pad)shift=W-pad-right;if(first+shift<pad)shift=pad-first;l.forEach(function(i){P[i].c+=shift})}
      else extentC=Math.max(extentC,right+pad);
      m0+=thick+gapM});
    var total=m0-gapM+pad;
    ids.forEach(function(i){var x=dir==="down"?P[i].c:P[i].m,y=dir==="down"?P[i].m:P[i].c;by[i].style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)";by[i].__r={x:x,y:y,w:sz[i].w,h:sz[i].h}});
    host.style.height=Math.ceil(dir==="down"?total:extentC)+"px";host.style.minWidth=dir==="down"?"":Math.ceil(total)+"px";
    svg.setAttribute("width",host.clientWidth);svg.setAttribute("height",host.clientHeight);
    Object.keys(gi).forEach(function(g){if(!g)return;var ms=ids.filter(function(i){return grp(i)===g}).map(function(i){return by[i].__r});if(!ms.length)return;
      var x0=Math.min.apply(null,ms.map(function(r){return r.x}))-12,y0=Math.min.apply(null,ms.map(function(r){return r.y}))-30,x1=Math.max.apply(null,ms.map(function(r){return r.x+r.w}))+12,y1=Math.max.apply(null,ms.map(function(r){return r.y+r.h}))+12;
      var box=el("div","nx-ggroup");box.style.cssText="left:"+x0+"px;top:"+y0+"px;width:"+(x1-x0)+"px;height:"+(y1-y0)+"px";var t=el("span");t.textContent=g;box.appendChild(t);host.insertBefore(box,svg.nextSibling);deco.push(box)});
    var defs=document.createElementNS(SVGNS,"defs");defs.innerHTML='<marker id="nxga" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" fill="context-stroke"/></marker>';svg.appendChild(defs);
    var portO={},portI={};edges.forEach(function(e){(portO[e.a]=portO[e.a]||[]).push(e);(portI[e.b]=portI[e.b]||[]).push(e)});
    function port(r,list,e,end){var k=list.indexOf(e),n=list.length,f=n>1?(k+1)/(n+1):.5;if(dir==="down")return end?[r.x+r.w*(.2+.6*f),r.y]:[r.x+r.w*(.2+.6*f),r.y+r.h];return end?[r.x,r.y+r.h*(.2+.6*f)]:[r.x+r.w,r.y+r.h*(.2+.6*f)]}
    edges.forEach(function(e){var A=by[e.a].__r,B=by[e.b].__r,s=port(A,portO[e.a],e,false),t=port(B,portI[e.b],e,true),back=dir==="down"?t[1]<s[1]:t[0]<s[0],d;
      if(back){var off=dir==="down"?Math.max(A.x+A.w,B.x+B.w)+28:Math.max(A.y+A.h,B.y+B.h)+28;d=dir==="down"?"M"+(A.x+A.w)+" "+(A.y+A.h/2)+"C"+off+" "+(A.y+A.h/2)+" "+off+" "+(B.y+B.h/2)+" "+(B.x+B.w)+" "+(B.y+B.h/2):"M"+(A.x+A.w/2)+" "+(A.y+A.h)+"C"+(A.x+A.w/2)+" "+off+" "+(B.x+B.w/2)+" "+off+" "+(B.x+B.w/2)+" "+(B.y+B.h)}
      else{var k2=dir==="down"?(t[1]-s[1])/2:(t[0]-s[0])/2;d=dir==="down"?"M"+s[0]+" "+s[1]+"C"+s[0]+" "+(s[1]+k2)+" "+t[0]+" "+(t[1]-k2)+" "+t[0]+" "+t[1]:"M"+s[0]+" "+s[1]+"C"+(s[0]+k2)+" "+s[1]+" "+(t[0]-k2)+" "+t[1]+" "+t[0]+" "+t[1]}
      var p=document.createElementNS(SVGNS,"path");p.setAttribute("d",d);p.setAttribute("pathLength","1");p.setAttribute("class","nx-gedge"+(e.kind==="~>"?" nx-gdash":"")+(reduced?"":" nx-draw"));p.setAttribute("data-from",e.a);p.setAttribute("data-to",e.b);
      if(e.kind!=="--")p.setAttribute("marker-end","url(#nxga)");if(e.kind==="<>")p.setAttribute("marker-start","url(#nxga)");svg.appendChild(p);e.p=p;
      if(flow&&!reduced&&e.kind!=="--"){var dot=document.createElementNS(SVGNS,"circle");dot.setAttribute("r","3");dot.setAttribute("class","nx-gflow");dot.innerHTML='<animateMotion dur="'+(2.2+Math.random()).toFixed(1)+'s" repeatCount="indefinite" path="'+d+'"/>';svg.appendChild(dot)}
      var mid=p.getPointAtLength?p.getPointAtLength(p.getTotalLength()/2):{x:(s[0]+t[0])/2,y:(s[1]+t[1])/2};
      if(e.label){var lb=el("span","nx-glabel");lb.textContent=e.label;lb.style.left=mid.x+"px";lb.style.top=mid.y+"px";host.appendChild(lb);deco.push(lb)}
      if(e.card){var cs=e.card.split(":");[[s,cs[0],1],[t,cs[1],-1]].forEach(function(x){if(!x[1])return;var cl=el("span","nx-gcard");cl.textContent=x[1];cl.style.left=(x[0][0]+(dir==="down"?10:12*x[2]))+"px";cl.style.top=(x[0][1]+(dir==="down"?10*x[2]:-10))+"px";host.appendChild(cl);deco.push(cl)})}
    });
    host.classList.add("nx-graph-ready");
  }
  var api={layout:layout,highlight:function(list){var on={};(list?[].concat(list):[]).forEach(function(i){on[i]=1});var any=list&&list.length;
    nodes.forEach(function(n){var i=n.getAttribute("data-id");n.classList.toggle("nx-on",!!on[i]);n.classList.toggle("nx-dim",!!any&&!on[i])});
    edges.forEach(function(e){if(!e.p)return;var hit=on[e.a]&&on[e.b];e.p.classList.toggle("nx-on",!!hit);e.p.classList.toggle("nx-dim",!!any&&!hit)})}};
  host.__nxg=api;layout();
  try{var tm=null,lastW=host.clientWidth;new ResizeObserver(function(){if(Math.abs(host.clientWidth-lastW)<2)return;lastW=host.clientWidth;clearTimeout(tm);tm=setTimeout(layout,60)}).observe(host)}catch(e){}
  return api}
function autoGraphs(){[].slice.call(document.querySelectorAll(".nx-graph")).forEach(function(g){if(!g.__nxg&&g.querySelector("[data-id]"))graph(g)})}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){setTimeout(autoGraphs,0)});else setTimeout(autoGraphs,0);
window.NX={graph:graph,geo:geo,story:story,guard:window.__nxGuard,sleep:sleep,tween:tween,count:count,odometer:odometer,type:typeText,array:array,player:player,line:line,barChart:barChart,donut:donut,race:race,ease:EASE,reduced:reduced,emit:post};
})();`;

/**
 * The measuring half of the layout guard: a ~2KB script injected into every
 * script-enabled visual (even ones that never touch `NX`). It finds what only a
 * browser can see (horizontal overflow, fixed-height boxes that cut their content)
 * and repairs it deterministically; see `layoutGuard` for the string-level half.
 */
export const GUARD_RUNTIME = String.raw`(function(){
if(window.__nxGuard)return;
var guardRuns=0;
var NO_GROW=/(^|\s)(nx-scene|nx-sunrise|nx-sunset|nx-aurora|nx-night|nx-race|nx-story-stage|nx-bar-track|nx-race-track|nx-progress|nx-clip|nx-odo|nx-odo-col|nx-slice)(\s|$)/;
function guard(){
  try{
    var root=document.documentElement,cw=root.clientWidth;if(!cw||guardRuns++>6)return;
    var all=document.body?document.body.querySelectorAll("*"):[],n=0,i,e,r,tag;
    if(root.scrollWidth>cw+1){
      for(i=0;i<all.length&&n<40;i++){
        e=all[i];if(e.closest("[data-nx-allow-overflow],.nx-story-stage"))continue;
        r=e.getBoundingClientRect();if(r.right<=cw+1)continue;
        tag=e.tagName;
        if((tag==="TABLE"||tag==="PRE")&&e.parentNode&&!e.parentNode.hasAttribute("data-nx-fixed")){var w=document.createElement("div");w.style.cssText="overflow-x:auto;max-width:100%";w.setAttribute("data-nx-fixed","");e.parentNode.insertBefore(w,e);w.appendChild(e)}
        else{e.style.maxWidth="100%";e.style.minWidth="0";if(/^(IMG|svg|VIDEO|CANVAS)$/i.test(tag))e.style.height="auto";e.setAttribute("data-nx-fixed","")}
        n++;
      }
    }
    for(i=0;i<all.length;i++){
      e=all[i];if(e.hasAttribute("data-nx-clip")||e.closest(".nx-story-stage")||(e.className&&typeof e.className==="string"&&NO_GROW.test(e.className)))continue;
      if(e.scrollHeight>e.clientHeight+3&&e.clientHeight>0&&getComputedStyle(e).overflowY==="hidden"&&!e.closest("[data-nx-clip],.nx-scene,.nx-story-stage,.nx-race")){
        e.style.height="auto";e.style.maxHeight="none";e.setAttribute("data-nx-fixed","");
      }
    }
  }catch(err){}
}
function start(){
  guard();
  try{if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){guardRuns=0;guard()})}catch(e){}
  setTimeout(function(){guardRuns=0;guard()},400);
  try{var t=null,ro=new ResizeObserver(function(){clearTimeout(t);t=setTimeout(function(){guardRuns=0;guard()},140)});ro.observe(document.documentElement)}catch(e){}
}
window.__nxGuard=guard;
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();`;

export const GUARD_RUNTIME_TAG = `<script data-nx-guard>${GUARD_RUNTIME}</script>`;

export const MOTION_RUNTIME_TAG = `<script data-nx-runtime>${MOTION_RUNTIME}</script>`;

/** True when the HTML references the `window.NX` runtime. */
export function usesMotionRuntime(html: string): boolean {
  return /\bNX\.|data-nx-action|data-nx3d|nx-graph/.test(html);
}

/** True when the HTML uses any kit class or the runtime (kit CSS must be injected). */
export function usesMotion(html: string): boolean {
  return html.includes("nx-") || html.includes("data-nx3d") || html.includes("data-nx-quiz") || html.includes("data-nx-math") || usesMotionRuntime(html);
}

/** Names of the animation classes, for tooling and prompt generation. */
export const MOTION_CLASSES = [
  "nx-rise-in",
  "nx-fade-in",
  "nx-pop-in",
  "nx-slide-in",
  "nx-pulse",
  "nx-float",
  "nx-spin",
  "nx-glow",
  "nx-draw",
  "nx-stagger",
] as const;

export type MotionClass = (typeof MOTION_CLASSES)[number];
