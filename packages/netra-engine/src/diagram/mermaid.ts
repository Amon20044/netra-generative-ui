/**
 * Diagrams: UML, ER, flowcharts, sequence, class, state, gantt, mindmap, timeline, journey, git, quadrant, sankey, C4, architecture...
 *
 * The writer emits Mermaid source inside `<pre class="nx-diagram" data-title="...">`, and the frame renders it with Mermaid (pinned,
 * trusted CDN, ESM build: only the diagram types used are downloaded) under a theme built from the host tokens, so every diagram
 * matches the page in dark and light. On top of Mermaid: Lucide and brand-logo icons (`lucide:server`, `logos:postgresql`), the
 * kit's tone classes (`:::accent`, `:::blue`, `:::good`...), an entrance (edges draw in, nodes fade in order), hover that lights a
 * node's connections, a fit / actual-size toggle for wide diagrams, and `NX.diagram(el).highlight([...])` for stories.
 *
 * Never blank: before the script runs (while streaming, or without scripts) the source shows as a quiet building card. A syntax
 * error is repaired where it is mechanical (unquoted labels with brackets), else shown as a tidy card and reported to the
 * in-frame tester as a runtime error, so the review loop can fix the source.
 */
import { isTrustedModuleUrl } from "../constants/trustedCdnHosts.js";

export const MERMAID_VERSION = "12.3.0";
export const MERMAID_ELK_VERSION = "1.0.2";
export const LUCIDE_ICONS_VERSION = "1.2.155";
export const LOGOS_ICONS_VERSION = "1.2.20";

let cdn = "https://cdn.jsdelivr.net/npm";
let version = MERMAID_VERSION;

/** Point diagrams at another pinned Mermaid build (a mirror, or a newer version). Untrusted hosts and floating versions are ignored. */
export function configureDiagrams(options: { version?: string; cdn?: string }): void {
  const v = options.version ?? version, c = (options.cdn ?? cdn).replace(/\/$/, "");
  if (/^\d+\.\d+\.\d+$/.test(v) && isTrustedModuleUrl(`${c}/mermaid@${v}/dist/mermaid.esm.min.mjs`)) { version = v; cdn = c; }
}

const DIAGRAM_TAG = /<(pre|div|figure)\b([^>]*\bclass\s*=\s*["'][^"']*\bnx-diagram\b[^"']*["'][^>]*)>([\s\S]*?)<\/\1\s*>/gi;

/** True when the HTML has at least one diagram block. */
export function usesDiagram(html: string): boolean {
  return /class\s*=\s*["'][^"']*\bnx-diagram\b/i.test(html);
}

/**
 * Mermaid source is text, but it is full of `<` and `>` (`<|--`, `<<interface>>`, `A<-->B`, `<br>`), which an HTML parser or sanitizer
 * would read as tags and drop. Escape the inside of every diagram block before the HTML is parsed; the renderer reads it back as text.
 * Entities that are already escaped stay as they are.
 */
export function protectDiagramSource(html: string): string {
  if (!usesDiagram(html)) return html;
  const escape = (body: string) => body
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const closed = html.replace(DIAGRAM_TAG, (_m, tag: string, attrs: string, body: string) => `<${tag}${attrs}>${escape(body)}</${tag}>`);
  // Still streaming: a block that is open at the end of the text is escaped too, so a half-written diagram never turns into tags.
  const open = /<(pre|div|figure)\b([^>]*\bclass\s*=\s*["'][^"']*\bnx-diagram\b[^"']*["'][^>]*)>((?:(?!<\/\1\s*>)[\s\S])*)$/i.exec(closed);
  return open ? `${closed.slice(0, open.index)}<${open[1]}${open[2]}>${escape(open[3]!)}` : closed;
}

/** Styles for the diagram card (loading state, header, canvas, error), on the kit's tokens. */
export const DIAGRAM_CSS = `:where(.nx-diagram){display:block;position:relative;margin:0;box-sizing:border-box;max-width:100%;border:1px solid var(--nx-border,rgba(255,255,255,.12));border-radius:var(--nx-r-tile,22px);background:color-mix(in srgb,var(--nx-fg,#ececec) 2.5%,transparent);padding:0;overflow:hidden;font-family:var(--nx-font,ui-sans-serif,system-ui,sans-serif);white-space:normal}
:where(.nx-diagram:not([data-nx-done])){min-height:168px;padding:44px 18px 18px;font:11.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;color:color-mix(in srgb,var(--nx-fg,#ececec) 34%,transparent);white-space:pre;overflow:hidden;max-height:240px;-webkit-mask-image:linear-gradient(#000 55%,transparent);mask-image:linear-gradient(#000 55%,transparent)}
:where(.nx-diagram:not([data-nx-done]))::before{content:"Drawing diagram";position:absolute;left:18px;top:16px;font:600 11px/1 var(--nx-font,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--nx-muted,#a3a3a3)}
:where(.nx-diagram:not([data-nx-done]))::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,var(--nx-primary,#d97757),transparent);background-size:40% 100%;background-repeat:no-repeat;animation:nx-dg-scan 1.4s ease-in-out infinite}
@keyframes nx-dg-scan{from{background-position:-40% 0}to{background-position:140% 0}}
:where(.nx-dg-head){display:flex;align-items:center;gap:10px;padding:12px 14px 0 16px;min-height:28px}
:where(.nx-dg-ico){display:grid;place-items:center;width:28px;height:28px;flex:none;border-radius:9px;color:var(--nx-primary,#d97757);background:color-mix(in srgb,var(--nx-primary,#d97757) 14%,transparent)}
:where(.nx-dg-ico svg){width:15px;height:15px}
:where(.nx-dg-title){flex:1;min-width:0;font-weight:600;font-size:14px;line-height:1.25;color:var(--nx-fg,#ececec);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:where(.nx-dg-kind){flex:none;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--nx-muted,#a3a3a3);padding:4px 9px;border-radius:999px;border:1px solid var(--nx-border,rgba(255,255,255,.12))}
:where(.nx-dg-btn){flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:999px;border:1px solid var(--nx-border,rgba(255,255,255,.12));background:transparent;color:var(--nx-muted,#a3a3a3);cursor:pointer;padding:0}
:where(.nx-dg-btn:hover){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#ececec) 6%,transparent)}
:where(.nx-dg-btn svg){width:14px;height:14px}
:where(.nx-dg-canvas){overflow-x:auto;overflow-y:hidden;padding:14px 16px 18px;scrollbar-width:thin;text-align:center}
:where(.nx-dg-canvas[data-fade="r"]){-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 48px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 48px),transparent)}
:where(.nx-dg-canvas[data-fade="l"]){-webkit-mask-image:linear-gradient(90deg,transparent,#000 48px);mask-image:linear-gradient(90deg,transparent,#000 48px)}
:where(.nx-dg-canvas[data-fade="lr"]){-webkit-mask-image:linear-gradient(90deg,transparent,#000 48px,#000 calc(100% - 48px),transparent);mask-image:linear-gradient(90deg,transparent,#000 48px,#000 calc(100% - 48px),transparent)}
:where(.nx-dg-canvas>svg){display:inline-block;max-width:none;height:auto;vertical-align:top}
:where(.nx-dg-note){padding:0 16px 14px;font-size:12px;color:var(--nx-muted,#a3a3a3)}
:where(.nx-diagram[data-state=error] .nx-dg-canvas){text-align:left}
:where(.nx-dg-err){font-size:13px;color:var(--nx-fg,#ececec);margin:0 0 8px}
:where(.nx-dg-src){margin:0;font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--nx-muted,#a3a3a3);white-space:pre;max-height:180px;overflow:auto}
:where(.nx-diagram .nx-dg-in){opacity:0;animation:nx-dg-fade .5s cubic-bezier(.2,.7,.2,1) forwards}
@keyframes nx-dg-fade{to{opacity:1}}
:where(.nx-diagram svg .node,.nx-diagram svg .actor,.nx-diagram svg [id^=entity-],.nx-diagram svg .classGroup){transition:opacity .25s,filter .25s}
:where(.nx-diagram svg .nx-dg-dim){opacity:.28}
:where(.nx-diagram svg .nx-dg-on){filter:drop-shadow(0 0 6px color-mix(in srgb,var(--nx-primary,#d97757) 55%,transparent))}
:where(.nx-diagram svg path.nx-dg-on){stroke:var(--nx-primary,#d97757)!important}
:where(.nx-diagram svg g.node rect.basic,.nx-diagram svg g.node rect.label-container,.nx-diagram svg rect.actor,.nx-diagram svg g.statediagram-state rect.basic,.nx-diagram svg .labelBox){rx:10px;ry:10px}
:where(.nx-diagram svg .note){rx:8px;ry:8px}
:where(.nx-diagram svg marker circle,.nx-diagram svg [id$=sequencenumber] circle){fill:var(--nx-primary,#d97757)!important;stroke:none!important}
:where(.nx-diagram svg text.sequenceNumber){fill:#1b1b1b!important;font-weight:700}
:where(.nx-diagram svg .edgeLabel,.nx-diagram svg .edgeLabel p,.nx-diagram svg .labelBkg){background-color:var(--nx-bg,#212121)!important;color:var(--nx-muted,#a3a3a3)}
:where(.nx-diagram svg .edgeLabel rect){fill:var(--nx-bg,#212121)!important;opacity:1}
@media (prefers-reduced-motion:reduce){:where(.nx-diagram .nx-dg-in){animation:none;opacity:1}:where(.nx-diagram:not([data-nx-done]))::after{animation:none}}`;

/**
 * The in-frame renderer (an ES module: it imports Mermaid from the pinned CDN build). Plain JS in a string; no backticks inside.
 */
const RUNTIME = String.raw`
var CDN=__CDN__,V=__V__,ELK=__ELK__,LUCIDE=__LUCIDE__,LOGOS=__LOGOS__;
var reduced=false;try{reduced=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
var KINDS=[[/^(flowchart|graph)\b/,"Flowchart","flow"],[/^sequenceDiagram/,"Sequence","seq"],[/^classDiagram/,"Class diagram","cls"],[/^erDiagram/,"ER diagram","db"],[/^stateDiagram/,"State machine","state"],[/^gantt/,"Gantt","cal"],[/^pie/,"Pie","pie"],[/^mindmap/,"Mind map","mind"],[/^timeline/,"Timeline","cal"],[/^journey/,"User journey","flow"],[/^gitGraph/,"Git graph","git"],[/^quadrantChart/,"Quadrant","chart"],[/^xychart/,"Chart","chart"],[/^sankey/,"Sankey","flow"],[/^C4/,"C4 model","arch"],[/^architecture/,"Architecture","arch"],[/^block/,"Block diagram","arch"],[/^requirementDiagram/,"Requirements","cls"],[/^kanban/,"Kanban","cls"],[/^packet/,"Packet","db"],[/^radar/,"Radar","chart"],[/^treemap/,"Treemap","chart"]];
var ICONS={flow:'<path d="M6 3v6M6 15v6M18 9v6"/><rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M9 12h3a3 3 0 0 0 3-3M12 12a3 3 0 0 1 3 3"/>',seq:'<path d="M5 3v18M19 3v18"/><path d="M5 8h11l-2-2M19 14H8l2 2"/>',cls:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16"/>',db:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',state:'<circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M9 6h4a5 5 0 0 1 5 5v4"/><path d="m15 13 3 2 3-2"/>',cal:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 14h6M7 17h9"/>',pie:'<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',mind:'<circle cx="12" cy="12" r="3"/><circle cx="4" cy="5" r="2"/><circle cx="20" cy="5" r="2"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="19" r="2"/><path d="m6 6 4 4M18 6l-4 4M6 18l4-4M18 18l-4-4"/>',git:'<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 7.5v9M18 11.5c0 4-6 3-11 6"/>',chart:'<path d="M3 3v18h18"/><path d="m7 15 4-5 4 3 5-7"/>',arch:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="8.5" y="14" width="7" height="7" rx="1.5"/><path d="M6.5 10v2h11v-2M12 12v2"/>'};
var EXPAND='<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',SHRINK='<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>';
function svgIcon(p){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+"</svg>"}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}

/* Colours: every token resolved to a solid sRGB colour over the page background (Mermaid's colour maths needs plain hex). */
var cv=document.createElement("canvas");cv.width=cv.height=1;var cx=cv.getContext("2d",{willReadFrequently:true});
function css(expr){var i=document.createElement("i");i.style.cssText="position:absolute;visibility:hidden;color:"+expr;document.body.appendChild(i);var c=getComputedStyle(i).color;i.remove();return c}
function hex(r,g,b){return "#"+[r,g,b].map(function(n){return ("0"+Math.round(n).toString(16)).slice(-2)}).join("")}
function solid(expr,under){cx.clearRect(0,0,1,1);if(under){cx.fillStyle=under;cx.fillRect(0,0,1,1)}cx.fillStyle="#000";cx.fillStyle=css(expr);cx.fillRect(0,0,1,1);var d=cx.getImageData(0,0,1,1).data;return d[3]<8?null:hex(d[0],d[1],d[2])}
function lum(h){var n=parseInt(h.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255;return .2126*r+.7152*g+.0722*b}
function mix(a,b,t){var x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16);return hex((x>>16&255)*(1-t)+(y>>16&255)*t,(x>>8&255)*(1-t)+(y>>8&255)*t,(x&255)*(1-t)+(y&255)*t)}
function palette(){
  var bg=solid("var(--nx-bg)")||solid(getComputedStyle(document.body).backgroundColor)||null;
  var fg0=solid("var(--nx-fg)","#808080")||"#ececec";
  if(!bg)bg=lum(fg0)>.5?"#212121":"#ffffff";
  var dark=lum(bg)<.5,fg=solid("var(--nx-fg)",bg)||(dark?"#ececec":"#1d1d1f");
  var P=solid("var(--nx-primary)",bg)||"#d97757",A=solid("var(--nx-accent)",bg)||"#6a9bcc",G=solid("var(--nx-good)",bg)||"#7cc08a",W=solid("var(--nx-warn)",bg)||"#e3b341",B=solid("var(--nx-bad)",bg)||"#f08a80";
  var font=getComputedStyle(document.body).fontFamily||"ui-sans-serif, system-ui, sans-serif";
  var series=[P,A,G,W,"#b48ee0","#5fb7b0",B,"#8fa6c4","#d99a5e","#c784b8","#9cc46a","#7aa0e0"];
  return {bg:bg,fg:fg,dark:dark,P:P,A:A,G:G,W:W,B:B,font:font,series:series,m:function(c,t){return mix(bg,c,t)}};
}
function themeVars(c){
  var f=function(t){return c.m(c.fg,t)},sur=f(.075),sur2=f(.12),bd=f(.22),line=f(.5),muted=f(.66),onP=lum(c.P)>.45?"#1b1b1b":"#ffffff";
  var v={darkMode:c.dark,background:c.bg,fontFamily:c.font,fontSize:"14px",textColor:c.fg,titleColor:c.fg,
    primaryColor:sur,primaryTextColor:c.fg,primaryBorderColor:bd,secondaryColor:c.m(c.A,.2),secondaryTextColor:c.fg,secondaryBorderColor:c.m(c.A,.55),
    tertiaryColor:c.m(c.P,.16),tertiaryTextColor:c.fg,tertiaryBorderColor:c.m(c.P,.5),mainBkg:sur,nodeBorder:bd,nodeTextColor:c.fg,
    lineColor:line,defaultLinkColor:line,edgeLabelBackground:c.bg,clusterBkg:f(.03),clusterBorder:bd,
    actorBkg:sur,actorBorder:bd,actorTextColor:c.fg,actorLineColor:f(.28),signalColor:c.fg,signalTextColor:c.fg,labelBoxBkgColor:sur2,labelBoxBorderColor:bd,labelTextColor:c.fg,loopTextColor:c.fg,
    noteBkgColor:c.m(c.W,.14),noteTextColor:c.fg,noteBorderColor:c.m(c.W,.5),activationBkgColor:c.m(c.P,.24),activationBorderColor:c.P,sequenceNumberColor:onP,
    classText:c.fg,attributeBackgroundColorOdd:f(.04),attributeBackgroundColorEven:f(.08),rowOdd:f(.04),rowEven:f(.08),relationColor:line,relationLabelColor:c.fg,relationLabelBackground:c.bg,
    labelColor:c.fg,altBackground:f(.05),compositeBackground:f(.03),compositeTitleBackground:sur2,compositeBorder:bd,innerEndBackground:c.fg,specialStateColor:c.fg,stateLabelColor:c.fg,stateBkg:sur,transitionColor:line,transitionLabelColor:muted,
    sectionBkgColor:f(.04),altSectionBkgColor:"transparent",sectionBkgColor2:f(.04),gridColor:bd,taskBkgColor:c.m(c.P,.55),taskBorderColor:c.P,taskTextColor:c.fg,taskTextLightColor:c.fg,taskTextOutsideColor:c.fg,taskTextDarkColor:c.fg,
    activeTaskBkgColor:c.m(c.A,.55),activeTaskBorderColor:c.A,doneTaskBkgColor:f(.22),doneTaskBorderColor:f(.35),critBkgColor:c.m(c.B,.6),critBorderColor:c.B,todayLineColor:c.P,
    pieStrokeColor:c.bg,pieStrokeWidth:"2px",pieOuterStrokeWidth:"0px",pieTitleTextColor:c.fg,pieSectionTextColor:"#1b1b1b",pieLegendTextColor:c.fg,pieOpacity:"1",
    quadrant1Fill:c.m(c.G,.12),quadrant2Fill:c.m(c.A,.12),quadrant3Fill:f(.05),quadrant4Fill:c.m(c.W,.12),quadrant1TextFill:c.fg,quadrant2TextFill:c.fg,quadrant3TextFill:c.fg,quadrant4TextFill:c.fg,quadrantPointFill:c.P,quadrantPointTextFill:c.fg,quadrantXAxisTextFill:muted,quadrantYAxisTextFill:muted,quadrantInternalBorderStrokeFill:bd,quadrantExternalBorderStrokeFill:bd,quadrantTitleFill:c.fg,
    xyChart:{backgroundColor:"transparent",titleColor:c.fg,xAxisLabelColor:muted,xAxisTitleColor:muted,xAxisTickColor:bd,xAxisLineColor:bd,yAxisLabelColor:muted,yAxisTitleColor:muted,yAxisTickColor:bd,yAxisLineColor:bd,plotColorPalette:c.series.join(",")},
    radar:{axisColor:bd,graticuleColor:bd,curveOpacity:.3}};
  c.series.forEach(function(s,i){v["pie"+(i+1)]=s;v["git"+i]=s;v["gitBranchLabel"+i]=lum(s)>.45?"#1b1b1b":"#ffffff";v["cScale"+i]=c.m(s,.3);v["cScaleLabel"+i]=c.fg;v["cScaleInv"+i]=s});
  v.gitInv0=c.fg;v.commitLabelColor=c.fg;v.commitLabelBackground=sur2;v.tagLabelColor=c.fg;v.tagLabelBackground=sur2;v.tagLabelBorder=bd;
  return v;
}
function toneDefs(c){var o={},onFill=function(s){return lum(s)>.45?"#1b1b1b":"#ffffff"};
  [["accent",c.P],["primary",c.P],["blue",c.A],["info",c.A],["good",c.G],["green",c.G],["warn",c.W],["amber",c.W],["bad",c.B],["red",c.B]].forEach(function(t){o[t[0]]="fill:"+c.m(t[1],.2)+",stroke:"+t[1]+",color:"+c.fg+",stroke-width:1.5px"});
  o.solid="fill:"+c.P+",stroke:"+c.P+",color:"+onFill(c.P);o.muted="fill:transparent,stroke:"+c.m(c.fg,.25)+",color:"+c.m(c.fg,.66)+",stroke-dasharray:4 3";return o}

/* Source: dedent, drop code fences, find the kind, add tone classes the source uses, quote labels with brackets in them. */
function clean(src){src=String(src||"").replace(/\r/g,"").replace(/^\s*\x60\x60\x60\s*(mermaid)?\s*\n?/i,"").replace(/\n?\s*\x60\x60\x60\s*$/,"");
  var lines=src.split("\n");while(lines.length&&!lines[0].trim())lines.shift();while(lines.length&&!lines[lines.length-1].trim())lines.pop();
  var ind=Math.min.apply(null,lines.filter(function(l){return l.trim()}).map(function(l){return l.match(/^\s*/)[0].length}).concat([99]));return lines.map(function(l){return l.slice(ind===99?0:ind)}).join("\n")}
function head(src){var body=src.replace(/^---\n[\s\S]*?\n---\n?/,"");var l=body.split("\n").map(function(x){return x.trim()}).filter(function(x){return x&&!/^%%/.test(x)})[0]||"";return l}
function kindOf(first){for(var i=0;i<KINDS.length;i++)if(KINDS[i][0].test(first))return KINDS[i];return [null,"Diagram","flow"]}
function withTones(src,first,defs){if(!/^(flowchart|graph|stateDiagram)/.test(first))return src;var add=[];Object.keys(defs).forEach(function(k){var used=new RegExp("(:::"+k+"\\b)|(^\\s*class\\s+[^\\n]*\\s"+k+"\\s*;?\\s*$)","m").test(src);if(used&&!new RegExp("classDef\\s+"+k+"\\b").test(src))add.push("  classDef "+k+" "+defs[k])});return add.length?src+"\n"+add.join("\n"):src}
var PAIRS=[["[[","]]"],["[(",")]"],["([","])"],["((","))"],["{{","}}"],["[","]"],["(",")"],["{","}"]];
function rx(t){return t.replace(/[[\](){}]/g,"\\$&")}
function quoteLabels(src,first){if(!/^(flowchart|graph)/.test(first))return src;
  PAIRS.forEach(function(pr){src=src.replace(new RegExp("(^|[\\s;&>|-])([A-Za-z_][\\w-]*)"+rx(pr[0])+"([^\\n\"]*?)"+rx(pr[1])+"(?=\\s|;|$|:::|&|-)","gm"),function(m,pre,id,t){if(!/[()[\]{}<>;#&|]/.test(t)||/^".*"$/.test(t)||/^[[({\/\\]/.test(t))return m;return pre+id+pr[0]+'"'+t.replace(/"/g,"#quot;")+'"'+pr[1]})});return src}
function nodesOf(src){var s=new Set();src.replace(/(?:^|[\s;&>-])([A-Za-z][\w-]*)\s*(?:\[|\(|\{|>)/gm,function(m,id){s.add(id);return m});return s.size}

var mm=null,elk=null,packs=false,seq=0;
function load(){if(!mm)mm=import(CDN+"/mermaid@"+V+"/dist/mermaid.esm.min.mjs").then(function(m){return m.default||m});return mm}
function loadElk(m){if(!elk)elk=import(CDN+"/@mermaid-js/layout-elk@"+ELK+"/dist/mermaid-layout-elk.esm.min.mjs").then(function(x){m.registerLayoutLoaders(x.default||x);return true}).catch(function(){return false});return elk}
function iconPacks(m){if(packs||!m.registerIconPacks)return;packs=true;var j=function(p,v){return function(){return fetch(CDN+"/@iconify-json/"+p+"@"+v+"/icons.json").then(function(r){return r.json()})}};
  m.registerIconPacks([{name:"lucide",loader:j("lucide",LUCIDE)},{name:"logos",loader:j("logos",LOGOS)}])}

function report(msg){try{window.dispatchEvent(new ErrorEvent("error",{message:"Diagram: "+msg}))}catch(e){}}

function bound(svg){try{var vb=svg.viewBox&&svg.viewBox.baseVal;if(!vb||!vb.width)return;var ls=[].slice.call(svg.querySelectorAll("line.actor-line"));ls.forEach(function(l){l.style.display="none"});var b=svg.getBBox();ls.forEach(function(l){l.style.display=""});if(!b.width||!b.height)return;
  var bt=b.y+b.height+14;ls.forEach(function(l){if(+l.getAttribute("y2")>bt-6)l.setAttribute("y2",bt-6)});
  var x=Math.min(vb.x,b.x-10),y=Math.min(vb.y,b.y-10),r=Math.max(vb.x+vb.width,b.x+b.width+10),bo=ls.length?bt:Math.max(vb.y+vb.height,bt);svg.setAttribute("viewBox",[x,y,r-x,bo-y].map(function(n){return Math.round(n*10)/10}).join(" "))}catch(e){}}
function edges(can){var o=can.scrollWidth-can.clientWidth>2,l=o&&can.scrollLeft>2,r=o&&can.scrollLeft<can.scrollWidth-can.clientWidth-2;can.setAttribute("data-fade",(l?"l":"")+(r?"r":""))}
function fit(el,actual){var svg=el.querySelector(".nx-dg-canvas>svg");if(!svg)return;var vb=svg.viewBox&&svg.viewBox.baseVal,w=vb&&vb.width||svg.getBBox().width,h=vb&&vb.height||svg.getBBox().height;if(!w||!h)return;
  var can=el.querySelector(".nx-dg-canvas"),cw=Math.max(200,can.clientWidth-32),min=Math.min(1,10.5/14),wide=w*min>cw+2,s=Math.max(min,Math.min(1,cw/w));if(actual)s=wide?cw/w:1;
  svg.style.width=Math.round(w*s)+"px";svg.style.height=Math.round(h*s)+"px";svg.removeAttribute("width");svg.removeAttribute("height");
  edges(can);var btn=el.querySelector(".nx-dg-btn");if(btn){btn.hidden=!(w>cw+2);var small=wide?!actual:actual;btn.innerHTML=svgIcon(small?SHRINK:EXPAND);btn.setAttribute("aria-label",wide?(actual?"Readable size":"Show the whole diagram"):(actual?"Fit to width":"Actual size"))}}

function idOfNode(n){var d=n.getAttribute("data-id");if(d)return d;var m=/^(?:[\w-]*?-)?flowchart-(.+)-\d+$/.exec(n.id||"")||/^state-(.+)-\d+$/.exec(n.id||"")||/^(?:entity|classId)-(.+?)(?:-\d+)?$/.exec(n.id||"");return m?m[1]:n.id||""}
function wire(el){var svg=el.querySelector(".nx-dg-canvas>svg");if(!svg)return;
  var nodes=[].slice.call(svg.querySelectorAll("g.node,g.actor,g[id^=entity-],g.classGroup,g.statediagram-state"));
  var edges=[].slice.call(svg.querySelectorAll("path.flowchart-link,.edgePaths path,path.relation,path.transition,line.messageLine0,line.messageLine1,path.messageLine0,path.messageLine1,path.relationshipLine,.er.relationshipLine"));
  if(!reduced){var order=nodes.slice().sort(function(a,b){var x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return (x.top-y.top)||(x.left-y.left)});
    order.forEach(function(n,i){n.classList.add("nx-dg-in");n.style.animationDelay=Math.min(1100,60+i*55)+"ms"});
    [].slice.call(svg.querySelectorAll(".edgeLabels .edgeLabel,.messageText,.labelBox,.loopText,.note,.noteText,.sequenceNumber,.edgeLabel")).forEach(function(n){n.classList.add("nx-dg-in");n.style.animationDelay=Math.min(1400,420+Math.random()*500)+"ms"});
    edges.forEach(function(p,i){var dash=getComputedStyle(p).strokeDasharray;var len=0;try{len=p.getTotalLength?p.getTotalLength():0}catch(e){}
      if(!len||(dash&&dash!=="none"&&dash!=="0")){p.classList.add("nx-dg-in");p.style.animationDelay=Math.min(1300,260+i*45)+"ms";return}
      p.style.strokeDasharray=len+" "+len;p.style.strokeDashoffset=len;p.style.transition="stroke-dashoffset .7s cubic-bezier(.3,.6,.2,1) "+Math.min(1300,240+i*45)+"ms";
      requestAnimationFrame(function(){requestAnimationFrame(function(){p.style.strokeDashoffset="0"})});
      setTimeout(function(){p.style.strokeDasharray="";p.style.strokeDashoffset="";p.style.transition=""},2400)})}
  var ids={};nodes.forEach(function(n){ids[idOfNode(n)]=n});
  var linked=function(id){return edges.filter(function(e){var c=" "+(e.getAttribute("class")||"")+" ";return c.indexOf(" LS-"+id+" ")>=0||c.indexOf(" LE-"+id+" ")>=0||e.getAttribute("data-start")===id||e.getAttribute("data-end")===id})};
  var api={el:el,nodes:Object.keys(ids),highlight:function(list){var on={};(list?[].concat(list):[]).forEach(function(i){on[i]=1});var any=list&&list.length,lit=[];
    Object.keys(ids).forEach(function(i){ids[i].classList.toggle("nx-dg-on",!!on[i]);ids[i].classList.toggle("nx-dg-dim",!!any&&!on[i]);if(on[i])lit=lit.concat(linked(i))});
    edges.forEach(function(e){var hit=lit.indexOf(e)>=0;e.classList.toggle("nx-dg-on",hit&&Object.keys(on).length>0);e.classList.toggle("nx-dg-dim",!!any&&!hit)})}};
  el.__nxd=api;
  if(edges.some(function(e){return /\bLS-/.test(e.getAttribute("class")||"")||e.hasAttribute("data-start")}))nodes.forEach(function(n){var id=idOfNode(n);
    n.addEventListener("mouseenter",function(){if(!el.__story)api.highlight([id].concat(linked(id).map(function(e){var c=e.getAttribute("class")||"",a=/\bLS-(\S+)/.exec(c),b=/\bLE-(\S+)/.exec(c);return a&&a[1]===id?(b&&b[1]):(a&&a[1])}).filter(Boolean)))});
    n.addEventListener("mouseleave",function(){if(!el.__story)api.highlight([])})});
}

function render(el,c){if(el.__nxBusy||el.hasAttribute("data-nx-done"))return;el.__nxBusy=true;
  var raw=clean(el.__nxSrc!=null?el.__nxSrc:el.textContent);el.__nxSrc=raw;var first=head(raw),k=kindOf(first),title=el.getAttribute("data-title")||"";
  var src=quoteLabels(withTones(raw,first,toneDefs(c)),first);
  if(/^gantt/.test(first)&&!/^\s*axisFormat\b/m.test(src))src=src.replace(/^(\s*gantt[^\n]*)/m,"$1\n  axisFormat %b %d");
  if(/^(flowchart|graph)\b/i.test(first)){
    src=src.replace(/^(\s*(?:flowchart|graph))\b(?:[ \t]+(?:LR|RL|BT|TB|TD)\b)?/im,"$1 TD")
           .replace(/^(\s*direction)[ \t]+(?:LR|RL|BT|TB)\b/gim,"$1 TD");
  }
  return load().then(function(m){iconPacks(m);
    var big=/^(flowchart|graph|stateDiagram|classDiagram|erDiagram)/.test(first)&&nodesOf(src)>14,want=el.getAttribute("data-layout")||(big?"elk":"");
    return (want==="elk"?loadElk(m):Promise.resolve(false)).then(function(useElk){
      m.initialize({startOnLoad:false,securityLevel:"strict",theme:"base",look:el.getAttribute("data-look")==="hand"?"handDrawn":"classic",themeVariables:themeVars(c),fontFamily:c.font,
        layout:useElk?"elk":"dagre",flowchart:{curve:"basis",padding:14,nodeSpacing:36,rankSpacing:46,htmlLabels:true,useMaxWidth:false,diagramPadding:8},
        sequence:{useMaxWidth:false,mirrorActors:false,actorMargin:56,boxMargin:10,noteMargin:12,messageMargin:38,diagramMarginX:8,diagramMarginY:8,wrap:true,width:160},
        er:{useMaxWidth:false,diagramPadding:12,entityPadding:16,minEntityWidth:110},class:{useMaxWidth:false},state:{useMaxWidth:false},gantt:{useMaxWidth:false,barHeight:22,barGap:6,topPadding:44,fontSize:12,sectionFontSize:12},
        journey:{useMaxWidth:false},timeline:{useMaxWidth:false},mindmap:{useMaxWidth:false,padding:14},pie:{useMaxWidth:false,textPosition:.7},gitGraph:{useMaxWidth:false},quadrantChart:{useMaxWidth:false},xyChart:{useMaxWidth:false},sankey:{useMaxWidth:false},architecture:{useMaxWidth:false},block:{useMaxWidth:false}});
      var id="nxd"+(++seq)+Math.random().toString(36).slice(2,6);el.__nxId=id;
      return m.render(id,src).catch(function(err){if(src!==raw)return m.render(id+"b",raw);throw err});
    });
  }).then(function(out){
    el.innerHTML='<div class="nx-dg-head"><span class="nx-dg-ico">'+svgIcon(ICONS[k[2]]||ICONS.flow)+'</span><span class="nx-dg-title">'+esc(title||k[1])+'</span>'+(title?'<span class="nx-dg-kind">'+esc(k[1])+"</span>":"")+'<button type="button" class="nx-dg-btn" hidden aria-label="Actual size"></button></div><div class="nx-dg-canvas"></div>';
    var can=el.querySelector(".nx-dg-canvas");can.innerHTML=out.svg;var svg=can.querySelector("svg");if(svg){svg.setAttribute("role","img");svg.setAttribute("aria-label",title||k[1]);svg.style.maxWidth="none";svg.style.background="transparent"}
    if(out.bindFunctions)try{out.bindFunctions(can)}catch(e){}if(svg)bound(svg);can.addEventListener("scroll",function(){edges(can)},{passive:true});
    el.setAttribute("data-nx-done","1");el.setAttribute("data-state","ready");el.setAttribute("data-kind",k[1]);
    var actual=false,btn=el.querySelector(".nx-dg-btn");btn.addEventListener("click",function(){actual=!actual;fit(el,actual)});
    fit(el,false);wire(el);
    try{var lw=el.clientWidth;new ResizeObserver(function(){if(Math.abs(el.clientWidth-lw)<2)return;lw=el.clientWidth;fit(el,actual)}).observe(el)}catch(e){}
    el.__nxBusy=false;
  }).catch(function(err){var msg=String(err&&(err.message||err.str)||err||"syntax error").split("\n").filter(Boolean).slice(0,2).join(" ").slice(0,220);
    el.innerHTML='<div class="nx-dg-head"><span class="nx-dg-ico">'+svgIcon(ICONS[k[2]]||ICONS.flow)+'</span><span class="nx-dg-title">'+esc(title||k[1])+'</span></div><div class="nx-dg-canvas"><p class="nx-dg-err">This diagram could not be drawn: '+esc(msg)+'</p><pre class="nx-dg-src">'+esc(raw)+"</pre></div>";
    el.setAttribute("data-nx-done","1");el.setAttribute("data-state","error");el.__nxBusy=false;report(msg);
    [el.__nxId,"d"+el.__nxId,el.__nxId+"b","d"+el.__nxId+"b"].forEach(function(i){var n=i&&document.getElementById(i);if(n&&!el.contains(n))n.remove()});
  });
}

var colours=null,queue=Promise.resolve();
/* One queue for the whole frame: Mermaid keeps global state (config, temporary nodes), so renders never overlap. */
function run(){queue=queue.then(function(){var list=[].slice.call(document.querySelectorAll(".nx-diagram:not([data-nx-done])"));if(!list.length)return;colours=colours||palette();
  var ready=document.fonts&&document.fonts.ready?document.fonts.ready.catch(function(){}):Promise.resolve();
  return ready.then(function(){return list.reduce(function(p,el){return p.then(function(){return render(el,colours)})},Promise.resolve())})}).catch(function(){});return queue}
window.NX=window.NX||{};
window.NX.diagram=function(el){el=typeof el==="string"?document.querySelector(el):el;if(!el)return null;if(el.__nxd)return el.__nxd;
  var queued=[];var proxy={highlight:function(l){el.__story=true;if(el.__nxd)el.__nxd.highlight(l);else queued=l}};
  var t=setInterval(function(){if(el.__nxd){clearInterval(t);if(queued.length)el.__nxd.highlight(queued)}},120);setTimeout(function(){clearInterval(t)},15000);return proxy};
window.NXDiagrams={render:run};
run();
try{var mt=null;new MutationObserver(function(){clearTimeout(mt);mt=setTimeout(run,60)}).observe(document.body,{childList:true,subtree:true})}catch(e){}
`;

/** `<head>` additions: the card styles and the module that loads Mermaid and renders every `.nx-diagram`. */
export function buildDiagramHead(): string {
  const js = RUNTIME
    .replace("__CDN__", JSON.stringify(cdn))
    .replace("__V__", JSON.stringify(version))
    .replace("__ELK__", JSON.stringify(MERMAID_ELK_VERSION))
    .replace("__LUCIDE__", JSON.stringify(LUCIDE_ICONS_VERSION))
    .replace("__LOGOS__", JSON.stringify(LOGOS_ICONS_VERSION));
  return `<style data-nx-diagram-css>${DIAGRAM_CSS}</style><script type="module" data-nx-diagram>${js}</script>`;
}

/** Without scripts the card still reads: just the styles (the source stays visible as text). */
export function buildDiagramStyles(): string {
  return `<style data-nx-diagram-css>${DIAGRAM_CSS}</style>`;
}

/** The question names a kind of diagram Mermaid draws (not a generic "diagram of the heart", which is an illustration). */
export const DIAGRAM_ASK = /\b(uml|class diagrams?|sequence diagrams?|er diagrams?|erds?|entity[- ]relationship|flow ?charts?|state (machines?|diagrams?|charts?)|activity diagrams?|use[- ]case diagrams?|gantt|mind ?maps?|architecture diagrams?|system design diagrams?|data[- ]?flow diagrams?|dfd|c4 (model|diagram)s?|git ?graphs?|branching diagrams?|user journey|journey map|timeline diagrams?|org(anization(al)?)? charts?|sankey|deployment diagrams?|component diagrams?|database schema|db schema|schema diagrams?|quadrant charts?|kanban board diagram)\b/i;

/** The diagram kinds asked for, by name, for the writer's instruction ("class diagram", "sequence diagram"). */
export function diagramKindsAsked(question: string): string[] {
  const out: string[] = [];
  const re = new RegExp(DIAGRAM_ASK.source, "gi");
  for (let m = re.exec(question); m; m = re.exec(question)) { const k = m[0].toLowerCase(); if (!out.includes(k)) out.push(k); }
  return out.slice(0, 4);
}
