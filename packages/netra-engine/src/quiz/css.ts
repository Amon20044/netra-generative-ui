/** Quiz styles: zero-specificity, token-driven, accessible focus, 44px targets, reduced-motion safe. */
export const QUIZ_CSS = `
@keyframes nxq-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
:where(.nx-quiz){display:flex;flex-direction:column;gap:var(--nx-s3,12px);padding:var(--nx-s4,16px);border-radius:var(--nx-radius,16px);background:var(--nx-surface,rgba(255,255,255,.05));border:1px solid var(--nx-border,rgba(255,255,255,.12));box-sizing:border-box;max-width:100%}
:where(.nxq-head){display:flex;align-items:baseline;justify-content:space-between;gap:var(--nx-s3,12px);flex-wrap:wrap}
:where(.nxq-title){font-weight:700;font-size:1.05rem;letter-spacing:-.01em}
:where(.nxq-score){font-size:.82rem;color:var(--nx-muted,#a1a1b3);font-variant-numeric:tabular-nums}
:where(.nxq-bar){display:flex;gap:var(--nx-s1,4px)}
:where(.nxq-bar>i){flex:1;height:5px;border-radius:99px;background:var(--nx-border,rgba(255,255,255,.14));transition:background .3s}
:where(.nxq-bar>i.on){background:var(--nx-primary,#d97757)}
:where(.nxq-bar>i.ok){background:#34d399}:where(.nxq-bar>i.part){background:#fbbf24}:where(.nxq-bar>i.bad){background:#f87171}
:where(.nxq-card){display:flex;flex-direction:column;gap:var(--nx-s3,12px);animation:nxq-in .35s ease both}
:where(.nxq-meta){font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--nx-primary,#d97757);font-weight:700}
:where(.nxq-q){font-size:1.12rem;line-height:1.4;font-weight:600;text-wrap:balance}
:where(.nxq-opts){display:flex;flex-direction:column;gap:var(--nx-s2,8px)}
:where(.nxq-opt){all:unset;box-sizing:border-box;display:flex;align-items:center;gap:var(--nx-s3,12px);min-height:46px;padding:var(--nx-s2,8px) var(--nx-s3,12px);border-radius:calc(var(--nx-radius,16px)*.7);border:1px solid var(--nx-border,rgba(255,255,255,.16));background:color-mix(in srgb,var(--nx-fg,#fff) 4%,transparent);cursor:pointer;transition:border-color .15s,background .15s,transform .1s}
:where(.nxq-opt:hover:not(:disabled)){border-color:color-mix(in srgb,var(--nx-primary,#d97757) 70%,transparent);background:color-mix(in srgb,var(--nx-primary,#d97757) 10%,transparent)}
:where(.nxq-opt:active:not(:disabled)){transform:scale(.995)}
:where(.nxq-opt:focus-visible,.nxq-btn:focus-visible,.nxq-field:focus-visible){outline:2px solid var(--nx-primary,#d97757);outline-offset:2px}
:where(.nxq-opt.sel){border-color:var(--nx-primary,#d97757);background:color-mix(in srgb,var(--nx-primary,#d97757) 16%,transparent)}
:where(.nxq-opt.right){border-color:#34d399;background:color-mix(in srgb,#34d399 16%,transparent)}
:where(.nxq-opt.wrong){border-color:#f87171;background:color-mix(in srgb,#f87171 14%,transparent)}
:where(.nxq-opt:disabled){cursor:default}
:where(.nxq-badge){flex:none;display:grid;place-items:center;width:1.9em;height:1.9em;border-radius:50%;font-size:.78rem;font-weight:700;background:color-mix(in srgb,var(--nx-fg,#fff) 10%,transparent)}
:where(.nxq-opt.right .nxq-badge){background:#34d399;color:#06281c}:where(.nxq-opt.wrong .nxq-badge){background:#f87171;color:#3a0a0a}
:where(.nxq-opt-t){min-width:0;overflow-wrap:anywhere;line-height:1.4}
:where(.nxq-field){box-sizing:border-box;width:100%;font:inherit;color:inherit;padding:var(--nx-s3,12px);border-radius:calc(var(--nx-radius,16px)*.7);border:1px solid var(--nx-border,rgba(255,255,255,.18));background:color-mix(in srgb,var(--nx-fg,#fff) 5%,transparent);resize:vertical;min-height:46px}
:where(.nxq-fb){border-radius:calc(var(--nx-radius,16px)*.7);padding:0;font-size:.92rem;line-height:1.5;animation:nxq-in .3s ease both}
:where(.nxq-fb:not(:empty)){padding:var(--nx-s3,12px) var(--nx-s4,16px);border:1px solid var(--nx-border,rgba(255,255,255,.14))}
:where(.nxq-good){border-color:#34d399!important;background:color-mix(in srgb,#34d399 12%,transparent)}
:where(.nxq-part){border-color:#fbbf24!important;background:color-mix(in srgb,#fbbf24 12%,transparent)}
:where(.nxq-bad){border-color:#f87171!important;background:color-mix(in srgb,#f87171 11%,transparent)}
:where(.nxq-warn){border-color:#fbbf24!important}
:where(.nxq-fb-h){font-weight:700}:where(.nxq-fb-l){margin-top:var(--nx-s1,4px);color:var(--nx-muted,#a1a1b3)}
:where(.nxq-explain,.nxq-sample){margin-top:var(--nx-s2,8px)}
:where(.nxq-ask){margin-top:var(--nx-s3,12px)}
:where(.nxq-foot){display:flex;flex-wrap:wrap;gap:var(--nx-s2,8px)}
:where(.nxq-btn){all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;padding:0 var(--nx-s5,24px);display:inline-flex;align-items:center;justify-content:center;border-radius:99px;font-weight:600;font-size:.92rem;border:1px solid var(--nx-border,rgba(255,255,255,.2));background:color-mix(in srgb,var(--nx-fg,#fff) 6%,transparent);transition:transform .1s,filter .15s}
:where(.nxq-btn:hover){filter:brightness(1.12)}
:where(.nxq-primary){border-color:transparent;color:#fff;background:var(--nx-primary,#d97757)}
:where(.nxq-big){display:flex;flex-direction:column;align-items:center;text-align:center;gap:var(--nx-s1,4px);padding:var(--nx-s4,16px) 0}
:where(.nxq-pct){font-size:clamp(2.6rem,10vw,3.8rem);font-weight:800;letter-spacing:-.04em;font-variant-numeric:tabular-nums;line-height:1}
:where(.nxq-big.pass .nxq-pct){color:#34d399}:where(.nxq-big.fail .nxq-pct){color:#fbbf24}
:where(.nxq-label){font-weight:700;font-size:1.1rem}:where(.nxq-sub){color:var(--nx-muted,#a1a1b3);font-size:.85rem}
:where(.nxq-review){list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--nx-s2,8px)}
:where(.nxq-review>li){display:flex;gap:var(--nx-s3,12px);align-items:flex-start;padding:var(--nx-s2,8px) 0;border-top:1px solid var(--nx-border,rgba(255,255,255,.1))}
:where(.nxq-mark){flex:none;width:1.4em;text-align:center;font-weight:800}
:where(.nxq-review>li.ok .nxq-mark){color:#34d399}:where(.nxq-review>li.part .nxq-mark){color:#fbbf24}:where(.nxq-review>li.bad .nxq-mark){color:#f87171}
:where(.nxq-rq){font-weight:600;font-size:.92rem}:where(.nxq-rs){color:var(--nx-muted,#a1a1b3);font-size:.82rem}
@media (prefers-reduced-motion:reduce){:where(.nxq-card,.nxq-fb){animation:none}}
`.trim();
