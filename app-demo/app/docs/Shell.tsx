"use client";

import Link from "next/link";
import { BookOpen, Blocks, Braces, CheckCheck, Layers, SquareTerminal } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Heading } from "./text";
import { SiteHeader } from "../components/landing/SiteHeader";

export interface NavGroup { title: string; items: { href: string; title: string }[] }
export interface SearchEntry { href: string; page: string; group: string; heading?: string; text?: string }

const sections = [BookOpen, Blocks, Braces, Layers, CheckCheck, SquareTerminal];

function Nav({ groups, path, onPick }: { groups: NavGroup[]; path: string; onPick?: () => void }) {
  return <nav aria-label="Documentation">
    <div className="nd-doc-label">Documentation <span>Beta</span></div>
    {groups.map((group,i) => {
      const Icon = sections[i] ?? BookOpen;
      return <div key={group.title} className="nd-group">
      <p><Icon size={15} aria-hidden/>{group.title}</p>
      <ul>{group.items.map((item) => <li key={item.href}>
        <Link href={item.href} aria-current={path === item.href ? "page" : undefined} onClick={onPick}>{item.title}</Link>
      </li>)}</ul>
    </div>;})}
  </nav>;
}

/** Titles and headings only. Every word has to match; page titles rank above headings, headings above descriptions. */
function search(entries: SearchEntry[], query: string): SearchEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries.filter((e) => !e.heading).slice(0, 12);
  return entries.map((entry) => {
    const title = (entry.heading ?? entry.page).toLowerCase();
    const all = [entry.heading, entry.page, entry.group, entry.text].join(" ").toLowerCase();
    if (!words.every((w) => all.includes(w))) return null;
    const score = words.reduce((n, w) => n + (title === w ? 12 : title.startsWith(w) ? 8 : title.includes(w) ? 5 : 1), entry.heading ? 0 : 2);
    return { entry, score };
  }).filter((r) => r !== null).sort((a, b) => b.score - a.score).slice(0, 12).map((r) => r.entry);
}

function Search({ entries, dialog }: { entries: SearchEntry[]; dialog: React.RefObject<HTMLDialogElement | null> }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const results = useMemo(() => search(entries, query), [entries, query]);
  const open = (entry: SearchEntry) => { dialog.current?.close(); setQuery(""); setActive(0); router.push(entry.href); };
  useEffect(() => { document.getElementById("nd-hit-" + active)?.scrollIntoView({ block: "nearest" }); }, [active]);

  return <dialog ref={dialog} className="nd-search" aria-label="Search the docs" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
    <div className="nd-search-box">
      <div className="nd-search-head">
        <input autoFocus value={query} placeholder="Search titles and headings" role="combobox" aria-expanded="true" aria-controls="nd-hits"
          aria-activedescendant={results[active] ? "nd-hit-" + active : undefined} aria-label="Search the docs"
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (results.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
            } else if (e.key === "Enter" && results[active]) { e.preventDefault(); open(results[active]!); }
          }} />
        <button type="button" onClick={() => dialog.current?.close()}>Esc</button>
      </div>
      <ul id="nd-hits" role="listbox" aria-label="Results">
        {results.map((entry, i) => <li key={entry.href} id={"nd-hit-" + i} role="option" aria-selected={i === active}
          onMouseMove={() => setActive(i)} onClick={() => open(entry)}>
          <b>{entry.heading ?? entry.page}</b>
          <span>{entry.heading ? `${entry.group} / ${entry.page}` : entry.group}</span>
        </li>)}
      </ul>
      {!results.length && <p className="nd-none">No page or heading matches that.</p>}
    </div>
  </dialog>;
}

export function Shell({ groups, entries, children }: { groups: NavGroup[]; entries: SearchEntry[]; children: React.ReactNode }) {
  const path = usePathname();
  const drawer = useRef<HTMLDialogElement | null>(null);
  const finder = useRef<HTMLDialogElement | null>(null);
  const openSearch = () => { if (finder.current && !finder.current.open) { finder.current.showModal(); finder.current.querySelector("input")?.focus(); } };

  useEffect(() => {
    drawer.current?.close();
    const list = document.querySelector(".nd-side");
    const link = list?.querySelector('[aria-current="page"]');
    if (!list || !link) return;
    const item = link.getBoundingClientRect(), area = list.getBoundingClientRect();
    if (item.top < area.top || item.bottom > area.bottom) list.scrollTop += item.top - area.top - area.height / 3;
  }, [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); openSearch(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return <>
    <a className="nd-skip" href="#nd-main">Skip to content</a>
    <SiteHeader tryHref="/demo" onSearch={openSearch} leading={
      <button type="button" className="nd-menu" aria-label="Open docs navigation" onClick={() => drawer.current?.showModal()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /></svg>
      </button>
    } />
    <div className="nd-body">
      <div className="nd-side"><Nav groups={groups} path={path} /></div>
      <main id="nd-main" className="nd-main">{children}</main>
    </div>
    <dialog ref={drawer} className="nd-drawer" aria-label="Navigation" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div>
        <div className="nd-drawer-head"><b>Docs</b><button type="button" onClick={() => drawer.current?.close()}>Close</button></div>
        <Nav groups={groups} path={path} onPick={() => drawer.current?.close()} />
        <p className="nd-drawer-links"><Link href="/demo">Playground</Link><a href="https://github.com/Amon20044/netra-generative-ui">GitHub</a></p>
      </div>
    </dialog>
    <Search entries={entries} dialog={finder} />
  </>;
}

/** The right-hand outline. The heading nearest the top of the screen is marked. */
export function Outline({ headings }: { headings: Heading[] }) {
  const [active, setActive] = useState("");
  useEffect(() => {
    const found = headings.map((h) => document.getElementById(h.id)).filter((el) => el !== null);
    const mark = () => {
      let id = found[0]?.id ?? "";
      for (const el of found) { if (el.getBoundingClientRect().top > 120) break; id = el.id; }
      setActive(id);
    };
    mark();
    window.addEventListener("scroll", mark, { passive: true });
    return () => window.removeEventListener("scroll", mark);
  }, [headings]);

  return <ul>{headings.map((h) => <li key={h.id} data-depth={h.depth}>
    <a href={"#" + h.id} aria-current={active === h.id ? "location" : undefined}>{h.text}</a>
  </li>)}</ul>;
}
