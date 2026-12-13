import { EDGE_FADE_CSS } from "../styles/edgeFade.js";
/**
 * Styles for the Netra UI kit, on the host tokens (`--nx-*`) with a 4px spacing grid, three radii, a five-step type scale and a
 * tone system (primary, info, good, warn, bad, muted) mixed from the theme so every component matches the page in dark and light.
 * Everything sits in `:where()` so a host or a model can override any rule with a plain class.
 */
export const UIKIT_CSS = String.raw`
${EDGE_FADE_CSS}
:where(.nxk-lab-view>.nx-edge){position:absolute;inset:0}
:where(.nxk-stat>.nx-edge){margin-top:auto}
:where(.nx-edge>.nxk-spark,.nx-edge>img){display:block}
:where(.nxk){--k-fg:var(--nx-fg,light-dark(#171717,#f2f2f2));--k-muted:var(--nx-muted,light-dark(#666666,#999999));--k-bg:var(--nx-bg,light-dark(#ffffff,#121212));--k-line:var(--nx-border,light-dark(#ebebeb,rgba(255,255,255,.1)));
--k-surface:var(--nx-surface,light-dark(#f7f7f7,#1a1a1a));--k-panel:var(--nx-panel,light-dark(#ffffff,#242424));--k-raised:var(--nx-well,light-dark(#ebebeb,#222222));
--k-primary:var(--nx-primary,light-dark(#155dfc,#3392ff));--k-primary-fill:var(--nx-primary-fill,light-dark(color-mix(in srgb,var(--k-primary) 88%,#000),color-mix(in srgb,var(--k-primary) 70%,#000)));--k-primary-to:var(--nx-primary-to,color-mix(in srgb,var(--k-primary) 86%,#000));--k-info:var(--nx-info,light-dark(#2563eb,#60a5fa));--k-good:var(--nx-good,light-dark(#18794e,#3dd68c));--k-warn:var(--nx-warn,light-dark(#a35200,#ffc53d));--k-bad:var(--nx-bad,light-dark(#c9252d,#ff6369));
--k-shadow-card:var(--nx-shadow-card,light-dark(0 1px 1px rgb(0 0 0/.05),0 1px 1px rgb(0 0 0/.16)));--k-shadow-hair:light-dark(0 0 0 1px rgb(0 0 0/.06),0 0 0 1px rgb(255 255 255/.08));--k-shadow-btn:light-dark(0 1px 2px rgb(0 0 0/.06),0 1px 2px rgb(0 0 0/.22));--k-hi:inset 0 1px 0 0 light-dark(rgb(255 255 255/.28),rgb(255 255 255/.14));--k-well-in:inset 0 1px 1px 0 light-dark(rgb(0 0 0/.04),rgb(0 0 0/.28));
--k-s1:4px;--k-s2:8px;--k-s3:12px;--k-s4:16px;--k-s5:20px;--k-s6:24px;--k-s8:32px;
--k-r1:10px;--k-r2:14px;--k-r3:20px;--k-rf:999px;
--k-f1:12px;--k-f2:13px;--k-f3:14px;--k-f4:16px;--k-f5:20px;--k-f6:24px;
--k-ease:cubic-bezier(.22,1,.36,1);
--nxk-c1:var(--palette-1,var(--k-primary));--nxk-c2:var(--palette-2,light-dark(#14b8a6,#2dd4bf));--nxk-c3:var(--palette-3,light-dark(#84cc16,#a3e635));--nxk-c4:var(--palette-4,light-dark(#ec4899,#f472b6));--nxk-c5:var(--palette-5,light-dark(#8b5cf6,#a78bfa));--nxk-c6:var(--palette-6,light-dark(#0ea5e9,#38bdf8));--nxk-c7:var(--k-bad);--nxk-c8:light-dark(#f59e0b,#fbbf24);
color:var(--k-fg);font:var(--k-f3)/1.5 var(--nx-font,Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif);font-feature-settings:"cv11","ss01";display:flex;flex-direction:column;gap:var(--k-s4);min-width:0}
:where(.nxk *,.nxk *::before,.nxk *::after){box-sizing:border-box}
/* One layout on every screen, sized to the space it gets: roomy on desktop, compact on phones (container queries on the kit root). */
:where(.nxk){container-type:inline-size}
:where(.nxk>*){font-size:var(--k-f3)}
@container (max-width:520px){:where(.nxk>*){--k-s3:10px;--k-s4:12px;--k-s5:16px;--k-s6:18px;--k-s8:24px;--k-f1:11px;--k-f2:12px;--k-f3:13px;--k-f4:15px;--k-f5:18px;--k-f6:21px;--k-r2:10px;--k-r3:14px;--k-stat:22px;--k-node:8px 10px}}
@container (min-width:860px){:where(.nxk>*){--k-s4:20px;--k-s5:24px;--k-s6:28px;--k-f2:13.5px;--k-f3:15px;--k-f4:17px;--k-f5:22px;--k-f6:28px;--k-stat:32px}}
:where(.nxk p){margin:0}
:where(.nxk-frame){display:block;width:100%;height:120px;border:0;background:transparent;color-scheme:inherit}
:where(.nxk a){color:var(--k-primary);text-underline-offset:2px}
:where(.nxk code){font:.92em ui-monospace,SFMono-Regular,Menlo,monospace;padding:.1em .35em;border-radius:6px;background:var(--k-raised)}
:where(.nxk .nxk-grow){flex:1;min-width:0}
:where(.nxk .nxk-muted){color:var(--k-muted)}:where(.nxk .nxk-small){font-size:var(--k-f1)}
:where(.nxk .nxk-eyebrow){font-size:11px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--k-muted)}

/* layout */
:where(.nxk-stack){display:flex;flex-direction:column;gap:var(--g,12px);min-width:0}
:where(.nxk-row){display:flex;flex-wrap:wrap;gap:var(--g,8px);min-width:0}
:where(.nxk-gridwrap){container-type:inline-size;min-width:0}
:where(.nxk-grid){display:grid;gap:var(--g,12px);grid-template-columns:repeat(var(--tracks,3),minmax(0,1fr))}
:where(.nxk-split){display:grid;gap:var(--g,14px);grid-template-columns:var(--split,minmax(0,1fr) minmax(0,1fr));align-items:stretch}
:where(.nxk-cell){display:flex;flex-direction:column;min-width:0;container-type:inline-size}
:where(.nxk-cell>*){flex:1}
:where(.nxk-cell>.nxk-table,.nxk-cell>.nxk-card,.nxk-cell>.nxk-chart,.nxk-cell>.nxk-stat,.nxk-cell>.nxk-tabs){height:100%}
:where(.nxk-cell>.nxk-controls,.nxk-cell>.nxk-stack>.nxk-controls:last-child){flex:1 1 auto}
@container (max-width:560px){:where(.nxk-grid:not([data-keep])),:where(.nxk-split){grid-template-columns:minmax(0,1fr)}:where(.nxk-grid:not([data-keep])>.nxk-cell){grid-column:auto!important;grid-row:auto!important}}
@container (max-width:300px){:where(.nxk-grid[data-keep]){grid-template-columns:repeat(2,minmax(0,1fr))}:where(.nxk-grid[data-keep]>.nxk-cell){grid-column:auto!important}}
:where(.nxk-card){display:flex;flex-direction:column;gap:var(--k-s3);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);min-width:0}
:where(.nxk-card[data-tone]){border-color:color-mix(in srgb,var(--t) 36%,transparent);background:color-mix(in srgb,var(--t) 7%,var(--k-panel))}
:where(.nxk-card-head){display:flex;align-items:flex-start;gap:var(--k-s3)}
:where(.nxk-card-title){margin:0;font-size:var(--k-f4);font-weight:650;line-height:1.3;letter-spacing:-.01em}
:where(.nxk-card-desc){margin-top:2px;color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-card-body){display:flex;flex-direction:column;gap:var(--k-s3)}
:where(.nxk-card-foot){padding-top:var(--k-s3);border-top:1px solid var(--k-line);color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-section){display:flex;flex-direction:column;gap:var(--k-s2)}
:where(.nxk-sep){border:0;border-top:1px solid var(--k-line);margin:var(--k-s1) 0;width:100%}
:where(.nxk-sep-l){display:flex;align-items:center;gap:var(--k-s3);color:var(--k-muted);font-size:var(--k-f1);font-weight:600;letter-spacing:.06em;text-transform:uppercase}
:where(.nxk-sep-l)::before,:where(.nxk-sep-l)::after{content:"";flex:1;border-top:1px solid var(--k-line)}

/* text */
:where(.nxk-h1){margin:0;font-size:var(--k-f6);font-weight:700;line-height:1.2;letter-spacing:-.02em}
:where(.nxk-h2){margin:0;font-size:var(--k-f5);font-weight:650;line-height:1.25;letter-spacing:-.015em}
:where(.nxk-h3){margin:0;font-size:var(--k-f4);font-weight:650;line-height:1.3}
:where(.nxk-h4){margin:0;font-size:var(--k-f3);font-weight:650;line-height:1.4}
:where(.nxk-text){line-height:1.6}:where(.nxk-text[data-tone=muted]){color:var(--k-muted)}
:where(.nxk-text[data-size=sm]){font-size:var(--k-f2)}:where(.nxk-text[data-size=lg]){font-size:var(--k-f4);line-height:1.55}
:where(.nxk-code){margin:0;border-radius:var(--k-r2);border:1px solid var(--k-line);background:color-mix(in srgb,var(--k-fg) 3%,var(--k-bg));overflow:hidden}
:where(.nxk-code figcaption){display:flex;justify-content:space-between;gap:var(--k-s2);padding:var(--k-s2) var(--k-s3);border-bottom:1px solid var(--k-line);font-size:var(--k-f1);color:var(--k-muted)}
:where(.nxk-code-lang){font-family:ui-monospace,monospace;text-transform:lowercase}
:where(.nxk-code pre){margin:0;padding:var(--k-s3) var(--k-s4);overflow:auto;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}
:where(.nxk-code pre code){padding:0;background:none;color:var(--k-tk-fg)}
:where(.nxk-code){--k-tk-fg:light-dark(#24292f,#e6edf3);--k-tk-kw:light-dark(#cf222e,#ff7b72);--k-tk-str:light-dark(#0a3069,#a5d6ff);--k-tk-num:light-dark(#0550ae,#79c0ff);--k-tk-com:light-dark(#6e7781,#8b949e);--k-tk-fn:light-dark(#8250df,#d2a8ff);--k-tk-type:light-dark(#953800,#ffa657);--k-tk-prop:light-dark(#116329,#7ee787);--k-tk-tag:light-dark(#116329,#7ee787);--k-tk-attr:light-dark(#0550ae,#79c0ff);--k-tk-var:light-dark(#953800,#ffa657);--k-tk-lit:light-dark(#0550ae,#79c0ff);--k-tk-op:light-dark(#cf222e,#ff7b72)}
:where(.nxk-tk-kw){color:var(--k-tk-kw)}:where(.nxk-tk-str){color:var(--k-tk-str)}:where(.nxk-tk-num){color:var(--k-tk-num)}:where(.nxk-tk-com){color:var(--k-tk-com);font-style:italic}:where(.nxk-tk-fn){color:var(--k-tk-fn)}:where(.nxk-tk-type){color:var(--k-tk-type)}:where(.nxk-tk-prop){color:var(--k-tk-prop)}:where(.nxk-tk-tag){color:var(--k-tk-tag)}:where(.nxk-tk-attr){color:var(--k-tk-attr)}:where(.nxk-tk-var){color:var(--k-tk-var)}:where(.nxk-tk-lit){color:var(--k-tk-lit)}:where(.nxk-tk-op){color:var(--k-tk-op)}
:where(.nxk-code figcaption){align-items:center}
:where(.nxk-code-title){display:inline-flex;align-items:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:where(.nxk-code-dots){display:inline-flex;gap:5px}:where(.nxk-code-dots i){width:9px;height:9px;border-radius:50%;background:color-mix(in srgb,var(--k-fg) 16%,transparent)}
:where(.nxk-code-tools){display:inline-flex;align-items:center;gap:var(--k-s2);flex:none}
:where(.nxk-code-copy){display:inline-flex;align-items:center;gap:4px;font:inherit;font-size:var(--k-f1);color:var(--k-muted);background:none;border:1px solid transparent;border-radius:6px;padding:2px 6px;cursor:pointer}
:where(.nxk-code-copy:hover){color:var(--k-fg);border-color:var(--k-line);background:var(--k-panel)}
:where(.nxk-code-copy[data-done="1"]){color:var(--k-good)}
:where(.nxk-host){display:flex;flex-direction:column;gap:var(--k-s3);min-width:0}
:where(.nxk-slot){display:flex;flex-direction:column;gap:var(--k-s2);min-width:0}
:where(.nxk-item-slot){display:flex;flex-direction:column;gap:var(--k-s2);margin-top:var(--k-s2);min-width:0}
:where(.nxk-actions){display:flex;flex-wrap:wrap;align-items:center;gap:var(--k-s2)}
:where(.nxk-quote){margin:0;padding:var(--k-s2) var(--k-s4);border-left:3px solid var(--k-primary);font-size:var(--k-f4);line-height:1.55}
:where(.nxk-quote cite){display:block;margin-top:var(--k-s2);font-size:var(--k-f2);font-style:normal;color:var(--k-muted)}
:where(.nxk-kbds){display:inline-flex;align-items:center;gap:var(--k-s1);color:var(--k-muted);font-size:var(--k-f1)}
:where(.nxk-kbd){min-width:22px;height:22px;padding:0 6px;display:inline-grid;place-items:center;border-radius:6px;border:1px solid var(--k-line);border-bottom-width:2px;background:var(--k-surface);font:600 11px ui-monospace,monospace;color:var(--k-fg)}

/* display */
:where(.nxk-badge){--t:var(--k-muted);display:inline-flex;width:fit-content;max-width:100%;align-items:center;gap:4px;height:22px;padding:0 var(--k-s2);border-radius:var(--k-rf);font-size:var(--k-f1);font-weight:600;line-height:1;white-space:nowrap;color:color-mix(in srgb,var(--t) 80%,var(--k-fg));background:color-mix(in srgb,var(--t) 15%,transparent);border:1px solid transparent;vertical-align:middle}
:where(.nxk-badge:not([data-tone])){--t:var(--k-fg);color:var(--k-fg);background:var(--k-raised)}
:where(.nxk-badge[data-variant=outline]){background:transparent;border-color:color-mix(in srgb,var(--t) 40%,transparent)}
:where(.nxk-badge[data-variant=solid]){background:var(--t);color:light-dark(#fff,#0b0b0c)}
:where(.nxk-ibox){--t:var(--k-primary);flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:10px;color:var(--t);background:color-mix(in srgb,var(--t) 14%,transparent)}
:where(.nxk-ibox-sm){width:26px;height:26px;border-radius:8px}
:where(.nxk-icon){--t:currentColor;display:inline-grid;place-items:center;color:var(--t);line-height:1}
:where(.nxk .nx-icon svg,.nxk .nx-icon-svg){width:1em;height:1em;display:block}
:where(.nxk-ibox .nx-icon){font-size:16px}
:where(.nxk-alert){--t:var(--k-info);display:flex;gap:var(--k-s3);align-items:flex-start;padding:var(--k-s3) var(--k-s4);border-radius:var(--k-r2);border:1px solid color-mix(in srgb,var(--t) 32%,transparent);background:color-mix(in srgb,var(--t) 9%,transparent)}
:where(.nxk-alert-ico){color:var(--t);margin-top:2px;flex:none;font-size:18px}
:where(.nxk-alert-title){font-weight:650;margin:0}
:where(.nxk-alert-text){color:color-mix(in srgb,var(--k-fg) 82%,transparent)}
:where(.nxk-stat){position:relative;display:flex;flex-direction:column;gap:var(--k-s2);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);overflow:hidden;min-width:0}
:where(.nxk-stat-top){display:flex;justify-content:space-between;align-items:center;gap:var(--k-s2)}
:where(.nxk-stat-label){font-size:var(--k-f2);color:var(--k-muted);font-weight:550}
:where(.nxk-stat-main){display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:var(--k-s2)}
:where(.nxk-stat-value){font-size:var(--k-stat,28px);font-weight:700;line-height:1.1;letter-spacing:-.025em;font-variant-numeric:tabular-nums}
:where(.nxk-stat-foot){display:flex;flex-wrap:wrap;align-items:center;gap:var(--k-s2);font-size:var(--k-f1)}
:where(.nxk-delta){display:inline-flex;align-items:center;gap:3px;font-size:var(--k-f2);font-weight:600;color:var(--t);font-variant-numeric:tabular-nums}
:where(.nxk-spark){width:100%;height:28px;margin-top:auto;padding-top:var(--k-s1);color:var(--k-primary);overflow:visible}
:where(.nxk-spark-fill){stroke:none}
:where(.nxk-spark){animation:nxk-wipe 1.1s var(--k-ease) .15s both}
:where(.nxk-spark polyline){fill:none;stroke:var(--k-primary);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
:where(.nxk-progress){--t:var(--k-primary);display:flex;flex-direction:column;gap:6px}
:where(.nxk-progress-top){display:flex;justify-content:space-between;gap:var(--k-s2);font-size:var(--k-f2);font-weight:550}
:where(.nxk-progress-track){height:8px;border-radius:var(--k-rf);background:var(--k-raised);overflow:hidden}
:where(.nxk-progress-track i){display:block;height:100%;border-radius:inherit;background:var(--t);transform-origin:left;animation:nxk-grow-x .9s var(--k-ease) both}
:where(.nxk-person){display:inline-flex;align-items:center;gap:var(--k-s3);min-width:0}
:where(.nxk-person b){display:block;font-weight:600;font-size:var(--k-f3)}:where(.nxk-person small){display:block;color:var(--k-muted);font-size:var(--k-f1)}
:where(.nxk-avatar){flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:var(--k-rf);overflow:hidden;font-weight:650;font-size:var(--k-f2);color:color-mix(in srgb,var(--k-primary) 74%,var(--k-fg));background:color-mix(in srgb,var(--k-primary) 16%,transparent)}
:where(.nxk-avatar[data-size=sm]){width:28px;height:28px;font-size:11px}:where(.nxk-avatar[data-size=lg]){width:48px;height:48px;font-size:var(--k-f4)}
:where(.nxk-avatar img){width:100%;height:100%;object-fit:cover}
:where(.nxk-image){margin:0;display:flex;flex-direction:column;gap:var(--k-s2)}
:where(.nxk-image img){width:100%;height:auto;object-fit:cover;border-radius:var(--k-r2);border:1px solid var(--k-line)}
:where(.nxk-image figcaption){font-size:var(--k-f2);color:var(--k-muted)}
/* photos side by side in a Grid share one crop, so a row of thumbnails lines up; an explicit ratio still wins */
:where(.nxk-grid>.nxk-cell>.nxk-image img:not([style*="aspect-ratio"])){aspect-ratio:4/3}
:where(.nxk-list){margin:0;padding-left:var(--k-s5);display:flex;flex-direction:column;gap:var(--k-s2)}
:where(.nxk-list[data-icons]){list-style:none;padding:0}
:where(.nxk-list li){display:flex;gap:var(--k-s2);align-items:flex-start;line-height:1.55}
:where(.nxk-list:not([data-icons]) li){display:list-item}
.nxk-list:not([data-icons]){list-style:disc outside;padding-left:var(--k-s5)}
ol.nxk-list:not([data-icons]){list-style-type:decimal}
:where(.nxk-list li small){display:block;color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-li-ico){--t:var(--k-primary);flex:none;color:var(--t);margin-top:3px}
:where(.nxk-kv){margin:0;display:flex;flex-direction:column}
:where(.nxk-kv>div){display:flex;justify-content:space-between;gap:var(--k-s4);padding:var(--k-s2) 0;border-bottom:1px solid var(--k-line)}
:where(.nxk-kv>div:last-child){border-bottom:0}
:where(.nxk-kv dt){display:flex;align-items:center;gap:6px;color:var(--k-muted)}
:where(.nxk-kv dd){margin:0;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
:where(.nxk-timeline){list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--k-s4);position:relative}
:where(.nxk-timeline li){--t:var(--k-primary);position:relative;display:flex;gap:var(--k-s3);padding-left:2px}
:where(.nxk-timeline li:not(:last-child))::before{content:"";position:absolute;left:7px;top:18px;bottom:calc(-1 * var(--k-s4));width:2px;background:var(--k-line)}
:where(.nxk-tl-dot){flex:none;width:14px;height:14px;margin-top:4px;border-radius:var(--k-rf);background:var(--k-bg);border:3px solid var(--t)}
:where(.nxk-tl-title){font-weight:650}
:where(.nxk-steps){list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--k-s3)}
:where(.nxk-steps li){display:flex;gap:var(--k-s3);align-items:flex-start}
:where(.nxk-step-n){flex:none;width:26px;height:26px;display:grid;place-items:center;border-radius:var(--k-rf);font-size:var(--k-f1);font-weight:700;border:1px solid var(--k-line);color:var(--k-muted)}
:where(.nxk-steps [data-status=done] .nxk-step-n){background:light-dark(var(--k-good),color-mix(in srgb,var(--k-good) 58%,#000));border-color:transparent;color:#fff}
:where(.nxk-steps [data-status=current] .nxk-step-n){border-color:var(--k-primary);color:var(--k-primary);box-shadow:0 0 0 4px color-mix(in srgb,var(--k-primary) 18%,transparent)}
:where(.nxk-step-title){font-weight:600;line-height:26px}
:where(.nxk-empty){display:flex;flex-direction:column;align-items:center;text-align:center;gap:var(--k-s2);padding:var(--k-s8) var(--k-s4);border:1px dashed var(--k-line);border-radius:var(--k-r3)}

/* interactive */
:where(.nxk-btn){display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 var(--k-s4);border-radius:var(--k-r1);border:1px solid var(--k-line);background:var(--k-panel);color:var(--k-fg);font:550 var(--k-f2)/1 inherit;cursor:pointer;text-decoration:none;white-space:nowrap;box-shadow:var(--k-shadow-btn);transition:background .15s,border-color .15s,box-shadow .15s,transform .12s var(--k-ease)}
:where(.nxk-btn:hover){background:var(--k-surface);border-color:color-mix(in srgb,var(--k-fg) 22%,transparent)}
:where(.nxk-btn:active){transform:scale(.98)}
:where(.nxk-btn:focus-visible,.nxk [role=tab]:focus-visible,.nxk-acc-item summary:focus-visible,.nxk-fnode:focus-visible){outline:2px solid var(--nx-focus,var(--k-primary));outline-offset:2px}
:where(.nxk-btn[data-variant=primary]){background:var(--k-primary-fill);border-color:transparent;color:#fff;box-shadow:0 0 0 1px color-mix(in srgb,var(--k-primary-fill) 80%,#000),var(--k-hi),var(--k-shadow-btn)}
:where(.nxk-btn[data-variant=primary]:hover){background:color-mix(in srgb,var(--k-primary-fill) 90%,#fff)}
:where(.nxk-btn[data-variant=outline]){background:transparent;box-shadow:none}
:where(.nxk-btn[data-variant=ghost]){background:transparent;border-color:transparent;box-shadow:none}
:where(.nxk-btn[data-variant=ghost]:hover){background:var(--k-raised)}
:where(.nxk-btn:is([data-variant=tertiary],[data-variant=text],[data-variant=link])){background:transparent;border-color:transparent;box-shadow:none;color:color-mix(in srgb,var(--k-primary) 80%,var(--k-fg));padding:0 var(--k-s3)}
:where(.nxk-btn:is([data-variant=tertiary],[data-variant=text],[data-variant=link]):hover){background:color-mix(in srgb,var(--k-primary) 10%,transparent)}
:where(.nxk-btn[data-variant=soft]){background:color-mix(in srgb,var(--k-primary) 13%,transparent);border-color:transparent;box-shadow:none;color:color-mix(in srgb,var(--k-primary) 80%,var(--k-fg))}
:where(.nxk-btn:is([data-variant=danger],[data-variant=destructive])){background:color-mix(in srgb,var(--k-bad) 12%,transparent);border-color:color-mix(in srgb,var(--k-bad) 32%,transparent);box-shadow:none;color:color-mix(in srgb,var(--k-bad) 78%,var(--k-fg))}
:where(.nxk-btn[disabled]){opacity:.45;cursor:default;transform:none}
:where(.nxk-acc){border:1px solid var(--k-line);border-radius:var(--k-r2);overflow:hidden}
:where(.nxk-acc-item+.nxk-acc-item){border-top:1px solid var(--k-line)}
:where(.nxk-acc-item summary){display:flex;align-items:center;justify-content:space-between;gap:var(--k-s3);padding:var(--k-s3) var(--k-s4);cursor:pointer;font-weight:600;list-style:none}
:where(.nxk-acc-item summary::-webkit-details-marker){display:none}
:where(.nxk-acc-item summary:hover){background:color-mix(in srgb,var(--k-fg) 3%,transparent)}
:where(.nxk-acc-item summary .nx-icon){color:var(--k-muted);transition:transform .2s var(--k-ease)}
:where(.nxk-acc-item[open] summary .nx-icon){transform:rotate(180deg)}
:where(.nxk-acc-body){padding:0 var(--k-s4) var(--k-s4);color:color-mix(in srgb,var(--k-fg) 85%,transparent);display:flex;flex-direction:column;gap:var(--k-s2)}
:where(.nxk-acc-item[open] .nxk-acc-body){animation:nxk-rise .25s var(--k-ease)}
:where(.nxk-tablist,.nxk-seg){display:inline-flex;align-self:flex-start;width:fit-content;gap:2px;padding:3px;border-radius:12px;background:var(--k-raised);box-shadow:var(--k-well-in);max-width:100%;overflow-x:auto;scrollbar-width:none}
:where(.nxk-tablist [role=tab],.nxk-seg [role=tab]){display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 var(--k-s3);border:0;border-radius:9px;background:transparent;color:var(--k-muted);font:550 var(--k-f2)/1 inherit;cursor:pointer;white-space:nowrap;transition:color .15s,background .15s,box-shadow .15s}
:where(.nxk-tablist [role=tab]:hover,.nxk-seg [role=tab]:hover){color:var(--k-fg)}
:where(.nxk-tablist [aria-selected=true],.nxk-seg [aria-selected=true]){background:var(--k-panel);color:var(--k-fg);box-shadow:0 0 0 .5px light-dark(rgb(0 0 0/.08),rgb(255 255 255/.1)),0 1px 2px rgb(0 0 0/.14)}
:where(.nxk-tabs){display:flex;flex-direction:column;gap:var(--k-s3);min-width:0}
:where(.nxk-card .nxk-tabs .nxk-chart){border:0;padding:0;box-shadow:none;background:transparent}
:where(.nxk-tabpanel){display:flex;flex-direction:column;gap:var(--k-s3);flex:1;animation:nxk-fade .2s ease}
:where(.nxk-tabs:not([data-ready]) .nxk-tablist){display:none}
:where(.nxk-tabs:not([data-ready]) .nxk-tabpanel)::before{content:attr(data-label);display:block;font-weight:650;margin-bottom:var(--k-s2)}
:where(.nxk-tabs[data-ready] .nxk-tabpanel[data-hidden]){display:none}
:where(.nxk-form){display:flex;flex-direction:column;gap:var(--k-s3);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card)}
:where(.nxk-field){display:flex;flex-direction:column;gap:6px;font-size:var(--k-f2);font-weight:550}
:where(.nxk-field span){display:flex;justify-content:space-between}
:where(.nxk-field output){color:var(--k-primary);font-variant-numeric:tabular-nums}
:where(.nxk-field input:not([type=range],[type=radio],[type=checkbox]),.nxk-field select,.nxk-field textarea,.nxk-search){height:38px;padding:0 var(--k-s3);border-radius:var(--k-r2);border:1px solid var(--k-line);background:color-mix(in srgb,var(--k-fg) 4%,var(--k-panel));color:var(--k-fg);font:var(--k-f3) inherit;width:100%;transition:border-color .15s var(--k-ease),box-shadow .15s var(--k-ease),background .15s var(--k-ease)}
:where(.nxk-field input:not([type=range],[type=radio],[type=checkbox]):hover,.nxk-field select:hover,.nxk-field textarea:hover){border-color:color-mix(in srgb,var(--k-fg) 18%,transparent)}
:where(.nxk-field textarea){height:auto;padding:var(--k-s2) var(--k-s3);resize:vertical}
:where(.nxk-field input[type=range]){accent-color:var(--k-primary);width:100%}
:where(.nxk-field :focus,.nxk-search:focus-within){outline:none;border-color:color-mix(in srgb,var(--k-primary) 60%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--k-primary) 18%,transparent)}
:where(.nxk-check){display:flex;align-items:center;gap:var(--k-s2);font-size:var(--k-f3)}
:where(.nxk-check input){accent-color:var(--k-primary);width:16px;height:16px}

/* table */
:where(.nxk-table){border:1px solid var(--k-line);border-radius:var(--k-r3);background:var(--k-panel);box-shadow:var(--k-shadow-card);overflow:hidden;min-width:0}
:where(.nxk-table-title){padding:var(--k-s3) var(--k-s4) 0;font-weight:650}
:where(.nxk-table-tools){display:flex;gap:var(--k-s2);padding:var(--k-s3) var(--k-s4) 0}
:where(.nxk-search){display:flex;align-items:center;gap:var(--k-s2);max-width:280px;color:var(--k-muted)}
:where(.nxk-search input){flex:1;min-width:0;height:100%;border:0;background:transparent;color:var(--k-fg);font:inherit;outline:none}
:where(.nxk-table-scroll){overflow-x:auto}
/* space only under a title or toolbar, so a bare table's header band meets the frame's top edge */
:where(.nxk-table-title,.nxk-table-tools)+.nxk-table-scroll{margin-top:var(--k-s3)}
:where(.nxk-table table){width:100%;border-collapse:separate;border-spacing:0;font-size:var(--k-f2)}
:where(.nxk-table caption){caption-side:bottom;padding:var(--k-s2) var(--k-s4);text-align:left;color:var(--k-muted);font-size:var(--k-f1)}
:where(.nxk-table th){position:sticky;top:0;padding:0 var(--k-s4);height:38px;font-weight:550;color:var(--k-muted);text-align:left;white-space:nowrap;border-bottom:1px solid var(--k-line);background:var(--k-surface)}
:where(.nxk-table th button){all:unset;display:inline-flex;align-items:center;gap:4px;cursor:pointer;vertical-align:middle;line-height:1.2}
:where(.nxk-table th button .nx-icon){opacity:.4;font-size:12px}
/* on a right-aligned (number) column the sort icon leads, so the label lines up with the figures under it */
:where(.nxk-table th[style*="right"] button){flex-direction:row-reverse}
/* a table that is a card's content keeps its frame but drops the second shadow */
:where(.nxk-card-body>.nxk-table){box-shadow:none}
:where(.nxk-table th[aria-sort=ascending] button .nx-icon,.nxk-table th[aria-sort=descending] button .nx-icon){opacity:1;color:var(--k-primary)}
:where(.nxk-table th button:hover){color:var(--k-fg)}
:where(.nxk-table td){padding:0 var(--k-s4);height:42px;border-bottom:1px solid color-mix(in srgb,var(--k-line) 70%,transparent);vertical-align:middle}
:where(.nxk-table tbody tr:last-child td){border-bottom:0}
:where(.nxk-table tbody tr){transition:background .12s}
:where(.nxk-table tbody tr:hover){background:color-mix(in srgb,var(--k-fg) 3%,transparent)}
:where(.nxk-table .nxk-num){font-variant-numeric:tabular-nums;white-space:nowrap}
:where(.nxk-table tr[data-page-hidden],.nxk-table tr[data-filtered]){display:none}
:where(.nxk-table:not([data-ready]) tr[data-page-hidden]){display:table-row}
:where(.nxk-table-foot){display:flex;justify-content:space-between;align-items:center;gap:var(--k-s2);padding:var(--k-s2) var(--k-s4);border-top:1px solid var(--k-line);font-size:var(--k-f1)}
:where(.nxk-pager){display:inline-flex;align-items:center;gap:var(--k-s1);font-variant-numeric:tabular-nums;color:var(--k-muted)}
:where(.nxk-pager .nxk-btn){height:28px;width:28px;padding:0}
:where(.nxk-bool){color:var(--t)}

/* charts */
:where(.nxk-chart){margin:0;display:flex;flex-direction:column;gap:var(--k-s2);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);position:relative;min-width:0}
:where(.nxk-chart-title){font-weight:650;font-size:var(--k-f3)}
:where(.nxk-chart-cap){font-size:var(--k-f2);color:var(--k-muted);margin:0}
:where(.nxk-legend){display:flex;flex-wrap:wrap;gap:var(--k-s1) var(--k-s4);font-size:var(--k-f1);color:var(--k-muted)}
:where(.nxk-legend span){display:inline-flex;align-items:center;gap:6px}
:where(.nxk-legend i){width:10px;height:10px;border-radius:3px}
:where(.nxk-svg){width:100%;height:auto;display:block;overflow:visible}
/* balanced rows: a chart in a stretched cell (or a card's body) takes the spare height, its drawing centred in it, never a blank band below */
:where(.nxk-chart>.nxk-svg){flex:1 1 auto;min-height:0}
:where(.nxk-cell>.nxk-card>.nxk-card-body,.nxk-cell>.nxk-host>.nxk-card>.nxk-card-body){flex:1 1 auto}
:where(.nxk-card-body>.nxk-chart:last-child){flex:1 1 auto}
/* a chart that is a card's content sits on the card, not in a second framed box */
:where(.nxk-card-body>.nxk-chart){border:0;padding:0;box-shadow:none;background:transparent}
:where(.nxk-svg text){font:11px var(--nx-font,ui-sans-serif,system-ui,sans-serif)}
:where(.nxk-tick){fill:var(--k-muted)}:where(.nxk-axis-title){font-weight:600;letter-spacing:.01em}
:where(.nxk-cat){fill:var(--k-fg)}
:where(.nxk-val){fill:var(--k-fg);font-weight:600;font-variant-numeric:tabular-nums}
:where(.nxk-total){fill:var(--k-fg);font-size:20px!important;font-weight:700}
:where(.nxk-leg){fill:var(--k-fg);font-size:12px!important}:where(.nxk-legv){fill:var(--k-muted)}

:where(.nxk-gl){stroke:color-mix(in srgb,var(--k-fg) 10%,transparent)}
:where(.nxk-zero){stroke:color-mix(in srgb,var(--k-fg) 28%,transparent);stroke-dasharray:none}
:where(.nxk-bar){transform-box:fill-box;transform-origin:50% 100%;animation:nxk-grow-y .7s var(--k-ease) calc(var(--i,0) * 35ms) both;transition:opacity .15s}
:where(.nxk-hb){transform-origin:0 50%;animation-name:nxk-grow-x}
:where(.nxk-line){fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1;animation:nxk-draw 1.2s var(--k-ease) calc(var(--j,0) * 120ms) forwards}
:where(.nxk-area){animation:nxk-fade 1s ease both}
:where(.nxk-dot){stroke:var(--k-bg);stroke-width:2;opacity:0;animation:nxk-fade .3s ease .9s forwards}
:where(.nxk-sc){opacity:.85;animation:nxk-pop .4s var(--k-ease) calc(var(--i,0) * 20ms) both}
:where(.nxk-slice){stroke:var(--k-bg);stroke-width:2;transform-box:view-box;animation:nxk-fade .5s ease calc(var(--i,0) * 60ms) both;transition:opacity .15s}
:where(.nxk-hit){fill:transparent}
:where(.nxk-svg:has(.nxk-bar:hover) .nxk-bar:not(:hover),.nxk-svg:has(.nxk-slice:hover) .nxk-slice:not(:hover)){opacity:.45}
:where(.nxk-tip){position:absolute;z-index:5;pointer-events:none;padding:6px 10px;border-radius:var(--k-r1);background:color-mix(in srgb,var(--k-bg) 92%,var(--k-fg));border:1px solid var(--k-line);box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:var(--k-f1);font-weight:550;white-space:nowrap;transform:translate(-50%,calc(-100% - 10px));transition:opacity .1s}

/* flowchart */
:where(.nxk-flow){margin:0;display:flex;flex-direction:column;gap:var(--k-s3);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);min-width:0}
:where(.nxk-flow-bar){display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:var(--k-s2) var(--k-s3)}
:where(.nxk-flow-title){grid-column:1;justify-self:start;font-weight:650;min-width:0}
:where(.nxk-flow-bar>.nxk-seg){grid-column:2;justify-self:center;align-self:center}
:where(.nxk-flow-bar>.nxk-flow-tools){grid-column:3;justify-self:end}
@container (max-width:560px){:where(.nxk-flow-bar){grid-template-columns:minmax(0,1fr) auto}:where(.nxk-flow-bar>.nxk-flow-tools){grid-column:2;grid-row:1}:where(.nxk-flow-bar>.nxk-seg){grid-column:1/-1;grid-row:2}}
:where(.nxk-flow-tools){display:flex;gap:var(--k-s1)}
:where(.nxk-tool){display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:var(--k-r1);border:1px solid var(--k-line);background:transparent;color:var(--k-muted);font:600 var(--k-f1)/1 inherit;cursor:pointer}
:where(.nxk-tool:hover,.nxk-tool[aria-pressed=true]){color:var(--k-fg);background:var(--k-raised)}
:where(.nxk-tool[aria-pressed=true]){border-color:color-mix(in srgb,var(--k-primary) 50%,transparent);color:var(--k-primary)}
:where(.nxk-flow-scroll){overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;margin:0 calc(-1 * var(--k-s2));padding:var(--k-s1) var(--k-s2)}
:where(.nxk-flow-stage){position:relative;display:flex;flex-direction:column;align-items:center;gap:28px}
:where(.nxk-flow:not([data-ready]) .nxk-fnode:not(:last-child))::after{content:"↓";position:absolute;left:50%;bottom:-24px;transform:translateX(-50%);color:var(--k-muted)}
:where(.nxk-flow[data-ready] .nxk-flow-stage){display:block}
:where(.nxk-fnode){--t:var(--k-fg);position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:96px;max-width:300px;padding:var(--k-node,12px 16px);border-radius:var(--k-r2);border:1.5px solid color-mix(in srgb,var(--k-fg) 22%,transparent);background:color-mix(in srgb,var(--k-fg) 5%,var(--k-bg));text-align:center;transition:opacity .3s,border-color .3s,background .3s,box-shadow .3s,transform .3s var(--k-ease);user-select:none;outline:none}
:where(.nxk-flow[data-ready] .nxk-fnode){position:absolute;left:0;top:0;margin:0}
:where(.nxk-fnode[data-tone]){border-color:color-mix(in srgb,var(--t) 62%,transparent);background:color-mix(in srgb,var(--t) 11%,var(--k-bg))}
:where(.nxk-fnode[data-tone] .nxk-fnode-eyebrow){color:var(--t)}
:where(.nxk-fnode[data-shape=pill]){border-radius:var(--k-rf);padding-inline:var(--k-s6)}
:where(.nxk-fnode[data-shape=note]){border-style:dashed}
:where(.nxk-fnode[data-group]){background:color-mix(in srgb,var(--k-fg) 3%,var(--k-bg));border-color:color-mix(in srgb,var(--k-fg) 16%,transparent)}
:where(.nxk-fnode-ico){color:var(--t,var(--k-primary));font-size:16px;margin-bottom:2px}
:where(.nxk-fnode:not([data-tone]) .nxk-fnode-ico){color:var(--k-primary)}
:where(.nxk-fnode-eyebrow){font-size:10.5px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--k-muted)}
:where(.nxk-fnode-title){font-weight:650;font-size:var(--k-f3);line-height:1.3;color:var(--k-fg);outline:none}
:where(.nxk-fnode-text){font-size:var(--k-f1);line-height:1.45;color:var(--k-muted);outline:none}
:where(.nxk-fnode-chips){display:flex;flex-direction:column;gap:5px;align-self:stretch;margin-top:6px}
:where(.nxk-fnode-chips span){padding:6px 10px;border-radius:7px;background:color-mix(in srgb,var(--k-fg) 7%,transparent);font-size:var(--k-f2);font-weight:550;color:color-mix(in srgb,var(--k-fg) 85%,transparent)}
:where(.nxk-fedges){position:absolute;left:0;top:0;overflow:visible;z-index:0;pointer-events:none}
:where(.nxk-fedge){fill:none;stroke:color-mix(in srgb,var(--k-fg) 40%,transparent);stroke-width:1.5;stroke-linejoin:round;transition:stroke .3s,opacity .3s}
:where(.nxk-fedge[data-dashed]){stroke-dasharray:5 4;stroke:color-mix(in srgb,var(--k-primary) 75%,transparent)}
:where(.nxk-fedge-hit){fill:none;stroke:transparent;stroke-width:12;pointer-events:none}
:where(.nxk-flow[data-editing] .nxk-fedge-hit){pointer-events:stroke;cursor:pointer}
:where(.nxk-fedge[data-sel]){stroke:var(--k-primary);stroke-width:2.5}
:where(.nxk-flabel){position:absolute;z-index:2;transform:translate(-50%,-50%);padding:2px 8px;border-radius:var(--k-rf);background:var(--k-bg);border:1px solid var(--k-line);font-size:11px;font-weight:600;color:var(--k-muted);white-space:nowrap;pointer-events:none}
:where(.nxk-flabel[data-vertical]){writing-mode:vertical-rl;padding:8px 2px;border:0;color:color-mix(in srgb,var(--k-primary) 85%,var(--k-fg))}
:where(.nxk-flow[data-view] .nxk-fnode:not([data-on])){opacity:.55;border-style:solid;background:color-mix(in srgb,var(--k-fg) 2%,var(--k-bg));border-color:color-mix(in srgb,var(--k-fg) 14%,transparent)}
:where(.nxk-flow[data-view] .nxk-fnode:not([data-on]) .nxk-fnode-title){font-weight:500;color:var(--k-muted)}
:where(.nxk-flow[data-view] .nxk-fnode[data-on]){--t:var(--k-primary);border-color:color-mix(in srgb,var(--k-primary) 70%,transparent);background:color-mix(in srgb,var(--k-primary) 13%,var(--k-bg));box-shadow:0 0 0 4px color-mix(in srgb,var(--k-primary) 8%,transparent)}
:where(.nxk-flow[data-view] .nxk-fedge){opacity:.35;stroke-dasharray:4 4}
:where(.nxk-flow[data-view] .nxk-fedge[data-on]){opacity:1;stroke:var(--k-primary);stroke-dasharray:5 4;animation:nxk-flow-dash 1.2s linear infinite}
:where(.nxk-flow-foot){display:grid;grid-template-columns:auto 1fr;gap:var(--k-s1) var(--k-s8);padding:var(--k-s3) var(--k-s1) 0;border-top:1px solid var(--k-line)}
:where(.nxk-flow-foot .nxk-kpi){display:flex;flex-direction:column;gap:2px}
:where(.nxk-flow-foot .nxk-kpi b){font-size:28px;line-height:1.1;font-weight:700;font-variant-numeric:tabular-nums}
:where(.nxk-flow-foot span){color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-flow-foot p){font-size:var(--k-f3)}
:where(.nxk-flow[data-editing] .nxk-fnode){cursor:grab}
:where(.nxk-flow[data-editing] .nxk-fnode[data-sel]){box-shadow:0 0 0 2px var(--k-primary),0 8px 24px rgba(0,0,0,.25)}
:where(.nxk-flow[data-editing] .nxk-fnode.nxk-drag){cursor:grabbing;transition:none;z-index:3;box-shadow:0 12px 32px rgba(0,0,0,.35),0 0 0 2px var(--k-primary)}
:where(.nxk-flow[data-connecting] .nxk-fnode){cursor:crosshair}
:where(.nxk-flow-edit){display:none;flex-wrap:wrap;align-items:center;gap:var(--k-s1);padding:6px;border-radius:var(--k-r2);background:var(--k-raised)}
:where(.nxk-flow[data-editing] .nxk-flow-edit){display:flex}
:where(.nxk-flow-edit .nxk-tool[disabled]){opacity:.4;cursor:default}
:where(.nxk-swatch){width:18px;height:18px;border-radius:var(--k-rf);border:2px solid var(--k-bg);box-shadow:0 0 0 1px var(--k-line);cursor:pointer;padding:0}
:where(.nxk-flow-hint){font-size:var(--k-f1);color:var(--k-muted);margin-left:auto}
:where(.nxk-html){min-width:0}

/* tones: declared last so a data-tone always wins over a component default */
:where(.nxk [data-tone=primary]){--t:var(--k-primary)}:where(.nxk [data-tone=info]){--t:var(--k-info)}:where(.nxk [data-tone=good]){--t:var(--k-good)}
:where(.nxk [data-tone=warn]){--t:var(--k-warn)}:where(.nxk [data-tone=bad]){--t:var(--k-bad)}:where(.nxk [data-tone=muted]){--t:var(--k-muted)}
:where(.nxk-flow[data-view] .nxk-fnode[data-on]){--t:var(--k-primary)}
@keyframes nxk-grow-y{from{transform:scaleY(0)}}
@keyframes nxk-grow-x{from{transform:scaleX(0)}}
@keyframes nxk-draw{to{stroke-dashoffset:0}}
@keyframes nxk-fade{from{opacity:0}}
@keyframes nxk-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes nxk-pop{from{opacity:0;transform:scale(.4)}}
@keyframes nxk-rise{from{opacity:0;transform:translateY(-4px)}}
@keyframes nxk-flow-dash{to{stroke-dashoffset:-18}}
/* ---------------------------------------------------------------- fields: one shell for every control */
:where(.nxk-sr){position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
:where(.nxk-field-hint){color:var(--k-muted);font-size:var(--k-f1);font-weight:400}
:where(fieldset.nxk-field){border:0;margin:0;padding:0;min-width:0}
:where(fieldset.nxk-field legend){padding:0;margin-bottom:6px;font-weight:550}
:where(.nxk-choices){display:grid;gap:var(--k-s2)}
:where(.nxk-choices[data-inline]){grid-template-columns:repeat(auto-fit,minmax(110px,1fr))}
:where(.nxk-choice){position:relative;display:flex;align-items:flex-start;gap:var(--k-s2);padding:10px var(--k-s3);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel);cursor:pointer;font-weight:400;transition:border-color .15s var(--k-ease),background .15s var(--k-ease),box-shadow .15s var(--k-ease)}
:where(.nxk-choice:hover){border-color:color-mix(in srgb,var(--k-fg) 18%,transparent)}
:where(.nxk-choice input){appearance:none;flex:none;width:16px;height:16px;margin:2px 0 0;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--k-fg) 30%,transparent);background:var(--k-panel);transition:border .15s var(--k-ease)}
:where(.nxk-choice input:checked){border:5px solid var(--k-primary)}
:where(.nxk-choice:has(input:checked)){border-color:var(--k-primary);background:color-mix(in srgb,var(--k-primary) 7%,var(--k-panel));box-shadow:0 0 0 1px var(--k-primary)}
:where(.nxk-choice:has(input:focus-visible)){outline:2px solid var(--k-primary);outline-offset:2px}
:where(.nxk-choice-text){display:grid;gap:2px;min-width:0}:where(.nxk-choice-text b){font-weight:600;font-size:var(--k-f3)}:where(.nxk-choice-text small){color:var(--k-muted);font-size:var(--k-f1)}
:where(.nxk-switch){display:flex;align-items:center;justify-content:space-between;gap:var(--k-s4);cursor:pointer;font-weight:400}
:where(.nxk-switch-text){display:grid;gap:2px;min-width:0}:where(.nxk-switch-text b){font-weight:600;font-size:var(--k-f3)}:where(.nxk-switch-text small){color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-switch input){position:absolute;opacity:0;width:1px;height:1px}
:where(.nxk-switch-track){position:relative;flex:none;width:38px;height:22px;border-radius:var(--k-rf);background:color-mix(in srgb,var(--k-fg) 16%,transparent);transition:background .2s var(--k-ease)}
:where(.nxk-switch-track)::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgb(0 0 0/.25);transition:transform .22s var(--k-ease)}
:where(.nxk-switch input:checked+.nxk-switch-track){background:var(--k-primary)}
:where(.nxk-switch input:checked+.nxk-switch-track)::after{transform:translateX(16px)}
:where(.nxk-switch input:focus-visible+.nxk-switch-track){outline:2px solid var(--k-primary);outline-offset:2px}
:where(.nxk-input-group){display:flex;align-items:center;height:38px;border-radius:var(--k-r2);border:1px solid var(--k-line);background:color-mix(in srgb,var(--k-fg) 4%,var(--k-panel));transition:border-color .15s var(--k-ease),box-shadow .15s var(--k-ease)}
:where(.nxk-input-group:focus-within){border-color:color-mix(in srgb,var(--k-primary) 60%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--k-primary) 18%,transparent)}
:where(.nxk-field .nxk-input-group input){border:0!important;background:transparent!important;box-shadow:none!important;height:100%;min-width:0}
:where(.nxk-input-pre,.nxk-input-post){display:inline-flex;align-items:center;padding:0 0 0 var(--k-s3);color:var(--k-muted);font-weight:400;white-space:nowrap}:where(.nxk-input-post){padding:0 var(--k-s3) 0 0}
:where(.nxk-otp){position:relative;display:flex;align-items:center;justify-content:flex-start;gap:8px;width:min(100%,calc(var(--n,6) * 56px));min-width:0}
:where(.nxk-otp-slot){position:relative;flex:1 1 0;min-width:0;max-width:52px;height:54px;display:grid;place-items:center;justify-content:center;border-radius:var(--k-r1);border:1px solid color-mix(in srgb,var(--k-fg) 14%,transparent);background:color-mix(in srgb,var(--k-fg) 3%,var(--k-panel));box-shadow:var(--k-well-in);font:600 22px/1 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;color:var(--k-fg);transition:border-color .15s,box-shadow .15s,background .15s}
:where(.nxk-otp-slot[data-filled]){border-color:color-mix(in srgb,var(--k-fg) 28%,transparent);background:var(--k-panel)}
:where(.nxk-otp-slot[data-active]){border-color:var(--k-primary);background:var(--k-panel);box-shadow:0 0 0 3px color-mix(in srgb,var(--k-primary) 22%,transparent)}
:where(.nxk-otp-slot[data-active]:empty)::after{content:"";width:2px;height:24px;border-radius:2px;background:var(--k-fg);animation:nxk-caret 1.1s steps(1) infinite}
@keyframes nxk-caret{50%{opacity:0}}
:where(.nxk-otp-sep){flex:none;width:10px;height:2px;border-radius:2px;background:color-mix(in srgb,var(--k-fg) 22%,transparent)}
:where(.nxk-otp[data-complete] .nxk-otp-slot){border-color:color-mix(in srgb,var(--k-good) 55%,transparent)}
:where(.nxk-otp-input){position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;padding:0 14px;border:1px solid var(--k-line);border-radius:var(--k-r1);background:var(--k-panel);color:var(--k-fg);font:600 20px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.5em;outline:none}
:where(.nxk-otp-input:focus-visible){box-shadow:0 0 0 3px color-mix(in srgb,var(--k-primary) 22%,transparent)}
:where(.nxk-otp[data-ready] .nxk-otp-input){border-color:transparent;background:transparent;color:transparent;caret-color:transparent;box-shadow:none;font-size:16px;letter-spacing:0;cursor:text}
:where(.nxk-otp[data-ready] .nxk-otp-input)::selection{background:transparent}
/* the slider: a filled track up to the value, a soft thumb, its value always visible, the ends labelled */
:where(.nxk-slider input[type=range]){appearance:none;-webkit-appearance:none;height:22px;background:transparent;margin:2px 0 0;cursor:pointer;accent-color:var(--k-primary)}
:where(.nxk-slider input[type=range])::-webkit-slider-runnable-track{height:6px;border-radius:var(--k-rf);background:linear-gradient(90deg,var(--k-primary) var(--p,50%),color-mix(in srgb,var(--k-fg) 12%,transparent) var(--p,50%))}
:where(.nxk-slider input[type=range])::-moz-range-track{height:6px;border-radius:var(--k-rf);background:color-mix(in srgb,var(--k-fg) 12%,transparent)}
:where(.nxk-slider input[type=range])::-moz-range-progress{height:6px;border-radius:var(--k-rf);background:var(--k-primary)}
:where(.nxk-slider input[type=range])::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;margin-top:-7px;border-radius:50%;background:#fff;border:0;box-shadow:0 0 0 1px rgb(0 0 0/.12),0 2px 6px rgb(0 0 0/.22);transition:transform .15s var(--k-ease)}
:where(.nxk-slider input[type=range])::-moz-range-thumb{width:20px;height:20px;border-radius:50%;background:#fff;border:0;box-shadow:0 0 0 1px rgb(0 0 0/.12),0 2px 6px rgb(0 0 0/.22)}
:where(.nxk-slider input[type=range]:active)::-webkit-slider-thumb{transform:scale(1.12)}
:where(.nxk-slider input[type=range]:focus-visible)::-webkit-slider-thumb{box-shadow:0 0 0 4px color-mix(in srgb,var(--k-primary) 30%,transparent),0 2px 6px rgb(0 0 0/.22)}
:where(.nxk-slider output){font-weight:650;font-size:var(--k-f3);color:var(--k-fg);padding:1px 8px;border-radius:var(--k-rf);background:color-mix(in srgb,var(--k-primary) 12%,transparent)}
:where(.nxk-slider-ends){display:flex;justify-content:space-between;margin-top:-2px}:where(.nxk-slider-ends small){color:var(--k-muted);font-size:var(--k-f1);font-weight:400;font-variant-numeric:tabular-nums}
:where(.nxk-form-solo){gap:var(--k-s3)}
:where(.nxk-controls){display:flex;flex-direction:column;gap:var(--k-s4);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);min-width:0}
:where(.nxk-card-body .nxk-controls,.nxk-ov-body .nxk-controls,.nxk-form .nxk-controls,.nxk-collapsible .nxk-controls,.nxk-hover-card .nxk-controls){padding:0;border:0;background:none;box-shadow:none}
:where(.nxk-card-body .nxk-form,.nxk-form-solo,.nxk-ov-body .nxk-form){padding:0;border:0;background:none;box-shadow:none}
:where(.nxk-bubble-text){display:block}
/* the live calculator: controls beside the answer they change */
:where(.nxk-calc){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:var(--k-s5);align-items:stretch}
@container (max-width:560px){:where(.nxk-calc){grid-template-columns:minmax(0,1fr)}}
:where(.nxk-calc-in){display:flex;flex-direction:column;gap:var(--k-s4);min-width:0}
:where(.nxk-calc-out){display:flex;flex-direction:column;gap:var(--k-s3);min-width:0;padding:var(--k-s4);border-radius:var(--k-r3);background:color-mix(in srgb,var(--k-primary) 6%,var(--k-surface));border:1px solid color-mix(in srgb,var(--k-primary) 14%,var(--k-line))}
:where(.nxk-results){display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:var(--k-s3)}
:where(.nxk-result){display:flex;flex-direction:column;gap:2px;min-width:0}
:where(.nxk-result[data-hero]){grid-column:1/-1}
:where(.nxk-result-label){color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-result output){font-size:var(--k-f5);font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--k-fg)}
:where(.nxk-result[data-hero] output){font-size:var(--k-stat,28px);color:var(--k-primary)}
:where(.nxk-result[data-tone] output){color:var(--t)}
:where(.nxk-result small){color:var(--k-muted);font-size:var(--k-f1)}
:where(.nxk-calc-chart){margin:0;display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-height:120px}
:where(.nxk-calc-chart figcaption){display:flex;justify-content:space-between;align-items:baseline;font-size:var(--k-f2);color:var(--k-muted)}:where(.nxk-calc-chart figcaption b){color:var(--k-fg);font-variant-numeric:tabular-nums}
:where(.nxk-calc-chart svg){width:100%;flex:1 1 auto;min-height:90px;height:120px;overflow:visible}
:where(.nxk-calc-line){fill:none;stroke:var(--k-primary);stroke-width:2.25;stroke-linejoin:round;stroke-linecap:round}
:where(.nxk-calc-area,.nxk-calc-line){transition:d .25s var(--k-ease)}
:where(.nxk-calc-axis){display:flex;justify-content:space-between}:where(.nxk-calc-axis small){color:var(--k-muted);font-size:var(--k-f1)}

/* ---------------------------------------------------------------- navigation and lists */
:where(.nxk-crumbs ol){display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:0;padding:0;list-style:none;font-size:var(--k-f2)}
:where(.nxk-crumbs li){display:inline-flex;align-items:center;gap:4px;color:var(--k-muted)}
:where(.nxk-crumbs li .nx-icon){opacity:.6}
:where(.nxk-crumbs a,.nxk-crumbs button){color:var(--k-muted);text-decoration:none;background:none;border:0;padding:2px 4px;border-radius:6px;font:inherit;cursor:pointer}
:where(.nxk-crumbs a:hover,.nxk-crumbs button:hover){color:var(--k-fg);background:var(--k-raised)}
:where(.nxk-crumbs [aria-current]){color:var(--k-fg);font-weight:600;padding:2px 4px}
:where(.nxk-item){display:flex;align-items:center;gap:var(--k-s3);width:100%;padding:var(--k-s3);border-radius:var(--k-r2);border:1px solid transparent;background:transparent;color:inherit;text-align:left;font:inherit;text-decoration:none;transition:background .15s var(--k-ease),border-color .15s var(--k-ease)}
:where(button.nxk-item,a.nxk-item){cursor:pointer}:where(button.nxk-item:hover,a.nxk-item:hover){background:var(--k-raised)}
:where(.nxk-stack>.nxk-item+.nxk-item,.nxk-card-body>.nxk-item+.nxk-item){margin-top:calc(-1 * var(--k-s2))}
:where(.nxk-item-text){display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
:where(.nxk-item-title){font-weight:600;font-size:var(--k-f3);overflow:hidden;text-overflow:ellipsis}
:where(.nxk-item-text .nxk-muted){font-size:var(--k-f2)}
:where(.nxk-item-end){display:inline-flex;align-items:center;gap:var(--k-s3);flex:none;color:var(--k-muted)}
:where(.nxk-item-meta){font-weight:600;color:var(--k-fg);font-variant-numeric:tabular-nums;font-size:var(--k-f3)}
:where(.nxk-minibars){display:inline-flex;align-items:flex-end;gap:2px;height:22px}:where(.nxk-minibars i){width:4px;border-radius:2px;background:color-mix(in srgb,var(--k-primary) 45%,transparent)}:where(.nxk-minibars i:last-child){background:var(--k-primary)}
:where(.nxk-menu){display:flex;flex-direction:column;gap:2px;min-width:0}
:where(.nxk-menu-title){margin:0 0 4px;padding:0 var(--k-s3);color:var(--k-muted);font-size:var(--k-f1);font-weight:600}
:where(.nxk-menu ul){list-style:none;margin:0;padding:0;display:grid;gap:2px}
:where(.nxk-menu button){display:flex;align-items:center;gap:var(--k-s2);width:100%;height:36px;padding:0 var(--k-s3);border:0;border-radius:var(--k-r1);background:transparent;color:var(--k-muted);font:500 var(--k-f3)/1 inherit;text-align:left;cursor:pointer;transition:background .15s var(--k-ease),color .15s var(--k-ease)}
:where(.nxk-menu button>span:not(.nxk-badge,.nx-icon)){flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:where(.nxk-menu button:hover){background:var(--k-raised);color:var(--k-fg)}
:where(.nxk-menu button[aria-current]){background:var(--k-raised);color:var(--k-fg);font-weight:600;box-shadow:var(--k-shadow-hair)}
:where(.nxk-btngroup){display:inline-flex;max-width:100%;overflow-x:auto;scrollbar-width:none}
:where(.nxk-btngroup .nxk-btn){border-radius:0;margin-left:-1px;box-shadow:none}
:where(.nxk-btngroup .nxk-btn:first-child){border-radius:var(--k-r1) 0 0 var(--k-r1);margin-left:0}:where(.nxk-btngroup .nxk-btn:last-child){border-radius:0 var(--k-r1) var(--k-r1) 0}
:where(.nxk-toggles button){display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 var(--k-s3);border:0;border-radius:9px;background:transparent;color:var(--k-muted);font:550 var(--k-f2)/1 inherit;cursor:pointer;white-space:nowrap}
:where(.nxk-toggles button:hover){color:var(--k-fg)}
:where(.nxk-toggles button[aria-pressed=true]){background:var(--k-panel);color:var(--k-fg);box-shadow:0 0 0 .5px light-dark(rgb(0 0 0/.08),rgb(255 255 255/.1)),0 1px 2px rgb(0 0 0/.14)}
:where(.nxk-pages){display:flex;align-items:center;gap:4px;flex-wrap:wrap}
:where(.nxk-pages button){display:inline-grid;place-items:center;min-width:34px;height:34px;padding:0 8px;border-radius:var(--k-r1);border:1px solid transparent;background:transparent;color:var(--k-fg);font:500 var(--k-f2)/1 inherit;font-variant-numeric:tabular-nums;cursor:pointer}
:where(.nxk-pages button:hover:not(:disabled)){background:var(--k-raised)}
:where(.nxk-pages button[aria-current]){border-color:var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);font-weight:650}
:where(.nxk-pages button:disabled){opacity:.35;cursor:default}

/* ---------------------------------------------------------------- feedback */
:where(.nxk-skel){display:flex;gap:var(--k-s3);align-items:flex-start}:where(.nxk-skel[data-kind=card]){flex-direction:column}
:where(.nxk-skel>span){display:grid;gap:8px;flex:1 1 auto}
:where(.nxk-skel i){display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,var(--k-raised) 0,color-mix(in srgb,var(--k-raised) 40%,var(--k-panel)) 50%,var(--k-raised) 100%) 0 0/200% 100%;animation:nxk-shimmer 1.4s linear infinite}
:where(.nxk-skel-media){width:100%;height:120px!important;border-radius:var(--k-r2)!important}:where(.nxk-skel-circle){flex:none;width:40px;height:40px!important;border-radius:50%!important}
@keyframes nxk-shimmer{to{background-position:-200% 0}}
:where(.nxk-spinner){display:inline-flex;align-items:center;gap:var(--k-s2);color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-spinner i){width:16px;height:16px;border-radius:50%;border:2px solid color-mix(in srgb,var(--k-primary) 22%,transparent);border-top-color:var(--k-primary);animation:nxk-spin .8s linear infinite}
@keyframes nxk-spin{to{transform:rotate(1turn)}}
:where(.nxk-hint){position:relative;text-decoration:underline dotted color-mix(in srgb,var(--k-fg) 40%,transparent);text-underline-offset:3px;cursor:help}
:where(.nxk-hint)::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + 8px);z-index:20;width:max-content;max-width:240px;padding:6px 10px;border-radius:var(--k-r1);background:var(--k-fg);color:var(--k-bg);font-size:var(--k-f1);font-weight:500;line-height:1.4;text-decoration:none;white-space:normal;opacity:0;transform:translate(-50%,4px);pointer-events:none;transition:opacity .15s var(--k-ease),transform .15s var(--k-ease)}
:where(.nxk-hint:hover,.nxk-hint:focus-visible)::after{opacity:1;transform:translate(-50%,0)}
:where(.nxk-hover){position:relative;display:inline-block}
:where(.nxk-hover-t){font-weight:600;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--k-primary) 50%,transparent);text-underline-offset:3px;cursor:default}
:where(.nxk-hover-card){position:absolute;left:0;top:calc(100% + 8px);z-index:20;display:grid;gap:var(--k-s2);width:260px;padding:var(--k-s4);border-radius:var(--k-r2);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:0 12px 32px -8px rgb(0 0 0/.22),var(--k-shadow-hair);opacity:0;transform:translateY(-4px);pointer-events:none;transition:opacity .15s var(--k-ease),transform .15s var(--k-ease)}
:where(.nxk-hover:hover .nxk-hover-card,.nxk-hover:focus-within .nxk-hover-card){opacity:1;transform:none;pointer-events:auto}

/* ---------------------------------------------------------------- overlays (native popover: no script, top layer, Escape closes) */
:where(.nxk-ov-wrap){display:inline-flex}
:where(.nxk-ov){margin:auto;max-width:min(520px,calc(100vw - 32px));max-height:calc(100vh - 48px);overflow:auto;padding:0;border:1px solid var(--k-line);border-radius:var(--k-r3);background:var(--k-panel);color:var(--k-fg);box-shadow:0 24px 64px -16px rgb(0 0 0/.35),var(--k-shadow-hair);font:var(--k-f3)/1.55 var(--k-font,inherit)}
:where(.nxk-ov)::backdrop{background:rgb(0 0 0/.35);backdrop-filter:blur(2px)}
:where(.nxk-ov[data-kind=popover])::backdrop{background:transparent;backdrop-filter:none}
:where(.nxk-ov[data-kind=sheet]){margin:0 0 0 auto;height:100vh;max-height:100vh;width:min(400px,calc(100vw - 24px));border-radius:var(--k-r3) 0 0 var(--k-r3)}
:where(.nxk-ov[data-kind=sheet][data-side=left]){margin:0 auto 0 0;border-radius:0 var(--k-r3) var(--k-r3) 0}
:where(.nxk-ov[data-kind=drawer]){margin:auto auto 0;width:min(640px,100vw);max-width:100vw;border-radius:var(--k-r3) var(--k-r3) 0 0}
:where(.nxk-ov:popover-open){animation:nxk-ov-in .22s var(--k-ease)}
:where(.nxk-ov[data-kind=sheet]:popover-open){animation-name:nxk-ov-side}:where(.nxk-ov[data-kind=drawer]:popover-open){animation-name:nxk-ov-up}
@keyframes nxk-ov-in{from{opacity:0;transform:scale(.96)}}@keyframes nxk-ov-side{from{transform:translateX(24px);opacity:0}}@keyframes nxk-ov-up{from{transform:translateY(24px);opacity:0}}
:where(.nxk-ov-head){display:flex;align-items:flex-start;justify-content:space-between;gap:var(--k-s3);padding:var(--k-s4) var(--k-s4) 0}
:where(.nxk-ov-title){margin:0;font-size:var(--k-f4);font-weight:650}
:where(.nxk-ov-head .nxk-muted){margin:2px 0 0}
:where(.nxk-ov-body){display:flex;flex-direction:column;gap:var(--k-s3);padding:var(--k-s4)}
:where(.nxk-ov-x){display:inline-grid;place-items:center;width:30px;height:30px;flex:none;border:0;border-radius:var(--k-r1);background:transparent;color:var(--k-muted);cursor:pointer}
:where(.nxk-ov-x:hover){background:var(--k-raised);color:var(--k-fg)}
:where(.nxk-collapsible){border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel)}
:where(.nxk-collapsible summary){display:flex;align-items:center;gap:var(--k-s2);padding:var(--k-s3) var(--k-s4);cursor:pointer;font-weight:600;list-style:none}
:where(.nxk-collapsible summary>span:not(.nx-icon)){flex:1 1 auto}:where(.nxk-collapsible summary::-webkit-details-marker){display:none}
:where(.nxk-collapsible summary>.nx-icon:last-child){color:var(--k-muted);transition:transform .2s var(--k-ease)}:where(.nxk-collapsible[open] summary>.nx-icon:last-child){transform:rotate(180deg)}

/* ---------------------------------------------------------------- carousel */
/* Card carousels show a peek of the next card. A carousel of pictures is a gallery: one full-width slide at a fixed ratio,
   captions on a soft scrim, glass arrows, a counter and a thumbnail strip. Swipe, arrows, thumbnails and arrow keys all move it. */
:where(.nxk-carousel){display:flex;flex-direction:column;gap:var(--k-s3);min-width:0}
:where(.nxk-car-stage){position:relative;min-width:0}
:where(.nxk-car-track){display:grid;grid-auto-flow:column;grid-auto-columns:minmax(min(100%,260px),84%);gap:var(--k-s3);overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scroll-behavior:smooth;scrollbar-width:none;outline:none;border-radius:var(--k-r3)}
:where(.nxk-car-track::-webkit-scrollbar){display:none}
:where(.nxk-car-track:focus-visible){box-shadow:0 0 0 2px var(--k-bg),0 0 0 4px var(--k-primary)}
:where(.nxk-car-slide){scroll-snap-align:start;scroll-snap-stop:always;min-width:0;display:flex;flex-direction:column}:where(.nxk-car-slide>*){flex:1 1 auto}
:where(.nxk-carousel[data-gallery] .nxk-car-track){grid-auto-columns:100%;gap:0;border:1px solid var(--k-line);background:color-mix(in srgb,var(--k-fg) 5%,var(--k-panel))}
:where(.nxk-car-media){position:relative;margin:0;aspect-ratio:var(--car-ratio,4/3);overflow:hidden;background:color-mix(in srgb,var(--k-fg) 6%,var(--k-panel))}
:where(.nxk-car-media img){display:block;width:100%;height:100%;object-fit:cover;user-select:none;transition:transform .6s var(--k-ease)}
:where(.nxk-car-media[data-broken] img){opacity:0}
:where(.nxk-car-media[data-broken])::before{content:attr(data-alt);position:absolute;inset:0;display:grid;place-items:center;padding:var(--k-s4);text-align:center;color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-car-media figcaption){position:absolute;inset:auto 0 0;padding:40px var(--k-s4) var(--k-s3);color:#fff;font-size:var(--k-f2);line-height:1.45;text-wrap:pretty;background:linear-gradient(to top,rgba(8,10,14,.72),rgba(8,10,14,.38) 55%,rgba(8,10,14,0));text-shadow:0 1px 2px rgba(0,0,0,.35)}
:where(.nxk-car-media[data-broken] figcaption){background:none;color:var(--k-muted);text-shadow:none;text-align:center}
:where(.nxk-car-arrow){position:absolute;top:50%;z-index:2;display:grid;place-items:center;width:38px;height:38px;margin-top:-19px;padding:0;border:1px solid color-mix(in srgb,var(--k-fg) 10%,transparent);border-radius:var(--k-rf);color:var(--k-fg);background:color-mix(in srgb,var(--k-panel) 84%,transparent);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);box-shadow:0 1px 2px rgba(0,0,0,.08),0 6px 18px -6px rgba(0,0,0,.28);cursor:pointer;transition:opacity .2s var(--k-ease),transform .2s var(--k-ease),background .2s var(--k-ease)}
:where(.nxk-car-arrow[data-dir="-1"]){left:10px}:where(.nxk-car-arrow[data-dir="1"]){right:10px}
:where(.nxk-car-arrow:hover){background:var(--k-panel);transform:scale(1.06)}:where(.nxk-car-arrow:active){transform:scale(.96)}
:where(.nxk-car-arrow:focus-visible){outline:2px solid var(--k-primary);outline-offset:2px}
:where(.nxk-car-arrow[disabled]){opacity:0;pointer-events:none}
:where(.nxk-carousel:not([data-gallery]) .nxk-car-arrow){top:calc(50% - 4px)}
:where(.nxk-car-count){position:absolute;top:10px;right:10px;z-index:2;padding:3px 9px;border-radius:var(--k-rf);color:#fff;font-size:var(--k-f1);font-variant-numeric:tabular-nums;letter-spacing:.02em;background:rgba(8,10,14,.52);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
:where(.nxk-car-count b){font-weight:650}
:where(.nxk-car-thumbs){display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px}
:where(.nxk-car-thumbs::-webkit-scrollbar){display:none}
:where(.nxk-car-thumbs button){flex:0 0 auto;width:60px;aspect-ratio:1;padding:0;border:0;border-radius:var(--k-r2);overflow:hidden;cursor:pointer;opacity:.58;background:color-mix(in srgb,var(--k-fg) 6%,var(--k-panel));box-shadow:0 0 0 1px var(--k-line);transition:opacity .2s var(--k-ease),box-shadow .2s var(--k-ease)}
:where(.nxk-car-thumbs button:hover){opacity:.9}
:where(.nxk-car-thumbs button[data-on]){opacity:1;box-shadow:0 0 0 2px var(--k-bg),0 0 0 4px var(--k-primary)}
:where(.nxk-car-thumbs button:focus-visible){outline:2px solid var(--k-primary);outline-offset:3px}
:where(.nxk-car-thumbs button){position:relative}:where(.nxk-car-thumbs img){position:relative;display:block;width:100%;height:100%;object-fit:cover}:where(.nxk-car-ph){position:absolute;inset:0;display:grid;place-items:center;color:var(--k-muted)}:where(.nxk-car-thumbs [data-broken] img){opacity:0}
:where(.nxk-car-dots){display:flex;justify-content:center;gap:2px}
:where(.nxk-car-dots button){display:grid;place-items:center;width:22px;height:22px;padding:0;border:0;background:none;cursor:pointer}
:where(.nxk-car-dots button)::before{content:"";width:6px;height:6px;border-radius:var(--k-rf);background:color-mix(in srgb,var(--k-fg) 22%,transparent);transition:width .25s var(--k-ease),background .25s var(--k-ease)}
:where(.nxk-car-dots button[data-on])::before{width:18px;background:var(--k-primary)}
:where(.nxk-car-dots button:focus-visible){outline:2px solid var(--k-primary);outline-offset:1px;border-radius:var(--k-rf)}
@media (hover:hover){:where(.nxk-carousel[data-gallery] .nxk-car-arrow){opacity:0}:where(.nxk-carousel[data-gallery]:hover .nxk-car-arrow:not([disabled]),.nxk-carousel[data-gallery]:focus-within .nxk-car-arrow:not([disabled])){opacity:1}}
@media (prefers-reduced-motion:reduce){:where(.nxk-car-track){scroll-behavior:auto}:where(.nxk-car-arrow,.nxk-car-media img,.nxk-car-dots button)::before{transition:none}}

/* ---------------------------------------------------------------- calendar, files, chat */
:where(.nxk-cal){display:flex;flex-direction:column;gap:var(--k-s2);max-width:340px}
:where(.nxk-cal-head){margin:0;font-weight:650;font-size:var(--k-f3)}
:where(.nxk-cal-grid){display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:var(--k-f2);font-variant-numeric:tabular-nums}
:where(.nxk-cal-w){color:var(--k-muted);font-size:var(--k-f1);padding:4px 0}
:where(.nxk-cal-day){position:relative;display:grid;place-items:center;aspect-ratio:1;border-radius:var(--k-r1)}
:where(.nxk-cal-day[data-mark]){background:color-mix(in srgb,var(--t,var(--k-primary)) 14%,transparent);color:var(--k-fg);font-weight:650}
:where(.nxk-cal-day[data-mark])::after{content:"";position:absolute;bottom:4px;width:4px;height:4px;border-radius:50%;background:var(--t,var(--k-primary))}
:where(.nxk-cal-day[aria-current]){background:var(--k-primary);color:#fff;font-weight:650}
:where(.nxk-cal-legend){list-style:none;margin:var(--k-s1) 0 0;padding:0;display:grid;gap:4px;font-size:var(--k-f2);color:var(--k-muted)}
:where(.nxk-cal-legend li){display:flex;align-items:center;gap:6px}:where(.nxk-cal-legend i){width:8px;height:8px;border-radius:50%;background:var(--t,var(--k-primary))}:where(.nxk-cal-legend b){color:var(--k-fg);font-variant-numeric:tabular-nums}
:where(.nxk-attach){display:inline-flex;align-items:center;gap:var(--k-s3);max-width:100%;padding:var(--k-s2) var(--k-s3) var(--k-s2) var(--k-s2);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel);color:inherit;text-decoration:none}
:where(a.nxk-attach:hover){border-color:color-mix(in srgb,var(--k-fg) 20%,transparent)}
:where(.nxk-attach>.nx-icon){color:var(--k-muted)}
:where(.nxk-msg){display:flex;align-items:flex-end;gap:var(--k-s2);max-width:100%}
:where(.nxk-msg[data-role=user]){justify-content:flex-end}
:where(.nxk-bubble){display:flex;flex-direction:column;gap:2px;max-width:min(78%,520px);padding:10px 14px;border-radius:18px 18px 18px 6px;background:var(--k-raised);font-size:var(--k-f3)}
:where(.nxk-msg[data-role=user] .nxk-bubble){border-radius:18px 18px 6px 18px;background:var(--k-primary);color:#fff}
:where(.nxk-bubble small){align-self:flex-end;opacity:.65;font-size:var(--k-f1)}
:where(.nxk-msg-name){font-size:var(--k-f1);color:var(--k-muted)}
:where(.nxk-prompt){display:flex;flex-direction:column;gap:var(--k-s2);padding:var(--k-s3);border:1px solid var(--k-line);border-radius:var(--k-r3);background:var(--k-panel);box-shadow:var(--k-shadow-card);transition:border-color .15s var(--k-ease),box-shadow .15s var(--k-ease)}
:where(.nxk-prompt:focus-within){border-color:color-mix(in srgb,var(--k-primary) 50%,var(--k-line));box-shadow:0 0 0 3px color-mix(in srgb,var(--k-primary) 14%,transparent)}
:where(.nxk-prompt textarea){border:0;background:transparent;color:var(--k-fg);font:var(--k-f3)/1.5 inherit;resize:none;outline:none;padding:4px 6px}
:where(.nxk-prompt-bar){display:flex;align-items:center;justify-content:space-between;gap:var(--k-s2)}
:where(.nxk-prompt-send){display:inline-grid;place-items:center;width:32px;height:32px;border:0;border-radius:50%;background:var(--k-fg);color:var(--k-bg);cursor:pointer;transition:transform .15s var(--k-ease)}
:where(.nxk-prompt-send:hover){transform:scale(1.06)}
:where(.nxk-qr){display:flex;flex-direction:column;align-items:center;gap:var(--k-s3);margin:0}
:where(.nxk-qr-box){padding:var(--k-s3);border-radius:var(--k-r2);background:#fff;color:#111;box-shadow:var(--k-shadow-hair);line-height:0}
:where(.nxk-qr-svg){width:min(180px,60vw);height:auto;display:block}
:where(.nxk-qr figcaption){display:grid;gap:2px;text-align:center}:where(.nxk-qr figcaption b){font-weight:650}

/* ---------------------------------------------------------------- agent elements */
:where(.nxk-st){display:inline-grid;place-items:center;flex:none;color:var(--k-muted)}
:where(.nxk-st[data-st=done]){color:var(--k-good)}:where(.nxk-st[data-st=bad]){color:var(--k-bad)}:where(.nxk-st[data-st=running]){color:var(--k-info)}
:where(.nxk-st[data-st=running] .nx-icon){animation:nxk-spin 1.2s linear infinite}
:where(.nxk-sources ol){list-style:none;margin:var(--k-s2) 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:var(--k-s2)}
:where(.nxk-sources li>a,.nxk-sources li>span){display:flex;align-items:center;gap:var(--k-s2);padding:var(--k-s2) var(--k-s3);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel);color:inherit;text-decoration:none;min-width:0}
:where(.nxk-sources li>a:hover){border-color:color-mix(in srgb,var(--k-primary) 40%,var(--k-line))}
:where(.nxk-src-n){display:inline-grid;place-items:center;flex:none;width:20px;height:20px;border-radius:6px;background:var(--k-raised);font-size:11px;font-weight:650;color:var(--k-muted)}
:where(.nxk-sources .nxk-item-title){white-space:nowrap;font-size:var(--k-f2)}
:where(.nxk-cite){display:inline-grid;align-self:flex-start;justify-self:start;width:fit-content;place-items:center;min-width:18px;height:18px;padding:0 5px;margin:0 2px;border-radius:var(--k-rf);background:var(--k-raised);color:var(--k-muted);font-size:11px;font-weight:650;text-decoration:none;vertical-align:1px}
:where(a.nxk-cite:hover){background:var(--k-primary);color:#fff}
:where(.nxk-suggest){display:flex;flex-wrap:wrap;gap:var(--k-s2)}
:where(.nxk-chip){display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:6px 12px;border:1px solid var(--k-line);border-radius:var(--k-rf);background:var(--k-panel);color:var(--k-fg);font:500 var(--k-f2)/1.3 inherit;text-align:left;cursor:pointer;transition:background .15s var(--k-ease),border-color .15s var(--k-ease)}
:where(.nxk-chip:hover){background:var(--k-raised);border-color:color-mix(in srgb,var(--k-fg) 16%,transparent)}
:where(.nxk-task,.nxk-toolcall,.nxk-reason,.nxk-cot){border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel);overflow:hidden}
:where(.nxk-task summary,.nxk-toolcall summary,.nxk-reason summary,.nxk-cot summary){display:flex;align-items:center;gap:var(--k-s2);padding:10px var(--k-s3);cursor:pointer;list-style:none;font-size:var(--k-f3)}
:where(.nxk-task summary::-webkit-details-marker,.nxk-toolcall summary::-webkit-details-marker,.nxk-reason summary::-webkit-details-marker,.nxk-cot summary::-webkit-details-marker){display:none}
:where(.nxk-task summary>.nxk-item-title,.nxk-toolcall summary>.nxk-item-title,.nxk-reason summary>span:not(.nx-icon),.nxk-cot summary>span:not(.nx-icon)){flex:1 1 auto;min-width:0}
:where(.nxk-task summary>.nx-icon:last-child,.nxk-toolcall summary>.nx-icon:last-child,.nxk-reason summary>.nx-icon:last-child,.nxk-cot summary>.nx-icon:last-child){color:var(--k-muted);transition:transform .2s var(--k-ease)}
:where(.nxk-task[open] summary>.nx-icon:last-child,.nxk-toolcall[open] summary>.nx-icon:last-child,.nxk-reason[open] summary>.nx-icon:last-child,.nxk-cot[open] summary>.nx-icon:last-child){transform:rotate(180deg)}
:where(.nxk-task ul){list-style:none;margin:0;padding:0 var(--k-s3) var(--k-s3) calc(var(--k-s3) + 22px);display:grid;gap:6px;font-size:var(--k-f2)}
:where(.nxk-task li){display:flex;align-items:center;gap:var(--k-s2)}:where(.nxk-task li[data-st=done]>span:not(.nxk-st)){color:var(--k-muted);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--k-fg) 30%,transparent)}
:where(.nxk-task li code){margin-left:auto;font-size:11px}
:where(.nxk-toolcall summary .nxk-badge){margin-left:auto}
:where(.nxk-toolcall-io){padding:0 var(--k-s3) var(--k-s3);display:grid;gap:4px}
:where(.nxk-toolcall-io pre){margin:0;padding:var(--k-s2) var(--k-s3);border-radius:var(--k-r1);background:var(--k-surface);border:1px solid var(--k-line);font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;max-height:220px}
:where(.nxk-toolcall-io pre code){padding:0;background:none}
:where(.nxk-toolcall[data-st=bad]){border-color:color-mix(in srgb,var(--k-bad) 35%,var(--k-line))}
:where(.nxk-reason){border-style:dashed;background:transparent}
:where(.nxk-reason summary){color:var(--k-muted)}
:where(.nxk-reason-body){padding:0 var(--k-s3) var(--k-s3) calc(var(--k-s3) + 22px);color:var(--k-muted);font-size:var(--k-f2);border-left:2px solid var(--k-line);margin-left:calc(var(--k-s3) + 7px);padding-left:var(--k-s3)}
:where(.nxk-cot ol){list-style:none;margin:0;padding:0 var(--k-s3) var(--k-s3);display:grid}
:where(.nxk-cot li){position:relative;display:flex;gap:var(--k-s3);padding-bottom:var(--k-s3)}
:where(.nxk-cot li:not(:last-child))::before{content:"";position:absolute;left:11px;top:24px;bottom:0;width:1.5px;background:var(--k-line)}
:where(.nxk-cot-dot){display:inline-grid;place-items:center;flex:none;width:24px;height:24px;border-radius:50%;background:var(--k-raised);color:var(--k-muted)}
:where(.nxk-cot li[data-st=done] .nxk-cot-dot){color:var(--k-good);background:color-mix(in srgb,var(--k-good) 12%,transparent)}:where(.nxk-cot li[data-st=running] .nxk-cot-dot){color:var(--k-info)}:where(.nxk-cot li[data-st=running] .nxk-cot-dot .nx-icon){animation:nxk-spin 1.2s linear infinite}
:where(.nxk-cot li>div){display:grid;gap:4px;min-width:0;padding-top:2px}:where(.nxk-cot li p){margin:0}
:where(.nxk-term pre){background:light-dark(#0f1115,#0b0c0f);color:#e6e6e6;--k-tk-fg:#e6edf3;--k-tk-kw:#ff7b72;--k-tk-str:#a5d6ff;--k-tk-num:#79c0ff;--k-tk-com:#8b949e;--k-tk-fn:#d2a8ff;--k-tk-type:#ffa657}
:where(.nxk-term-cmd){color:#fff}:where(.nxk-term-out){color:#a9b1bb}
:where(.nxk-tests){display:grid;gap:var(--k-s3);padding:var(--k-s4);border:1px solid var(--k-line);border-radius:var(--k-r3);background:var(--k-panel)}
:where(.nxk-tests-top){display:flex;align-items:center;justify-content:space-between;gap:var(--k-s3);flex-wrap:wrap}
:where(.nxk-tests-bar){display:flex;height:6px;border-radius:var(--k-rf);overflow:hidden;background:var(--k-raised)}:where(.nxk-tests-bar i){background:var(--t)}
:where(.nxk-tests ul){list-style:none;margin:0;padding:0;display:grid;gap:2px;font-size:var(--k-f2)}
:where(.nxk-tests li){display:flex;align-items:flex-start;gap:var(--k-s2);padding:6px 0;border-top:1px solid color-mix(in srgb,var(--k-line) 60%,transparent)}
:where(.nxk-tests li small){display:block;margin-top:2px;color:var(--k-bad);font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace}
:where(.nxk-tests li .nxk-muted){font-variant-numeric:tabular-nums}
:where(.nxk-ftree){font:var(--k-f2)/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;padding:var(--k-s3);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel)}
:where(.nxk-ftree ul){list-style:none;margin:0;padding:0 0 0 14px;border-left:1px solid color-mix(in srgb,var(--k-line) 70%,transparent)}
:where(.nxk-ftree>ul){padding-left:0;border-left:0}
:where(.nxk-ftree summary,.nxk-ft-file){display:flex;align-items:center;gap:6px;padding:2px 6px;border-radius:6px;cursor:default;list-style:none}
:where(.nxk-ftree summary){cursor:pointer}:where(.nxk-ftree summary::-webkit-details-marker){display:none}
:where(.nxk-ftree summary:hover,.nxk-ft-file:hover){background:var(--k-raised)}
:where(.nxk-ftree summary .nx-icon){color:var(--k-primary)}:where(.nxk-ft-file .nx-icon){color:var(--k-muted)}
:where(.nxk-ft-file em){margin-left:auto;font-style:normal;font-size:11px;color:var(--k-muted);font-family:var(--k-font,inherit)}
:where(.nxk-trace){border:1px solid color-mix(in srgb,var(--k-bad) 30%,var(--k-line));border-radius:var(--k-r2);overflow:hidden;background:var(--k-panel)}
:where(.nxk-trace-head){display:flex;gap:var(--k-s2);padding:var(--k-s3);background:color-mix(in srgb,var(--k-bad) 8%,var(--k-panel));color:var(--k-bad)}
:where(.nxk-trace-head p){margin:0}:where(.nxk-trace-head p+p){color:var(--k-fg);font-size:var(--k-f2)}
:where(.nxk-trace ol){margin:0;padding:var(--k-s2) var(--k-s3) var(--k-s3) calc(var(--k-s3) + 20px);display:grid;gap:2px;font-size:12px;color:var(--k-muted)}
:where(.nxk-trace li[data-app]){color:var(--k-fg)}:where(.nxk-trace li code){background:none;padding:0}
:where(.nxk-confirm){display:flex;gap:var(--k-s3);padding:var(--k-s4);border:1px solid color-mix(in srgb,var(--t,var(--k-warn)) 30%,var(--k-line));border-radius:var(--k-r3);background:color-mix(in srgb,var(--t,var(--k-warn)) 6%,var(--k-panel))}
:where(.nxk-confirm p){margin:0}:where(.nxk-confirm .nxk-actions){margin-top:var(--k-s3)}
:where(.nxk-queue ul){list-style:none;margin:var(--k-s2) 0 0;padding:0;display:grid;gap:4px}
:where(.nxk-queue li){display:flex;align-items:center;gap:var(--k-s2);padding:8px var(--k-s3);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel);font-size:var(--k-f2)}
:where(.nxk-q-n){display:inline-grid;place-items:center;flex:none;width:20px;height:20px;border-radius:6px;background:var(--k-raised);font-size:11px;font-weight:650;color:var(--k-muted)}
:where(.nxk-checkpoint){display:flex;align-items:center;gap:var(--k-s2);color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-checkpoint)::before,:where(.nxk-checkpoint)::after{content:"";flex:1 1 24px;height:1px;background:var(--k-line)}
:where(.nxk-checkpoint)::after{order:9}
:where(.nxk-checkpoint button){display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;border:1px solid var(--k-line);border-radius:var(--k-rf);background:var(--k-panel);color:var(--k-fg);font:500 var(--k-f1)/1 inherit;cursor:pointer}
:where(.nxk-checkpoint button:hover){background:var(--k-raised)}
:where(.nxk-context){display:flex;align-items:flex-start;gap:var(--k-s3);padding:var(--k-s3) var(--k-s4);border:1px solid var(--k-line);border-radius:var(--k-r2);background:var(--k-panel)}
:where(.nxk-context svg){width:40px;height:40px;flex:none}
:where(.nxk-ctx-track){fill:none;stroke:color-mix(in srgb,var(--k-fg) 10%,transparent);stroke-width:4}
:where(.nxk-ctx-fill){fill:none;stroke:var(--t,var(--k-primary));stroke-width:4;stroke-linecap:round}
:where(.nxk-context p){margin:0}
:where(.nxk-context ul){list-style:none;margin:var(--k-s2) 0 0;padding:0;display:grid;gap:2px;font-size:var(--k-f2)}
:where(.nxk-context li){display:flex;justify-content:space-between;gap:var(--k-s3);color:var(--k-muted)}:where(.nxk-context li b){color:var(--k-fg);font-weight:600;font-variant-numeric:tabular-nums}
:where(.nxk-rough-defs){position:absolute;width:0;height:0;overflow:hidden}
:where(.nxk-flow[data-look=sketch] .nxk-fnode){border-color:transparent;background:transparent;box-shadow:none}
:where(.nxk-flow[data-look=sketch] .nxk-fnode)::before{content:"";position:absolute;inset:0;z-index:-1;border:1.7px solid color-mix(in srgb,var(--t) 62%,var(--k-fg));border-radius:12px 16px 10px 15px;background:color-mix(in srgb,var(--t) 8%,var(--k-panel));filter:var(--nxk-rough)}
:where(.nxk-flow[data-look=sketch] .nxk-fnode:nth-child(3n+1)){rotate:-.7deg}:where(.nxk-flow[data-look=sketch] .nxk-fnode:nth-child(3n+2)){rotate:.5deg}
:where(.nxk-flow[data-look=sketch] .nxk-fnode-title){font-family:"Chalkboard SE","Segoe Print","Bradley Hand","Comic Sans MS","Comic Neue",cursive;font-size:1.08em;letter-spacing:.01em}
:where(.nxk-flow[data-look=sketch] .nxk-fedges){filter:var(--nxk-rough)}
:where(.nxk-flow[data-look=sketch] .nxk-fedge){stroke:color-mix(in srgb,var(--k-fg) 62%,transparent);stroke-width:1.8;stroke-linecap:round}
:where(.nxk-flow[data-look=sketch] .nxk-flow-stage){background-image:radial-gradient(color-mix(in srgb,var(--k-fg) 10%,transparent) 1px,transparent 1.2px);background-size:18px 18px}
@media (prefers-reduced-motion:reduce){:where(.nxk *){animation:none!important;transition:none!important}:where(.nxk-line){stroke-dashoffset:0}:where(.nxk-dot){opacity:1}}
/* lab: a live canvas card. One layout for every width: the viewport keeps its ratio, readouts and controls reflow. */
:where(.nxk-lab){display:flex;flex-direction:column;gap:var(--k-s4);padding:var(--k-s4);border-radius:var(--k-r3);border:1px solid var(--k-line);background:var(--k-panel);box-shadow:var(--k-shadow-card);container-type:inline-size;min-width:0;position:relative}
:where(.nxk-card-body>.nxk-lab,.nxk-ov-body>.nxk-lab){padding:0;border:0;box-shadow:none;background:none}
:where(.nxk-lab-head){display:flex;align-items:flex-start;justify-content:space-between;gap:var(--k-s3);min-width:0}
:where(.nxk-lab-titles){display:grid;gap:5px;min-width:0}
:where(.nxk-lab-eyebrow){font:600 10.5px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--k-muted)}
:where(.nxk-lab-title){margin:0;font-size:var(--k-f5);font-weight:650;letter-spacing:-.018em;line-height:1.2;text-wrap:balance}
:where(.nxk-lab-desc){color:var(--k-muted);font-size:var(--k-f2);line-height:1.5;text-wrap:pretty}
:where(.nxk-lab-meta){display:flex;align-items:center;gap:6px;flex:none}
:where(.nxk-lab-status:not([data-tone])){--t:var(--k-muted)}
:where(.nxk-lab-status){display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:var(--k-rf);font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap;color:var(--t);background:color-mix(in srgb,var(--t) 10%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--t) 24%,transparent)}
:where(.nxk-lab-status[hidden],.nxk-lab:not([data-live]) .nxk-lab-status:not([data-fixed])){display:none}
:where(.nxk-lab-status i){width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
:where(.nxk-lab[data-running] .nxk-lab-status:not([data-fixed]) i){animation:nxk-lab-pulse 1.6s ease-in-out infinite}
@keyframes nxk-lab-pulse{0%,100%{opacity:1}50%{opacity:.3}}
:where(.nxk-lab-play){display:inline-grid;place-items:center;width:28px;height:28px;padding:0;border-radius:var(--k-rf);border:1px solid var(--k-line);background:var(--k-panel);color:var(--k-fg);cursor:pointer;box-shadow:var(--k-shadow-btn)}
:where(.nxk-lab-play:hover){background:var(--k-raised)}
:where(.nxk-lab-play:focus-visible){outline:2px solid var(--k-primary);outline-offset:2px}
:where(.nxk-lab-play[hidden],.nxk-lab:not([data-live]) .nxk-lab-play,.nxk-lab-play .nxk-lab-i-play,.nxk-lab:not([data-running]) .nxk-lab-play .nxk-lab-i-pause){display:none}
:where(.nxk-lab:not([data-running]) .nxk-lab-play .nxk-lab-i-play){display:block}
:where(.nxk-lab-view){position:relative;width:100%;aspect-ratio:var(--ar,1.6);min-height:180px;max-height:440px;border-radius:var(--k-r2);overflow:hidden;background:color-mix(in srgb,var(--k-fg) 2.5%,var(--k-surface));box-shadow:inset 0 0 0 1px var(--k-line)}
:where(.nxk-lab-view canvas){position:absolute;inset:0;width:100%;height:100%;display:block}
:where(.nxk-lab-layer){position:absolute;inset:0;pointer-events:none}
:where(.nxk-lab-layer :is(button,a,input,select,label,[data-interactive])){pointer-events:auto}
:where(.nxk-lab-hud){position:absolute;left:10px;top:10px;max-width:calc(100% - 20px);padding:6px 9px;border-radius:8px;font:500 11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;white-space:pre-wrap;color:var(--k-fg);background:color-mix(in srgb,var(--k-panel) 80%,transparent);box-shadow:var(--k-shadow-hair);pointer-events:none}
:where(.nxk-lab-hud[hidden]){display:none}
:where(.nxk-lab-msg){position:absolute;inset:0;display:grid;place-items:center;padding:var(--k-s4);text-align:center;color:var(--k-muted);font-size:var(--k-f2)}
:where(.nxk-lab[data-live]:not([data-state=error]) .nxk-lab-msg){display:none}
:where(.nxk-lab[data-state=error] .nxk-lab-msg){background:color-mix(in srgb,var(--k-bad) 6%,var(--k-surface));color:var(--k-bad)}
:where(.nxk-lab-stats){display:flex;flex-wrap:wrap;margin:0;border:1px solid var(--k-line);border-radius:var(--k-r2);overflow:hidden}
:where(.nxk-lab-stat:not([data-tone])){--t:var(--k-fg)}
:where(.nxk-lab-stat){flex:1 1 92px;display:grid;gap:3px;padding:10px 12px;margin:0 -1px -1px 0;min-width:0;box-shadow:1px 0 0 var(--k-line),0 1px 0 var(--k-line)}
:where(.nxk-lab-stat dt){font-size:11px;color:var(--k-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
:where(.nxk-lab-stat dd){margin:0;display:flex;align-items:baseline;gap:3px;min-width:0}
:where(.nxk-lab-stat output){font:600 var(--k-f4)/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;letter-spacing:-.02em;color:var(--t);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
:where(.nxk-lab-stat small){font-size:11px;color:var(--k-muted)}
:where(.nxk-lab-controls){display:grid;grid-template-columns:minmax(0,1fr);gap:var(--k-s4) var(--k-s6)}
@container (min-width:520px){:where(.nxk-lab-controls){grid-template-columns:repeat(2,minmax(0,1fr))}}
:where(.nxk-lab-ctl){display:grid;gap:8px;min-width:0;align-content:start;font-weight:400}
:where(.nxk-lab-ctl.nxk-switch){display:flex;align-self:center}
:where(.nxk-lab-ctl-top){display:flex;align-items:center;justify-content:space-between;gap:var(--k-s3);min-width:0;font-size:var(--k-f2);font-weight:550;color:var(--k-fg)}
:where(.nxk-lab-ctl-top>span){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:where(.nxk-lab-ctl-top small){color:var(--k-muted);font-weight:400}
:where(.nxk-lab .nxk-lab-ctl-top output){flex:none;font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;padding:5px 8px;border-radius:7px;color:var(--k-fg);background:var(--k-raised)}
:where(.nxk-lab-seg){display:flex;gap:2px;padding:3px;border-radius:12px;background:var(--k-raised);box-shadow:var(--k-well-in);min-width:0}
:where(.nxk-lab-seg [role=radio]){flex:1 1 0;min-width:0;height:30px;padding:0 10px;border:0;border-radius:9px;background:transparent;color:var(--k-muted);font:550 var(--k-f2)/1 inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:color .15s,background .15s}
:where(.nxk-lab-seg [role=radio]:hover){color:var(--k-fg)}
:where(.nxk-lab-seg [aria-checked=true]){background:var(--k-panel);color:var(--k-fg);box-shadow:0 0 0 .5px light-dark(rgb(0 0 0/.08),rgb(255 255 255/.1)),0 1px 2px rgb(0 0 0/.14)}
:where(.nxk-lab-swatches){display:flex;flex-wrap:wrap;gap:10px;padding:2px}
:where(.nxk-lab-swatches [role=radio]){width:24px;height:24px;padding:0;border-radius:50%;border:0;background:var(--sw);cursor:pointer;box-shadow:inset 0 0 0 1px rgb(0 0 0/.14)}
:where(.nxk-lab-swatches [aria-checked=true]){box-shadow:0 0 0 2px var(--k-panel),0 0 0 4px var(--k-fg)}
:where(.nxk-lab-seg [role=radio]:focus-visible,.nxk-lab-swatches [role=radio]:focus-visible){outline:2px solid var(--k-primary);outline-offset:2px}
:where(.nxk-lab-ctl select,.nxk-lab-ctl input[type=number]){height:36px;width:100%;min-width:0;padding:0 var(--k-s3);border-radius:var(--k-r1);border:1px solid var(--k-line);background:color-mix(in srgb,var(--k-fg) 4%,var(--k-panel));color:var(--k-fg);font:inherit;font-size:var(--k-f3)}
:where(.nxk-lab-ctl input[type=number]){font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
:where(.nxk-lab-color input[type=color]){width:44px;height:30px;padding:2px;border-radius:8px;border:1px solid var(--k-line);background:var(--k-panel);cursor:pointer}
:where(.nxk-lab-actions){display:flex;flex-wrap:wrap;align-items:center;gap:var(--k-s2)}
:where(.nxk-lab-actions:not(:has(>button:not([hidden])))){display:none}
:where(.nxk-lab-actions>[data-act=reset]){margin-left:auto}
:where(.nxk-lab-body){display:flex;flex-direction:column;gap:var(--k-s3);min-width:0}
:where(.nxk-lab-foot){font-size:var(--k-f1);line-height:1.55;color:var(--k-muted);padding-top:var(--k-s3);border-top:1px dashed var(--k-line);text-wrap:pretty}
/* a value marked with its meaning, in any kit text: :good[+12%] :warn[check this] :bad[-4%] */
:where(.nxk-tone){font-weight:650;color:var(--t,inherit);font-variant-numeric:tabular-nums}
`;
