import Link from "next/link";
import { cloneElement, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Brief, CodeBlock, Demo, InstallTabs, RotorDemo, UiExample } from "./interactive";
import { slugify } from "./text";

const textOf = (node: ReactNode): string =>
  typeof node === "string" || typeof node === "number" ? String(node)
    : Array.isArray(node) ? node.map(textOf).join("")
      : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";

function heading(Tag: "h2" | "h3", children: ReactNode) {
  const id = slugify(textOf(children));
  return <Tag id={id} className={"nd-" + Tag}>{children}<a className="nd-anchor" href={"#" + id} aria-label={"Link to " + textOf(children)}>#</a></Tag>;
}

const CALLOUT = /^\s*\[!(NOTE|TIP|WARNING)\]\s*/;

/** Take the `[!NOTE]` marker off a blockquote's first paragraph and return which kind it was. */
function callout(children: ReactNode): { kind?: string; body: ReactNode } {
  let kind: string | undefined;
  const strip = (node: ReactNode): ReactNode => {
    if (kind) return node;
    if (typeof node === "string") {
      const match = CALLOUT.exec(node);
      if (!match) return node;
      kind = match[1]!.toLowerCase();
      return node.slice(match[0].length);
    }
    if (Array.isArray(node)) return node.map(strip);
    if (isValidElement<{ children?: ReactNode }>(node)) return cloneElement(node, undefined, strip(node.props.children));
    return node;
  };
  const body = strip(children);
  return { kind, body };
}

interface Hast { type: string; value?: string; tagName?: string; properties?: { className?: unknown }; data?: { meta?: string }; children?: Hast[] }

const components: Components = {
  h2: ({ children }) => heading("h2", children),
  h3: ({ children }) => heading("h3", children),
  h4: ({ children }) => <h4 className="nd-h4">{children}</h4>,
  p: ({ children }) => <p className="nd-p">{children}</p>,
  ul: ({ children }) => <ul className="nd-ul">{children}</ul>,
  ol: ({ children }) => <ol className="nd-ol">{children}</ol>,
  a: ({ href = "", children }) =>
    // Files and fragments are plain anchors; pages go through the router.
    href.startsWith("/") && !/\.\w+$/.test(href) ? <Link className="nd-a" href={href}>{children}</Link>
      : <a className="nd-a" href={href}>{children}</a>,
  code: ({ children }) => <code className="nd-code">{children}</code>,
  table: ({ children }) => <div className="nd-table" tabIndex={0}><table>{children}</table></div>,
  blockquote: ({ children }) => {
    const { kind, body } = callout(children);
    return kind ? <aside className="nd-callout" data-kind={kind}><b>{kind === "warning" ? "Warning" : kind === "tip" ? "Tip" : "Note"}</b>{body}</aside>
      : <blockquote className="nd-quote">{children}</blockquote>;
  },
  pre: ({ node }) => {
    const code = (node as unknown as Hast).children?.[0];
    const lang = String((code?.properties?.className as string[] | undefined)?.[0] ?? "").replace("language-", "");
    const text = (code?.children?.map((c) => c.value ?? "").join("") ?? "").replace(/\n$/, "");
    const meta = code?.data?.meta ?? "";
    if (lang === "install") return <InstallTabs packages={text.trim()} />;
    if (lang === "ui") return <UiExample source={text} />;
    if (lang === "demo") return <Demo name={meta.trim()} />;
    if (lang === "rotor") return <RotorDemo source={text} />;
    if (lang === "brief") return <Brief text={text} />;
    return <CodeBlock code={text} lang={lang} title={/title="([^"]+)"/.exec(meta)?.[1]} />;
  },
};

export function Markdown({ source }: { source: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{source}</ReactMarkdown>;
}
