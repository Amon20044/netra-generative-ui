/**
 * THE DESIGN INSPECTOR. Injected ONLY into the hidden frames the review loop opens (never into the visible card, so it costs readers nothing).
 *
 * The control runtime's probe answers "does it work?" (errors, overflow, dead controls). This answers "does it look right, in every state?":
 *  1. LINT. Measures the rendered layout the way a designer would look at it: pills stretched across a card, labels that do not line up, text
 *     on top of text, blocks jammed together, items poking out of the card's content edge, cards inside cards, raw JSON shown to a reader,
 *     sliders without a value, text cut off, contrast below WCAG AA, too many type sizes, an empty first state.
 *  2. STATES. Moves every slider to its ends, picks every option, presses the buttons, and checks each state for NaN / undefined, new overlaps,
 *     overflow and script errors: a visual is only right when every state is right.
 *  3. PICTURES. Draws the frame into an image from inside the sandbox (SVG foreignObject), so a model that can see reviews what the reader sees.
 *  4. LAYOUT MAP. A short text description of what is where, for models that cannot see.
 *
 * Findings that CSS alone can fix carry `fix: [selector, declarations]`; the loop tries those first (no model call) and measures the result.
 *
 * Host protocol: `{ nxInspect: { id, bg, exercise, shots, code, quiet } }` -> `{ nxInspection: { id, issues, shots, layout, states, size } }`.
 * Written as a plain string (bundlers wrap functions). Must not use backticks or template placeholders inside.
 */
export const DESIGN_PROBE = `
(function(){
if(window.__nxEyes)return;window.__nxEyes=1;
var errs=[];
window.addEventListener("error",function(e){errs.push(String((e&&e.message)||"error").slice(0,160))});
function q(s,r){return [].slice.call((r||document).querySelectorAll(s))}
function px(v){return parseFloat(v)||0}
function shown(el){for(var e=el;e&&e.nodeType===1;e=e.parentElement){var c=getComputedStyle(e);if(c.display==="none"||c.visibility==="hidden"||+c.opacity<.05)return false}return true}
function own(el){var s="";for(var i=0;i<el.childNodes.length;i++)if(el.childNodes[i].nodeType===3)s+=el.childNodes[i].nodeValue;return s.replace(/\\s+/g," ").trim()}
function rgba(s){var m=/rgba?\\(([^)]+)\\)/.exec(s||"");if(m){var p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(parseFloat);return[p[0],p[1],p[2],p.length>3?p[3]:1]}
 m=/color\\(srgb ([^)]+)\\)/.exec(s||"");if(m){var z=m[1].split(/[ \\/]+/).filter(Boolean).map(parseFloat);return[z[0]*255,z[1]*255,z[2]*255,z.length>3?z[3]:1]}return null}
function over(a,b){var k=a[3];return[a[0]*k+b[0]*(1-k),a[1]*k+b[1]*(1-k),a[2]*k+b[2]*(1-k),1]}
function lum(c){function f(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)}return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])}
function ratio(a,b){var x=lum(a)+.05,y=lum(b)+.05;return x>y?x/y:y/x}
function solid(el,host){var st=[];for(var e=el;e&&e.nodeType===1;e=e.parentElement){var c=getComputedStyle(e);if(/url\\(|gradient/.test(c.backgroundImage))return null;var b=rgba(c.backgroundColor);if(b&&b[3]>0){st.push(b);if(b[3]>.98)break}}var base=host;for(var i=st.length-1;i>=0;i--)base=over(st[i],base);return base}
function surface(el){var c=getComputedStyle(el),b=rgba(c.backgroundColor),w=px(c.borderTopWidth)&&c.borderTopStyle!=="none",bc=rgba(c.borderTopColor);return !!((b&&b[3]>.02)||(w&&bc&&bc[3]>.03))}
function boxed(el){var c=getComputedStyle(el),sides=["Top","Right","Bottom","Left"].filter(function(s){return px(c["border"+s+"Width"])>0&&c["border"+s+"Style"]!=="none"}).length,b=rgba(c.backgroundColor);return sides===4||(b&&b[3]>.03&&px(c.borderTopLeftRadius)>2)}
function name(el){return el.tagName.toLowerCase()+(el.id?"#"+el.id:el.classList&&el.classList.length?"."+[].slice.call(el.classList).filter(function(k){return k.indexOf("nx-")||el.classList.length===1})[0]:"")}
function esc(s){return window.CSS&&CSS.escape?CSS.escape(s):s}
// A selector that survives a re-render: the id, else a class no unlike element shares, else a short path from an id.
function sel(el){
  if(el.id)return "#"+esc(el.id);
  var ks=[].slice.call(el.classList||[]).filter(function(k){return !/^nx-/.test(k)&&!/^(is-|on$|active|selected|open|hot|done)/.test(k)});
  for(var i=0;i<ks.length;i++){var s=el.tagName.toLowerCase()+"."+esc(ks[i]);if(q(s).length<=12)return s}
  var p=el.parentElement;if(!p||p===document.body){return el.tagName.toLowerCase()+":nth-child("+([].indexOf.call(el.parentElement.children,el)+1)+")"}
  return sel(p)+">"+el.tagName.toLowerCase()+":nth-child("+([].indexOf.call(p.children,el)+1)+")";
}
function textRect(el){var r=document.createRange();r.selectNodeContents(el);var b=r.getBoundingClientRect();return b}
function say(s){return "'"+String(s||"").replace(/\\s+/g," ").trim().slice(0,28)+"'"}
var CONTROL="input:not([type=hidden]),select,textarea,button,[role=button],[role=tab],[role=slider],[role=switch]";
var ENGINE=".nx-player,.nx-story-bar,.nx3d,.nx-quiz,.katex,.nx-array";
function leaves(){
  var out=[];q("body *").slice(0,1400).forEach(function(el){
    if(el.closest("script,style,defs,title,option,template")||el.closest(".nx3d,.katex"))return;
    var t=own(el),svg=el.ownerSVGElement,tag=el.tagName.toLowerCase(),ico=(tag==="svg"&&!svg)||tag==="img"||tag==="canvas"||tag==="video",ctl=/^(input|select|textarea|progress|meter)$/.test(tag);
    if(svg&&tag!=="text"&&tag!=="tspan")return;
    if(tag==="text"&&el.querySelector("tspan")&&!t)return;
    if(!t&&!ico&&!ctl)return;if(!shown(el))return;
    var r=t&&!ctl?textRect(el):el.getBoundingClientRect();if(r.width<1||r.height<1)return;
    out.push({el:el,t:t,r:r,ico:ico,ctl:ctl,svg:svg||null,tag:tag});
  });return out;
}
function inter(a,b){var w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);return w>0&&h>0?{w:w,h:h,a:w*h}:null}

function lint(cfg,state){
  var out=[],seen={},host=rgba(cfg.bg)||[33,33,33,1],ls=leaves(),W=document.documentElement.clientWidth,code=!!cfg.code;
  var where=state?" (after "+state+")":"";
  function add(rule,msg,sev,fix,el){var k=rule+(fix?fix[0]:msg);if(seen[k]||out.length>=40)return;if(out.filter(function(i){return i.rule===rule}).length>=3)return;seen[k]=1;var i={rule:rule,severity:sev||"warn",message:msg+where};if(fix)i.fix=fix;if(el)i.at=sel(el);out.push(i)}

  // --- true in every state
  if(document.documentElement.scrollWidth>window.innerWidth+2){var wide=null;q("body *").slice(0,700).forEach(function(e){if(!wide&&e.getBoundingClientRect().right>window.innerWidth+3&&shown(e)&&!e.closest(".nx-scroll-x"))wide=e});
    add("horizontal-overflow","at "+W+"px wide the content is "+(document.documentElement.scrollWidth-window.innerWidth)+"px too wide"+(wide?" ("+name(wide)+")":"")+": it is cut off or scrolls sideways")}
  ls.forEach(function(l){
    if(l.el.closest("pre,code,textarea"))return;
    if(!code&&l.t&&l.t.length<60&&(/(^|[^A-Za-z])(NaN|undefined|Infinity)([^A-Za-z]|$)/.test(l.t)||l.t.indexOf("[object Object]")>=0))add("bad-value","the page shows "+say(l.t)+": a calculation produced no usable value","error",null,l.el);
  });
  for(var i=0;i<ls.length&&i<260;i++)for(var j=i+1;j<ls.length&&j<260;j++){
    var a=ls[i],b=ls[j];if(a.el.contains(b.el)||b.el.contains(a.el))continue;
    if((a.ctl&&b.ico)||(b.ctl&&a.ico))continue; // an icon inside a search box
    if(a.tag==="canvas"||b.tag==="canvas"||a.tag==="img"||b.tag==="img")continue;
    if((a.ico&&a.r.width>120)||(b.ico&&b.r.width>120))continue; // a diagram or chart with labels on it
    if(a.el.closest(".nx-array,.nx-overlay,.nx-layer")||b.el.closest(".nx-array,.nx-overlay,.nx-layer"))continue;
    var x=inter(a.r,b.r);if(!x||x.w<4||x.h<4)continue;
    var small=Math.min(a.r.width*a.r.height,b.r.width*b.r.height);if(x.a<small*.18)continue;
    if(x.h<Math.min(a.r.height,b.r.height)*.3)continue;
    var ba=a.ctl||a.ico,bb=b.ctl||b.ico;
    add("overlap",(a.t?say(a.t):name(a.el))+" is drawn on top of "+(b.t?say(b.t):name(b.el)),ba&&bb?"warn":"error",null,a.el);
  }
  ls.forEach(function(l){if(!l.svg||!l.t)return;var s=l.svg.getBoundingClientRect(),cs=getComputedStyle(l.svg);if(l.r.left<-2||l.r.right>W+2)add("svg-text-cut","the label "+say(l.t)+" in the drawing runs past the edge of the frame","warn",null,l.el);
    else if(cs.overflow==="hidden"&&(l.r.left<s.left-3||l.r.right>s.right+3||l.r.top<s.top-4||l.r.bottom>s.bottom+4))add("svg-text-cut","the label "+say(l.t)+" is cut off by the drawing's edge: widen the viewBox or move it inside","warn",null,l.el)});
  q("body *").slice(0,900).forEach(function(el){
    if(el.ownerSVGElement||el.closest(ENGINE)||/^(pre|textarea|input|select)$/i.test(el.tagName))return;
    var c=getComputedStyle(el);if(!own(el)||!shown(el))return;
    var h=/hidden|clip/.test(c.overflowX)&&el.scrollWidth>el.clientWidth+2,v=/hidden|clip/.test(c.overflowY)&&el.scrollHeight>el.clientHeight+6;
    if(el.clientWidth<2||el.clientHeight<2)return;
    if(h||v)add("truncated","the text "+say(own(el))+" is cut off","warn",[sel(el),"white-space:normal;overflow:visible;text-overflow:clip;height:auto;max-height:none;overflow-wrap:anywhere"],el);
  });
  if(state)return out;

  // --- the resting design
  q("body *").slice(0,900).forEach(function(el){
    if(el.ownerSVGElement||el.closest(ENGINE)||!shown(el))return;
    var c=getComputedStyle(el),r=el.getBoundingClientRect(),t=(el.innerText||"").trim(),tag=el.tagName.toLowerCase();
    // a pill or badge stretched across its container
    if(t&&t.length<=28&&r.height<=48&&r.width>150&&px(c.borderTopLeftRadius)>=r.height/2-1.5&&surface(el)&&!/^(button|input|select|a|summary|label)$/.test(tag)&&!el.getAttribute("role")&&!el.querySelector(CONTROL+",progress,meter,svg[width]")&&!/progress|meter|track|bar/i.test(el.className)){
      var tr=textRect(el);if(tr.width<r.width*.55)add("stretched-pill","the "+say(t)+" badge is stretched to "+Math.round(r.width)+"px for "+Math.round(tr.width)+"px of text: a badge hugs its text","warn",[sel(el),"width:fit-content;justify-self:start;align-self:flex-start"],el);
    }
    // a big card with nothing in it
    if(boxed(el)&&r.width>120&&r.height>80&&!t&&!el.querySelector("svg,canvas,img,video,input,button,select,progress,meter,[style*=background],.nx3d")&&!el.children.length&&!rgba(c.backgroundColor))add("empty-box","an empty "+Math.round(r.width)+"x"+Math.round(r.height)+" box ("+name(el)+")","warn",null,el);
  });
  // raw data shown to a reader who did not ask for code
  if(!code)q("pre,code,textarea,samp,output,div,p").slice(0,400).forEach(function(el){if(!shown(el))return;var t=(el.textContent||"").trim();if(t.length>24&&t.length<4000&&/^[{\\[]\\s*["{\\[]/.test(t)&&/"\\s*:/.test(t)&&!el.querySelector("div,section,pre,script"))add("debug-dump","raw JSON ("+say(t)+") is shown to the reader: it is debugging output, not part of the design. Remove it and the code that fills it, or show those values as labelled rows","warn",null,el)});

  // rows of fields whose labels or controls do not line up
  q("body *").slice(0,700).forEach(function(p){
    if(p.children.length<2||p.closest(ENGINE)||!shown(p))return;
    var kids=[].slice.call(p.children).filter(function(k){var r=k.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(k).position!=="absolute"});
    var f=kids.filter(function(k){return !/^(button|input|select|textarea)$/i.test(k.tagName)&&k.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea")&&q(CONTROL,k).length<=3}).map(function(k){
      var ctl=k.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea"),cr=ctl.getBoundingClientRect(),lab=ls.filter(function(l){return k.contains(l.el)&&l.t&&!l.ctl&&l.r.bottom<=cr.top+4})[0];
      return {k:k,r:k.getBoundingClientRect(),lab:lab,c:cr}});
    for(var i=1;i<f.length;i++){var a=f[i-1],b=f[i];if(!(Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>8))continue;
      if(a.lab&&b.lab){var d=Math.abs(a.lab.r.top-b.lab.r.top);if(d>2.5&&d<40)add("misaligned-fields","the labels "+say(a.lab.t)+" and "+say(b.lab.t)+" sit "+Math.round(d)+"px apart vertically: labels in one row share a baseline","warn",[sel(p),"align-items:start"],p);
        else{var ca=(a.c.top+a.c.bottom)/2,cb=(b.c.top+b.c.bottom)/2,dc=Math.abs(ca-cb);var rng=function(x){var c=x.k.querySelector("input,select,textarea");return c&&c.type==="range"};if(dc>6&&dc<40&&a.c.height<70&&b.c.height<70&&!rng(a)&&!rng(b))add("misaligned-fields","the controls under "+say(a.lab.t)+" and "+say(b.lab.t)+" are "+Math.round(dc)+"px out of line: give every control in the row the same height (min-height:44px) so they share a centre line","warn",null,p)}}
    }
    // like siblings in one row that do not share a top edge
    if(kids.length>=3&&!p.ownerSVGElement&&!p.closest(".nx-array,svg,table")){var sig=function(k){return k.tagName+"."+k.className},same=kids.filter(function(k){return sig(k)===sig(kids[0])});
      if(same.length===kids.length&&kids.length<=8&&kids[0].className){var rs=kids.map(function(k){return k.getBoundingClientRect()}),h0=rs[0].height,row=rs.every(function(r){return Math.abs(r.height-h0)<2&&r.top<rs[0].bottom-4&&r.bottom>rs[0].top+4}),tops=rs.map(function(r){return r.top}),dy=Math.max.apply(null,tops)-Math.min.apply(null,tops);
        if(row&&dy>2.5&&dy<24&&!/transform|translate/.test(p.getAttribute("style")||"")&&getComputedStyle(kids[0]).transform==="none")add("misaligned-row","the items in "+name(p)+" are "+Math.round(dy)+"px out of line with each other","warn",[sel(p),"align-items:start"],p)}}
    // blocks jammed together
    if(!/^(ul|ol|dl|tbody|table|thead|tr|select|svg|label|p|h[1-6])$/i.test(p.tagName)&&!p.closest("svg,table,.nx-array,.nx-flow")){
      for(var n=1;n<kids.length;n++){var u=kids[n-1],w=kids[n],ur=u.getBoundingClientRect(),wr=w.getBoundingClientRect();
        if(u.tagName+u.className===w.tagName+w.className)continue;if(wr.top<ur.bottom-8)continue;
        if(Math.min(ur.right,wr.right)-Math.max(ur.left,wr.left)<40)continue;
        if(Math.max(ur.height,wr.height)<14)continue;
        var gap=wr.top-ur.bottom,su=boxed(u)&&ur.height>8,sw=boxed(w)&&wr.height>8;
        if(!(su||sw))continue;
        // a figure (marker, thumb, icon) hanging out of the upper block counts as its bottom edge
        var low=ur.bottom;ls.forEach(function(l){if(u.contains(l.el)&&l.r.bottom>low)low=l.r.bottom});
        var real=Math.min(gap,wr.top-low);
        var lbl=/^label$/i.test(u.tagName);if(lbl&&real>=3.5)continue;
        if(real<5.5&&gap>-4&&gap<40&&!/(tab|seg|group|join)/i.test(p.className+u.className+w.className))add("cramped","only "+Math.max(0,Math.round(real))+"px between "+name(u)+" and "+name(w)+": "+(lbl?"a label needs 6px":"separate blocks need 12px or more"),"warn",[sel(w),"margin-top:"+Math.round((lbl?6:14)-real)+"px"],w);
      }}
  });

  // items that poke out of the card's content edge
  q("body *").slice(0,700).filter(function(e){return boxed(e)&&e.getBoundingClientRect().width>200&&e.getBoundingClientRect().height>60&&shown(e)&&!e.closest("svg")}).slice(0,14).forEach(function(card){
    var cr=card.getBoundingClientRect(),c=getComputedStyle(card),L=cr.left+px(c.borderLeftWidth)+px(c.paddingLeft),R=cr.right-px(c.borderRightWidth)-px(c.paddingRight);
    if(px(c.paddingLeft)<6)return;
    ls.forEach(function(l){if(!card.contains(l.el)||l.r.width>cr.width*.6||l.svg)return;
      for(var e=l.el.parentElement;e&&e!==card;e=e.parentElement){if(boxed(e)&&e.getBoundingClientRect().width>60)return;if(/auto|scroll/.test(getComputedStyle(e).overflowX))return}
      var dl=L-l.r.left,dr=l.r.right-R;var d=Math.max(dl,dr);
      if(d>4&&d<90)add("content-edge",(l.t?say(l.t):name(l.el.closest("[id],[class]")||l.el))+" pokes "+Math.round(d)+"px out of the content edge of "+name(card)+": a marker travels inside its track, left:calc(var(--v) * (100% - its width)), with no translate past the ends","warn",null,l.el)});
  });

  // cards in cards in cards
  var deepest=0,deepEl=null;q("body *").slice(0,900).forEach(function(el){if(!boxed(el)||el.closest("svg,button,table,"+ENGINE)||el.matches(CONTROL))return;var r=el.getBoundingClientRect();if(r.width<140||r.height<52)return;var d=1;for(var e=el.parentElement;e;e=e.parentElement)if(boxed(e)&&e.getBoundingClientRect().width>140)d++;if(d>deepest){deepest=d;deepEl=el}});
  if(deepest>=3)add("nested-cards","boxes are nested "+deepest+" deep at "+name(deepEl)+": one card, then group inside it with spacing or a hairline, not another box","warn",[sel(deepEl),"border-color:transparent;background:transparent;padding-inline:0"],deepEl);

  // sliders: a value in view; every control named and big enough
  q("input[type=range]").forEach(function(el){if(!shown(el)||el.closest(ENGINE))return;var p=el.parentElement,ok=false;for(var i=0;i<3&&p&&p!==document.body;i++,p=p.parentElement){if(q(CONTROL,p).filter(function(x){return x.type==="range"}).length>1)break;var t=(p.innerText||"").replace(/\\s+/g," ");if(/\\d/.test(t.slice(0,120))){ok=t.length<160;break}}
    if(!ok)add("slider-no-value","the slider "+say(el.getAttribute("aria-label")||el.id)+" shows no current value next to it: add a live readout beside its label","warn",null,el)});
  q(CONTROL).forEach(function(el){if(!shown(el)||el.closest(ENGINE))return;var r=el.getBoundingClientRect(),cs=getComputedStyle(el);if(r.width<1)return;
    var lab=el.getAttribute("aria-label")||el.getAttribute("aria-labelledby")||el.title||el.placeholder||(el.labels&&el.labels.length)||(el.innerText||"").trim()||el.querySelector("svg title,[aria-label],img[alt]");
    if(!lab&&!/^(submit|reset|button)$/.test(el.type||""))add("unnamed-control","a "+(el.type||el.tagName.toLowerCase())+" control has no label (add a <label for> or aria-label)","warn",null,el);
    if(r.height<26&&!/^(checkbox|radio|range|color)$/.test(el.type||"")&&!el.closest("svg")&&!(el.closest("table")))add("small-target","the control "+say(el.innerText||el.id||el.type)+" is only "+Math.round(r.height)+"px tall: make it at least 36px","warn",[sel(el),"min-height:36px"],el)});

  // type and contrast
  var sizes={},weights={},low=[],tiny=0;ls.forEach(function(l){if(!l.t||l.el.closest(ENGINE))return;var c=getComputedStyle(l.el),fs=px(c.fontSize);
    if(!l.svg){sizes[Math.round(fs)]=1;weights[c.fontWeight]=1}
    if(fs<11&&!l.svg)tiny++;
    if(l.el.closest("[disabled],[aria-disabled=true]"))return;
    var bg=l.svg?null:solid(l.el,host),fg=rgba(c.color);if(!bg||!fg||fg[3]<.2)return;
    var alpha=1;for(var e=l.el;e&&e.nodeType===1;e=e.parentElement)alpha*=+getComputedStyle(e).opacity;if(alpha<.35)return;
    var k=ratio(over([fg[0],fg[1],fg[2],fg[3]*alpha],bg),bg),need=fs>=24||(fs>=18.5&&+c.fontWeight>=700)?3:4.5;if(k<need-.05)low.push({l:l,k:k,bg:bg})});
  low.sort(function(a,b){return a.k-b.k}).slice(0,3).forEach(function(x){add(x.k<3?"low-contrast":"contrast-aa",say(x.l.t)+" has contrast "+x.k.toFixed(1)+":1 on its background (needs "+(px(getComputedStyle(x.l.el).fontSize)>=24?"3":"4.5")+":1)","warn",[sel(x.l.el),"color:"+(lum(x.bg)>.4?"#17181a":"#f4f4f2")],x.l.el)});
  if(tiny>2)add("tiny-text",tiny+" pieces of text are smaller than 11px: 12px is the floor");
  var ns=Object.keys(sizes).length;if(ns>7)add("type-chaos",ns+" different font sizes ("+Object.keys(sizes).join(", ")+"): keep to four or five");
  if(Object.keys(weights).length>5)add("type-chaos",Object.keys(weights).length+" font weights: keep to two");

  // left edges that nearly line up
  q("body *").slice(0,500).forEach(function(p){if(p.children.length<3||p.closest("svg,table,"+ENGINE)||!shown(p))return;var c=getComputedStyle(p);if(c.display!=="grid"&&c.display!=="block"&&!(c.display==="flex"&&/column/.test(c.flexDirection)))return;
    var ks=[].slice.call(p.children).filter(function(k){var r=k.getBoundingClientRect(),s=getComputedStyle(k);return r.width>40&&r.height>10&&s.position!=="absolute"&&s.float==="none"&&s.textAlign!=="center"&&s.transform==="none"&&!/(center|end|right)/.test(s.alignSelf+s.justifySelf)&&!/auto/.test(k.style.margin)}).map(function(k){return {k:k,l:k.getBoundingClientRect().left,t:k.getBoundingClientRect().top}});
    if(ks.length<3)return;var m={};ks.forEach(function(x){m[Math.round(x.l)]=(m[Math.round(x.l)]||0)+1});var best=Object.keys(m).sort(function(a,b){return m[b]-m[a]})[0];if(m[best]<ks.length*.6)return;
    ks.forEach(function(x){var d=Math.abs(x.l-best);if(d>=2.5&&d<=10)add("edge-drift",name(x.k)+" starts "+Math.round(d)+"px off the left edge its neighbours share","warn",null,x.k)})});

  // a number and its unit split over two lines ("$20,194 after" / "20 yr")
  ls.forEach(function(l){if(!l.t||l.svg||l.el.closest(ENGINE)||!/[0-9]/.test(l.t)||l.t.length>16)return;var c=getComputedStyle(l.el);if(px(c.fontSize)<24)return;
    var sib=l.el.nextElementSibling;if(!sib||!shown(sib)||!/^inline/.test(getComputedStyle(sib).display))return;var st=(sib.textContent||"").trim();if(!st||st.length>28||px(getComputedStyle(sib).fontSize)>=px(c.fontSize))return;
    var rs=sib.getClientRects(),r=l.el.getBoundingClientRect();if(rs.length>1||(rs[0]&&rs[0].top>r.top+r.height*.6))add("unit-wrap","the unit "+say(st)+" breaks away from "+say(l.t)+" onto another line: keep a number and its unit together (white-space:nowrap; context like 'after 20 years' goes on its own line below)","warn",[sel(l.el.parentElement),"white-space:nowrap"],l.el)});

  // one figure split into two boxes: the label in one, the value in the next
  q("body *").slice(0,600).forEach(function(a){if(!boxed(a)||a.closest(ENGINE+",svg")||!shown(a))return;var b=a.nextElementSibling;if(!b||!boxed(b))return;
    var ta=(a.textContent||"").trim(),tb=(b.textContent||"").trim();if(ta&&tb&&ta.length<=24&&!/[0-9]/.test(ta)&&tb.length<=16&&/[0-9]/.test(tb)&&!a.querySelector(CONTROL)&&!b.querySelector(CONTROL))
      add("split-figure","the label "+say(ta)+" and its value "+say(tb)+" sit in two separate boxes: one figure is one block (label above value, no inner boxes)","warn",[sel(a),"background:transparent;border-color:transparent;padding:0"],a)});

  // a label that floats far from the control it names
  q("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea").slice(0,40).forEach(function(ctl){if(!shown(ctl)||ctl.closest(ENGINE))return;
    var box=ctl.closest("label,.nx-field")||ctl.parentElement;if(!box)return;var cr=ctl.getBoundingClientRect(),top=ctl.type==="range"?cr.top+cr.height/2-4:cr.top;
    var lab=ls.filter(function(l){return l.t&&!l.ctl&&box.contains(l.el)&&!l.el.contains(ctl)&&l.r.bottom<=top+2}).sort(function(a,b){return b.r.bottom-a.r.bottom})[0];if(!lab)return;
    var gap=top-lab.r.bottom;if(gap>20&&gap<120)add("label-gap",Math.round(gap)+"px between the label "+say(lab.t)+" and its control: a label sits 6-8px above what it names","warn",[sel(box),"display:grid;gap:8px;align-content:start"],box)});

  // text controls of different heights or with oversized text
  var tc=q("select,input:not([type]),input[type=text],input[type=number],input[type=email],input[type=search],textarea").filter(function(e){return shown(e)&&!e.closest(ENGINE)});
  if(tc.length>=2){var hs=tc.map(function(e){return e.getBoundingClientRect().height}),mx=Math.max.apply(null,hs),mn=Math.min.apply(null,hs);if(mx-mn>8&&mx<90)add("uneven-controls","text controls range from "+Math.round(mn)+"px to "+Math.round(mx)+"px tall: give them one height (min-height:44px)")}
  tc.forEach(function(e){var f=px(getComputedStyle(e).fontSize);if(f>17&&e.tagName!=="TEXTAREA")add("uneven-controls","the "+e.tagName.toLowerCase()+" uses "+Math.round(f)+"px text, larger than the content around it: controls use the body size (14-15px)","warn",[sel(e),"font-size:inherit"],e)});

  // spacing rhythm: one stack with wildly different gaps between its items
  q("body *").slice(0,600).forEach(function(p){if(p.children.length<4||p.closest("svg,table,"+ENGINE)||!shown(p))return;var c=getComputedStyle(p);if(!(c.display==="flex"&&/column/.test(c.flexDirection))&&c.display!=="block"&&c.display!=="grid")return;
    var ks=[].slice.call(p.children).filter(function(k){var s=getComputedStyle(k);return shown(k)&&s.position!=="absolute"&&k.getBoundingClientRect().height>0}).map(function(k){return k.getBoundingClientRect()});
    if(ks.length<4)return;var gaps=[];for(var i=1;i<ks.length;i++){if(ks[i].top<ks[i-1].bottom-2)return;gaps.push(ks[i].top-ks[i-1].bottom)}
    var sorted=gaps.slice().sort(function(a,b){return a-b}),med=sorted[Math.floor(sorted.length/2)],top=sorted[sorted.length-1];
    if(top>=36&&top>Math.max(8,med)*2.6)add("uneven-rhythm","the gaps between items of "+name(p)+" run from "+Math.round(sorted[0])+"px to "+Math.round(top)+"px: one gap inside a group (12-16px), a larger one only between groups","warn",[sel(p),"display:flex;flex-direction:column;gap:16px"],p)});

  // a legend entry whose colour appears nowhere in the chart
  var drawn=[];q("svg path,svg line,svg rect,svg circle,svg polyline,svg polygon").slice(0,400).forEach(function(e){var s=getComputedStyle(e);[s.stroke,s.fill].forEach(function(v){var k=rgba(v);if(k&&k[3]>.15)drawn.push(k)})});
  q("div,span,i").slice(0,600).forEach(function(e){var r=e.getBoundingClientRect();if(r.width<4||r.height<4||r.height>40||e.closest("svg"))return;var k=rgba(getComputedStyle(e).backgroundColor);if(k&&k[3]>.5&&r.width>=20)drawn.push(k)});
  var near=function(a,b){return Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])<60};
  if(q("svg").some(function(s){return shown(s)&&s.getBoundingClientRect().width>120}))q("span,i,div").slice(0,600).forEach(function(sw){var r=sw.getBoundingClientRect();if(r.width<5||r.width>16||r.height<5||r.height>16||sw.children.length||(sw.textContent||"").trim()||!shown(sw))return;
    var k=rgba(getComputedStyle(sw).backgroundColor);if(!k||k[3]<.5)return;var lab=(sw.parentElement&&sw.parentElement.textContent||"").trim();if(!lab||lab.length>40)return;
    if(!drawn.some(function(d){return d!==k&&near(d,k)}))add("legend-mismatch","the legend lists "+say(lab)+" but nothing in the chart is drawn in its colour: list only the series that are drawn","warn",null,sw)});

  // axis labels that step by odd amounts (0, 10,097, 20,194 instead of 0, 10,000, 20,000)
  var axes={};q("svg text").slice(0,120).forEach(function(t){var v=parseFloat((t.textContent||"").replace(/[^0-9.-]/g,""));if(!isFinite(v)||!shown(t))return;var r=t.getBoundingClientRect(),key="x"+Math.round(r.right/4);(axes[key]=axes[key]||[]).push(v)});
  Object.keys(axes).forEach(function(k){var v=axes[k].filter(function(x,i,a){return a.indexOf(x)===i}).sort(function(a,b){return a-b});if(v.length<3)return;var d=v[1]-v[0];if(d<=0)return;
    for(var i=2;i<v.length;i++)if(Math.abs(v[i]-v[i-1]-d)>d*.01)return;var m=d/Math.pow(10,Math.floor(Math.log(d)/Math.LN10));
    if(![1,2,2.5,5,10].some(function(n){return Math.abs(m-n)<1e-6}))add("odd-ticks","axis labels step by "+d+": use round steps (NX.geo.ticks gives 0, 5,000, 10,000...) and mark the exact value with a dot instead")});

  // a first state with nothing to see
  var big=ls.filter(function(l){return l.t&&px(getComputedStyle(l.el).fontSize)>=18&&/\\d/.test(l.t)&&l.t.length<18}),zero=big.filter(function(l){return /^[^\\d]*0(\\.0+)?\\s*[^\\d]*$/.test(l.t)});
  var atMin=q("input[type=range]").filter(function(e){return shown(e)&&!e.closest(ENGINE)&&+e.value<=+(e.min||0)});
  if(big.length>=2&&atMin.length&&zero.length/big.length>=.4)add("empty-start","it opens with nothing happening ("+zero.length+" of "+big.length+" key numbers are 0 and the slider is at its start): open in a typical, informative state (for example 40% of the way) and draw it on load");
  return out;
}

// what is where, in words
function layout(){
  var W=document.documentElement.clientWidth,rows=leaves().slice(0,90).map(function(l){var c=getComputedStyle(l.el),r=l.r;return (l.ctl?"["+(l.el.type||l.tag)+"="+String(l.el.value).slice(0,16)+"]":l.ico?"<"+name(l.el)+">":"\\""+l.t.slice(0,36)+"\\"")+" x"+Math.round(r.left)+" y"+Math.round(r.top)+" "+Math.round(r.width)+"x"+Math.round(r.height)+(l.t&&!l.svg?" "+Math.round(px(c.fontSize))+"px/"+c.fontWeight:"")});
  var cards=q("body *").slice(0,600).filter(function(e){var r=e.getBoundingClientRect();return boxed(e)&&r.width>120&&r.height>40&&!e.closest("svg")}).slice(0,16).map(function(e){var r=e.getBoundingClientRect();return name(e)+" x"+Math.round(r.left)+" y"+Math.round(r.top)+" "+Math.round(r.width)+"x"+Math.round(r.height)});
  return "frame "+W+"x"+Math.round(document.documentElement.scrollHeight)+"\\nboxes: "+cards.join("; ")+"\\nitems:\\n"+rows.join("\\n");
}

// a picture of the frame, drawn from inside the sandbox
function shoot(cfg){return new Promise(function(res){
  var to=setTimeout(function(){res(null)},5000);
  try{
    var W=document.documentElement.clientWidth,H=Math.min(1800,Math.max(60,document.body.scrollHeight,Math.ceil(document.documentElement.getBoundingClientRect().height)));
    // freeze: what an animation shows right now becomes the element's own style
    var held=[];try{document.getAnimations().forEach(function(a){var t=a.effect&&a.effect.target;if(!t||t.nodeType!==1||a.effect.pseudoElement)return;var ks=a.effect.getKeyframes?a.effect.getKeyframes():[],props={};ks.forEach(function(k){Object.keys(k).forEach(function(p){if(!/^(offset|computedOffset|easing|composite)$/.test(p))props[p]=1})});held.push([t,props])})}catch(e){}
    var src=[document.documentElement].concat(q("*",document.documentElement)),clone=document.documentElement.cloneNode(true),cp=[clone].concat(q("*",clone));
    held.forEach(function(h){var i=src.indexOf(h[0]);if(i<0||!cp[i])return;var c=getComputedStyle(h[0]);Object.keys(h[1]).forEach(function(p){try{cp[i].style[p]=c[p]}catch(e){}})});
    src.forEach(function(s,i){var d=cp[i],t=s.tagName;if(!d)return;
      if(t==="INPUT"){if(s.type==="checkbox"||s.type==="radio"){if(s.checked)d.setAttribute("checked","");else d.removeAttribute("checked")}else d.setAttribute("value",s.value)}
      else if(t==="TEXTAREA")d.textContent=s.value;
      else if(t==="SELECT")[].slice.call(d.options).forEach(function(o,k){if(k===s.selectedIndex)o.setAttribute("selected","");else o.removeAttribute("selected")});
      else if(t==="CANVAS"){try{var im=document.createElement("img");im.src=s.toDataURL();im.setAttribute("style",(s.getAttribute("style")||"")+";width:"+s.clientWidth+"px;height:"+s.clientHeight+"px");im.className=s.className;d.parentNode.replaceChild(im,d)}catch(e){}}
      else if(t==="PROGRESS"||t==="METER")d.setAttribute("value",s.value)});
    q("script,noscript,link,meta,base,iframe,video,audio",clone).forEach(function(e){e.remove()});
    var css="";q("style",clone).forEach(function(e){css+=e.textContent+"\\n";e.remove()});
    // inside an SVG the root is the svg element: the document's root rules must reach our copy of <html>
    css=css.replace(/:root/g,":is(:root,html)");
    css+="*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}html{display:block;width:"+W+"px;background:"+(cfg.bg||"rgb(33,33,33)")+"!important}body{display:block;margin:0}";
    var st=document.createElement("style");st.textContent=css;clone.insertBefore(st,clone.firstChild);
    clone.setAttribute("xmlns","http://www.w3.org/1999/xhtml");
    var xml=new XMLSerializer().serializeToString(clone).replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]/g,"");
    var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject x="0" y="0" width="100%" height="100%">'+xml+'</foreignObject></svg>';
    var img=new Image();
    img.onload=function(){setTimeout(function(){try{
      var k=Math.min(1.5,Math.max(1,cfg.scale||1.25),1400/W),cv=document.createElement("canvas");cv.width=Math.round(W*k);cv.height=Math.round(H*k);var g=cv.getContext("2d");g.fillStyle=cfg.bg||"rgb(33,33,33)";g.fillRect(0,0,cv.width,cv.height);g.drawImage(img,0,0,cv.width,cv.height);
      clearTimeout(to);res(cv.toDataURL("image/jpeg",.82))}catch(e){clearTimeout(to);res(null)}},60)};
    img.onerror=function(){clearTimeout(to);res(null)};
    img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  }catch(e){clearTimeout(to);res(null)}
})}

function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
function fire(el){el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}
function cname(el){var l=el.labels&&el.labels[0];return say(el.getAttribute("aria-label")||(l&&(l.innerText||"").split("\\n")[0])||el.innerText||el.id||el.type)}
// every state a reader can reach in a few moves
function moves(){
  var m=[];
  q("input[type=range]").filter(shown).filter(function(e){return !e.closest(ENGINE)}).slice(0,4).forEach(function(e){var a=+(e.min||0),b=+(e.max||100);[[a,"its lowest"],[b,"its highest"],[a+(b-a)*.62,"the middle"]].forEach(function(v){m.push({d:"moving "+cname(e)+" to "+v[1],f:function(){e.value=String(v[0]);fire(e)}})})});
  q("select").filter(shown).slice(0,3).forEach(function(e){for(var i=0;i<Math.min(5,e.options.length);i++)(function(i){if(i!==e.selectedIndex)m.push({d:"choosing "+say(e.options[i].text),f:function(){e.selectedIndex=i;fire(e)}})})(i)});
  q("input[type=number]").filter(shown).slice(0,3).forEach(function(e){var was=e.value;[["0","0"],["987654","a very large number"],["","nothing"]].forEach(function(v){m.push({d:"entering "+v[1]+" in "+cname(e),f:function(){e.value=v[0];fire(e)}})});m.push({d:"",f:function(){e.value=was;fire(e)}})});
  q("input[type=checkbox],input[type=radio],[role=switch]").filter(shown).slice(0,4).forEach(function(e){m.push({d:"switching "+cname(e),f:function(){e.click()}})});
  q("button,[role=button],[role=tab],summary").filter(shown).filter(function(e){return !e.disabled&&!e.closest(ENGINE)&&!e.closest("a")&&e.getAttribute("data-nx-action")!=="ask"}).slice(0,10).forEach(function(e){m.push({d:"pressing "+cname(e),f:function(){if(document.contains(e)&&!e.disabled)e.click()}})});
  return m.slice(0,26);
}
function settle(){ // finish entrance animations (never infinite ones) so the resting design is what is measured
  try{document.getAnimations().forEach(function(a){try{var t=a.effect&&a.effect.getComputedTiming();if(t&&isFinite(t.endTime))a.finish()}catch(e){}})}catch(e){}
}
function run(cfg,src){
  var issues=[],shots=[],n=0,keys={};
  function take(list){list.forEach(function(i){var k=i.rule+"|"+(i.at||i.message.replace(/ \\(after .*$/,""));if(keys[k]||issues.length>=40)return;keys[k]=1;issues.push(i)})}
  wait(cfg.settle||900).then(function(){settle();return wait(120)}).then(function(){
    errs.slice(0,1).forEach(function(e){issues.push({rule:"runtime-error",severity:"error",message:"JavaScript error while running: "+e})});
    take(lint(cfg,""));
    return cfg.shots?shoot(cfg):null;
  }).then(function(p){if(p)shots.push({what:"as it opens ("+document.documentElement.clientWidth+"px wide)",src:p});
    if(!cfg.exercise)return;
    var list=moves(),e0=errs.length,chain=Promise.resolve();
    list.forEach(function(m){chain=chain.then(function(){
      try{m.f()}catch(e){errs.push(String(e&&e.message||e).slice(0,140))}
      return wait(130).then(function(){n++;settle();if(m.d){if(errs.length>e0){issues.push({rule:"runtime-error",severity:"error",message:"JavaScript error after "+m.d+": "+errs[errs.length-1]});e0=errs.length}take(lint(cfg,m.d))}})})});
    return chain.then(function(){return n&&cfg.shots?wait(200).then(function(){settle();return shoot(cfg)}).then(function(p){if(p)shots.push({what:"after using its controls",src:p})}):null});
  }).catch(function(e){if(window.console)console.warn("nxInspect",e)}).then(function(){
    var t="";try{t=layout()}catch(e){}
    var txt=(document.body.innerText||"").replace(/\\s+/g," ").trim();
    try{src.postMessage({nxInspection:{id:cfg.id,issues:issues,shots:shots,layout:t.slice(0,7000),states:n,size:[document.documentElement.clientWidth,document.documentElement.scrollHeight],text:txt.slice(0,4000),controls:q(CONTROL).filter(shown).length,graphics:q("svg:not(.nx-icon svg),canvas,table,img").filter(shown).length}},"*")}catch(e){}
  });
}
window.addEventListener("message",function(e){var d=e.data;if(d&&typeof d==="object"&&d.nxInspect)run(d.nxInspect,e.source||window.parent)});
})();
`;

export const DESIGN_PROBE_TAG = `<script data-nx-inspect>${DESIGN_PROBE}</script>`;
