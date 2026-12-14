/**
 * Predefined style primitives: a tiny, token-driven UI kit that ships inside the
 * artifact iframe. The model composes pages from `nx-*` classes instead of
 * writing hundreds of lines of CSS, which means fewer output tokens (faster
 * first paint and faster completion) and a more consistent look.
 *
 * Design rules:
 * - Every selector is wrapped in `:where()` so specificity is zero. Anything the
 *   model (or host) writes always wins, and the kit never fights custom CSS.
 * - Colours come from the `--nx-*` token layer, which falls back to the host
 *   theme variables (`--background`, `--primary`, …) and then to the variables
 *   the prompt asks the model to declare (`--bg`, `--fg`, …). One token set
 *   therefore themes both the host and the generated page.
 * - The kit is injected only when the HTML actually uses an `nx-` class.
 */

/** 4/8/12/16/24/32/48/64 spacing scale utilities: gap, padding, top margin. */
function spacingRules(): string {
  const rules: string[] = [];
  for (let i = 1; i <= 6; i++) {
    rules.push(`:where(.nx-gap-${i}){gap:var(--nx-s${i})}`);
    rules.push(`:where(.nx-p-${i}){padding:var(--nx-s${i})}`);
    rules.push(`:where(.nx-mt-${i}){margin-top:var(--nx-s${i})}`);
  }
  return rules.join("\n");
}

/** Token layer + primitives. Kept compact: it is sent to the iframe verbatim. */
export const PRIMITIVES_CSS = `
:where(:root){
--nx-bg:var(--background,var(--bg,light-dark(#ffffff,#212121)));
--nx-fg:var(--foreground,var(--fg,light-dark(#171717,#ececec)));
--nx-primary:var(--primary,var(--accent,#d97757));
--nx-accent:var(--accent,var(--primary,#6a9bcc));
--nx-muted:var(--muted,color-mix(in srgb,var(--nx-fg) 68%,transparent));
--nx-border:var(--border,color-mix(in srgb,var(--nx-fg) 12%,transparent));
--nx-surface:var(--surface,color-mix(in srgb,var(--nx-fg) 6%,transparent));
--nx-radius:var(--radius,12px);
--nx-font:var(--font,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif);
--nx-s1:4px;--nx-s2:8px;--nx-s3:12px;--nx-s4:16px;--nx-s5:24px;--nx-s6:32px;--nx-s7:48px;--nx-s8:64px;
--nx-gap:clamp(12px,2vw,20px);
--nx-bleed:24px;--nx-z-base:0;--nx-z-raised:1;--nx-z-overlay:10;--nx-z-top:20;
--nx-shadow:none;
--nx-good:var(--good,#7cc08a);--nx-warn:var(--warn,#e3b341);--nx-bad:var(--bad,#f08a80);--nx-info:var(--nx-accent);
--nx-c1:var(--palette-1,var(--nx-primary));--nx-c2:var(--palette-2,var(--nx-accent));--nx-c3:var(--palette-3,#4fb6a6);--nx-c4:var(--palette-4,#d9a441);--nx-c5:var(--palette-5,#a77bd8);--nx-c6:var(--palette-6,#e0708a);
--nx-surface-2:color-mix(in srgb,var(--nx-fg) 9%,transparent);
--nx-fs-1:.75rem;--nx-fs-2:.8125rem;--nx-fs-3:.9375rem;--nx-fs-4:1.125rem;--nx-fs-5:1.375rem;--nx-fs-6:1.75rem;--nx-fs-7:2.25rem;--nx-fs-8:clamp(2.25rem,1.6rem + 2.6vw,3.25rem);
--nx-lh:1.5;--nx-lh-tight:1.1;--nx-pad:clamp(16px,3.2vw,24px);--nx-r-tile:24px;--nx-r-inner:max(8px,calc(var(--nx-r-tile) - var(--nx-pad)));
--nx-on-primary:oklch(from var(--nx-primary) clamp(.16,(.64 - l)*1000,1) 0 h);
--nx-h:44px;
}
:where(body){font-family:var(--nx-font)}
:where(.nx-row>*,.nx-stack>*,.nx-grid>*,.nx-grid-2>*,.nx-grid-3>*,.nx-cols-2>*,.nx-cols-3>*,.nx-cols-4>*){min-width:0}
:where(img,video,canvas){max-width:100%;height:auto}
:where(svg:not([width])){max-width:100%}
:where(pre){max-width:100%;overflow-x:auto}
:where(.nx-card,.nx-glass){overflow-wrap:anywhere}
:where(.nx-chart svg,.nx-stage svg,.nx-circle svg){overflow:visible}
:where(.nx-stage){position:relative;isolation:isolate;padding:var(--nx-bleed);overflow:visible}
:where(.nx-layer){position:absolute;inset:0;z-index:var(--nx-z-raised);pointer-events:none}
:where(.nx-overlay){position:absolute;z-index:var(--nx-z-overlay)}
:where(.nx-circle){container-type:inline-size;box-sizing:border-box;flex:none;width:var(--nx-circle,7rem);aspect-ratio:1;border-radius:50%;display:grid;place-items:center;text-align:center}
:where(.nx-circle>*){box-sizing:border-box;max-width:100%;min-width:0;padding:14cqw;font-size:clamp(.68rem,12cqw,1.15rem);line-height:1.2;text-wrap:balance;overflow-wrap:anywhere}
:where(.nx-ring){box-sizing:border-box;aspect-ratio:1;border-radius:50%;border:var(--nx-ring-w,3px) solid var(--nx-primary)}
:where(.nx-dot){display:inline-block;flex:none;width:.6em;height:.6em;border-radius:50%;background:currentColor}
:where(.nx-clip){overflow:hidden;border-radius:inherit}
:where(.nx-page){font-family:var(--nx-font);color:var(--nx-fg);line-height:1.55;-webkit-font-smoothing:antialiased}
:where(.nx-container){width:min(1120px,100% - 2*clamp(16px,4vw,32px));margin-inline:auto}
:where(.nx-section){padding-block:clamp(28px,6vw,72px)}
:where(.nx-stack){display:flex;flex-direction:column;gap:var(--nx-gap)}
:where(.nx-row){display:flex;flex-wrap:wrap;align-items:center;gap:calc(var(--nx-gap)*.6)}
:where(.nx-between){justify-content:space-between}
:where(.nx-center){text-align:center;justify-content:center;align-items:center}
:where(.nx-grid){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
:where(.nx-grid-2){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))}
:where(.nx-grid-3){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))}
:where(.nx-card){background:var(--nx-surface);border:1px solid var(--nx-border);border-radius:var(--nx-radius);padding:clamp(16px,2.4vw,24px);box-shadow:var(--nx-shadow)}
:where(.nx-glass){background:var(--nx-surface);border:1px solid var(--nx-border);border-radius:var(--nx-radius);padding:clamp(16px,2.4vw,24px)}
:where(.nx-h1){font-size:clamp(2rem,5.5vw,3.6rem);line-height:1.04;font-weight:700;letter-spacing:-.035em;margin:0;text-wrap:balance}
:where(.nx-h2){font-size:clamp(1.4rem,3vw,2rem);line-height:1.15;font-weight:650;letter-spacing:-.025em;margin:0;text-wrap:balance}
:where(.nx-h3){font-size:1.05rem;line-height:1.3;font-weight:600;letter-spacing:-.01em;margin:0}
:where(.nx-lead){font-size:clamp(1rem,1.6vw,1.2rem);color:var(--nx-muted);max-width:62ch;margin:0;text-wrap:pretty}
:where(.nx-muted){color:var(--nx-muted)}
:where(.nx-eyebrow){font-size:var(--nx-fs-2,.8125rem);font-weight:600;letter-spacing:.01em;color:color-mix(in srgb,var(--nx-primary) 72%,var(--nx-fg))}
:where(.nx-gradient-text){color:var(--nx-primary)}
:where(.nx-btn,.nx-btn-primary,.nx-btn-secondary,.nx-btn-outline,.nx-btn-ghost,.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn-soft,.nx-btn-danger){display:inline-flex;align-items:center;justify-content:center;gap:.5em;font:inherit;font-weight:600;font-size:.95rem;line-height:1;padding:.8em 1.25em;border-radius:calc(var(--nx-radius)*.7);border:1px solid transparent;background:var(--nx-primary);color:#fff;color:var(--nx-on-primary);min-height:40px;cursor:pointer;text-decoration:none;white-space:nowrap;transition:filter .15s ease,background .15s ease,border-color .15s ease}
:where(.nx-btn,.nx-btn-primary,.nx-btn-secondary,.nx-btn-outline,.nx-btn-ghost,.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn-soft,.nx-btn-danger):hover{filter:brightness(1.08)}
:where(.nx-btn,.nx-btn-primary,.nx-btn-secondary,.nx-btn-outline,.nx-btn-ghost,.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn-soft,.nx-btn-danger):active{transform:translateY(1px)}
:where(.nx-btn,.nx-btn-primary,.nx-btn-secondary,.nx-btn-outline,.nx-btn-ghost,.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn-soft,.nx-btn-danger,.nx-input):focus-visible{outline:2px solid var(--nx-primary);outline-offset:2px}
:where(.nx-btn-secondary,.nx-btn-outline,.nx-btn[data-variant=secondary],.nx-btn[data-variant=outline]){background:color-mix(in srgb,var(--nx-fg) 6%,transparent);color:var(--nx-fg);border-color:var(--nx-border)}
:where(.nx-btn-secondary,.nx-btn-outline,.nx-btn[data-variant=secondary],.nx-btn[data-variant=outline]):hover{background:color-mix(in srgb,var(--nx-fg) 11%,transparent);filter:none}
:where(.nx-btn-ghost,.nx-btn[data-variant=ghost]){background:transparent;color:var(--nx-fg);border-color:var(--nx-border)}
:where(.nx-btn-ghost,.nx-btn[data-variant=ghost]):hover{background:var(--nx-surface);filter:none}
:where(.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn[data-variant=tertiary],.nx-btn[data-variant=text],.nx-btn[data-variant=link]){background:transparent;border-color:transparent;color:color-mix(in srgb,var(--nx-primary) 82%,var(--nx-fg));padding-inline:.7em}
:where(.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn[data-variant=tertiary],.nx-btn[data-variant=text],.nx-btn[data-variant=link]):hover{background:color-mix(in srgb,var(--nx-primary) 10%,transparent);filter:none}
:where(.nx-btn-soft,.nx-btn[data-variant=soft]){background:color-mix(in srgb,var(--nx-primary) 14%,transparent);color:color-mix(in srgb,var(--nx-primary) 82%,var(--nx-fg))}
:where(.nx-btn-danger,.nx-btn[data-variant=danger]){background:color-mix(in srgb,var(--nx-bad) 15%,transparent);color:color-mix(in srgb,var(--nx-bad) 80%,var(--nx-fg));border-color:color-mix(in srgb,var(--nx-bad) 35%,transparent)}
:where(.nx-btn,.nx-btn-primary,.nx-btn-secondary,.nx-btn-outline,.nx-btn-ghost,.nx-btn-tertiary,.nx-btn-text,.nx-btn-link,.nx-btn-soft,.nx-btn-danger,button):disabled{opacity:.45;cursor:default;transform:none;filter:none}
:where(.nx-badge){display:inline-flex;width:fit-content;max-width:100%;justify-self:start;align-self:flex-start;align-items:center;gap:.4em;line-height:1.4;font-size:.75rem;font-weight:600;padding:.3em .7em;border-radius:999px;background:color-mix(in srgb,var(--nx-primary) 16%,transparent);color:var(--nx-primary);border:1px solid color-mix(in srgb,var(--nx-primary) 28%,transparent)}
:where(.nx-input){width:100%;font:inherit;color:var(--nx-fg);background:var(--nx-surface);border:1px solid var(--nx-border);border-radius:calc(var(--nx-radius)*.65);padding:.75em 1em}
:where(.nx-label){display:block;font-size:.82rem;font-weight:500;color:var(--nx-muted);margin-bottom:.4em}
:where(.nx-stat){display:flex;flex-direction:column;gap:.25em}
:where(.nx-stat-value){font-size:clamp(1.5rem,3.4vw,2.2rem);font-weight:650;letter-spacing:-.03em;line-height:1.1;font-variant-numeric:tabular-nums}
:where(.nx-stat-label){font-size:.8rem;color:var(--nx-muted)}
:where(.nx-divider){border:0;border-top:1px solid var(--nx-border);margin:0}
:where(.nx-scroll-x){overflow-x:auto;max-width:100%}
:where(.nx-table){width:100%;border-collapse:collapse;font-size:.92rem}
:where(.nx-table th){text-align:left;font-size:.74rem;letter-spacing:.06em;text-transform:uppercase;color:var(--nx-muted);font-weight:600}
:where(.nx-table th,.nx-table td){padding:.7em .9em;border-bottom:1px solid var(--nx-border)}
:where(.nx-table tbody tr:hover){background:var(--nx-surface)}
:where(.nx-head){display:flex;align-items:center;gap:.75em;min-width:0;position:relative}
:where(.nx-head-icon){width:2.25em;height:2.25em;border-radius:.75em;display:grid;place-items:center;flex:none;color:var(--nx-primary,#d97757);background:color-mix(in srgb,var(--nx-primary,#d97757) 14%,transparent);border:1px solid color-mix(in srgb,var(--nx-primary,#d97757) 32%,transparent)}
:where(.nx-head-icon) svg{width:1.15em;height:1.15em}
:where(.nx-head-title){font-weight:600;font-size:1.02em;line-height:1.3;color:var(--nx-fg)}
:where(.nx-head-sub){font-size:.85em;color:var(--nx-muted);line-height:1.35}
:where(.nx-info){margin-left:auto;position:relative;flex:none}
:where(.nx-info)>summary{list-style:none;width:1.9em;height:1.9em;border-radius:999px;display:grid;place-items:center;cursor:pointer;color:var(--nx-muted);border:1px solid var(--nx-border)}
:where(.nx-info)>summary::-webkit-details-marker{display:none}
:where(.nx-info)>summary::before{content:"i";font:600 .8em/1 Georgia,serif;font-style:italic}
:where(.nx-info)>summary:hover,:where(.nx-info)[open]>summary{color:var(--nx-fg);border-color:color-mix(in srgb,var(--nx-fg) 35%,transparent)}
:where(.nx-info-body){position:absolute;right:0;top:calc(100% + .4em);z-index:5;width:min(17em,78vw);padding:.7em .85em;border-radius:.8em;background:var(--nx-bg,#1f1f1f);border:1px solid var(--nx-border);box-shadow:0 10px 30px rgba(0,0,0,.35);font-size:.86em;line-height:1.5;color:var(--nx-muted)}
:where(select.nx-input){appearance:none;-webkit-appearance:none;padding-right:2.2em;cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239a9a9a' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right .7em center;background-size:1em}
:where(.nx-flow){list-style:none;margin:0;padding:0;display:grid}
:where(.nx-flow)>li{display:grid;grid-template-columns:2.75em minmax(0,1fr);gap:.85em;position:relative;padding-bottom:1.1em}
:where(.nx-flow)>li:last-child{padding-bottom:0}
:where(.nx-flow)>li:nth-child(4n+1){--fc:var(--nx-primary,#d97757);--fc2:var(--nx-accent,#6a9bcc)}
:where(.nx-flow)>li:nth-child(4n+2){--fc:var(--nx-accent,#6a9bcc);--fc2:#3fb950}
:where(.nx-flow)>li:nth-child(4n+3){--fc:#3fb950;--fc2:#e3b341}
:where(.nx-flow)>li:nth-child(4n){--fc:#e3b341;--fc2:var(--nx-primary,#d97757)}
:where(.nx-flow)>li:not(:last-child)::before{content:"";position:absolute;left:calc(1.375em - 1px);top:2.9em;bottom:.35em;width:2px;border-radius:2px;background:linear-gradient(var(--fc),var(--fc2));opacity:.6}
:where(.nx-flow)>li:not(:last-child)::after{content:"";position:absolute;left:calc(1.375em - 5px);bottom:0;border:5px solid transparent;border-top:7px solid var(--fc2);opacity:.85}
:where(.nx-flow-node){width:2.75em;height:2.75em;border-radius:.9em;display:grid;place-items:center;font-weight:700;color:var(--fc);background:color-mix(in srgb,var(--fc) 15%,transparent);border:1px solid color-mix(in srgb,var(--fc) 45%,transparent);position:relative;z-index:1}
:where(.nx-flow-node) svg{width:1.3em;height:1.3em}
:where(.nx-flow-card){border:1px solid var(--nx-border);background:var(--nx-surface);border-radius:calc(var(--nx-radius,16px)*.75);padding:.75em .95em;min-width:0}
:where(.nx-flow-step){font-size:.7em;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:var(--fc)}
:where(.nx-flow-title){font-weight:650;font-size:1.02em;margin:.1em 0 .15em;color:var(--nx-fg)}
:where(.nx-flow-text){margin:0;color:var(--nx-muted);line-height:1.55}
:where(.nx-tile){box-sizing:border-box;min-width:0;display:flex;flex-direction:column;gap:var(--nx-s4);padding:var(--nx-pad);border-radius:var(--nx-r-tile);background:var(--nx-surface);border:1px solid var(--nx-border)}
:where(.nx-inner){border-radius:var(--nx-r-inner);background:var(--nx-surface-2);padding:var(--nx-s3) var(--nx-s4)}
:where(.nx-bento){display:grid;gap:var(--nx-s4);grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));grid-auto-flow:dense;align-items:stretch}
:where(.nx-split){display:grid;gap:var(--nx-s5);grid-template-columns:minmax(0,2fr) minmax(0,3fr);align-items:stretch}
:where(.nx-hero){margin:0;font-size:var(--nx-fs-8);font-weight:600;letter-spacing:-.03em;line-height:var(--nx-lh-tight);font-variant-numeric:tabular-nums;white-space:nowrap}
:where(.nx-unit){font-size:.42em;font-weight:400;letter-spacing:0;color:var(--nx-muted);margin-left:.25em;white-space:nowrap}
:where(.nx-legend){display:flex;flex-wrap:wrap;gap:var(--nx-s2) var(--nx-s4);font-size:var(--nx-fs-2);color:var(--nx-muted)}
:where(.nx-legend>*){display:inline-flex;align-items:center;gap:6px}
:where(.nx-swatch){width:10px;height:10px;border-radius:3px;flex:none;background:var(--c,var(--nx-c1))}
:where(.nx-graph){position:relative;min-height:80px}
:where(.nx-graph:not(.nx-graph-ready)){display:flex;flex-wrap:wrap;gap:12px}
:where(.nx-gnode){box-sizing:border-box;z-index:1;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:14px;background:var(--nx-surface);border:1px solid var(--nx-border);font-size:var(--nx-fs-3);line-height:1.35;transition:opacity .25s,border-color .25s,background .25s}
:where(.nx-gnode .nx-icon){color:var(--nx-primary)}
:where(.nx-gnode small,.nx-gsub){display:block;color:var(--nx-muted);font-size:var(--nx-fs-2)}
:where(.nx-gnode[data-tone=primary],.nx-gnode.nx-on){border-color:color-mix(in srgb,var(--nx-primary) 60%,transparent);background:color-mix(in srgb,var(--nx-primary) 14%,var(--nx-surface))}
:where(.nx-gnode[data-tone=accent]){border-color:color-mix(in srgb,var(--nx-accent) 55%,transparent);background:color-mix(in srgb,var(--nx-accent) 12%,var(--nx-surface))}
:where(.nx-entity){display:block;padding:0;min-width:168px;overflow:hidden}
:where(.nx-entity>header){padding:9px 14px;font-weight:600;border-bottom:1px solid var(--nx-border);background:color-mix(in srgb,var(--nx-fg) 4%,transparent)}
:where(.nx-entity>ul){list-style:none;margin:0;padding:6px 0}
:where(.nx-entity li){display:flex;justify-content:space-between;gap:14px;padding:3px 14px;font-size:var(--nx-fs-2)}
:where(.nx-entity li>i){font-style:normal;color:var(--nx-muted);font-family:ui-monospace,Menlo,monospace;font-size:.92em}
:where(.nx-entity li[data-key])::before{content:attr(data-key);order:-1;font-size:10px;font-weight:700;color:var(--nx-primary);margin-right:-8px;min-width:18px}
:where(.nx-gedges){position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:0}
:where(.nx-gedge){fill:none;stroke:color-mix(in srgb,var(--nx-fg) 38%,transparent);stroke-width:1.5;transition:stroke .25s,opacity .25s}
:where(.nx-gedge.nx-on){stroke:var(--nx-primary);stroke-width:2}
:where(.nx-gdash){stroke-dasharray:5 5}
:where(.nx-gflow){fill:var(--nx-primary)}
:where(.nx-glabel,.nx-gcard){position:absolute;z-index:2;transform:translate(-50%,-50%);white-space:nowrap;font-size:var(--nx-fs-1);line-height:1.5;color:var(--nx-muted)}
:where(.nx-glabel){padding:1px 8px;border-radius:999px;background:var(--nx-bg,#212121);border:1px solid var(--nx-border)}
:where(.nx-ggroup){position:absolute;z-index:0;border:1px dashed color-mix(in srgb,var(--nx-fg) 20%,transparent);border-radius:18px;background:color-mix(in srgb,var(--nx-fg) 3%,transparent)}
:where(.nx-ggroup>span){position:absolute;top:7px;left:12px;font-size:var(--nx-fs-1);font-weight:600;color:var(--nx-muted)}
:where(.nx-graph .nx-dim){opacity:.32}
:where(.nx-avatar){width:2.4em;height:2.4em;border-radius:50%;display:inline-grid;place-items:center;font-weight:700;background:color-mix(in srgb,var(--nx-fg) 10%,transparent);color:var(--nx-fg);border:1px solid var(--nx-border);flex:none}
${spacingRules()}
:where(.nx-icon){display:inline-flex;align-items:center;justify-content:center;width:var(--nx-icon,1.25em);height:var(--nx-icon,1.25em);flex:none;vertical-align:-.22em}
:where(.nx-icon>svg){width:100%;height:100%}
:where(.nx-icon-lg){--nx-icon:1.75em}
:where(.nx-icon-xl){--nx-icon:2.5em}
:where(.nx-icon-box){display:inline-grid;place-items:center;flex:none;width:var(--nx-box,2.6em);height:var(--nx-box,2.6em);box-sizing:border-box;border-radius:calc(var(--nx-radius)*.7);background:color-mix(in srgb,var(--nx-primary) 16%,transparent);color:var(--nx-primary);border:1px solid color-mix(in srgb,var(--nx-primary) 26%,transparent)}
:where(.nx-icon-box>svg,.nx-icon-box>.nx-icon){width:52%;height:52%}
:where(.nx-items-start){align-items:flex-start}
:where(.nx-items-center){align-items:center}
:where(.nx-items-end){align-items:flex-end}
:where(.nx-items-stretch){align-items:stretch}
:where(.nx-items-baseline){align-items:baseline}
:where(.nx-justify-start){justify-content:flex-start}
:where(.nx-justify-center){justify-content:center}
:where(.nx-justify-end){justify-content:flex-end}
:where(.nx-justify-between){justify-content:space-between}
:where(.nx-self-start){align-self:flex-start}
:where(.nx-self-center){align-self:center}
:where(.nx-self-end){align-self:flex-end}
:where(.nx-text-left){text-align:left}
:where(.nx-text-center){text-align:center}
:where(.nx-text-right){text-align:right}
:where(.nx-wrap){flex-wrap:wrap}
:where(.nx-nowrap){flex-wrap:nowrap}
:where(.nx-grow){flex:1 1 0;min-width:0}
:where(.nx-full){width:100%}
:where(.nx-min-0){min-width:0}
:where(.nx-cols-2){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(2,minmax(0,1fr))}
:where(.nx-cols-3){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(3,minmax(0,1fr))}
:where(.nx-cols-4){display:grid;gap:var(--nx-gap);grid-template-columns:repeat(4,minmax(0,1fr))}
:where(select:not([class])){appearance:none;-webkit-appearance:none;font:inherit;color:var(--nx-fg);min-height:var(--nx-h);max-width:100%;background-color:var(--nx-surface);border:1px solid var(--nx-border);border-radius:calc(var(--nx-radius)*.65);padding:0 2.3em 0 .9em;padding-right:2.3em!important;cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239a9a9a' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right .8em center!important;background-size:1em!important}
:where(option){background:var(--nx-bg);color:var(--nx-fg)}
:where(input:not([class]):not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]):not([type=button]):not([type=submit]),textarea:not([class])){font:inherit;color:var(--nx-fg);background:var(--nx-surface);border:1px solid var(--nx-border);border-radius:calc(var(--nx-radius)*.65);padding:.6em .9em;min-height:var(--nx-h);max-width:100%;box-sizing:border-box}
:where(button:not([class]):not([data-nx3d] *):not([style])){font:inherit;font-weight:600;font-size:.92rem;min-height:40px;padding:.5em 1.1em;border-radius:calc(var(--nx-radius)*.7);border:1px solid var(--nx-border);background:color-mix(in srgb,var(--nx-fg) 7%,transparent);color:var(--nx-fg);cursor:pointer}
:where(input[type=checkbox]:not(.nx-switch),input[type=radio]){accent-color:var(--nx-primary);width:18px;height:18px}
:where(.nx-fields){display:grid;gap:var(--nx-s4);grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));align-items:start}
:where(.nx-field){display:grid;gap:6px;align-content:start;min-width:0}
:where(.nx-field>.nx-label,.nx-field>label){display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0;font-size:.82rem;font-weight:500;line-height:1.4;color:var(--nx-muted)}
:where(.nx-value){color:var(--nx-fg);font-weight:600;font-variant-numeric:tabular-nums}
:where(.nx-field>input:not([type=checkbox]):not([type=radio]),.nx-field>select,.nx-field>.nx-segment){width:100%;min-height:var(--nx-h)}
:where(.nx-segment){display:flex;gap:2px;padding:3px;min-height:var(--nx-h);box-sizing:border-box;border-radius:calc(var(--nx-radius)*.75);background:color-mix(in srgb,var(--nx-fg) 7%,transparent);max-width:100%;overflow-x:auto}
:where(.nx-segment>button){flex:1 1 auto;font:inherit;font-size:.88rem;font-weight:500;line-height:1.2;padding:.45em .9em;border:0;border-radius:calc(var(--nx-radius)*.55);background:transparent;color:color-mix(in srgb,var(--nx-fg) 78%,transparent);cursor:pointer;white-space:nowrap;transition:background .15s ease,color .15s ease}
:where(.nx-segment>button:hover){color:var(--nx-fg)}
:where(.nx-segment>button[aria-pressed=true],.nx-segment>button[aria-selected=true],.nx-segment>button.is-on){background:color-mix(in srgb,var(--nx-fg) 13%,transparent);color:var(--nx-fg);font-weight:600}
:where(.nx-switch){appearance:none;-webkit-appearance:none;flex:none;width:42px;height:26px;margin:0;border-radius:99px;background:color-mix(in srgb,var(--nx-fg) 22%,transparent);position:relative;cursor:pointer;transition:background .18s ease}
:where(.nx-switch)::before{content:"";position:absolute;inset:3px auto 3px 3px;width:20px;border-radius:50%;background:#fff;transition:translate .18s ease}
:where(.nx-switch:checked){background:var(--nx-primary)}
:where(.nx-switch:checked)::before{translate:16px 0}
:where(.nx-stats){display:grid;gap:var(--nx-s4);grid-template-columns:repeat(auto-fit,minmax(min(100%,108px),1fr));align-items:start}
:where(.nx-num){font-variant-numeric:tabular-nums}
:where(.nx-kv){display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 16px;margin:0}
:where(.nx-kv>dt){color:var(--nx-muted)}
:where(.nx-kv>dd){margin:0;text-align:right;font-variant-numeric:tabular-nums}
:where(.nx-list){list-style:none;margin:0;padding:0;display:grid}
:where(.nx-list>*){display:flex;align-items:center;gap:12px;min-height:48px;padding:10px 0;box-sizing:border-box}
:where(.nx-list>*+*){border-top:1px solid var(--nx-border)}
:where(.nx-meter){--v:0;display:block;height:8px;border-radius:99px;background:color-mix(in srgb,var(--nx-fg) 10%,transparent);overflow:hidden}
:where(.nx-meter)::before{content:"";display:block;height:100%;width:calc(clamp(0,var(--v),1)*100%);border-radius:inherit;background:var(--nx-primary);transition:width .25s ease}
:where(.nx-track){--v:0;--m:28px;position:relative;height:var(--m);margin:4px 0}
:where(.nx-track)::before{content:"";position:absolute;inset:calc(50% - 2px) 0 auto;height:4px;border-radius:9px;background:linear-gradient(90deg,var(--nx-primary) calc(clamp(0,var(--v),1)*100%),color-mix(in srgb,var(--nx-fg) 13%,transparent) 0)}
:where(.nx-track-dot){position:absolute;top:0;left:calc(clamp(0,var(--v),1)*(100% - var(--m)));width:var(--m);height:var(--m);border-radius:50%;display:grid;place-items:center;background:var(--nx-bg);border:1.5px solid var(--nx-primary);color:var(--nx-primary);box-sizing:border-box;transition:left .25s ease}
:where(.nx-track-dot>svg,.nx-track-dot>.nx-icon){width:58%;height:58%}
:where(.nx-track-dot .nx-icon[data-icon$=plane]){rotate:45deg}
:where([data-tone=good]){--nx-primary:var(--nx-good)}
:where([data-tone=warn]){--nx-primary:var(--nx-warn)}
:where([data-tone=bad]){--nx-primary:var(--nx-bad)}
:where([data-tone=info]){--nx-primary:var(--nx-info)}
:where(.nx-card .nx-card){background:color-mix(in srgb,var(--nx-fg) 4%,transparent);border-color:transparent;border-radius:calc(var(--nx-radius)*.75);padding:clamp(12px,2vw,16px)}
:where(button,select,input,textarea,summary,a):focus-visible{outline:2px solid var(--nx-primary);outline-offset:2px}
@media (min-width:640px){:where(.nx-bento>.nx-span-2){grid-column:span 2}:where(.nx-bento>.nx-tall){grid-row:span 2}}
@media (max-width:560px){:where(.nx-split){grid-template-columns:minmax(0,1fr)}}
@media (max-width:620px){:where(.nx-cols-3,.nx-cols-4){grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:420px){:where(.nx-cols-2,.nx-cols-3,.nx-cols-4){grid-template-columns:minmax(0,1fr)}}
@media (prefers-reduced-motion:reduce){:where(.nx-btn){transition:none}}
`.trim();

/**
 * Sliders: a thin track filled up to a round thumb. A range input cannot see its own value in CSS, so a few bytes of script keep `--f` (0..1) in
 * step, including when code sets `.value`. Left out when the page styles its own thumb, so two designs never fight.
 */
const THUMB = "-webkit-appearance:none;appearance:none;box-sizing:border-box;width:20px;height:20px;border:0;border-radius:50%;background:var(--nx-primary);cursor:grab;";
const RAIL = "box-sizing:border-box;height:5px;border:0;border-radius:9px;";
export const RANGE_CSS = `:where(input[type=range]){-webkit-appearance:none;appearance:none;box-sizing:border-box;width:100%;min-width:0;height:var(--nx-h);margin:0;padding:0;background:transparent;border:0;cursor:pointer}
:where(input[type=range])::-webkit-slider-runnable-track{${RAIL}background:linear-gradient(90deg,var(--nx-primary) calc(var(--f,0)*100%),color-mix(in srgb,var(--nx-fg) 18%,transparent) 0)}
:where(input[type=range])::-webkit-slider-thumb{${THUMB}margin-top:-7.5px}
:where(input[type=range])::-moz-range-track{${RAIL}background:color-mix(in srgb,var(--nx-fg) 18%,transparent)}
:where(input[type=range])::-moz-range-progress{${RAIL}background:var(--nx-primary)}
:where(input[type=range])::-moz-range-thumb{${THUMB}}
:where(.nx-field>input[type=range],label>input[type=range]){margin-block:-8px}`;
export const RANGE_RUNTIME = `(function(){var P=HTMLInputElement.prototype,d=Object.getOwnPropertyDescriptor(P,"value");function f(e){if(e&&e.type==="range"){var a=+(e.min||0),b=+(e.max||100);e.style.setProperty("--f",b>a?((+e.value-a)/(b-a)).toFixed(4):0)}}function all(){document.querySelectorAll("input[type=range]").forEach(f)}try{Object.defineProperty(P,"value",{configurable:true,enumerable:d.enumerable,get:d.get,set:function(v){d.set.call(this,v);f(this)}})}catch(e){}document.addEventListener("input",function(e){f(e.target)},true);document.addEventListener("DOMContentLoaded",function(){all();new MutationObserver(all).observe(document.body,{childList:true,subtree:true})})})();`;

/** True when the page styles its own slider thumb or track. */
export const ownsSlider = (html: string): boolean => /slider-(?:thumb|runnable-track)|-moz-range|-webkit-appearance\s*:\s*slider/i.test(html);

/** True when the HTML has native controls, which the kit styles even if no kit class is used. */
export const usesControls = (html: string): boolean => /<(?:input|select|textarea|button|progress)\b/i.test(html);

/** `<style>` block injected into the iframe (only when `nx-` classes are used). */
export const PRIMITIVES_STYLE_TAG = `<style data-nx-primitives>${PRIMITIVES_CSS}</style>`;

/** True when the HTML references the primitives kit. Cheap, run on every paint. */
export function usesPrimitives(html: string): boolean {
  return html.includes("nx-");
}

/** Class names in the kit, for tooling and prompt generation. */
export const PRIMITIVE_CLASSES = [
  "nx-page",
  "nx-container",
  "nx-section",
  "nx-stack",
  "nx-row",
  "nx-between",
  "nx-center",
  "nx-grid",
  "nx-grid-2",
  "nx-grid-3",
  "nx-card",
  "nx-glass",
  "nx-h1",
  "nx-h2",
  "nx-h3",
  "nx-lead",
  "nx-muted",
  "nx-eyebrow",
  "nx-gradient-text",
  "nx-btn",
  "nx-btn-ghost",
  "nx-btn-secondary",
  "nx-btn-tertiary",
  "nx-badge",
  "nx-input",
  "nx-label",
  "nx-stat",
  "nx-stat-value",
  "nx-stat-label",
  "nx-divider",
  "nx-scroll-x",
  "nx-table",
  "nx-avatar",
  "nx-head",
  "nx-head-icon",
  "nx-head-title",
  "nx-head-sub",
  "nx-info",
  "nx-info-body",
] as const;

/** Form, figure and progress pieces. Documented in the flow prompt and to the design agent. */
export const CONTROL_CLASSES = ["nx-fields", "nx-field", "nx-value", "nx-segment", "nx-switch", "nx-stats", "nx-kv", "nx-list", "nx-meter", "nx-track", "nx-track-dot"] as const;

/** Alignment, icon and column utilities. Documented in the flow prompt, not the legacy kit prompt. */
export const ALIGNMENT_CLASSES = [
  "nx-items-start", "nx-items-center", "nx-items-end", "nx-items-stretch", "nx-items-baseline",
  "nx-justify-start", "nx-justify-center", "nx-justify-end", "nx-justify-between",
  "nx-self-start", "nx-self-center", "nx-self-end",
  "nx-text-left", "nx-text-center", "nx-text-right",
  "nx-wrap", "nx-nowrap", "nx-grow", "nx-full", "nx-min-0", "nx-cols-2", "nx-cols-3", "nx-cols-4",
  "nx-stage", "nx-layer", "nx-overlay", "nx-circle", "nx-ring", "nx-dot", "nx-clip",
] as const;

/** Spacing utilities (`nx-gap-N`, `nx-p-N`, `nx-mt-N`, N = 1..6), generated from the scale. */
export const SPACING_CLASSES = [1, 2, 3, 4, 5, 6].flatMap((n) => [`nx-gap-${n}`, `nx-p-${n}`, `nx-mt-${n}`]);

/** The spacing scale in pixels, index = `nx-gap-N` / `--nx-sN` minus one. */
export const SPACING_SCALE = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export type PrimitiveClass = (typeof PRIMITIVE_CLASSES)[number];

/**
 * Prompt rule that teaches the model to use the kit. It is deliberately short:
 * the whole point is to spend fewer tokens on boilerplate CSS.
 */
export const PRIMITIVES_PROMPT = `UI KIT (pre-styled, loaded in <head> before any of your HTML streams): compose from these classes instead of hand-writing their CSS.
layout: nx-page (on <body>), nx-container, nx-section, nx-stack (column), nx-row (wrapping row), nx-between, nx-center, nx-grid / nx-grid-2 / nx-grid-3 (auto-fit responsive)
surfaces: nx-card, nx-glass
type: nx-h1, nx-h2, nx-h3, nx-lead, nx-muted, nx-eyebrow, nx-gradient-text
header and detail: nx-head (+ nx-head-icon, nx-head-title, nx-head-sub); nx-info (a details element whose summary is an info button) with nx-info-body
controls: nx-btn (primary) with nx-btn-secondary, nx-btn-ghost or nx-btn-tertiary for the other actions (each works alone too), nx-badge, nx-input, nx-label
data: nx-stat (+ nx-stat-value, nx-stat-label), nx-table inside nx-scroll-x, nx-divider, nx-avatar
KIT CLASSES COUNT AS CRITICAL STYLING. They exist before the body streams, so an element using one does NOT need inline style for what the class already gives it (layout, padding, surface, border, radius, type scale). This overrides the inline-CSS rule for those properties. Add inline style or your final <style> only for what is distinctive: hero treatment, custom backgrounds, accent colours, animation, bespoke components.
The kit reads your tokens (--bg, --fg, --primary, --accent, --surface, --border, --muted, --radius, --font): declare them on <html style="..."> and everything is themed. Kit rules have zero specificity, so any CSS you write wins. Never redefine a kit class.
Example: <section class="nx-section"><div class="nx-container nx-stack"><span class="nx-eyebrow">Pricing</span><h1 class="nx-h1">Simple plans</h1><div class="nx-grid"><article class="nx-card nx-stack"><h3 class="nx-h3">Pro</h3><p class="nx-stat-value">$29</p><a class="nx-btn" href="#">Start</a></article></div></div></section>
Less CSS means a shorter document and a faster stream.`;
