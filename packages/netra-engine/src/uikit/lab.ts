import { fadeIllustration } from "../styles/edgeFade.js";
/**
 * Lab: one reusable card around a live canvas (simulations, physics, algorithms, anything that moves or responds).
 *
 * The model writes only what is unique: a drawing function and a list of typed controls. The kit draws the rest the same way every
 * time: eyebrow, title and status, a viewport sized to whatever width it gets (HiDPI, resize, paused when hidden or for reduced
 * motion), a readout strip the drawing updates, the controls (slider, switch, segmented choice, select, number, colour, buttons) and
 * a footnote. Every control's value reaches the drawing on each frame as `v.name`. There is one format for every screen, so a model
 * never writes layout, sizes or media queries.
 *
 *   {"type":"Lab","eyebrow":"Physics lab","title":"Pendulum","animate":true,
 *    "controls":[["len","Length","slider",[0.5,3,0.1],1.5,"m"],["damp","Air drag","switch"]],
 *    "readouts":[["T","Period","s"]],
 *    "code":"function draw(ctx,w,h,t,dt,v,s,lab){ ... return {T:2*Math.PI*Math.sqrt(v.len/9.81)} }"}
 */
import type { KitHelpers } from "./extra.js";

type Node = { type: string; children?: Node[]; [k: string]: unknown };

const CODE_MAX = 16_000;
const KINDS: Record<string, string> = {
  slider: "slider", range: "slider", scrub: "slider",
  switch: "switch", toggle: "switch", checkbox: "switch", bool: "switch", boolean: "switch",
  choice: "choice", radio: "choice", segmented: "choice", segment: "choice", tabs: "choice", options: "choice", buttons: "choice",
  select: "select", dropdown: "select", menu: "select", combobox: "select",
  number: "number", numeric: "number", input: "number", stepper: "number",
  color: "color", colour: "color", swatch: "color", swatches: "color",
  button: "button", action: "button", trigger: "button",
};
/** Kit components that act as a Lab control when placed inside one. */
const CHILD_KINDS: Record<string, string> = { Slider: "slider", Switch: "switch", Checkbox: "switch", Select: "select", RadioGroup: "choice", ToggleGroup: "choice", Input: "number", Button: "button" };
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/-]{3,40}\))$/i;
const slug = (v: string) => v.toLowerCase().replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);

/** Turns a model's script into one registration call. A syntax error stops only this card, which then says it could not start. */
function labScript(id: string, o: Node, s: KitHelpers["s"], obj: KitHelpers["obj"]): string {
  const part = (name: string, params: string, body: unknown): string => {
    const b = s(body, CODE_MAX).trim();
    if (!b) return "";
    // A whole function (or arrow) is used as written; a bare body is wrapped in the documented signature.
    return /^(async\s+)?function\b/.test(b) || /^(\([^()]*\)|[\w$]+)\s*=>/.test(b) ? `var ${name}=(${b});` : `function ${name}(${params}){\n${b}\n}`;
  };
  const on = obj(o.on ?? o.handlers);
  const handlers = Object.entries(on)
    .filter(([k, b]) => /^[\w-]{1,40}$/.test(k) && typeof b === "string" && b.trim())
    .map(([k, b]) => `${JSON.stringify(k)}:${/^(function\b|\([^()]*\)\s*=>)/.test((b as string).trim()) ? (b as string).trim() : `function(v,s,lab){\n${s(b, 4000)}\n}`}`);
  const code = [
    s(o.code ?? o.js ?? o.script, CODE_MAX).replace(/^\s*<script[^>]*>|<\/script>\s*$/gi, ""),
    part("setup", "v,s,lab", o.setup ?? o.init),
    part("draw", "ctx,w,h,t,dt,v,s,lab", o.draw ?? o.render ?? o.frame),
    part("pointer", "p,v,s,lab", o.pointer ?? o.onPointer),
    part("change", "v,s,lab,name", o.change ?? o.onChange),
    handlers.length ? `var on={${handlers.join(",")}};` : "",
  ].filter(Boolean).join("\n");
  if (!code.trim()) return "";
  const body = `(window.NXK_LABS=window.NXK_LABS||[]).push([${JSON.stringify(id)},function(){\n${code}\n;return{setup:typeof setup=="function"?setup:null,draw:typeof draw=="function"?draw:null,pointer:typeof pointer=="function"?pointer:null,change:typeof change=="function"?change:null,on:typeof on=="object"&&on?on:{}}}]);`;
  return `<script>${body.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--")}</script>`;
}

export function labRenderer(h: KitHelpers): (o: Node) => string {
  const { esc, s, n, arr, obj, inline, icon, id, statusTone } = h;
  const toneOf = (v: unknown) => { const t = statusTone(v); return t ? ` data-tone="${t}"` : ""; };

  const optionList = (v: unknown) => arr(v).slice(0, 12).map((op) => {
    if (Array.isArray(op)) return { label: s(op[0], 40), value: s(op[1] ?? op[0], 60) };
    if (op && typeof op === "object") { const x = obj(op); return { label: s(x.label ?? x.text ?? x.value, 40), value: s(x.value ?? x.label, 60) }; }
    return { label: s(op, 40), value: s(op, 60) };
  }).filter((op) => op.label || op.value);

  const control = (raw: unknown, i: number) => {
    const c = obj(raw);
    const label = s(c.label ?? c.title ?? c.name, 60);
    const name = s(c.name ?? c.key ?? c.id, 40).replace(/[^\w]/g, "") || slug(label) || `c${i}`;
    const opts = arr(c.options);
    const numeric = opts.length >= 2 && opts.length <= 3 && opts.every((x) => n(x) !== undefined);
    let kind = KINDS[s(c.kind ?? c.control ?? c.type, 20).toLowerCase()] ?? "";
    if (!kind) kind = typeof c.value === "boolean" ? "switch" : numeric || c.min !== undefined || c.max !== undefined ? "slider" : opts.length ? "choice" : COLOR.test(s(c.value, 40)) ? "color" : "slider";
    return { c, label, name, kind, opts, numeric };
  };

  const fmtUnit = (text: string, unit: string) => !unit ? text : /^[%°x×′″]$/.test(unit) ? `${text}${unit}` : `${text}\u2009${unit}`;
  const decimals = (step: number) => { const t = String(step); return t.includes("e-") ? Number(t.split("e-")[1]) : (t.split(".")[1] ?? "").length; };

  const controlHtml = (k: ReturnType<typeof control>): string => {
    const { c, label, name, kind, opts, numeric } = k, fid = id("lc");
    const fmt = s(c.format, 20).toLowerCase();
    const unit = s(c.unit ?? c.suffix ?? (fmt === "percent" ? "%" : /^(currency|money|compact|number)$/.test(fmt) ? "" : c.format), 12);
    const prefix = s(c.prefix ?? (fmt === "currency" || fmt === "money" ? "$" : ""), 4);
    if (kind === "switch") {
      const on = c.value === true || /^(true|on|yes|1)$/i.test(s(c.value, 8));
      return `<label class="nxk-lab-ctl nxk-switch" for="${fid}"><span class="nxk-switch-text"><b>${esc(label)}</b>${c.hint ? `<small>${inline(c.hint)}</small>` : ""}</span><input id="${fid}" type="checkbox" role="switch" data-k="${name}"${on ? " checked" : ""}><span class="nxk-switch-track" aria-hidden="true"></span></label>`;
    }
    if (kind === "choice" || kind === "select" || (kind === "color" && opts.length)) {
      const list = optionList(opts);
      if (!list.length) return "";
      const val = s(c.value ?? c.default, 60), pick = list.findIndex((op) => op.value === val || op.label === val), at = pick < 0 ? 0 : pick;
      const lid = id("ll"), top = `<span class="nxk-lab-ctl-top"><span id="${lid}">${esc(label)}</span></span>`;
      if (kind === "color") {
        const sw = list.filter((op) => COLOR.test(op.value));
        return sw.length ? `<div class="nxk-lab-ctl">${top}<div class="nxk-lab-swatches" role="radiogroup" aria-labelledby="${lid}" data-k="${name}">${sw.map((op, j) => `<button type="button" role="radio" aria-checked="${j === at ? "true" : "false"}" tabindex="${j === at ? 0 : -1}" data-v="${esc(op.value)}" style="--sw:${op.value}" aria-label="${esc(op.label)}"></button>`).join("")}</div></div>` : "";
      }
      if (kind === "select" || list.length > 4 || list.some((op) => op.label.length > 14)) {
        return `<label class="nxk-lab-ctl" for="${fid}">${top}<select id="${fid}" data-k="${name}">${list.map((op, j) => `<option value="${esc(op.value)}"${j === at ? " selected" : ""}>${esc(op.label)}</option>`).join("")}</select></label>`;
      }
      return `<div class="nxk-lab-ctl">${top}<div class="nxk-lab-seg" role="radiogroup" aria-labelledby="${lid}" data-k="${name}">${list.map((op, j) => `<button type="button" role="radio" aria-checked="${j === at ? "true" : "false"}" tabindex="${j === at ? 0 : -1}" data-v="${esc(op.value)}">${esc(op.label)}</button>`).join("")}</div></div>`;
    }
    if (kind === "color") {
      const val = COLOR.test(s(c.value, 40)) && /^#[0-9a-f]{6}$/i.test(s(c.value, 40)) ? s(c.value, 40) : "#3b82f6";
      return `<label class="nxk-lab-ctl nxk-lab-color" for="${fid}"><span class="nxk-lab-ctl-top"><span>${esc(label)}</span></span><input id="${fid}" type="color" data-k="${name}" value="${val}"></label>`;
    }
    const rg = numeric ? opts.map((x) => n(x)!) : [];
    const mn = n(c.min) ?? rg[0] ?? 0, mx0 = n(c.max) ?? rg[1] ?? (mn + 100), mx = mx0 > mn ? mx0 : mn + 1;
    const span = mx - mn, st0 = n(c.step) ?? rg[2] ?? (span > 1000 ? Math.pow(10, Math.floor(Math.log10(span)) - 2) : span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1);
    const st = st0 > 0 ? st0 : 1, v = Math.min(mx, Math.max(mn, n(c.value ?? c.default) ?? mn)), d = Math.min(6, decimals(st));
    const shown = fmtUnit(`${prefix}${v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`, unit);
    const data = ` data-k="${name}"${unit ? ` data-unit="${esc(unit)}"` : ""}${prefix ? ` data-prefix="${esc(prefix)}"` : ""}`;
    if (kind === "number") return `<label class="nxk-lab-ctl" for="${fid}"><span class="nxk-lab-ctl-top"><span>${esc(label)}</span>${unit ? `<small>${esc(unit)}</small>` : ""}</span><input id="${fid}" type="number"${data} min="${mn}" max="${mx}" step="${st}" value="${v}"></label>`;
    const pct = ((v - mn) / span) * 100;
    return `<label class="nxk-lab-ctl nxk-slider nxk-lab-slider" for="${fid}"><span class="nxk-lab-ctl-top"><span>${esc(label)}</span><output>${esc(shown)}</output></span><input id="${fid}" type="range"${data} min="${mn}" max="${mx}" step="${st}" value="${v}" style="--p:${pct.toFixed(2)}%"></label>`;
  };

  return (o: Node): string => {
    const lid = id("lab");
    const title = s(o.title ?? o.name, 120), eyebrow = s(o.eyebrow ?? o.kicker ?? o.overline, 60), desc = o.description ?? o.subtitle ?? o.text;
    const caption = o.caption ?? o.footnote ?? o.note ?? o.footer;
    // Kit controls written as children (a Slider, a Switch, a Select, a Button with no question) become this canvas's controls; any
    // other child (a Chart, an Alert, a KeyValue) is placed inside the card, under the controls.
    const childControls: unknown[] = [], body: Node[] = [];
    for (const c of o.children ?? []) {
      const kind = CHILD_KINDS[c.type];
      if (kind && !(c.type === "Button" && (c.ask || c.href))) childControls.push({ ...c, kind: c.type === "Input" && s(c.kind, 12) !== "number" ? "number" : kind, options: c.options ?? c.items, label: c.label ?? c.text ?? c.title });
      else body.push(c);
    }
    const all = [...arr(o.controls ?? o.inputs ?? o.params ?? o.parameters ?? o.fields), ...childControls].slice(0, 12).map(control);
    const buttons = all.filter((k) => k.kind === "button");
    const fields = all.filter((k) => k.kind !== "button");
    const reads = arr(o.readouts ?? o.stats ?? o.telemetry ?? o.metrics).slice(0, 6).map((r) => {
      const x: Record<string, unknown> = Array.isArray(r) ? { key: r[0], label: r[1] ?? r[0], unit: r[2], tone: r[3] } : typeof r === "string" ? { label: r } : obj(r);
      const label = s(x.label ?? x.title ?? x.key, 40);
      const key = s(x.key ?? x.name ?? x.id, 40).replace(/[^\w-]/g, "") || slug(label);
      return { label, key, unit: s(x.unit ?? x.suffix, 12), tone: x.tone, value: x.value, digits: n(x.digits ?? x.decimals) };
    }).filter((r) => r.label && r.key);
    const script = labScript(lid, o, s, obj);
    const drawSrc = s(o.draw ?? o.render ?? o.frame, CODE_MAX) + s(o.code ?? o.js ?? o.script, CODE_MAX).replace(/function\s*[\w$]*\s*\([^)]*\)/g, "");
    const animate = typeof o.animate === "boolean" ? o.animate : typeof o.loop === "boolean" ? o.loop : /\b(dt|t|lab\.t|lab\.dt)\b/.test(drawSrc);
    const st = s(o.status, 40);
    const ar = (() => {
      const a = s(o.aspect ?? o.ratio, 12).match(/^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/);
      const r = a ? Number(a[1]) / Number(a[2]) : n(o.aspect ?? o.ratio);
      return r && r > 0 ? Math.min(3, Math.max(0.5, r)) : 1.6;
    })();
    const height = n(o.height);
    const viewStyle = height ? `height:${Math.round(Math.min(560, Math.max(140, height)))}px` : `--ar:${ar.toFixed(3)}`;
    const hasReset = all.length > 0 || /\bsetup\b/.test(script);
    const playIco = `<svg class="nxk-lab-i-pause" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/></svg><svg class="nxk-lab-i-play" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l10.6-6.8a1 1 0 0 0 0-1.72L9.5 4.34A1 1 0 0 0 8 5.2z" fill="currentColor"/></svg>`;
    const head = `<header class="nxk-lab-head"><div class="nxk-lab-titles">${eyebrow ? `<div class="nxk-lab-eyebrow">${esc(eyebrow)}</div>` : ""}${title ? `<h3 class="nxk-lab-title">${esc(title)}</h3>` : ""}${desc ? `<p class="nxk-lab-desc">${inline(desc)}</p>` : ""}</div><div class="nxk-lab-meta"><span class="nxk-lab-status"${st ? ` data-fixed=""${toneOf(st)}` : ""}${st || animate ? "" : " hidden"}><i aria-hidden="true"></i><span>${esc(st)}</span></span>${animate ? `<button type="button" class="nxk-lab-play" data-act="toggle" aria-label="Pause">${playIco}</button>` : ""}</div></header>`;
    const layer = o.html || o.overlay ? `<div class="nxk-lab-layer">${o.css ? `<style>${s(o.css, 8000).replace(/<\/style/gi, "")}</style>` : ""}${s(o.html ?? o.overlay, 20_000)}</div>` : o.css ? `<style>${s(o.css, 8000).replace(/<\/style/gi, "")}</style>` : "";
    const view = `<div class="nxk-lab-view" style="${viewStyle}">${fadeIllustration(`<canvas role="img" aria-label="${esc(s(o.alt ?? o.label ?? title, 160) || "Interactive view")}"></canvas>`, o.edgeFade)}${layer}<div class="nxk-lab-hud" hidden></div><div class="nxk-lab-msg"><span>Interactive view</span></div></div>`;
    const stats = reads.length ? `<dl class="nxk-lab-stats" style="--n:${reads.length}">${reads.map((r) => `<div class="nxk-lab-stat" data-key="${esc(r.key)}"${r.tone ? toneOf(r.tone) : ""}${r.digits !== undefined ? ` data-digits="${Math.max(0, Math.min(6, Math.round(r.digits)))}"` : ""}><dt>${esc(r.label)}</dt><dd><output>${r.value === undefined || r.value === null ? "—" : esc(s(r.value, 24))}</output>${r.unit ? `<small>${esc(r.unit)}</small>` : ""}</dd></div>`).join("")}</dl>` : "";
    const controls = fields.length ? `<div class="nxk-lab-controls">${fields.map(controlHtml).join("")}</div>` : "";
    const btns = buttons.map((k, j) => {
      const variant = ["primary", "secondary", "outline", "ghost", "tertiary", "soft", "danger"].includes(s(k.c.variant, 10)) ? s(k.c.variant, 10) : j === 0 ? "primary" : "outline";
      return `<button type="button" class="nxk-btn" data-variant="${variant}" data-act="${esc(k.name)}">${k.c.icon ? icon(k.c.icon, 15) : ""}<span>${esc(k.label)}</span></button>`;
    }).join("");
    const reset = hasReset && !buttons.some((k) => k.name === "reset") ? `<button type="button" class="nxk-btn" data-variant="ghost" data-act="reset">${icon("rotate-ccw", 14)}<span>Reset</span></button>` : "";
    const actions = btns || reset ? `<div class="nxk-lab-actions">${btns}${reset}</div>` : "";
    const foot = caption ? `<p class="nxk-lab-foot">${inline(caption)}</p>` : "";
    const extra = body.length ? `<div class="nxk-lab-body">${body.map(h.node).join("")}</div>` : "";
    return `<section class="nxk-lab" id="${lid}" data-nxk-lab${animate ? ' data-animate="1"' : ""}${o.clear === false || o.trails === true ? ' data-clear="0"' : ""}>${head}${view}${stats}${controls}${actions}${extra}${foot}${script}</section>`;
  };
}

/** The Lab runtime (plain ES5). Registrations may arrive before or after it loads; each card runs on its own and fails on its own. */
export const LAB_RUNTIME = String.raw`(function(){
if(window.NXK_LAB)return;window.NXK_LAB=1;
var Q=window.NXK_LABS=window.NXK_LABS||[],TONES={good:1,warn:1,bad:1,info:1,primary:1,muted:1};
var reduced=false;try{reduced=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
function all(r,s){return [].slice.call(r.querySelectorAll(s))}
function num(x){if(typeof x!=="string"||x===""||!/^-?\d*\.?\d+(e-?\d+)?$/i.test(x))return x;return Number(x)}
function rgb(c){var m=String(c).match(/-?[\d.]+/g)||[],k=/^color\(/.test(String(c))?255:1;return [(+m[0]||0)*k,(+m[1]||0)*k,(+m[2]||0)*k]}
function palette(el){var p=document.createElement("i"),o={};p.style.cssText="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";el.appendChild(p);
  ["fg","muted","line","bg","panel","surface","raised","primary","info","good","warn","bad"].forEach(function(k){p.style.color="var(--k-"+k+")";o[k]=getComputedStyle(p).color});
  for(var i=1;i<=8;i++){p.style.color="var(--nxk-c"+i+")";o["c"+i]=getComputedStyle(p).color}
  el.removeChild(p);var f=rgb(o.fg);o.dark=(f[0]*.299+f[1]*.587+f[2]*.114)>140;return o}
function fmtNum(x,d){if(typeof x==="boolean")return x?"On":"Off";if(typeof x!=="number")return x==null?"\u2014":String(x).slice(0,24);if(!isFinite(x))return "\u2014";
  var a=Math.abs(x),dd=d!=null?d:a>=1e4?0:a>=100?1:a>=1?2:a===0?0:3,t;
  try{t=x.toLocaleString(undefined,{minimumFractionDigits:d!=null?d:0,maximumFractionDigits:dd})}catch(e){t=x.toFixed(dd)}
  return t.replace(/^-/,"\u2212")}
function unit(t,u){return !u?t:/^[%\u00b0x\u00d7\u2032\u2033]$/.test(u)?t+u:t+"\u2009"+u}
function value(c){if(c.type==="checkbox")return c.checked;if(c.type==="range"||c.type==="number"){var f=parseFloat(c.value);return isFinite(f)?f:0}
  if(c.getAttribute("role")==="radiogroup"){var on=c.querySelector("[aria-checked=true]");return on?num(on.getAttribute("data-v")):null}
  return num(c.value)}
function shown(c){var st=c.getAttribute("step")||"1",d=st.indexOf("e-")>=0?+st.split("e-")[1]:(st.split(".")[1]||"").length,x=parseFloat(c.value)||0;
  var t;try{t=x.toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d})}catch(e){t=x.toFixed(d)}
  return unit((c.getAttribute("data-prefix")||"")+t.replace(/^-/,"\u2212"),c.getAttribute("data-unit"))}
function paint(c){if(c.type!=="range")return;var mn=+c.min||0,mx=+c.max||100,p=mx>mn?(c.value-mn)/(mx-mn)*100:0;c.style.setProperty("--p",p.toFixed(2)+"%");var o=c.parentNode&&c.parentNode.querySelector("output");if(o)o.textContent=shown(c)}
function setValue(c,x){if(c.type==="checkbox")c.checked=!!x;else if(c.getAttribute("role")==="radiogroup"){all(c,"[role=radio]").forEach(function(b){var on=String(b.getAttribute("data-v"))===String(x);b.setAttribute("aria-checked",on?"true":"false");b.tabIndex=on?0:-1})}else c.value=x;paint(c)}
function message(el,text){el.setAttribute("data-state","error");var m=el.querySelector(".nxk-lab-msg span");if(m)m.textContent=text;var st=el.querySelector(".nxk-lab-status");if(st){st.hidden=false;st.setAttribute("data-tone","bad");st.querySelector("span").textContent="Stopped"}}

function make(el,def){
  var view=el.querySelector(".nxk-lab-view"),cv=view&&view.querySelector("canvas"),ctx=null;try{ctx=cv&&cv.getContext("2d")}catch(e){}
  var hudEl=el.querySelector(".nxk-lab-hud"),st=el.querySelector(".nxk-lab-status"),stT=st&&st.querySelector("span"),play=el.querySelector(".nxk-lab-play");
  var animate=el.getAttribute("data-animate")==="1",clear=el.getAttribute("data-clear")!=="0",fixed=!!(st&&st.hasAttribute("data-fixed"));
  var v={},s={},w=0,h=0,dpr=1,t=0,last=0,raf=0,running=false,visible=true,dirty=true,dead=false,outQ={},outT=0,cells={};
  var ctl=all(el,"[data-k]"),defaults=ctl.map(function(c){return [c,value(c)]});
  all(el,".nxk-lab-stat").forEach(function(c){cells[c.getAttribute("data-key")]=c});
  var ff="ui-sans-serif,system-ui,sans-serif";try{ff=getComputedStyle(el).fontFamily||ff}catch(e){}
  var api={v:v,s:s,c:{},mouse:{x:0,y:0,down:false,inside:false},frame:0,t:0,dt:0,w:0,h:0,dpr:1,dark:false,el:el,view:view,canvas:cv,ctx:ctx};
  var usesMouse=!!def.pointer||/mouse/.test(String(def.draw));
  function fail(e){if(dead)return;dead=true;if(raf)cancelAnimationFrame(raf);raf=0;message(el,"This view stopped: "+String(e&&e.message||e).slice(0,140));try{console.error(e)}catch(_){}}
  function call(f,args){if(typeof f!=="function"||dead)return;try{return f.apply(api,args)}catch(e){fail(e)}}
  function setStatus(text,tone){if(!st)return;st.hidden=!text;stT.textContent=String(text||"").slice(0,40);if(TONES[tone])st.setAttribute("data-tone",tone);else st.removeAttribute("data-tone")}
  function sync(){if(play)play.setAttribute("aria-label",running?"Pause":"Play");if(running)el.setAttribute("data-running","");else el.removeAttribute("data-running");if(!fixed&&animate)setStatus(running?"Running":"Paused",running?"good":"muted")}
  function read(){ctl.forEach(function(c){v[c.getAttribute("data-k")]=value(c)})}
  function flush(){outT=0;for(var k in outQ){var cell=cells[k],x=outQ[k];if(!cell)continue;var o=cell.querySelector("output"),tone=null;
      if(x&&typeof x==="object"){tone=x.tone;x=x.value}
      var d=cell.getAttribute("data-digits"),txt=fmtNum(x,d==null?null:+d);if(o&&o.textContent!==txt)o.textContent=txt;
      if(tone!=null){if(TONES[tone])cell.setAttribute("data-tone",tone);else cell.removeAttribute("data-tone")}}outQ={}}
  function put(o,x){if(o==null)return;if(typeof o!=="object"){var y={};y[o]=x;o=y}for(var k in o)if(Object.prototype.hasOwnProperty.call(o,k))outQ[k]=o[k];if(api.frame<=1)flush();else if(!outT)outT=setTimeout(flush,90)}
  function size(){if(!cv||!view)return;var nw=Math.max(1,view.clientWidth),nh=Math.max(1,view.clientHeight),nd=Math.min(2,window.devicePixelRatio||1);
    if(nw===w&&nh===h&&nd===dpr&&api.frame)return;w=nw;h=nh;dpr=nd;cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);api.w=w;api.h=h;api.dpr=dpr;
    api.c=palette(el);api.dark=api.c.dark;dirty=true;kick()}
  function draw(dt){dirty=false;if(!ctx||!def.draw||!w)return;api.dt=dt;api.t=t;api.frame++;
    ctx.setTransform(dpr,0,0,dpr,0,0);if(clear)ctx.clearRect(0,0,w,h);ctx.save();
    ctx.lineWidth=1.5;ctx.lineCap="round";ctx.lineJoin="round";ctx.fillStyle=api.c.fg;ctx.strokeStyle=api.c.fg;ctx.font=font(12);ctx.textBaseline="middle";
    var out=call(def.draw,[ctx,w,h,t,dt,v,s,api]);try{ctx.restore()}catch(e){}if(out&&typeof out==="object")put(out)}
  function tick(now){raf=0;if(dead)return;var dt=last?Math.min(.05,Math.max(0,(now-last)/1000)):0;last=now;
    if(running){t+=dt;draw(dt)}else if(dirty)draw(0);
    if(running&&visible&&!document.hidden&&!dead)raf=requestAnimationFrame(tick);else last=0}
  function kick(){if(!raf&&!dead&&visible)raf=requestAnimationFrame(tick)}
  function init(){var r=call(def.setup,[v,s,api]);if(r&&typeof r==="object")for(var k in r)s[k]=r[k];dirty=true}
  function reset(){defaults.forEach(function(d){setValue(d[0],d[1])});read();for(var k in s)delete s[k];t=0;api.t=0;api.frame=0;init()}
  function resume(){if(dead||!animate)return;running=true;sync();kick()}
  function pause(){running=false;sync()}
  function act(a){if(dead)return;if(a==="toggle"){if(running)pause();else resume();return}if(a==="play"){resume();return}if(a==="pause"){pause();return}
    if(a==="reset")reset();var f=def.on&&def.on[a];if(typeof f==="function")call(f,[v,s,api]);dirty=true;kick()}
  function changed(k){read();call(def.change,[v,s,api,k]);dirty=true;kick()}
  function font(px,wt,mono){return (wt||500)+" "+(px||12)+"px "+(mono?"ui-monospace,SFMono-Regular,Menlo,monospace":ff)}
  api.font=font;api.set=put;api.redraw=function(){dirty=true;kick()};api.play=resume;api.pause=pause;api.reset=function(){reset();kick()};
  api.status=function(text,tone){fixed=true;setStatus(text,tone)};
  api.hud=function(text){if(!hudEl)return;hudEl.textContent=String(text==null?"":text).slice(0,400);hudEl.hidden=!hudEl.textContent};
  api.tone=function(k,tone){var c=cells[k];if(!c)return;if(TONES[tone])c.setAttribute("data-tone",tone);else c.removeAttribute("data-tone")};
  api.value=function(k,x){ctl.forEach(function(c){if(c.getAttribute("data-k")===k)setValue(c,x)});read();dirty=true;kick()};
  api.clamp=function(x,a,b){return x<a?a:x>b?b:x};api.lerp=function(a,b,k){return a+(b-a)*k};api.map=function(x,a,b,c,d){return c+(d-c)*((x-a)/((b-a)||1))};
  api.alpha=function(col,a){var c=rgb(col);return "rgba("+Math.round(c[0])+","+Math.round(c[1])+","+Math.round(c[2])+","+a+")"};
  api.dot=function(x,y,r,col){ctx.beginPath();ctx.arc(x,y,r||3,0,Math.PI*2);ctx.fillStyle=col||api.c.primary;ctx.fill()};
  api.line=function(x1,y1,x2,y2,col,lw){ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=col||api.c.fg;ctx.lineWidth=lw||1.5;ctx.stroke()};
  api.arrow=function(x1,y1,x2,y2,col,lw){api.line(x1,y1,x2,y2,col,lw);var a=Math.atan2(y2-y1,x2-x1),k=6+(lw||1.5)*2;ctx.beginPath();ctx.moveTo(x2,y2);ctx.lineTo(x2-k*Math.cos(a-.45),y2-k*Math.sin(a-.45));ctx.lineTo(x2-k*Math.cos(a+.45),y2-k*Math.sin(a+.45));ctx.closePath();ctx.fillStyle=col||api.c.fg;ctx.fill()};
  api.path=function(pts,col,lw,fill){if(!pts||pts.length<2)return;ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);for(var i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);if(fill){ctx.fillStyle=fill;ctx.fill()}if(col!==null){ctx.strokeStyle=col||api.c.primary;ctx.lineWidth=lw||2;ctx.stroke()}};
  api.text=function(str,x,y,o){o=o||{};ctx.font=font(o.size||12,o.weight||500,o.mono);ctx.fillStyle=o.color||api.c.muted;ctx.textAlign=o.align||"left";ctx.textBaseline=o.baseline||"middle";ctx.fillText(String(str),x,y)};
  api.grid=function(step,col){step=step||32;ctx.save();ctx.strokeStyle=col||api.c.line;ctx.lineWidth=1;ctx.beginPath();for(var x=(w%step)/2;x<=w;x+=step){ctx.moveTo(Math.round(x)+.5,0);ctx.lineTo(Math.round(x)+.5,h)}for(var y=(h%step)/2;y<=h;y+=step){ctx.moveTo(0,Math.round(y)+.5);ctx.lineTo(w,Math.round(y)+.5)}ctx.stroke();ctx.restore()};
  try{Object.defineProperty(api,"running",{get:function(){return running}})}catch(e){}
  all(el,"[data-act]").forEach(function(b){var a=b.getAttribute("data-act");if(/^(toggle|play|pause|reset)$/.test(a))return;if(!(def.on&&typeof def.on[a]==="function"))b.hidden=true});
  if(!animate&&play)play.hidden=true;
  el.addEventListener("input",function(e){var c=e.target&&e.target.closest&&e.target.closest("[data-k]");if(c&&el.contains(c)){paint(c);changed(c.getAttribute("data-k"))}});
  el.addEventListener("change",function(e){var c=e.target&&e.target.closest&&e.target.closest("[data-k]");if(c&&el.contains(c)&&c.type!=="range"){changed(c.getAttribute("data-k"))}});
  el.addEventListener("click",function(e){var b=e.target&&e.target.closest&&e.target.closest("button");if(!b||!el.contains(b))return;
    var g=b.closest("[role=radiogroup][data-k]");if(g&&b.getAttribute("role")==="radio"){setValue(g,b.getAttribute("data-v"));changed(g.getAttribute("data-k"));return}
    var a=b.getAttribute("data-act");if(a)act(a)});
  el.addEventListener("keydown",function(e){var b=e.target;if(!b||b.getAttribute("role")!=="radio")return;var g=b.closest("[role=radiogroup][data-k]");if(!g)return;
    var list=all(g,"[role=radio]"),i=list.indexOf(b),d=e.key==="ArrowRight"||e.key==="ArrowDown"?1:e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:0;if(!d)return;e.preventDefault();
    var nb=list[(i+d+list.length)%list.length];setValue(g,nb.getAttribute("data-v"));nb.focus();changed(g.getAttribute("data-k"))});
  if(cv){var pt=function(e,type){var r=cv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,m=api.mouse,p={x:x,y:y,dx:x-m.x,dy:y-m.y,type:type,down:type==="down"||(type==="move"&&m.down)};
      m.x=x;m.y=y;if(type==="down")m.down=true;if(type==="up"||type==="leave")m.down=false;m.inside=type!=="leave";if(def.pointer)call(def.pointer,[p,v,s,api]);if(usesMouse){dirty=true;kick()}};
    cv.addEventListener("pointerdown",function(e){try{cv.setPointerCapture(e.pointerId)}catch(_){}pt(e,"down")});
    cv.addEventListener("pointermove",function(e){pt(e,"move")});cv.addEventListener("pointerup",function(e){pt(e,"up")});cv.addEventListener("pointerleave",function(e){pt(e,"leave")});
    if(def.pointer)cv.style.touchAction="none"}
  read();size();init();
  try{new ResizeObserver(function(){size()}).observe(view)}catch(e){window.addEventListener("resize",size)}
  try{new IntersectionObserver(function(es){visible=es[es.length-1].isIntersecting;if(visible)kick()}).observe(el)}catch(e){}
  document.addEventListener("visibilitychange",function(){if(!document.hidden)kick()});
  try{matchMedia("(prefers-color-scheme: dark)").addEventListener("change",function(){api.c=palette(el);api.dark=api.c.dark;dirty=true;kick()})}catch(e){}
  if(!dead){el.setAttribute("data-live","");running=animate&&!reduced;sync();kick()}
  return api}

function start(id,factory){var el=document.getElementById(id);if(!el||el.__lab)return;el.__lab=1;var def;
  try{def=factory()||{}}catch(e){message(el,"This view stopped: "+String(e&&e.message||e).slice(0,140));return}
  el.__lab=make(el,def)}
function drain(){for(var i=0;i<Q.length;i++)start(Q[i][0],Q[i][1])}
Q.push=function(item){Array.prototype.push.call(Q,item);if(item&&document.getElementById(item[0]))start(item[0],item[1]);else setTimeout(drain,0);return Q.length};
function watch(){drain();all(document,"[data-nxk-lab]").forEach(function(el){if(el.__watch)return;el.__watch=1;setTimeout(function(){if(!el.__lab&&el.querySelector("script"))message(el,"This view could not start.")},2500)})}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",watch);else watch();
window.NXK_LAB={start:start,drain:drain};
})();`;
