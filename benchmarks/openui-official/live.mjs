// Live half: OpenUI's seven official prompts (vendor/generate-samples.ts), sent to one model in three formats.
//   openui  OpenUI's committed system prompt (vendor/system-prompt.txt), temperature 0, as generate-samples.ts does
//   netra   Netra's chat prompt as the app builds it (buildFlowPrompt with the planner's plan): prose, follow-ups and custom HTML allowed
//   netra-ui  Netra's component-only prompt (buildUiOnlyPrompt), the counterpart of OpenUI's library prompt
// All three at temperature 0, as OpenUI's generator does.
// DeepSeek ids get reasoning_effort "none" in all three, which is what Netra's automatic thinking picks for these prompts.
// Raw outputs go to live/raw (kept out of the public repo). Usage: node live.mjs [--live] [--model deepseek-v4.1-flash]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { streamCall } from "../headtohead/scripts/live.mjs";
import { readOpencodeKey } from "../lib/env.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "../../packages/netra-engine");
const MODEL = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : "deepseek-v4.1-flash";
const RAW = join(HERE, "live/raw", MODEL.replace(/[^a-zA-Z0-9.-]+/g, "_"));

// Copied verbatim from vendor/generate-samples.ts (PROMPTS).
export const PROMPTS = {
  "simple-table": "Create a simple table showing 5 employees with columns for Name, Department, Salary, and YoY change.",
  "chart-with-data": "Create a dashboard with a metric card showing Total Revenue, and a BarChart showing 6 months of revenue data.",
  "contact-form": "Create a contact form with Name, Email, Phone, Subject dropdown, and Message text area. Include Submit and Cancel buttons.",
  dashboard: "Create a product analytics dashboard. It should have a Header, a BarChart for Monthly Active Users, a PieChart for User Acquisition, a Table for Top Features, and a LineChart for MRR and ARR.",
  "pricing-page": "Create a pricing page with 3 tiers: Basic, Pro, and Enterprise. Include a feature comparison table below the pricing cards.",
  "settings-panel": "Create a user settings panel with tabs for Profile, Security, and Notifications. The Profile tab should have a form to update name and avatar. The Security tab should have a toggle for 2FA.",
  "e-commerce-product": "Create a product detail page for a pair of sneakers. Include an ImageGallery, a title, price, size selector (Select), color options (RadioGroup), and an Add to Cart button.",
};

async function systems() {
  const flow = await import(pathToFileURL(join(PKG, "dist/prompts/flowPrompt.js")).href);
  const uikit = await import(pathToFileURL(join(PKG, "dist/uikit/index.js")).href);
  const uiOnly = uikit.buildUiOnlyPrompt();
  const planner = await import(pathToFileURL(join(PKG, "dist/planner/plan.js")).href);
  const openui = readFileSync(join(HERE, "vendor/system-prompt.txt"), "utf8");
  const out = {};
  for (const [id, prompt] of Object.entries(PROMPTS)) {
    const plan = planner.planByRules({ query: prompt, turns: 0, hasData: false, hasTemplates: true, hasSearch: true, visuals: "always", capabilities: { scene3d: true, quiz: true, narrate: true, followUps: true } });
    const effort = planner.effortForPlan ? planner.effortForPlan(plan, prompt) : null;
    out[id] = { openui, "netra-ui": uiOnly, netra: flow.buildFlowPrompt({ visuals: "always", allowScripts: true, allowExternalFonts: true, allowVideoEmbeds: true, allowForms: true, followUps: true, plan }), effort };
  }
  return out;
}

function body(model, system, prompt) {
  const b = { model, stream: true, stream_options: { include_usage: true }, temperature: 0, max_tokens: 12000, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] };
  if (/^deepseek/i.test(model)) b.reasoning_effort = "none";
  return b;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sys = await systems();
  const plan = Object.keys(PROMPTS).flatMap((id) => ["openui", "netra", "netra-ui"].map((format) => ({ id, format, file: join(RAW, `${format}__${id}.json`) }))).filter((c) => !existsSync(c.file));
  console.log(`${plan.length} calls planned for ${MODEL}. Automatic thinking per prompt: ${Object.entries(sys).map(([k, v]) => `${k}=${v.effort ?? "n/a"}`).join(", ")}`);
  if (!process.argv.includes("--live")) { console.log("dry run: add --live to send"); process.exit(0); }
  const key = readOpencodeKey();
  if (!key) { console.error("OPENCODE_API_KEY not found. Nothing sent."); process.exit(1); }
  mkdirSync(RAW, { recursive: true });
  const queue = [...plan];
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const system = sys[c.id][c.format];
      const r = await streamCall(body(MODEL, system, PROMPTS[c.id]), key);
      const rec = { format: c.format, model: MODEL, promptId: c.id, prompt: PROMPTS[c.id], temperature: 0, reasoningEffort: /^deepseek/i.test(MODEL) ? "none" : null, autoThinking: sys[c.id].effort, systemChars: system.length, status: r.status, error: r.error, ttftMs: r.firstTokenMs, totalMs: r.totalMs, finishReason: r.finishReason, usage: r.usageRaw, output: r.text, chunks: r.chunks };
      writeFileSync(c.file, JSON.stringify(rec, null, 1));
      console.log(`${c.format.padEnd(8)} ${c.id.padEnd(20)} ${r.status} ttft ${Math.round(r.firstTokenMs ?? 0)} ms total ${Math.round(r.totalMs ?? 0)} ms out ${r.usageRaw?.completion_tokens ?? "?"} tok`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
