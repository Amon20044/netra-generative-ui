"use client";

import * as React from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { normalizeUi, renderUi, type UiNode } from "./render.js";
import { applyUiDeltas, UiDeltaStream, type UiCatalog, type UiDelta, type UiDeltaStreamState } from "./delta.js";
import { themeVars } from "./theme.js";
import { ensureUiKit, type UiAction } from "./mount.js";
import { UIKIT_CSS } from "./css.js";
import type { ArtifactTheme } from "../types/artifact.js";

import { topicIcon } from "./meaning.js";
import { connectUiFrames, type UiBindings } from "./bindings.js";

/** Props passed to every custom React component registered in `<NetraUi components={...} />`. */
export interface CustomUiComponentProps {
  id?: string;
  streaming?: boolean;
  onAction?: (action: UiAction) => void;
  onAsk?: (text: string) => void;
  children?: ReactNode;
  /** Named child groups, for example slots.footer. */
  slots?: Readonly<Record<string, ReactNode[]>>;
  bindings?: UiBindings;
  [prop: string]: unknown;
}

export type UiComponentMap = Record<string, React.ComponentType<CustomUiComponentProps>>;

export interface NetraUiProps {
  /** Key built-in layout children individually during and after a progressive stream. */
  incremental?: boolean;
  bindings?: UiBindings;
  /** Parse and project model props before invoking a trusted component. Throw to omit invalid input. */
  parseProps?: Readonly<Record<string, (props: Readonly<Record<string, unknown>>) => Record<string, unknown>>>;
  /** The UI: a component tree, a predefined layout, a compact tuple, or a mix with custom React components and `Html` nodes. */
  spec?: unknown;
  /** Optional incremental UI deltas applied on top of `spec` (preserving React component state across updates). */
  deltas?: readonly UiDelta[];
  /** Custom React components registered in your catalogue (e.g. `{ WeatherCard, StockTicker }`). */
  components?: UiComponentMap;
  /** Optional catalogue metadata (positional tuple signatures, aliases, default props) from `createUiCatalog(...)`. */
  catalog?: UiCatalog;
  /** True while deltas are still streaming in (forwarded to custom React components). */
  streaming?: boolean;
  /** Your theme; leave it out to follow the page's own colors and color scheme. */
  theme?: ArtifactTheme;
  onAction?: (action: UiAction) => void;
  /** Shortcut for `ask` actions: the follow-up text a button or form wants to send. */
  onAsk?: (text: string) => void;
  className?: string;
  style?: CSSProperties;
  nonce?: string;
}

const SMALL_SET = new Set(["Stat", "Progress", "Avatar", "Badge", "Icon", "Button", "Kbd"]);
const GAP_MAP: Record<string, number> = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32 };
const ALIGN_MAP: Record<string, string> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch", baseline: "baseline", between: "space-between", around: "space-around" };

function gapPx(v: unknown, d: number): number {
  if (typeof v === "number") return Math.max(0, Math.min(48, v <= 12 ? v * 4 : v));
  return GAP_MAP[String(v ?? "").toLowerCase()] ?? d;
}

function hasCustomNode(node: UiNode | null, customNames: ReadonlySet<string>): boolean {
  if (!node || !customNames.size) return false;
  if (customNames.has(node.type)) return true;
  if (node.children?.some((c) => hasCustomNode(c, customNames))) return true;
  if (node.type === "Tabs" && Array.isArray(node.tabs)) {
    return (node.tabs as Array<{ children?: UiNode[] }>).some((t) => t.children?.some((c) => hasCustomNode(c, customNames)));
  }
  return false;
}

const StableMarkup = React.memo(React.forwardRef<HTMLDivElement, {html: string}>(
  ({html}, ref) => <div ref={ref} dangerouslySetInnerHTML={{__html: html}} />
));

function BuiltinLeaf({ node, vars, idPrefix, nonce }: { node: UiNode; vars?: Record<string, string>; idPrefix: string; nonce?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const html = useMemo(() => renderUi(node, { mode: "inline", vars, idPrefix }), [node, vars, idPrefix]);
  useEffect(() => {
    ensureUiKit(document, { nonce });
    (window as Window & { NXK?: { init(root?: ParentNode): void } }).NXK?.init(ref.current ?? undefined);
  }, [html, nonce]);
  // React may replace a live input whenever the HTML prop object changes.
  return <StableMarkup ref={ref} html={html} />;
}

function HybridTabs({
  node,
  renderChild,
}: {
  node: UiNode;
  renderChild: (child: UiNode, key: string) => ReactNode;
}) {
  const tabs = Array.isArray(node.tabs) ? (node.tabs as Array<{ label?: string; icon?: string; children?: UiNode[] }>) : [];
  const [active, setActive] = useState(0);
  const prefix = useId();
  if (!tabs.length) return null;
  const idx = Math.min(active, tabs.length - 1);
  return (
    <div className="nxk-tabs" data-ready="1">
      <div className="nxk-tablist" role="tablist">
        {tabs.map((t, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            id={prefix+"-tab-"+i}
            aria-controls={prefix+"-panel-"+i}
            aria-selected={i === idx}
            tabIndex={i===idx ? 0 : -1}
            onKeyDown={event=>{
              const to=event.key==="ArrowRight"?(i+1)%tabs.length:event.key==="ArrowLeft"?(i+tabs.length-1)%tabs.length:event.key==="Home"?0:event.key==="End"?tabs.length-1:null;
              if(to===null)return;
              event.preventDefault();
              setActive(to);
              event.currentTarget.ownerDocument.getElementById(prefix+"-tab-"+to)?.focus();
            }}
            onClick={() => setActive(i)}
          >
            <span aria-hidden dangerouslySetInnerHTML={{__html:topicIcon(t.label??"",t.icon,14)}}/>
            {t.label ?? `Tab ${i + 1}`}
          </button>
        ))}
      </div>
      {tabs.map((tab,i)=><div key={i} id={prefix+"-panel-"+i} className="nxk-tabpanel" role="tabpanel"
          aria-labelledby={prefix+"-tab-"+i} data-hidden={idx===i?undefined:""} hidden={idx!==i}>
        {(tab.children ?? []).map((c,j)=>renderChild(c,c.id??`t${i}-${j}`))}
      </div>)}
    </div>
  );
}

/**
 * Netra UI in React. Predefined components and custom React components render natively in your page; custom HTML runs in a
 * sandboxed frame. Supports streaming incremental deltas without remounting custom React components.
 */
export function NetraUi({ incremental = false, spec, bindings, parseProps, deltas, components, catalog, streaming = false, theme, onAction, onAsk, className, style, nonce }: NetraUiProps) {
  const prefix = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const vars = useMemo(() => (theme ? themeVars(theme) : undefined), [theme]);
  const reactVars = useMemo<CSSProperties | undefined>(() => {
    if (!vars) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(vars)) out[k === "color-scheme" ? "colorScheme" : k] = v;
    return out as CSSProperties;
  }, [vars]);
  const handlers = useRef({ onAction, onAsk });
  useEffect(() => {
    handlers.current = { onAction, onAsk };
  }, [onAction, onAsk]);

  const customNames = useMemo(() => {
    const set = new Set<string>(catalog ? catalog.names : []);
    if (components) for (const k of Object.keys(components)) set.add(k);
    return set;
  }, [catalog, components]);

  const tree = useMemo<UiNode | null>(() => {
    const normOpts = { catalog, customTypes: customNames, preserveContainers: incremental };
    const base = spec ? normalizeUi(spec, normOpts) : null;
    if (!deltas?.length) return base;
    return applyUiDeltas(base, deltas, {
      catalog,
      normalizeNode: (raw) => normalizeUi(raw, normOpts),
    });
  }, [spec, deltas, catalog, customNames, incremental]);

  const needsHybridReact = incremental || Boolean(components && tree && hasCustomNode(tree, customNames));

  const html = useMemo(() => {
    if (needsHybridReact || !tree) return "";
    return renderUi(tree, { mode: "inline", vars, idPrefix: prefix });
  }, [needsHybridReact, tree, vars, prefix]);

  useEffect(() => {
    ensureUiKit(document, { nonce });
    if (!needsHybridReact) {
      (window as Window & { NXK?: { init(root?: ParentNode): void } }).NXK?.init(ref.current ?? undefined);
    }
  }, [html, needsHybridReact, nonce]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const listen = (e: Event) => {
      const d = (e as CustomEvent<UiAction>).detail;
      if (!d) return;
      handlers.current.onAction?.(d);
      if (d.action === "ask" && typeof d.payload?.text === "string") handlers.current.onAsk?.(d.payload.text);
    };
    el.addEventListener("nxk-action", listen);
    return () => el.removeEventListener("nxk-action", listen);
  }, []);

  useEffect(() => ref.current ? connectUiFrames(ref.current, bindings) : undefined, [bindings, needsHybridReact]);

  const forwardAction = useCallback((action: UiAction) => {
    handlers.current.onAction?.(action);
    if (action.action === "ask" && typeof action.payload?.text === "string") handlers.current.onAsk?.(action.payload.text);
  }, []);

  const forwardAsk = useCallback((text: string) => {
    handlers.current.onAsk?.(text);
    handlers.current.onAction?.({ action: "ask", payload: { text } });
  }, []);

  if (needsHybridReact && tree) {
    const renderNode = (node: UiNode, key: string): ReactNode => {
      const Custom = components && Object.prototype.hasOwnProperty.call(components,node.type) ? components[node.type] : undefined;
      if (Custom) {
        const { type: _t, children: rawKids, ...rest } = node;
        void _t;
        let props = rest;
        if (parseProps && Object.prototype.hasOwnProperty.call(parseProps,node.type)) {
          try { props = parseProps[node.type]!(rest); } catch { return null; }
        }
        const safe = { ...props };
        for (const reserved of ["key","ref","slot","dangerouslySetInnerHTML","children"]) delete safe[reserved];
        const slots: Record<string, ReactNode[]> = Object.create(null);
        const renderedKids: ReactNode[] = [];
        rawKids?.forEach((c, i) => {
          const child = renderNode(c, c.id ?? `${key}-${i}`);
          if (typeof c.slot === "string" && /^[a-z][\w-]{0,39}$/i.test(c.slot)) (slots[c.slot] ??= []).push(child);
          else renderedKids.push(child);
        });
        return (
          <Custom
            key={key}
            {...safe}
            slots={slots}
            bindings={bindings}
            id={node.id}
            streaming={streaming}
            onAction={forwardAction}
            onAsk={forwardAsk}
          >
            {renderedKids.length ? renderedKids : undefined}
          </Custom>
        );
      }

      if (!(incremental && ["Stack","Row","Grid","Card","Split","Tabs"].includes(node.type)) && !hasCustomNode(node, customNames)) {
        return <BuiltinLeaf key={key} node={node} vars={vars} idPrefix={`${prefix}-${key}`} nonce={nonce} />;
      }

      const kids = (node.children ?? []).map((c, i) => renderNode(c, c.id ?? `${key}-${i}`));
      if (node.type === "Stack") {
        return (
          <div key={key} className="nxk-stack" style={{ ["--g" as string]: `${gapPx(node.gap, 12)}px`, alignItems: ALIGN_MAP[String(node.align ?? "")] }}>
            {kids}
          </div>
        );
      }
      if (node.type === "Row") {
        return (
          <div key={key} className="nxk-row" style={{ ["--g" as string]: `${gapPx(node.gap, 8)}px`, alignItems: ALIGN_MAP[String(node.align ?? "")] ?? "center", justifyContent: ALIGN_MAP[String(node.justify ?? "")] }}>
            {kids}
          </div>
        );
      }
      if (node.type === "Grid") {
        const items = node.children ?? [];
        const count = items.length || 1;
        const cols = typeof node.cols === "number" ? Math.max(1, Math.min(6, Math.round(node.cols))) : count <= 3 ? count : count === 4 ? 2 : 3;
        const explicitSpans = Boolean(node.bento) || items.some((c) => typeof c.span === "number" || typeof c.rowSpan === "number");
        const tracks = explicitSpans ? cols : cols === 3 ? 6 : cols === 2 ? 2 : cols;
        const keep = !explicitSpans && items.length > 0 && items.every((c) => SMALL_SET.has(c.type));
        const cellStyle = (c: UiNode, k: number): CSSProperties => {
          if (explicitSpans) {
            const cs = typeof c.span === "number" ? Math.max(1, Math.min(cols, Math.round(c.span))) : 1;
            const rs = typeof c.rowSpan === "number" ? Math.max(1, Math.min(3, Math.round(c.rowSpan))) : 1;
            return { gridColumn: `span ${cs}`, ...(rs > 1 ? { gridRow: `span ${rs}` } : {}) };
          }
          const sp = cols === 3
            ? (() => { const r = count % 3; return (r === 1 && count > 3 && k >= count - 4) || (r === 2 && k >= count - 2) ? 3 : 2; })()
            : cols === 2
              ? (count % 2 === 1 && k === count - 1 ? 2 : 1)
              : 1;
          return { gridColumn: `span ${sp}` };
        };
        return (
          <div key={key} className="nxk-gridwrap">
            <div className="nxk-grid" data-keep={keep ? "" : undefined} style={{ ["--tracks" as string]: tracks, ["--g" as string]: `${gapPx(node.gap, 12)}px` }}>
              {items.map((c, k) => (
                <div key={c.id ?? `${key}-g${k}`} className="nxk-cell" style={cellStyle(c, k)}>
                  {renderNode(c, c.id ?? `${key}-${k}`)}
                </div>
              ))}
            </div>
          </div>
        );
      }
      if (node.type === "Split") {
        const items = node.children ?? [];
        const ratios: Record<string, string> = {
          "50/50": "minmax(0,1fr) minmax(0,1fr)",
          "60/40": "minmax(0,3fr) minmax(0,2fr)",
          "40/60": "minmax(0,2fr) minmax(0,3fr)",
          "70/30": "minmax(0,7fr) minmax(0,3fr)",
          "30/70": "minmax(0,3fr) minmax(0,7fr)",
          "65/35": "minmax(0,13fr) minmax(0,7fr)",
          "35/65": "minmax(0,7fr) minmax(0,13fr)",
        };
        const splitCols = ratios[String(node.ratio ?? "50/50")] ?? ratios["50/50"]!;
        return (
          <div key={key} className="nxk-gridwrap">
            <div className="nxk-split" style={{ ["--split" as string]: splitCols, ["--g" as string]: `${gapPx(node.gap, 14)}px` }}>
              {items.slice(0, 2).map((c, k) => (
                <div key={c.id ?? `${key}-s${k}`} className="nxk-cell">
                  {renderNode(c, c.id ?? `${key}-${k}`)}
                </div>
              ))}
            </div>
          </div>
        );
      }
      if (node.type === "Card") {
        return (
          <section key={key} className="nxk-card" data-tone={typeof node.tone === "string" ? node.tone : undefined}>
            {typeof node.title === "string" ? (
              <header className="nxk-card-head">
                <div className="nxk-grow">
                  <h3 className="nxk-card-title">{node.title}</h3>
                  {typeof node.description === "string" ? <p className="nxk-card-desc">{node.description}</p> : null}
                </div>
              </header>
            ) : null}
            <div className="nxk-card-body">{kids}</div>
          </section>
        );
      }
      if (["Sheet","Popover","Dialog","Drawer"].includes(node.type)) {
        const pid=prefix+"-overlay-"+key;
        const label=String(node.label??node.title??"Open");
        return <span key={key} className="nxk-ov-wrap">
          <button type="button" className="nxk-btn" data-variant="secondary" popoverTarget={pid}>
            <span aria-hidden dangerouslySetInnerHTML={{__html:topicIcon(label,node.icon,15)}}/>{label}
          </button>
          <div id={pid} popover="auto" className="nxk-ov" data-kind={node.type.toLowerCase()} data-side={node.side==="left"?"left":"right"}>
            <header className="nxk-ov-head"><div><p className="nxk-ov-title">{String(node.title??label)}</p>
              {typeof node.description==="string"&&<p className="nxk-muted">{node.description}</p>}</div>
              <button className="nxk-ov-x" type="button" aria-label="Close" popoverTarget={pid} popoverTargetAction="hide">×</button>
            </header>
            <div className="nxk-ov-body">{kids}</div>
          </div>
        </span>;
      }
      if (node.type === "Tabs") {
        return <HybridTabs key={key} node={node} renderChild={renderNode} />;
      }
      return <div key={key} className="nxk-section">{kids}</div>;
    };

    return (
      <div ref={ref} className={className} style={{ ...reactVars, ...style }}>
        <div className="nxk">{renderNode(tree, tree.id ?? "root")}</div>
      </div>
    );
  }

  return <div ref={ref} className={className} style={{ ...reactVars, ...style }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** React hook for streaming pre-built UI deltas into `<NetraUi>` with live incremental updates. */
export function useUiDeltaStream(initialSpec?: unknown, catalog?: UiCatalog) {
  const normOpts = useMemo(() => (catalog ? { catalog } : undefined), [catalog]);
  const [stream] = useState(
    () =>
      new UiDeltaStream(initialSpec ? normalizeUi(initialSpec, normOpts) : null, {
        catalog,
        normalizeNode: (raw) => normalizeUi(raw, normOpts),
      }),
  );
  const [state, setState] = useState<UiDeltaStreamState>(() => stream.state);
  const push = useCallback((chunk: string) => setState(stream.push(chunk)), [stream]);
  const apply = useCallback((delta: UiDelta) => setState(stream.apply(delta)), [stream]);
  const finish = useCallback(() => setState(stream.finish()), [stream]);
  const reset = useCallback((nextSpec?: unknown) => {
    const base = nextSpec ? normalizeUi(nextSpec, normOpts) : null;
    setState(stream.reset(base));
  }, [stream, normOpts]);
  return { ...state, push, apply, finish, reset };
}

/** The kit's styles for server rendering, so the first paint is already styled. Render once, anywhere in the page. */
export function NetraUiStyles({ nonce }: { nonce?: string }) {
  return <style data-nxk-css="" nonce={nonce} dangerouslySetInnerHTML={{ __html: UIKIT_CSS }} />;
}
