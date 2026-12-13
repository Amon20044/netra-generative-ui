import { topicIcon } from "./meaning.js";
/**
 * The rest of the catalogue: navigation, overlays, feedback, chat and the agent ("AI elements") components, in the kit's own tokens.
 * Server-rendered HTML like everything else; overlays use the native popover API and <details>, so they open without scripts and
 * work inside sandboxed frames. Every component also hosts injected children and actions (see render.ts `node`).
 */
import { qrSvg } from "./qr.js";

type Node = { type: string; children?: Node[]; [k: string]: unknown };
export interface KitHelpers {
  esc: (v: unknown) => string;
  s: (v: unknown, max?: number) => string;
  n: (v: unknown) => number | undefined;
  arr: (v: unknown) => unknown[];
  obj: (v: unknown) => Record<string, unknown>;
  inline: (v: unknown) => string;
  icon: (name: unknown, size?: number) => string;
  node: (o: Node) => string;
  kids: (o: Node) => string;
  id: (prefix: string) => string;
  toneAttr: (v: unknown) => string;
  statusTone: (v: unknown) => string;
  highlight: (code: string, lang?: string) => string;
}

const STATUS_ICON: Record<string, string> = { done: "circle-check", good: "circle-check", running: "loader", info: "loader", warn: "circle-alert", bad: "circle-x", muted: "circle", todo: "circle" };

export function extraRenderers(h: KitHelpers): Record<string, (o: Node) => string> {
  const { esc, s, n, arr, obj, inline, icon, node, kids, id, toneAttr, statusTone } = h;
  const item = (v: unknown) => (typeof v === "object" && v ? obj(v) : { label: v, text: v, title: v });
  const body = (o: Node) => (o.children?.length ? kids(o) : o.text ? `<p class="nxk-text">${inline(o.text)}</p>` : "");
  const statusOf = (v: unknown): string => { const w = s(v, 20).toLowerCase(); if (/^(done|complete|completed|success|passed|pass|ok)$/.test(w)) return "done"; if (/^(running|active|current|in[- ]?progress|loading|streaming|pending)$/.test(w)) return "running"; if (/^(error|failed|fail|bad)$/.test(w)) return "bad"; if (/^(skipped|cancelled|canceled)$/.test(w)) return "muted"; return statusTone(v) === "good" ? "done" : statusTone(v) === "bad" ? "bad" : "todo"; };
  const statusIcon = (st: string, size = 15) => `<span class="nxk-st" data-st="${st}">${icon(STATUS_ICON[st] ?? "circle", size)}</span>`;
  const askBtn = (label: unknown, ask: unknown, variant = "secondary", ic?: unknown) => `<button type="button" class="nxk-btn" data-variant="${variant}" data-nx-action="ask" data-nx-text="${esc(s(ask ?? label, 600))}">${ic ? icon(ic, 15) : ""}<span>${esc(s(label, 60))}</span></button>`;
  const overlay = (o: Node, kind: "popover" | "dialog" | "sheet" | "drawer") => {
    const pid = id("pop"), side = s(o.side, 6) === "left" ? "left" : "right";
    const trigger = `<button type="button" class="nxk-btn" data-variant="${esc(s(o.variant, 10) || "secondary")}" popovertarget="${pid}">${topicIcon(s(o.label ?? o.title,60),o.icon,15)}<span>${esc(s(o.label ?? o.trigger ?? "Open", 60))}</span></button>`;
    const head = o.title || o.description ? `<header class="nxk-ov-head"><div>${o.title ? `<p class="nxk-ov-title">${inline(o.title)}</p>` : ""}${o.description ? `<p class="nxk-muted">${inline(o.description)}</p>` : ""}</div><button type="button" class="nxk-ov-x" popovertarget="${pid}" popovertargetaction="hide" aria-label="Close">${icon("x", 16)}</button></header>` : "";
    return `<span class="nxk-ov-wrap">${trigger}<div class="nxk-ov" data-kind="${kind}"${kind === "sheet" ? ` data-side="${side}"` : ""} id="${pid}" popover>${head}<div class="nxk-ov-body">${body(o)}</div></div></span>`;
  };

  return {
    Breadcrumb: (o) => {
      const its = arr(o.items ?? o.path).slice(0, 8).map(item);
      const shown = its.length > 4 ? [its[0]!, { label: "…", ellipsis: true }, ...its.slice(-2)] : its;
      return `<nav class="nxk-crumbs" aria-label="Breadcrumb"><ol>${shown.map((it, i) => { const last = i === shown.length - 1, href = s(it.href, 600); const label = esc(s(it.label ?? it.text ?? it.title, 60)); return `<li>${it.ellipsis ? `<span class="nxk-muted">…</span>` : last ? `<span aria-current="page">${label}</span>` : /^https?:\/\//.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : `<button type="button" data-nx-action="ask" data-nx-text="${esc(s(it.ask ?? `Open ${s(it.label ?? it.text, 60)}`, 300))}">${label}</button>`}${last ? "" : icon("chevron-right", 14)}</li>`; }).join("")}</ol></nav>`;
    },
    Item: (o) => {
      const media = o.avatar ? `<span class="nxk-avatar" data-size="sm">${esc(s(o.avatar, 40).split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase())}</span>` : o.icon ? `<span class="nxk-ibox nxk-ibox-sm"${toneAttr(o.tone)}>${icon(o.icon, 15)}</span>` : "";
      const trend = arr(o.trend).map(n).filter((x): x is number => x !== undefined).slice(-8);
      const bars = trend.length > 1 ? `<span class="nxk-minibars" aria-hidden="true">${trend.map((v) => `<i style="height:${Math.round(18 + (v - Math.min(...trend)) / ((Math.max(...trend) - Math.min(...trend)) || 1) * 82)}%"></i>`).join("")}</span>` : "";
      const right = `${o.meta || o.value ? `<span class="nxk-item-meta">${esc(s(o.meta ?? o.value, 40))}</span>` : ""}${bars}${o.ask || o.href ? icon("chevron-right", 16) : ""}`;
      const inner = `${media}<span class="nxk-item-text"><span class="nxk-item-title">${inline(o.title ?? o.label)}</span>${o.description || o.text ? `<span class="nxk-muted">${inline(o.description ?? o.text)}</span>` : ""}</span>${right ? `<span class="nxk-item-end">${right}</span>` : ""}`;
      const href = s(o.href, 600);
      if (/^https?:\/\//.test(href)) return `<a class="nxk-item" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
      return o.ask ? `<button type="button" class="nxk-item" data-nx-action="ask" data-nx-text="${esc(s(o.ask, 600))}">${inner}</button>` : `<div class="nxk-item">${inner}</div>`;
    },
    Menu: (o) => `<nav class="nxk-menu" aria-label="${esc(s(o.title ?? "Menu", 60))}">${o.title ? `<p class="nxk-menu-title">${esc(s(o.title, 60))}</p>` : ""}<ul>${arr(o.items).slice(0, 16).map(item).map((it) => `<li><button type="button"${it.active ? ' aria-current="page"' : ""} data-nx-action="ask" data-nx-text="${esc(s(it.ask ?? `Open ${s(it.label ?? it.text, 60)}`, 300))}">${it.icon ? icon(it.icon, 16) : ""}<span>${esc(s(it.label ?? it.text ?? it.title, 60))}</span>${it.badge ? `<span class="nxk-badge" data-variant="soft">${esc(s(it.badge, 12))}</span>` : ""}</button></li>`).join("")}</ul></nav>`,
    ButtonGroup: (o) => `<div class="nxk-btngroup" role="group">${arr(o.buttons ?? o.items).slice(0, 6).map(item).map((b) => askBtn(b.label ?? b.text, b.ask, s(b.variant, 10) || "secondary", b.icon)).join("")}</div>`,
    ToggleGroup: (o) => { const opts = arr(o.options ?? o.items).slice(0, 6).map(item), v = s(o.value, 60); return `<div class="nxk-seg nxk-toggles" role="group">${opts.map((op, i) => { const label = s(op.label ?? op.text, 40), on = v ? label === v || s(op.value, 60) === v : i === 0; return `<button type="button" aria-pressed="${on}" data-nx-action="ask" data-nx-text="${esc(s(op.ask ?? (o.ask ? s(o.ask, 400).replace(/\{value\}/g, label) : label), 400))}">${op.icon ? icon(op.icon, 14) : ""}<span>${esc(label)}</span></button>`; }).join("")}</div>`; },
    Skeleton: (o) => { const k = s(o.kind, 10) || "text", lines = Math.max(1, Math.min(8, n(o.lines) ?? 3)); return `<div class="nxk-skel" data-kind="${esc(k)}" aria-busy="true" aria-label="Loading">${k === "card" ? `<i class="nxk-skel-media"></i>` : ""}${k === "avatar" ? `<i class="nxk-skel-circle"></i>` : ""}<span>${Array.from({ length: lines }, (_, i) => `<i style="width:${i === lines - 1 ? 62 : 100 - (i % 3) * 8}%"></i>`).join("")}</span></div>`; },
    Spinner: (o) => `<span class="nxk-spinner" role="status"><i aria-hidden="true"></i>${o.label ? `<span>${esc(s(o.label, 80))}</span>` : `<span class="nxk-sr">Loading</span>`}</span>`,
    Tooltip: (o) => `<span class="nxk-hint" tabindex="0" data-tip="${esc(s(o.tip ?? o.content ?? o.hint, 200))}">${inline(o.text ?? o.label)}</span>`,
    Carousel: (o) => {
      // Slides: children, or slides/items, or images ({src, alt, caption|details}) as written for a gallery.
      const imgs = arr(o.images).map((x) => (typeof x === "string" ? { type: "Image", src: x, alt: "" } : { type: "Image", ...obj(x), caption: obj(x).caption ?? obj(x).details ?? obj(x).description })) as Node[];
      const slides = (o.children?.length ? o.children : imgs.length ? imgs : arr(o.slides ?? o.items).map((x) => (typeof x === "object" && x && (x as Node).type ? (x as Node) : { type: "Card", ...item(x) }))).slice(0, 12) as Node[];
      if (!slides.length) return "";
      const srcOf = (c: Node) => s(c.src ?? c.url, 1000);
      const gallery = slides.every((c) => c.type === "Image" && /^(https:\/\/|data:image\/)/.test(srcOf(c)));
      const n = slides.length, label = esc(s(o.title ?? o.label, 80) || (gallery ? "Gallery" : "Carousel"));
      const ratio = esc(s(o.ratio ?? slides[0]?.ratio, 10) || "4/3");
      const slideHtml = (c: Node, i: number) => gallery
        ? `<figure class="nxk-car-media"${i ? "" : " data-on"}><img src="${esc(srcOf(c))}" alt="${esc(s(c.alt ?? c.caption, 200))}"${i ? ' loading="lazy"' : ""} decoding="async" draggable="false">${c.caption ? `<figcaption>${inline(c.caption)}</figcaption>` : ""}</figure>`
        : node(c);
      const arrows = n > 1 ? `<button type="button" class="nxk-car-arrow" data-dir="-1" aria-label="Previous slide" disabled>${icon("chevron-left", 18)}</button><button type="button" class="nxk-car-arrow" data-dir="1" aria-label="Next slide">${icon("chevron-right", 18)}</button>` : "";
      const count = gallery && n > 1 ? `<span class="nxk-car-count" aria-hidden="true"><b>1</b> / ${n}</span>` : "";
      const pick = n < 2 ? "" : gallery
        ? `<div class="nxk-car-thumbs" role="group" aria-label="Choose a picture">${slides.map((c, i) => `<button type="button" data-go="${i}" aria-label="Picture ${i + 1} of ${n}"${i ? "" : ' aria-current="true" data-on=""'}><span class="nxk-car-ph" aria-hidden="true">${icon("image", 16)}</span><img src="${esc(srcOf(c))}" alt="" loading="lazy" decoding="async" draggable="false"></button>`).join("")}</div>`
        : `<div class="nxk-car-dots" role="group" aria-label="Choose a slide">${slides.map((_, i) => `<button type="button" data-go="${i}" aria-label="Slide ${i + 1} of ${n}"${i ? "" : ' aria-current="true" data-on=""'}></button>`).join("")}</div>`;
      return `<div class="nxk-carousel"${gallery ? " data-gallery" : ""} data-nxk-carousel role="region" aria-roledescription="carousel" aria-label="${label}" style="--car-ratio:${ratio}"><div class="nxk-car-stage"><div class="nxk-car-track" tabindex="0">${slides.map((c, i) => `<div class="nxk-car-slide" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${n}">${slideHtml(c, i)}</div>`).join("")}</div>${arrows}${count}</div>${pick}</div>`;
    },
    Collapsible: (o) => `<details class="nxk-collapsible"${o.open ? " open" : ""}><summary>${o.icon ? icon(o.icon, 15) : ""}<span>${inline(o.title ?? o.label)}</span>${icon("chevron-down", 16)}</summary><div class="nxk-acc-body">${body(o)}</div></details>`,
    Popover: (o) => overlay(o, "popover"),
    Dialog: (o) => overlay(o, "dialog"),
    Sheet: (o) => overlay(o, "sheet"),
    Drawer: (o) => overlay(o, "drawer"),
    HoverCard: (o) => `<span class="nxk-hover" tabindex="0"><span class="nxk-hover-t">${inline(o.label ?? o.text ?? o.title)}</span><span class="nxk-hover-card" role="tooltip">${o.avatar || o.title ? `<span class="nxk-person"><span class="nxk-avatar" data-size="sm">${esc(s(o.avatar ?? o.title, 40).split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase())}</span><span><b>${esc(s(o.title, 80))}</b>${o.subtitle ? `<small>${esc(s(o.subtitle, 80))}</small>` : ""}</span></span>` : ""}${o.description || o.content ? `<span class="nxk-muted">${inline(o.description ?? o.content)}</span>` : ""}</span></span>`,
    Pagination: (o) => {
      const total = Math.max(1, Math.min(999, Math.round(n(o.pages ?? o.total) ?? 1))), cur = Math.max(1, Math.min(total, Math.round(n(o.page ?? o.current) ?? 1)));
      const pages = [...new Set([1, cur - 1, cur, cur + 1, total].filter((p) => p >= 1 && p <= total))].sort((a, b) => a - b);
      const ask = (p: number) => esc(s(o.ask ?? "Show page {page}", 300).replace(/\{page\}/g, String(p)));
      let out = "", prev = 0;
      for (const p of pages) { if (p - prev > 1) out += `<span class="nxk-muted">…</span>`; out += `<button type="button"${p === cur ? ' aria-current="page"' : ""} data-nx-action="ask" data-nx-text="${ask(p)}">${p}</button>`; prev = p; }
      return `<nav class="nxk-pages" aria-label="Pages"><button type="button" ${cur <= 1 ? "disabled" : `data-nx-action="ask" data-nx-text="${ask(cur - 1)}"`} aria-label="Previous page">${icon("chevron-left", 15)}</button>${out}<button type="button" ${cur >= total ? "disabled" : `data-nx-action="ask" data-nx-text="${ask(cur + 1)}"`} aria-label="Next page">${icon("chevron-right", 15)}</button></nav>`;
    },
    Calendar: (o) => {
      const m = /^(\d{4})-(\d{1,2})/.exec(s(o.month ?? o.date ?? "", 20)), now = new Date();
      const y = m ? +m[1]! : now.getUTCFullYear(), mo = m ? Math.max(1, Math.min(12, +m[2]!)) - 1 : now.getUTCMonth();
      const first = new Date(Date.UTC(y, mo, 1)).getUTCDay(), days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      const marks = new Map<number, Record<string, unknown>>();
      for (const mk of arr(o.marks ?? o.events).slice(0, 40).map(obj)) { const d = /^\d{4}-\d{1,2}-(\d{1,2})/.exec(s(mk.date, 20)) ?? /^(\d{1,2})$/.exec(s(mk.date ?? mk.day, 4)); if (d) marks.set(+d[1]!, mk); }
      const sel = /-(\d{1,2})$/.exec(s(o.selected, 20)); const selDay = sel ? +sel[1]! : 0;
      const name = new Date(Date.UTC(y, mo, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
      const cells = Array.from({ length: first }, () => `<span></span>`).concat(Array.from({ length: days }, (_, i) => { const d = i + 1, mk = marks.get(d); return `<span class="nxk-cal-day"${mk ? `${toneAttr(mk.tone ?? "primary")} data-mark="" title="${esc(s(mk.label ?? mk.title, 80))}"` : ""}${d === selDay ? ' aria-current="date"' : ""}>${d}</span>`; }));
      const legend = [...marks.entries()].slice(0, 6).map(([d, mk]) => `<li${toneAttr(mk.tone ?? "primary")}><i></i><b>${d}</b> ${esc(s(mk.label ?? mk.title, 60))}</li>`).join("");
      return `<div class="nxk-cal"><p class="nxk-cal-head">${esc(name)}</p><div class="nxk-cal-grid">${["S", "M", "T", "W", "T", "F", "S"].map((w) => `<span class="nxk-cal-w">${w}</span>`).join("")}${cells.join("")}</div>${legend ? `<ul class="nxk-cal-legend">${legend}</ul>` : ""}</div>`;
    },
    Attachment: (o) => {
      const nm = s(o.name ?? o.file ?? o.title, 120), ext = (/\.([a-z0-9]{1,6})$/i.exec(nm)?.[1] ?? "").toLowerCase();
      const ic = /^(png|jpe?g|gif|webp|svg|avif)$/.test(ext) ? "image" : /^(pdf|docx?|txt|md|rtf)$/.test(ext) ? "file-text" : /^(xlsx?|csv|tsv)$/.test(ext) ? "file-spreadsheet" : /^(zip|tar|gz|rar|7z)$/.test(ext) ? "file-archive" : /^(mp3|wav|m4a|ogg)$/.test(ext) ? "file-audio" : /^(mp4|mov|webm)$/.test(ext) ? "file-video" : /^(js|ts|tsx|jsx|py|go|rs|java|json|html|css)$/.test(ext) ? "file-code" : "file";
      const href = s(o.href ?? o.url, 600);
      const inner = `<span class="nxk-ibox nxk-ibox-sm">${icon(ic, 15)}</span><span class="nxk-item-text"><span class="nxk-item-title">${esc(nm)}</span>${o.size || ext ? `<span class="nxk-muted">${esc([ext.toUpperCase(), s(o.size, 20)].filter(Boolean).join(" · "))}</span>` : ""}</span>`;
      return /^https:\/\//.test(href) ? `<a class="nxk-attach" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}${icon("download", 15)}</a>` : `<div class="nxk-attach">${inner}</div>`;
    },
    Message: (o) => { const me = /^(user|me|human|you)$/i.test(s(o.role ?? o.from, 12)); const who = s(o.name ?? (me ? "You" : "Assistant"), 40); return `<div class="nxk-msg" data-role="${me ? "user" : "assistant"}">${me ? "" : `<span class="nxk-avatar" data-size="sm">${esc(who.slice(0, 1).toUpperCase())}</span>`}<div class="nxk-bubble">${o.name ? `<b class="nxk-msg-name">${esc(who)}</b>` : ""}<span class="nxk-bubble-text">${inline(o.text ?? o.content)}</span>${o.time ? `<small>${esc(s(o.time, 20))}</small>` : ""}</div></div>`; },
    PromptInput: (o) => `<form class="nxk-prompt" data-nxk-form data-ask="{message}"><label class="nxk-sr" for="${id("pi")}">Message</label><textarea name="message" rows="2" placeholder="${esc(s(o.placeholder ?? "Ask anything…", 120))}">${esc(s(o.value, 600))}</textarea><div class="nxk-prompt-bar"><span class="nxk-row" style="--g:6px">${arr(o.chips ?? o.suggestions).slice(0, 4).map((c) => `<span class="nxk-badge" data-variant="outline">${esc(s(c, 30))}</span>`).join("")}</span><button type="submit" class="nxk-prompt-send" aria-label="Send">${icon("arrow-up", 16)}</button></div></form>`,
    QRCode: (o) => { const svg = qrSvg(s(o.value ?? o.url ?? o.text, 1200), { ecl: (["L", "M", "Q", "H"].includes(s(o.level, 1).toUpperCase()) ? s(o.level, 1).toUpperCase() : "M") as "L" | "M" | "Q" | "H", label: s(o.title ?? "QR code", 80) }); return svg ? `<figure class="nxk-qr"><div class="nxk-qr-box">${svg}</div>${o.title || o.caption ? `<figcaption>${o.title ? `<b>${inline(o.title)}</b>` : ""}${o.caption ? `<span class="nxk-muted">${inline(o.caption)}</span>` : ""}</figcaption>` : ""}</figure>` : ""; },

    // ---------------------------------------------------------------- agent ("AI elements")
    Sources: (o) => `<div class="nxk-sources">${o.title !== false ? `<p class="nxk-eyebrow">${esc(s(o.title ?? "Sources", 40))}</p>` : ""}<ol>${arr(o.items ?? o.sources).slice(0, 12).map(item).map((it, i) => { const url = s(it.url ?? it.href, 600), host = (/^https?:\/\/(?:www\.)?([^/]+)/.exec(url)?.[1] ?? s(it.site, 60)); const inner = `<span class="nxk-src-n">${i + 1}</span><span class="nxk-item-text"><span class="nxk-item-title">${esc(s(it.title ?? it.label ?? host, 140))}</span>${host ? `<span class="nxk-muted">${esc(host)}</span>` : ""}</span>`; return `<li>${/^https?:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<span>${inner}</span>`}</li>`; }).join("")}</ol></div>`,
    Citation: (o) => { const url = s(o.url ?? o.href, 600), host = /^https?:\/\/(?:www\.)?([^/]+)/.exec(url)?.[1] ?? ""; const label = esc(s(o.n ?? o.label ?? host ?? "source", 30)); return /^https?:\/\//.test(url) ? `<a class="nxk-cite" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-tip="${esc(s(o.title ?? host, 140))}">${label}</a>` : `<span class="nxk-cite">${label}</span>`; },
    Suggestions: (o) => `<div class="nxk-suggest">${arr(o.items ?? o.suggestions).slice(0, 8).map(item).map((it) => `<button type="button" class="nxk-chip" data-nx-action="ask" data-nx-text="${esc(s(it.ask ?? it.text ?? it.label, 400))}">${it.icon ? icon(it.icon, 14) : ""}<span>${esc(s(it.label ?? it.text, 80))}</span></button>`).join("")}</div>`,
    Task: (o) => { const st = statusOf(o.status); const its = arr(o.items ?? o.subtasks).slice(0, 20).map(item); return `<details class="nxk-task" data-st="${st}"${o.open === false ? "" : " open"}><summary>${statusIcon(st)}<span class="nxk-item-title">${inline(o.title ?? o.label)}</span>${its.length ? `<span class="nxk-muted">${its.filter((x) => statusOf(x.status) === "done").length}/${its.length}</span>` : ""}${icon("chevron-down", 15)}</summary>${its.length ? `<ul>${its.map((x) => { const xs = statusOf(x.status); return `<li data-st="${xs}">${statusIcon(xs, 14)}<span>${inline(x.text ?? x.title ?? x.label)}</span>${x.file ? `<code>${esc(s(x.file, 80))}</code>` : ""}</li>`; }).join("")}</ul>` : ""}</details>`; },
    Tool: (o) => { const st = statusOf(o.status ?? (o.error ? "error" : o.output !== undefined ? "done" : "running")); const io = (label: string, v: unknown) => (v === undefined ? "" : `<div class="nxk-toolcall-io"><p class="nxk-eyebrow">${label}</p><pre><code>${h.highlight(typeof v === "string" ? v : JSON.stringify(v, null, 2) ?? "", typeof v === "string" ? "" : "json")}</code></pre></div>`); return `<details class="nxk-toolcall" data-st="${st}"${o.open ? " open" : ""}><summary><span class="nxk-ibox nxk-ibox-sm">${icon(o.icon ?? "wrench", 14)}</span><span class="nxk-item-title">${esc(s(o.name ?? o.title ?? "tool", 60))}</span><span class="nxk-badge" data-variant="soft" data-tone="${st === "done" ? "good" : st === "bad" ? "bad" : st === "running" ? "info" : "muted"}">${esc(st === "done" ? "Done" : st === "bad" ? "Error" : st === "running" ? "Running" : "Waiting")}</span>${icon("chevron-down", 15)}</summary>${io("Input", o.input ?? o.args)}${io(o.error ? "Error" : "Output", o.error ?? o.output ?? o.result)}</details>`; },
    Reasoning: (o) => `<details class="nxk-reason"${o.open ? " open" : ""}><summary>${icon("brain", 15)}<span>${esc(s(o.title ?? (n(o.seconds ?? o.duration) ? `Thought for ${Math.round(n(o.seconds ?? o.duration)!)}s` : "Reasoning"), 60))}</span>${icon("chevron-down", 15)}</summary><div class="nxk-reason-body">${body(o)}</div></details>`,
    ChainOfThought: (o) => `<details class="nxk-cot" open><summary>${icon("list-tree", 15)}<span>${esc(s(o.title ?? "How I got there", 60))}</span>${icon("chevron-down", 15)}</summary><ol>${arr(o.steps ?? o.items).slice(0, 16).map(item).map((it) => { const st = it.status ? statusOf(it.status) : "done"; return `<li data-st="${st}"><span class="nxk-cot-dot">${icon(it.icon ?? (st === "running" ? "loader" : st === "done" ? "check" : st === "bad" ? "x" : "dot"), 14)}</span><div><p class="nxk-item-title">${inline(it.title ?? it.label ?? it.text)}</p>${it.text && it.title ? `<p class="nxk-muted">${inline(it.text)}</p>` : ""}${arr(it.chips ?? it.sources).length ? `<span class="nxk-row" style="--g:6px">${arr(it.chips ?? it.sources).slice(0, 5).map((c) => `<span class="nxk-badge" data-variant="outline">${esc(s(c, 30))}</span>`).join("")}</span>` : ""}</div></li>`; }).join("")}</ol></details>`,
    Terminal: (o) => { const lines = arr(o.lines).length ? arr(o.lines).map((l) => s(l, 400)).join("\n") : s(o.code ?? o.text ?? o.output, 20000); return `<figure class="nxk-code nxk-term" data-lang="sh"><figcaption><span class="nxk-code-title"><span class="nxk-code-dots" aria-hidden="true"><i></i><i></i><i></i></span>${o.title ? `<span>${esc(s(o.title, 60))}</span>` : ""}</span><span class="nxk-code-tools"><button type="button" class="nxk-code-copy" data-nxk-copy aria-label="Copy">${icon("copy", 13)}<span>Copy</span></button></span></figcaption><pre><code>${lines.split("\n").map((l) => (/^\s*[$>❯]\s/.test(l) ? `<span class="nxk-term-cmd">${h.highlight(l, "sh")}</span>` : `<span class="nxk-term-out">${esc(l)}</span>`)).join("\n")}</code></pre></figure>`; },
    TestResults: (o) => {
      const its = arr(o.items ?? o.tests).slice(0, 40).map(item);
      const count = (st: string) => its.filter((t) => statusOf(t.status) === st).length;
      const pass = n(o.passed) ?? count("done"), fail = n(o.failed) ?? count("bad"), skip = n(o.skipped) ?? count("muted"), total = Math.max(1, pass + fail + skip);
      return `<div class="nxk-tests"><div class="nxk-tests-top"><span class="nxk-item-title">${esc(s(o.title ?? "Test results", 60))}</span><span class="nxk-row" style="--g:6px"><span class="nxk-badge" data-variant="soft" data-tone="good">${pass} passed</span>${fail ? `<span class="nxk-badge" data-variant="soft" data-tone="bad">${fail} failed</span>` : ""}${skip ? `<span class="nxk-badge" data-variant="soft">${skip} skipped</span>` : ""}</span></div><div class="nxk-tests-bar" aria-hidden="true"><i data-tone="good" style="width:${(pass / total) * 100}%"></i><i data-tone="bad" style="width:${(fail / total) * 100}%"></i></div>${its.length ? `<ul>${its.map((t) => { const st = statusOf(t.status); return `<li data-st="${st}">${statusIcon(st, 14)}<span class="nxk-grow">${esc(s(t.name ?? t.title ?? t.text, 140))}${t.error ? `<small>${esc(s(t.error, 300))}</small>` : ""}</span>${t.duration ? `<span class="nxk-muted">${esc(s(t.duration, 12))}</span>` : ""}</li>`; }).join("")}</ul>` : ""}</div>`;
    },
    FileTree: (o) => {
      type T = { name: string; kids: T[]; note?: string; open?: boolean };
      const root: T = { name: "", kids: [] };
      const add = (path: string, note?: string) => { let cur = root; for (const part of path.split("/").filter(Boolean)) { let nx = cur.kids.find((k) => k.name === part); if (!nx) { nx = { name: part, kids: [] }; cur.kids.push(nx); } cur = nx; } if (note) cur.note = note; };
      const fromObj = (v: unknown, prefix: string) => { const it = item(v); const nm = s(it.name ?? it.label ?? it.title ?? it.text, 120); if (!nm) return; add(prefix + nm, s(it.note ?? it.hint, 60) || undefined); for (const c of arr(it.children)) fromObj(c, `${prefix}${nm}/`); };
      for (const p of arr(o.items ?? o.paths ?? o.files).slice(0, 200)) typeof p === "string" ? add(p) : fromObj(p, "");
      const draw = (t: T, depth: number): string => t.kids.sort((a, b) => Number(!a.kids.length) - Number(!b.kids.length) || a.name.localeCompare(b.name)).map((k) => k.kids.length ? `<li><details${depth < 2 ? " open" : ""}><summary>${icon("folder", 15)}<span>${esc(k.name)}</span></summary><ul>${draw(k, depth + 1)}</ul></details></li>` : `<li><span class="nxk-ft-file">${icon("file", 15)}<span>${esc(k.name)}</span>${k.note ? `<em>${esc(k.note)}</em>` : ""}</span></li>`).join("");
      return `<div class="nxk-ftree">${o.title ? `<p class="nxk-eyebrow">${esc(s(o.title, 60))}</p>` : ""}<ul>${draw(root, 0)}</ul></div>`;
    },
    StackTrace: (o) => `<div class="nxk-trace"><div class="nxk-trace-head">${icon("octagon-alert", 16)}<div><p class="nxk-item-title">${esc(s(o.error ?? o.name ?? "Error", 120))}</p>${o.message ? `<p>${esc(s(o.message, 400))}</p>` : ""}</div></div><ol>${arr(o.frames ?? o.stack).slice(0, 24).map((f) => { const fo = typeof f === "object" && f ? obj(f) : {}; const txt = typeof f === "string" ? f : `${s(fo.fn ?? fo.function ?? "<anonymous>", 80)} (${s(fo.file, 160)}${fo.line ? `:${s(fo.line, 8)}` : ""}${fo.col ? `:${s(fo.col, 8)}` : ""})`; return `<li${fo.app || /^(src|app)\//.test(s(fo.file, 160)) ? ' data-app=""' : ""}><code>${esc(txt)}</code></li>`; }).join("")}</ol></div>`,
    Confirmation: (o) => `<div class="nxk-confirm"${toneAttr(o.tone ?? "warn")}><span class="nxk-ibox"${toneAttr(o.tone ?? "warn")}>${icon(o.icon ?? "shield-alert", 18)}</span><div class="nxk-grow"><p class="nxk-item-title">${inline(o.title ?? "Are you sure?")}</p>${o.text ? `<p class="nxk-muted">${inline(o.text)}</p>` : ""}<div class="nxk-actions">${askBtn(o.confirm ?? "Confirm", o.confirmAsk ?? o.ask ?? o.confirm ?? "Yes, go ahead", "primary")}${askBtn(o.cancel ?? "Cancel", o.cancelAsk ?? "No, cancel that", "ghost")}</div></div></div>`,
    Queue: (o) => `<div class="nxk-queue">${o.title ? `<p class="nxk-eyebrow">${esc(s(o.title, 60))}</p>` : ""}<ul>${arr(o.items).slice(0, 30).map(item).map((it, i) => { const st = statusOf(it.status ?? "queued"); return `<li data-st="${st}"><span class="nxk-q-n">${i + 1}</span><span class="nxk-grow">${inline(it.text ?? it.title ?? it.label)}</span>${statusIcon(st, 14)}</li>`; }).join("")}</ul></div>`,
    Checkpoint: (o) => `<div class="nxk-checkpoint">${icon("bookmark", 14)}<span>${esc(s(o.label ?? o.title ?? "Checkpoint", 80))}</span>${o.time ? `<span class="nxk-muted">${esc(s(o.time, 20))}</span>` : ""}<button type="button" data-nx-action="ask" data-nx-text="${esc(s(o.ask ?? `Go back to ${s(o.label ?? "this checkpoint", 60)}`, 300))}">${icon("rotate-ccw", 13)}<span>Restore</span></button></div>`,
    Context: (o) => {
      const used = n(o.used) ?? 0, total = Math.max(1, n(o.total ?? o.max) ?? 1), p = Math.max(0, Math.min(1, used / total));
      const parts = arr(o.parts ?? o.breakdown).slice(0, 5).map(obj), C = 2 * Math.PI * 15;
      const fmtN = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k` : String(Math.round(v)));
      return `<div class="nxk-context"${p > 0.9 ? ' data-tone="bad"' : p > 0.7 ? ' data-tone="warn"' : ' data-tone="primary"'}><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="nxk-ctx-track"/><circle cx="18" cy="18" r="15" class="nxk-ctx-fill" stroke-dasharray="${(p * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 18 18)"/></svg><div class="nxk-grow"><p class="nxk-item-title">${esc(s(o.label ?? "Context used", 60))}</p><p class="nxk-muted">${fmtN(used)} of ${fmtN(total)} · ${Math.round(p * 100)}%</p>${parts.length ? `<ul>${parts.map((x) => `<li><span>${esc(s(x.label ?? x.name, 40))}</span><b>${fmtN(n(x.value ?? x.tokens) ?? 0)}</b></li>`).join("")}</ul>` : ""}</div></div>`;
    },
  };
}

/** Single form controls: each renders as one field (and asks the chat when it has an ask). Aliases resolve in the catalogue. */
export const FIELD_KINDS: Record<string, string> = { Input: "text", Textarea: "textarea", Select: "select", Checkbox: "checkbox", Switch: "switch", Slider: "slider", RadioGroup: "radio", InputOTP: "otp", DatePicker: "date" };

/** What each new component needs before it is worth drawing. */
export const EXTRA_NEEDS: Record<string, (o: Node) => boolean> = {
  Breadcrumb: (o) => { const v = o.items ?? o.path; return Array.isArray(v) && v.length > 0; },
  Item: (o) => !!(o.title ?? o.label),
  Menu: (o) => Array.isArray(o.items) && (o.items as unknown[]).length > 0,
  Tooltip: (o) => !!(o.text ?? o.label),
  QRCode: (o) => !!(o.value ?? o.url ?? o.text),
  Sources: (o) => Array.isArray(o.items ?? o.sources),
  Message: (o) => !!(o.text ?? o.content),
  Calendar: () => true,
};

