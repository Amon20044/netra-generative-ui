/** Styles for the 3D stage, toolbar, labels and fallback. Zero-specificity, token-driven. */
export const THREE_CSS = `
:where(.nx3d){position:relative;width:100%;--nx3d-h:380px;font-family:var(--nx-font,var(--font,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif))}
:where(.nx3d-stage){position:relative;width:100%;height:var(--nx3d-h);border-radius:var(--nx-radius,16px);overflow:hidden;background:transparent;touch-action:pan-y}
:where(.nx3d canvas){display:block;width:100%;height:100%;outline:none;touch-action:pan-y}
:where(.nx3d-bar){display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--nx-s2,8px) var(--nx-s3,12px);margin-top:var(--nx-s2,8px);font-size:.78rem;color:var(--nx-muted,#a1a1b3)}
:where(.nx3d-ownership){font:inherit;font-weight:600;border:1px solid var(--nx-border,#8885);background:var(--nx-surface,#292929);color:var(--nx-fg,#eee);padding:0 8px;height:32px;min-width:0;max-width:min(15em,100%);border-radius:10px;cursor:pointer}
:where(.nx3d-playback){display:flex;align-items:center;gap:12px;width:100%}
:where(.nx3d-playback input){min-width:0;flex:1;accent-color:var(--nx-primary,#d97757)}
:where(.nx3d-tools){display:inline-flex;gap:var(--nx-s2,8px);margin-left:auto}
:where(.nx3d-btn){all:unset;box-sizing:border-box;cursor:pointer;padding:6px 12px;min-height:32px;display:inline-flex;align-items:center;border-radius:999px;font-size:.78rem;font-weight:600;color:var(--nx-fg,#f4f4f8);background:var(--nx-surface,rgba(255,255,255,.06));border:1px solid var(--nx-border,rgba(255,255,255,.14));transition:background .15s}
:where(.nx3d-btn:hover){background:color-mix(in srgb,var(--nx-primary,#d97757) 22%,transparent)}
:where(.nx3d-btn:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:2px}
:where(.nx3d-btn.nx3d-on){background:var(--nx-primary,#d97757);border-color:transparent;color:#fff}
:where(.nx3d-label){all:unset;box-sizing:border-box;position:absolute;left:0;top:0;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;font-size:.74rem;font-weight:600;padding:3px 10px 3px 3px;border-radius:999px;color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-bg,#212121) 80%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.14));will-change:transform;z-index:var(--nx-z-overlay,10);transition:border-color .15s,background .15s}
:where(.nx3d-label:hover,.nx3d-label[aria-pressed="true"]){border-color:color-mix(in srgb,var(--nx-primary,#d97757) 70%,transparent);background:color-mix(in srgb,var(--nx-primary,#d97757) 14%,var(--nx-bg,#212121))}
:where(.nx3d-label:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:2px}
:where(.nx3d-num){display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 4px;border-radius:999px;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--nx-bg,#212121);background:var(--nx-primary,#d97757)}
:where(.nx3d-info){position:relative;box-sizing:border-box;overflow-wrap:anywhere;max-width:520px;margin:var(--nx-s3,12px) auto 0;padding:12px 14px;border-radius:12px;background:color-mix(in srgb,var(--nx-bg,#212121) 92%,transparent);border:1px solid color-mix(in srgb,var(--nx-primary,#d97757) 45%,var(--nx-border,rgba(255,255,255,.12)));color:var(--nx-fg,#ececec);font-size:.88rem;line-height:1.5;animation:nx3d-info-in .22s ease-out}
:where(.nx3d-info p){margin:6px 0 0;color:var(--nx-muted,#b4b4b4)}
:where(.nx3d-info-head){display:flex;align-items:center;gap:8px}
:where(.nx3d-info-x){all:unset;cursor:pointer;margin-left:auto;width:24px;height:24px;display:grid;place-items:center;border-radius:6px;font-size:1rem;color:var(--nx-muted,#9b9b9b)}
:where(.nx3d-info-x:hover){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#fff) 8%,transparent)}
:where(.nx3d-info-open ~ .nx3d-cap){display:none}
:where(.nx3d-link){all:unset;cursor:pointer;color:var(--nx-fg,#ececec);text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--nx-primary,#d97757) 70%,transparent);text-underline-offset:3px;text-decoration-thickness:1.5px}
:where(.nx3d-link:hover){color:var(--nx-primary,#d97757)}
:where(.nx3d-link:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:2px;border-radius:3px}
:where(.nx3d-info-nav){display:flex;align-items:center;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--nx-border,rgba(255,255,255,.1))}
:where(.nx3d-info-step){all:unset;cursor:pointer;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 8px;border-radius:7px;font-size:.78rem;font-weight:600;color:var(--nx-muted,#b4b4b4)}
:where(.nx3d-info-step:last-child){margin-left:auto}
:where(.nx3d-info-step:hover){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#fff) 8%,transparent)}
:where(.nx3d-info-step:focus-visible){outline:2px solid var(--nx-primary,#d97757)}
:where(.nx3d-info-pos){font-size:.74rem;color:var(--nx-muted,#9b9b9b);font-variant-numeric:tabular-nums}
@keyframes nx3d-info-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){:where(.nx3d-info){animation:none}}
:where(.nx3d:not([data-nx3d-ready]):not([data-nx3d-failed]):empty){display:grid;place-items:center;min-height:var(--nx3d-h,380px);border-radius:var(--nx-radius,16px);background:color-mix(in srgb,var(--nx-fg,#fff) 4%,transparent);animation:nx3d-pulse 1.8s ease-in-out infinite;color:var(--nx-muted,#a1a1b3);font-size:.85rem}
:where(.nx3d:not([data-nx3d-ready]):not([data-nx3d-failed]):empty)::before{content:"Loading 3D…"}
@keyframes nx3d-pulse{0%,100%{opacity:1}50%{opacity:.55}}
@keyframes nx3d-rot{to{transform:rotate(360deg)}}
:where(.nx3d-loading){position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:var(--nx-s3,12px);color:var(--nx-muted,#a1a1b3);font-size:.85rem;text-align:center;padding:var(--nx-s4,16px);pointer-events:none}
:where(.nx3d-spin){width:18px;height:18px;border-radius:50%;border:2px solid var(--nx-border,rgba(255,255,255,.2));border-top-color:var(--nx-primary,#d97757);animation:nx3d-rot .8s linear infinite;flex:none}
.nx3d :where(.nx3d-story-head){position:relative;margin:0 0 var(--nx-s3,12px)}
.nx3d :where(.nx3d-cap){position:relative;box-sizing:border-box;min-height:0;overflow-wrap:anywhere;margin:var(--nx-s3,12px) 0 0;padding:10px 14px;border-radius:12px;background:color-mix(in srgb,var(--nx-bg,#212121) 84%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.12));font-size:.9rem;line-height:1.5}
:where(.nx3d-cap:empty){display:none}
:where(.nx3d-hud){position:absolute;left:var(--nx-s3,12px);bottom:var(--nx-s3,12px);z-index:6;max-width:calc(100% - 24px);padding:5px 10px;border-radius:8px;font-size:.74rem;font-variant-numeric:tabular-nums;color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-bg,#212121) 80%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.12));pointer-events:none}
:where(.nx3d-viewbar){position:absolute;left:var(--nx-s2,8px);top:var(--nx-s2,8px);z-index:7;display:flex;align-items:center;gap:2px;padding:3px;border-radius:10px;background:color-mix(in srgb,var(--nx-bg,#212121) 84%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.12));opacity:0;transform:translateY(-2px);transition:opacity .18s,transform .18s;pointer-events:none}
:where(.nx3d-stage:hover .nx3d-viewbar,.nx3d-viewbar:focus-within){opacity:1;transform:none;pointer-events:auto}
@media (hover:none){:where(.nx3d-viewbar){opacity:1;transform:none;pointer-events:auto}}
:where(.nx3d-vbtn){all:unset;box-sizing:border-box;cursor:pointer;min-width:30px;height:26px;padding:0 8px;display:inline-grid;place-items:center;border-radius:7px;font-size:.72rem;font-weight:600;color:var(--nx-muted,#9b9b9b);transition:background .15s,color .15s}
:where(.nx3d-vbtn:hover){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#fff) 8%,transparent)}
:where(.nx3d-vbtn[aria-pressed="true"]){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#fff) 12%,transparent)}
:where(.nx3d-vbtn:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:1px}
:where(.nx3d-vsep){width:1px;height:16px;margin:0 3px;background:var(--nx-border,rgba(255,255,255,.12))}
:where(.nx3d-bar .nx3d-viewbar){position:static;opacity:1;transform:none;pointer-events:auto;flex:1 1 100%;order:-1;display:flex;flex-wrap:wrap;min-width:0;width:100%;box-sizing:border-box;align-items:center;justify-content:center;gap:6px;margin:2px 0 0;padding:2px 2px 4px;background:none;border:0;border-radius:0;}
:where(.nx3d-bar .nx3d-vbtn){flex:none;height:32px;min-width:0;padding:0 14px;border-radius:999px;font-size:.8rem;font-weight:600;white-space:nowrap;color:var(--nx-muted,#a1a1aa);background:color-mix(in srgb,var(--nx-fg,#fff) 6%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.1))}
:where(.nx3d-bar .nx3d-vbtn:hover){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-fg,#fff) 11%,transparent)}
:where(.nx3d-bar .nx3d-vbtn[aria-pressed="true"]){color:var(--nx-fg,#ececec);background:color-mix(in srgb,var(--nx-primary,#d97757) 24%,transparent);border-color:color-mix(in srgb,var(--nx-primary,#d97757) 55%,transparent)}
:where(.nx3d-bar .nx3d-vsep){flex:none;height:18px;margin:0 2px}
@media (max-width:520px){:where(.nx3d-bar .nx3d-vsep){display:none}:where(.nx3d-bar .nx3d-vbtn){height:34px;padding:0 13px}}
:where(.nx3d-live){position:relative;width:100%}
:where(.nx3d-live-badge){position:absolute;left:var(--nx-s3,12px);top:var(--nx-s3,12px);z-index:6;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:.74rem;font-weight:600;color:var(--nx-fg,#ececec);background:var(--nx-surface,rgba(255,255,255,.06));border:1px solid var(--nx-border,rgba(255,255,255,.14));pointer-events:none}
:where(.nx3d-live-dot){width:7px;height:7px;border-radius:50%;background:var(--nx-primary,#d97757);animation:nx3d-pulse 1s ease-in-out infinite}
:where(.nx3d-layers){position:absolute;left:var(--nx-s3,12px);bottom:var(--nx-s3,12px);z-index:6;display:flex;flex-direction:column;gap:3px;max-width:min(72%,420px);pointer-events:none}
:where(.nx3d-layer){pointer-events:auto;cursor:pointer;display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:3px 8px;border-radius:8px;font-size:.7rem;line-height:1.3;color:var(--nx-muted,#9b9b9b);background:color-mix(in srgb,var(--nx-bg,#212121) 78%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.12));transition:opacity .35s,border-color .35s,color .35s}
:where(.nx3d-layer b){font-weight:700;color:var(--nx-fg,#ececec)}
:where(.nx3d-layer i){font-style:normal;opacity:.5}
:where(.nx3d-chip){padding:0 6px;border-radius:6px;background:color-mix(in srgb,var(--nx-fg,#fff) 8%,transparent)}
:where(.nx3d-chip.base){background:transparent;padding:0}
:where(.nx3d-layer.hot){border-color:var(--nx-primary,#d97757);color:var(--nx-fg,#ececec)}
:where(.nx3d-layer.gone){opacity:0}
:where(.nx3d-fallback){display:flex;flex-direction:column;gap:var(--nx-s1,4px);padding:var(--nx-s4,16px);border-radius:var(--nx-radius,16px);border:1px dashed var(--nx-border,rgba(255,255,255,.2));color:var(--nx-muted,#a1a1b3);font-size:.9rem}
:where(.nx3d-vars){display:grid;gap:var(--nx-s2,8px);margin-top:var(--nx-s3,12px);padding:var(--nx-s3,12px) var(--nx-s4,16px);border-radius:var(--nx-radius,16px);background:var(--nx-surface,rgba(255,255,255,.05));border:1px solid var(--nx-border,rgba(255,255,255,.12))}
:where(.nx3d-var){display:grid;grid-template-columns:minmax(80px,.9fr) 3fr minmax(2.6em,auto);align-items:center;gap:var(--nx-s3,12px);font-size:.82rem}
:where(.nx3d-var-name){color:var(--nx-muted,#a1a1b3);font-weight:600}
:where(.nx3d-var input[type=range]){width:100%;accent-color:var(--nx-primary,#d97757);min-height:28px}
:where(.nx3d-var-out){font-variant-numeric:tabular-nums;font-weight:700;text-align:right}
:where(.nx3d-lines){position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:calc(var(--nx-z-overlay,10) - 1)}
:where(.nx3d-leader){stroke:color-mix(in srgb,var(--nx-fg,#f4f4f8) 45%,transparent);stroke-width:1;stroke-dasharray:3 3}
:where(.nx3d-dot){fill:var(--nx-primary,#d97757);stroke:#fff;stroke-width:1}
:where(.nx3d-compact .nx3d-label){padding:3px;gap:0}
:where(.nx3d-compact .nx3d-label .nx3d-lt){display:none}
:where(.nx3d-key){display:flex;flex-wrap:wrap;justify-content:center;gap:6px 8px;margin-top:var(--nx-s2,8px);padding:0 4px}
:where(.nx3d-key[hidden]){display:none}
:where(.nx3d-key-item){all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:2px 10px 2px 3px;border-radius:999px;font-size:.74rem;font-weight:600;color:var(--nx-fg,#ececec);background:var(--nx-surface,rgba(255,255,255,.05));border:1px solid var(--nx-border,rgba(255,255,255,.12))}
:where(.nx3d-key-item:hover){border-color:color-mix(in srgb,var(--nx-primary,#d97757) 70%,transparent)}
:where(.nx3d-key-item:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:2px}
@media (max-width:480px){:where(.nx3d-hint){display:none}}
`.trim();
