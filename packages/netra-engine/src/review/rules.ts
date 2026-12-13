/**
 * Review rules: what a visual must satisfy before the reader sees it as final.
 *
 * The same list drives three things, so they can never drift apart:
 *  1. the deterministic reviewer (`reviewArtifacts`), which checks every finished visual,
 *  2. the repair prompt sent to a model when a rule fails, and
 *  3. the SELF-CHECK paragraph in the generation prompt (the model is told the rules before it writes).
 *
 * Rules are pure and cheap (string checks, no DOM): they run on the server, in a Worker, in microseconds.
 */
import type { ResponsePlan } from "../planner/plan.js";

export type ReviewSeverity = "error" | "warn" | "info";

export interface ReviewTarget {
  artifactId: string;
  title: string;
  html: string;
  /** Set when the visual was rendered from a component + data (deterministic markup). */
  template?: string;
  data?: unknown;
}

export interface ReviewContext {
  plan?: ResponsePlan;
  query: string;
  allowScripts: boolean;
  targets: ReviewTarget[];
}

export interface ReviewFinding {
  rule: string;
  severity: ReviewSeverity;
  message: string;
  artifactId?: string;
}

export interface ReviewRule {
  id: string;
  severity: ReviewSeverity;
  /** One imperative sentence, used verbatim in the generation prompt's SELF-CHECK and in the repair prompt. */
  guidance: string;
  /** Per-visual check: a message when it fails. */
  check?: (target: ReviewTarget, ctx: ReviewContext) => string | null;
  /** Whole-answer check (e.g. "at least one visual is interactive"); blames the first visual. */
  checkAnswer?: (ctx: ReviewContext) => string | null;
  /** A deterministic repair, when one exists. Return the new html, or null to leave it for the model. */
  fix?: (target: ReviewTarget, ctx: ReviewContext) => string | null;
  /** When the rule fails and cannot be repaired, delete the visual instead of leaving it broken. */
  removeIfUnfixable?: boolean;
}

const strip = (html: string): string =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const scriptsOf = (html: string): string[] => [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1] ?? "");

/** Remove strings, comments and regex-free noise so brace counting is meaningful. */
function stripJs(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1")
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, "``")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''");
}

/** A syntax problem in an inline script, or null. Uses the engine when it allows it, and a balance check where code generation is blocked (Workers). */
export function scriptProblem(code: string): string | null {
  if (!code.trim()) return null;
  try {
    // eslint-disable-next-line no-new-func
    new Function(code);
    return null;
  } catch (e) {
    if (e instanceof SyntaxError) {
      // `import`/top-level await are legal in module scripts; the engine rejects them in a plain Function.
      if (/import|await|export/.test(e.message)) return null;
      return `JavaScript syntax error: ${e.message}`;
    }
    // EvalError: this runtime blocks code generation. Fall back to a bracket balance check.
  }
  const s = stripJs(code);
  for (const [open, close, name] of [["{", "}", "braces"], ["(", ")", "parentheses"], ["[", "]", "brackets"]] as const) {
    const diff = s.split(open).length - s.split(close).length;
    if (diff !== 0) return `unbalanced ${name} in the script (${diff > 0 ? "missing a closing" : "extra closing"} ${diff > 0 ? close : close})`;
  }
  return null;
}

const INTERACTIVE = /<(button|input|select|textarea|details|summary|form|canvas)\b|role=["'](tab|button|slider|switch)|\bdata-nx|\bonclick=|addEventListener|\bNX\.|class=["'][^"']*\b(nx3d|nx-quiz|nx-tabs|nx-player|nx-story)|data-nx3d|<a\b[^>]*href=["']#/i;
const ANIMATED = /@keyframes|\banimation\s*:|\banimation-name\b|\btransition\s*:|requestAnimationFrame|\bnx-(rise|fade|draw|stagger|travel|pulse|float|spin|typing|count|shimmer|reveal|slide|pop)|\bNX\.(player|tween|story|line|barChart|donut|race|odometer|array|count)|<animate|nx3d|data-nx3d|\bnx-quiz\b/i;
const PLACEHOLDER = /lorem ipsum|\[(?:insert|your|add|todo)[^\]]*\]|\bTODO\b|your (?:text|content|title) here|placeholder text|\bFIXME\b|coming soon\.{0,3}</i;

export const REVIEW_RULES: ReviewRule[] = [
  {
    id: "empty",
    severity: "error",
    guidance: "Every visual shows something: never ship an empty block.",
    check: (t) => (strip(t.html).length === 0 && !/<(svg|canvas|img|video|iframe|input|button|table|script)\b|nx3d/i.test(t.html) ? "the visual is empty" : null),
    removeIfUnfixable: true,
  },
  {
    id: "prose-leak",
    severity: "error",
    guidance: "Visuals contain only the visual: no Markdown headings, code fences or explanatory prose meant for the chat.",
    check: (t) => {
      const text = t.html
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<pre\b[\s\S]*?<\/pre>/gi, " ")
        .replace(/<code\b[\s\S]*?<\/code>/gi, " ")
        .replace(/>\s*([^<]+)</g, "\n$1\n");
      if (/^\s*#{1,6}\s+\S/m.test(text) || /```/.test(text)) return "Markdown (a heading or code fence) leaked into the visual";
      return null;
    },
    fix: (t) =>
      t.html
        .replace(/```[a-z]*\n?/gi, "")
        .replace(/>(\s*)#{1,6}\s+([^<]+)</g, (_m, sp: string, text: string) => `>${sp}<strong>${text.trim()}</strong><`),
  },
  {
    id: "placeholder",
    severity: "warn",
    guidance: "Replace placeholders (lorem ipsum, [insert ...], TODO) with real content.",
    check: (t) => {
      const hit = PLACEHOLDER.exec(strip(t.html) + "<");
      return hit ? `placeholder text left in the visual ("${hit[0].slice(0, 40)}")` : null;
    },
  },
  {
    id: "script-syntax",
    severity: "error",
    guidance: "Scripts must run: balanced braces and brackets, valid JavaScript, no leftover prose.",
    check: (t, c) => {
      if (!c.allowScripts) return null;
      for (const code of scriptsOf(t.html)) {
        const p = scriptProblem(code);
        if (p) return p;
      }
      return null;
    },
  },
  {
    id: "sandbox-api",
    severity: "error",
    guidance: "The sandbox has no network, storage, or dialogs: never call fetch/XMLHttpRequest/WebSocket, localStorage/sessionStorage/cookies, or alert/confirm/prompt. Embed the data in the script and keep state in variables.",
    check: (t, c) => {
      if (!c.allowScripts) return null;
      for (const code of scriptsOf(t.html)) {
        const s = stripJs(code);
        const hit = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(|\b(?:localStorage|sessionStorage)\b|\bdocument\.cookie\b|(?:^|[^.\w])(?:alert|confirm|prompt)\s*\(/.exec(s);
        if (hit) return `the script uses ${hit[0].replace(/\s*\($/, "").trim().replace(/^[^\w]+/, "")}, which the sandbox blocks (it would throw and stop the visual)`;
      }
      return null;
    },
  },
  {
    id: "missing-element",
    severity: "error",
    guidance: "Every id a script looks up (getElementById, querySelector('#x')) must exist in the markup.",
    check: (t, c) => {
      if (!c.allowScripts || t.template) return null;
      const markup = t.html.replace(/<script[\s\S]*?<\/script>/gi, "");
      const ids = new Set([...markup.matchAll(/\bid=["']?([^\s"'>]+)/g)].map((m) => m[1]));
      const created = scriptsOf(t.html).join("\n");
      for (const code of scriptsOf(t.html)) {
        for (const m of code.matchAll(/getElementById\(\s*["']([\w-]+)["']\s*\)|querySelector(?:All)?\(\s*["']#([\w-]+)["']\s*\)/g)) {
          const id = m[1] ?? m[2];
          if (id && !ids.has(id) && !new RegExp(`\\.id\\s*=\\s*["']${id}["']|id=\\\\?["']${id}`).test(created)) return `the script looks up #${id}, which is not in the markup (that control or output never works)`;
        }
      }
      return null;
    },
  },
  {
    id: "debug-dump",
    severity: "warn",
    guidance: "No raw JSON, component spec or debug output on screen, unless the reader asked to see code or data: show the values as labelled rows.",
    check: (t, c) => {
      if (t.template || /\b(json|yaml|xml|api|code|schema|payload|syntax|debug|sql|javascript|typescript|python)\b/i.test(c.query)) return null;
      const box = new Map([...t.html.matchAll(/<(pre|code|textarea|samp|output)\b[^>]*\bid=["']?([\w-]+)/gi)].map((m) => [m[2]!, m[1]!]));
      const script = scriptsOf(t.html).join("\n");
      if (box.size && /JSON\.stringify/.test(script) && [...box.keys()].some((id) => new RegExp(`["'#]${id}["']\\)?\\s*\\)?[^;\\n]{0,40}(?:textContent|innerText|innerHTML|value)\\s*=[^;]*JSON\\.stringify`).test(script) || new RegExp(`\\b${id}\\.(?:textContent|innerText|innerHTML|value)\\s*=[^;]*JSON\\.stringify`).test(script))) return "raw JSON is written to the page for the reader to see";
      return /<(pre|code)\b[^>]*>\s*[{[]\s*(?:"|&quot;)[\w-]+(?:"|&quot;)\s*:/i.test(t.html) ? "raw JSON is shown on the page" : null;
    },
  },
  {
    id: "dead-controls",
    severity: "warn",
    guidance: "Every button, slider and input is wired: it has a handler, or the script listens for it.",
    check: (t, c) => {
      if (t.template) return null;
      const controls = (t.html.match(/<(button|input|select)\b/gi) ?? []).length;
      if (!controls) return null;
      const wired = /\bonclick=|\bonchange=|\boninput=|\bonsubmit=|addEventListener|\bNX\.|\bdata-nx|<form\b|type=["']?(submit|reset)/i.test(t.html);
      if (wired) return null;
      return c.allowScripts ? "controls on the page have no handler: nothing happens when they are used" : null;
    },
  },
  {
    id: "form-reload",
    severity: "warn",
    guidance: "A form must prevent the default submit (the frame would reload) and handle the input in the script.",
    check: (t, c) => {
      if (!c.allowScripts || t.template || !/<form\b/i.test(t.html)) return null;
      return /preventDefault|onsubmit=["'][^"']*return\s+false/i.test(t.html) ? null : "a form submits without preventDefault, which reloads the frame and loses everything";
    },
  },
  {
    id: "no-interaction",
    severity: "warn",
    guidance: "Make it interactive: a stepper, tabs, a toggle, sliders, reveal-on-click or a quiz. A picture the reader can only look at is a failure when interaction was asked for.",
    checkAnswer: (c) => {
      const p = c.plan;
      if (!p || p.visual === "none" || !p.features.interactive || !c.allowScripts) return null;
      if (!c.targets.length) return null;
      return c.targets.some((t) => INTERACTIVE.test(t.html) || t.template === "scene3d" || t.template === "quiz") ? null : "nothing on the page is interactive";
    },
  },
  {
    id: "no-motion",
    severity: "warn",
    guidance: "Animate it: entrances, a draw-in, a stepper or movement that explains. Skip animation only when the user asked for none.",
    checkAnswer: (c) => {
      const p = c.plan;
      if (!p || p.visual === "none" || p.motion === "none" || !p.features.visual || p.visual === "static") return null;
      if (!c.targets.length) return null;
      return c.targets.some((t) => ANIMATED.test(t.html) || t.template === "scene3d" || t.template === "quiz") ? null : "nothing on the page moves";
    },
  },
  {
    id: "wrong-medium",
    severity: "info",
    guidance: "Match the medium to the question: physical things you can turn or take apart are 3D; processes, algorithms, comparisons and numbers are animated UI or charts.",
    checkAnswer: (c) => {
      const p = c.plan;
      if (!p || p.visual === "none") return null;
      const has3d = c.targets.some((t) => t.template === "scene3d");
      if (p.medium === "3d" && c.targets.length && !has3d) return "a 3D scene was requested but the answer has none";
      if ((p.medium === "ui" || p.medium === "chart") && has3d && !/\b(3d|three.?d|rotate|model|spin)\b/i.test(c.query)) return "the answer uses a 3D scene where a flat UI or chart was chosen";
      return null;
    },
  },
];

/** Run every rule over the answer. Pure. */
export function runReviewRules(ctx: ReviewContext, rules: ReviewRule[] = REVIEW_RULES): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  for (const rule of rules) {
    for (const target of ctx.targets) {
      let message: string | null = null;
      try {
        message = rule.check ? rule.check(target, ctx) : null;
      } catch {
        message = null; // a rule must never break an answer
      }
      if (message) out.push({ rule: rule.id, severity: rule.severity, message, artifactId: target.artifactId });
    }
    if (rule.checkAnswer) {
      let message: string | null = null;
      try {
        message = rule.checkAnswer(ctx);
      } catch {
        message = null;
      }
      if (message) out.push({ rule: rule.id, severity: rule.severity, message, artifactId: ctx.targets[0]?.artifactId });
    }
  }
  return out;
}

/** The generation prompt's self-check, built from the same rules the reviewer enforces. */
export function selfCheckPrompt(rules: ReviewRule[] = REVIEW_RULES): string {
  return `SELF-CHECK (every visual is reviewed after you write it; fix these before you finish):\n${rules
    .filter((r) => r.severity !== "info")
    .map((r) => `- ${r.guidance}`)
    .join("\n")}`;
}
