"use client";

import { highlightCode } from "netra-engine/ui";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remend from "remend";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";
import { ScrollFade } from "./ScrollFade";

/**
 * Full GFM markdown renderer for streamed assistant text. `remend` heals
 * incomplete markdown (unclosed **bold**, partial [links](…), etc.) every
 * frame so streaming text never renders broken, then react-markdown +
 * remark-gfm renders tables, task lists, strikethrough, code, and the rest.
 * Styling lives in the `.aha-md` scope in globals.css (readable light & dark).
 */
// Models are told to write maths between double dollars because single dollars clash with prices. When one slips and writes
// `$r \approx 0.0046$`, the span still carries a LaTeX command, which no price does, so it is safe to promote. Code is left alone.
const SLIPPED_TEX = /(?<![$\\])\$(?![$\d\s])([^$\n]*?\\[a-zA-Z]+[^$\n]*?)(?<!\s)\$(?![$\d])/g;
export function promoteTexMath(text: string): string {
  if (!text.includes("\\")) return text;
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(SLIPPED_TEX, (_m, tex: string) => `$$${tex}$$`)))
    .join("");
}

// Values marked with their meaning, `:good[+12%]` `:warn[3 days left]` `:bad[-4%]`, render bold in that colour. Text inside code and
// maths is never touched; an unfinished mark at the end of a stream shows only its value until it closes.
const TONE_WORDS: Record<string, string> = { good: "good", success: "good", green: "good", warn: "warn", warning: "warn", amber: "warn", yellow: "warn", bad: "bad", danger: "bad", red: "bad", info: "info", blue: "info", primary: "primary", muted: "muted" };
const TONE_MARK = /:(good|success|green|warn|warning|amber|yellow|bad|danger|red|info|blue|primary|muted)\[([^\]\n]{1,160})\]/g;
const OPEN_MARK = /:(good|success|green|warn|warning|amber|yellow|bad|danger|red|info|blue|primary|muted)\[([^\]\n]{0,160})$/;
type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> };
function remarkToneMarks() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    const next: MdNode[] = [];
    for (const child of node.children) {
      if (child.type === "text" && child.value && child.value.includes("[")) {
        let last = 0;
        for (const m of child.value.matchAll(TONE_MARK)) {
          if (m.index! > last) next.push({ type: "text", value: child.value.slice(last, m.index) });
          next.push({ type: "strong", data: { hName: "span", hProperties: { className: ["md-tone"], "data-tone": TONE_WORDS[m[1]!] } }, children: [{ type: "text", value: m[2]! }] });
          last = m.index! + m[0].length;
        }
        if (last === 0) next.push(child);
        else if (last < child.value.length) next.push({ type: "text", value: child.value.slice(last) });
      } else {
        if (!/^(code|inlineCode|math|inlineMath|html)$/.test(child.type)) walk(child);
        next.push(child);
      }
    }
    node.children = next;
  };
  return (tree: MdNode) => walk(tree);
}

// House style for written answers: no em or en dashes, no "--", no semicolons. Only prose text nodes change; code, maths, link
// targets and data never do. A number range keeps its meaning ("2010 to 2020").
export function plainPunct(text: string): string {
  return text
    .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1 to $2")
    .replace(/\s*[\u2014\u2013]\s*|\s+--\s+/g, ", ")
    .replace(/;\s+(\p{Ll})/gu, (_m, c: string) => `. ${c.toUpperCase()}`)
    .replace(/;\s+/g, ". ")
    .replace(/,\s*([.,!?:])/g, "$1")
    .replace(/^,\s*/, "");
}
function remarkPlainPunct() {
  const walk = (node: MdNode) => {
    for (const child of node.children ?? []) {
      if (child.type === "text" && child.value && /[\u2013\u2014;]|\s--\s/.test(child.value)) child.value = plainPunct(child.value);
      else if (!/^(code|inlineCode|math|inlineMath|html)$/.test(child.type)) walk(child);
    }
  };
  return (tree: MdNode) => walk(tree);
}

export function Markdown({ content }: { content: string }) {
  const healed = useMemo(() => {
    try {
      return promoteTexMath(remend(content.replace(OPEN_MARK, (_m, _t, v: string) => v)));
    } catch {
      return content;
    }
  }, [content]);

  return (
    <div className="aha-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }], remarkToneMarks, remarkPlainPunct]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore", trust: false, output: "htmlAndMathml" }]]}
        components={{
          a: ({ node: _node, ...props }) => (
            <a target="_blank" rel="noreferrer noopener" {...props} />
          ),
          // Fenced code gets the same syntax colours as the docs (the highlighter escapes everything it returns).
          code: ({ node: _node, className, children, ...props }) => {
            const lang = /language-([\w+#-]+)/.exec(className ?? "")?.[1];
            const text = String(children ?? "");
            if (!lang && !text.includes("\n")) return <code className={className} {...props}>{children}</code>;
            return <code className={`${className ?? ""} nx-hl`} dangerouslySetInnerHTML={{ __html: highlightCode(text.replace(/\n$/, ""), lang ?? "") }} />;
          },
          // Wide tables scroll inside their own box with a soft edge, so the page never scrolls sideways.
          table: ({ node: _node, ...props }) => (
            <ScrollFade className="aha-md-table" role="region" aria-label="Table" tabIndex={0}>
              <table {...props} />
            </ScrollFade>
          ),
        }}
      >
        {healed}
      </ReactMarkdown>
    </div>
  );
}
