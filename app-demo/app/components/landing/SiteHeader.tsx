"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { NetraLogo } from "../NetraLogo";
import { CommandSearch, ThemeToggle } from "../ThemeControls";
import { GITHUB, Mark } from "./RepoLinks";
import { Icon } from "./icons";
import s from "./landing.module.css";

const LINKS = [
  { href: "/ui", label: "Components" },
  { href: "/docs", label: "Docs" },
  { href: "/#examples", label: "Examples" },
  { href: "/#heart", label: "3D" },
];

/**
 * The one site header, used by `/`, `/ui` and `/docs`: same width, links, search, theme toggle and call to action everywhere.
 * `onSearch` swaps Quick Search for the page's own search (docs search), and `leading` adds a page control before the brand
 * (the docs navigation drawer). It carries its own gutter, so it lines up the same on any page.
 */
export function SiteHeader({ tryHref, onSearch, leading }: { tryHref: string; onSearch?: () => void; leading?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const path = usePathname() ?? "/";
  const openSearch = () => (onSearch ? onSearch() : setSearchOpen(true));
  const current = (href: string) => (!href.includes("#") && (path === href || path.startsWith(`${href}/`)) ? "page" : undefined);

  useEffect(() => {
    if (onSearch) return; // the page owns ⌘K
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(false);
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [onSearch]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1040) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <>
      <header className={s.header}>
        <nav className={`${s.container} ${s.nav}`} aria-label="Main">
          {leading ? <span className={s.leading}>{leading}</span> : null}
          <Link href="/" className={s.brand} aria-label="Netra home">
            <span className={s.brandMark}>
              <NetraLogo size={28} title="" />
            </span>
            <span>Netra</span>
          </Link>

          <div className={s.navLinks}>
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={s.navLink} aria-current={current(l.href)}>
                {l.label}
              </Link>
            ))}
          </div>

          <div className={s.navEnd}>
            <button
              type="button"
              className={`board-search-pill ${s.searchTrigger}`}
              onClick={openSearch}
              aria-label="Quick search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span>Quick Search</span>
              <kbd className="board-kbd">⌘K</kbd>
            </button>

            <button
              type="button"
              className={s.searchIconBtn}
              onClick={openSearch}
              aria-label="Quick search"
              title="Quick Search (⌘K)"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>

            <ThemeToggle compact />

            <a href={GITHUB} target="_blank" rel="noreferrer" className={s.iconLink} aria-label="Netra on GitHub" title="GitHub">
              <Mark name="github" size={18} />
            </a>

            <Link href={tryHref} className={`board-btn board-btn-primary ${s.navCta}`}>
              Try Netra
            </Link>

            <button
              type="button"
              className={s.menuButton}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label={open ? "Close menu" : "Open menu"}
              onClick={() => setOpen((v) => !v)}
            >
              <Icon name={open ? "close" : "menu"} />
            </button>
          </div>
        </nav>

        {open ? (
          <div id="site-menu" className={`${s.container} ${s.menuSheet}`}>
            <button
              type="button"
              className={`board-search-pill ${s.menuSearch}`}
              onClick={() => {
                setOpen(false);
                openSearch();
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span>Search pages, components, or ask Netra</span>
              <kbd className="board-kbd" style={{ marginLeft: "auto" }}>⌘K</kbd>
            </button>
            <ul>
              {LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} onClick={() => setOpen(false)}>
                    {l.label}
                    <Icon name="arrow" />
                  </Link>
                </li>
              ))}
              <li>
                <a href={GITHUB} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
                  GitHub
                  <Icon name="arrow" />
                </a>
              </li>
            </ul>
          </div>
        ) : null}
      </header>

      {onSearch ? null : <CommandSearch open={searchOpen} onClose={() => setSearchOpen(false)} />}
    </>
  );
}
