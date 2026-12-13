import type { StageInfo } from "../types/client.js";

/** Who is speaking, for each kind of step. */
export const AGENT_NAMES: Record<string, string> = {
  intent: "Manager", research: "Researcher", composer: "Writer", builder: "Builder", reviewer: "Reviewer", repairer: "Fixer", editor: "Editor", tester: "Tester",
};

export const agentName = (s: StageInfo): string => AGENT_NAMES[s.role ?? s.id] ?? (s.role ? s.role.charAt(0).toUpperCase() + s.role.slice(1) : "Agent");

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const sentence = (t: string) => `${upper(t)}${/[.!?…]$/.test(t) ? "" : "."}`;
const clip = (t: string, n = 140) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const titles = (s: StageInfo) => (s.sources ?? []).map((x) => `“${x.title}”`);
/** Detail text only when it reads as plain language: no internal names, layout specs, units or symbols the reader does not need. */
const TECH = /→|->|;|\bpx\b|\bms\b|\bcss\b|\bhtml\b|\bjson\b|\bdom\b|\bapi\b|\bschema\b|\btoken|\bselector|\bviewport|columns? on desktop|reflow|\bspine\b|intent engine|second opinion|\bplanner\b|\bpipeline\b|\bprompt\b|\bvisuals?\b|\bartifacts?\b|\bcomponents?\b|\bwidgets?\b|\biframe\b|\brender|\bsvg\b|\bcanvas\b|\bops?\b|\bmodel call/i;
const plain = (d: string) => (d && !TECH.test(d) && d.length <= 90 ? d : "");
const PAST: Record<string, string> = { sketching: "Sketched", checking: "Checked", planning: "Planned", researching: "Researched", looking: "Looked", building: "Built", writing: "Wrote", reading: "Read", drafting: "Drafted", designing: "Designed", testing: "Tested", fixing: "Fixed", searching: "Searched", preparing: "Prepared", choosing: "Chose", understanding: "Understood", constructing: "Constructed" };
/** "Sketching the layout" → "Sketched the layout." */
function finished(label: string): string {
  const m = /^(\w+ing)\b(.*)$/i.exec(label.trim());
  const past = m ? PAST[m[1]!.toLowerCase()] : undefined;
  return past ? `${past}${m![2]}.` : `${upper(label)}: done.`;
}
/** What the reader will get, in everyday words. The planner's medium names are internal, and nothing says a screen is being made. */
function medium(d: string): string {
  const m = d.replace(/\s*\([^)]*\)\s*/g, " ").trim().toLowerCase();
  if (/3d|scene/.test(m)) return "I'll put together a scene you can turn around.";
  if (/interactive visual|^ui$|generative|interactive|simulat/.test(m)) return "I'll lay this out so you can try it yourself.";
  if (/chart|graph|plot/.test(m)) return "I'll draw a chart for this.";
  if (/diagram|flow/.test(m)) return "I'll sketch how the pieces connect.";
  if (/quiz/.test(m)) return "I'll add a short quiz so you can check yourself.";
  if (/^text$|markdown|written/.test(m)) return "A written answer fits best here.";
  if (TECH.test(m)) return "I know how I'll answer this.";
  return m ? `I'll answer with ${/^(a|an|the)\b/.test(m) ? m : `${/^[aeiou]/.test(m) ? "an" : "a"} ${m}`}.` : "I know how I'll answer this.";
}
/** What a step is called when it goes wrong, so no internal label reaches the reader. */
const ROLE_NOUN: Record<string, string> = {
  intent: "Reading the question", research: "The lookup", composer: "Writing it up", builder: "The scene", reviewer: "The final check", tester: "The trial run", repairer: "The fix", editor: "The change",
};
const count = (d: string, word: RegExp): number => { const m = word.exec(d); return m ? Number(m[1]) : 0; };
const things = (n: number) => `${n} small thing${n === 1 ? "" : "s"}`;

/**
 * One first-person sentence for a step, the way a person helping you would say it: "Looking into this…" while it runs, "I read 5
 * sources, mainly “Tesla Roadster (second generation)”." when it is done. It never says a screen, visual or component is being made, and
 * no internal names, numbers or errors reach the reader. Deterministic (no model call), so it is instant and the same on every replay.
 * A host step falls back to its own label and detail.
 */
export function narrate(s: StageInfo): string {
  const role = s.role ?? s.id.split(".")[0] ?? s.id;
  const d = s.detail ? clip(s.detail) : "";
  if (s.status === "start") {
    switch (role) {
      case "intent": return "Reading your question…";
      case "research": return s.from ? `${s.label}…` : /photo|picture|image/i.test(s.label) ? "Finding a photo to work from…" : "Looking into this…";
      case "composer": return "Writing it up…";
      case "builder": return "Constructing the scene…";
      case "reviewer": return "Checking it over…";
      case "tester": return "Trying it out…";
      case "repairer": return "Smoothing out a rough edge…";
      case "editor": return "Making the change…";
      default: return `${s.label}…`;
    }
  }
  // Never show raw error text to the reader: say what happened in plain words.
  if (s.status === "error") {
    const what = ROLE_NOUN[role] ?? s.label;
    return /timed out|took too long|timeout/i.test(s.detail ?? "") ? `${what} took too long, so I carried on without it.` : `${what} didn't work out this time, so I carried on without it.`;
  }
  switch (role) {
    case "intent": return medium(d);
    case "research": {
      const t = titles(s);
      if (t.length) return `I read ${t.length} source${t.length === 1 ? "" : "s"}, mainly ${t.slice(0, 2).join(" and ")}.`;
      const photo = /^photo of (.+?)(?:\s*\([^)]*\))?$/i.exec(d);
      if (photo) return `Found a photo of ${photo[1]} to work from.`;
      if (/none found|no photo/i.test(d)) return "No photo to work from, so I'll go by the description.";
      if (/no results|nothing/i.test(d)) return "I couldn't find solid sources, so I'll say clearly what comes from general knowledge.";
      return plain(d) ? `${s.label}: ${lower(plain(d))}.` : "Done looking into it.";
    }
    case "composer": return /^added$/i.test(d) ? "Added a little more to show it." : "Written up.";
    case "builder": {
      const n = count(d, /^(\d+) parts?$/i);
      return n ? `The scene is ready, ${n} parts in all.` : "The scene is ready.";
    }
    case "reviewer": {
      if (/^no issues$/i.test(d)) return "Checked it over. Everything looks right.";
      const n = count(d, /(\d+) (?:fix(?:es)? applied|fixed)/i);
      return n ? `Checked it over and tidied ${things(n)}.` : "Checked it over.";
    }
    case "tester": {
      const n = count(d, /(\d+) fixed/i);
      return n ? `Tidied ${things(n)}.` : "Tried it out.";
    }
    case "editor": return /kept/i.test(d) ? "Kept it as it was." : "Made the change.";
    case "repairer": return "Fixed it.";
    default: return plain(d) ? `${s.label}: ${lower(plain(d))}.` : finished(s.label);
  }
}

/** "48s", "1m 12s", "2m", "1h 5m". */
export function formatWorked(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m}m ${r}s` : `${m}m`;
  }
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}
