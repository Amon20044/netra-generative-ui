/**
 * Scenes: decorative, token-friendly backgrounds. `nx-sunrise` is the signature
 * one (a sun that actually rises behind your content); the rest set a mood
 * without a single image. All zero-specificity, all respect reduced motion.
 *
 *   <section class="nx-scene nx-sunrise"> ...content... </section>
 */
export const SCENES_CSS = `
@keyframes nx-sun-rise{from{transform:translate(-50%,72%) scale(.9);opacity:.15}to{transform:translate(-50%,0) scale(1);opacity:1}}
@keyframes nx-sun-set{from{transform:translate(-50%,-8%) scale(1);opacity:1}to{transform:translate(-50%,60%) scale(.95);opacity:.55}}
@keyframes nx-drift{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
@keyframes nx-twinkle{0%,100%{opacity:.35}50%{opacity:.9}}
:where(.nx-scene,.nx-sunrise,.nx-sunset,.nx-aurora,.nx-night){position:relative;isolation:isolate;overflow:hidden;border-radius:var(--nx-radius);padding:clamp(20px,4vw,40px);min-height:168px;color:#fff}
:where(.nx-scene>*,.nx-sunrise>*,.nx-sunset>*,.nx-aurora>*,.nx-night>*){position:relative;z-index:1}
:where(.nx-sunrise::before,.nx-sunrise::after,.nx-sunset::before,.nx-sunset::after,.nx-aurora::before,.nx-night::before){content:"";position:absolute;pointer-events:none;z-index:0}
:where(.nx-sunrise){background:linear-gradient(180deg,#1b1b4b 0%,#5b3a8f 34%,#d8567f 62%,#ff9d57 84%,#ffe29a 100%)}
:where(.nx-sunrise::before){left:50%;bottom:-34%;width:min(62%,320px);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,#fffbe0 0,#ffe08a 30%,rgba(255,166,64,.6) 58%,transparent 72%);transform:translateX(-50%);animation:nx-sun-rise 2.6s cubic-bezier(.2,.8,.2,1) both}
:where(.nx-sunrise::after){inset:auto 0 0 0;height:46%;background:linear-gradient(0deg,rgba(255,206,130,.5),transparent)}
:where(.nx-sunset){background:linear-gradient(180deg,#ffb36b 0%,#ff6f6f 30%,#a23d8f 62%,#2a1d5c 100%)}
:where(.nx-sunset::before){left:50%;bottom:6%;width:min(54%,280px);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,#fff3c4 0,#ffc26b 36%,rgba(255,120,80,.55) 60%,transparent 72%);transform:translateX(-50%);animation:nx-sun-set 3s ease-in both}
:where(.nx-sunset::after){inset:auto 0 0 0;height:30%;background:linear-gradient(0deg,rgba(20,10,50,.7),transparent)}
:where(.nx-aurora){background:#070b1a}
:where(.nx-aurora::before){inset:-30%;background:linear-gradient(115deg,rgba(52,211,153,.55),rgba(99,102,241,.5),rgba(236,72,153,.45),rgba(52,211,153,.55));background-size:300% 300%;filter:blur(46px);opacity:.75;animation:nx-drift 14s ease-in-out infinite}
:where(.nx-night){background:radial-gradient(120% 90% at 50% 100%,#1b2350 0,#080b22 62%)}
:where(.nx-night::before){inset:0;background-image:radial-gradient(1.5px 1.5px at 12% 22%,#fff,transparent),radial-gradient(1px 1px at 34% 62%,#fff,transparent),radial-gradient(1.5px 1.5px at 58% 18%,#fff,transparent),radial-gradient(1px 1px at 76% 48%,#fff,transparent),radial-gradient(1.5px 1.5px at 90% 14%,#fff,transparent),radial-gradient(1px 1px at 22% 82%,#fff,transparent);animation:nx-twinkle 3.6s ease-in-out infinite}
:where(.nx-grid-bg){background-image:linear-gradient(var(--nx-border) 1px,transparent 1px),linear-gradient(90deg,var(--nx-border) 1px,transparent 1px);background-size:32px 32px;-webkit-mask-image:radial-gradient(ellipse at 50% 40%,#000 30%,transparent 78%);mask-image:radial-gradient(ellipse at 50% 40%,#000 30%,transparent 78%)}
:where(.nx-dots){background-image:radial-gradient(color-mix(in srgb,var(--nx-fg) 22%,transparent) 1.2px,transparent 1.2px);background-size:18px 18px}
:where(.nx-spotlight){background:radial-gradient(circle at 50% 0%,color-mix(in srgb,var(--nx-primary) 34%,transparent),transparent 62%)}
@media (prefers-reduced-motion:reduce){:where(.nx-sunrise::before,.nx-sunset::before,.nx-aurora::before,.nx-night::before){animation:none}}
`.trim();
