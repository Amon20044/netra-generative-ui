import { renderIcon, resolveIcon } from "../icons/registry.js";

// Infer a hint only when the author left the corresponding field blank.
const topics: Array<[RegExp, string, string?]> = [
  [/\b(failed|error|reject(ed)?|denied|blocked)\b/i, "circle-x", "bad"],
  [/\b(done|complete(d)?|success|verified|approved|delivered|closed|resolved|finished)\b/i, "circle-check", "good"],
  [/\b(wait(ing)?|pending|review|retry|warning)\b/i, "clock", "warn"],
  [/\b(lungs?|pulmonary)\b/i, "lungs", "info"],
  [/\b(heart|pulse|atrium|ventricle|cardiac)\b/i, "heart-pulse", "primary"],
  [/\b(database|sql|mysql|postgres|storage|cache)\b/i, "database", "info"],
  [/\b(api|endpoint|server|backend)\b/i, "server", "info"],
  [/\b(sign in|auth|log in|password)\b/i, "key-round"],
  [/\b(browser|web|site|frontend|client)\b/i, "globe"],
  [/\b(process|pipeline|workflow|stages)\b/i, "workflow"],
  [/\b(checkout|cart|purchase)\b/i, "shopping-cart"],
  [/\b(package|order|warehouse)\b/i, "package"],
  [/\b(shipping|delivery|dispatch)\b/i, "truck"],
  [/\b(email|mail|inbox)\b/i, "mail"],
  [/\b(customer|user|person|account)\b/i, "user"],
  [/\b(ai|model|learning|inference)\b/i, "brain-circuit"],
  [/\b(data|sheet|rows|table)\b/i, "file-spreadsheet"],
  [/\b(details?|overview|summary|report)\b/i, "file-text"],
  [/\b(branch|choice|decision)\b|\?$/i, "git-branch", "warn"],
];

// One word of a title to an icon that exists in the core set (every target is checked in test/icons-meaning.test.mjs).
const WORDS: Record<string, string> = {
  ticket: "inbox", request: "send", collect: "inbox", receive: "inbox", intake: "inbox", inbox: "inbox", triage: "funnel", sort: "funnel", filter: "funnel", classify: "funnel", funnel: "funnel", lead: "funnel",
  route: "split", router: "split", balancer: "split", assign: "user-plus", signup: "user-plus", register: "user-plus", agent: "user", human: "user", staff: "users", team: "users", community: "users",
  escalate: "trending-up", escalation: "trending-up", growth: "trending-up", fix: "wrench", repair: "wrench", patch: "wrench", maintain: "wrench", ship: "rocket", release: "rocket", deploy: "rocket", launch: "rocket",
  answer: "message-circle", reply: "message-circle", respond: "message-circle", chat: "message-circle", message: "message-circle", feedback: "message-circle", help: "book-open", article: "book-open", docs: "book-open", documentation: "book-open", guide: "book-open", read: "book-open",
  learn: "graduation-cap", course: "graduation-cap", student: "graduation-cap", teach: "graduation-cap", payment: "credit-card", pay: "credit-card", card: "credit-card", billing: "receipt", invoice: "receipt", receipt: "receipt",
  fraud: "shield", risk: "shield", security: "shield", secure: "shield", protect: "shield", firewall: "shield", refund: "undo-2", return: "undo-2", undo: "undo-2", cancel: "circle-x", courier: "truck", transport: "truck",
  notify: "bell", notification: "bell", alert: "bell", reminder: "bell", build: "hammer", compile: "hammer", construct: "hammer", test: "flask-conical", experiment: "flask-conical", lab: "flask-conical", chemistry: "flask-conical",
  inspect: "eye", observe: "eye", watch: "eye", monitor: "activity", monitoring: "activity", signal: "activity", metric: "chart-line", analytics: "chart-line", analyze: "chart-line", analysis: "chart-line", trend: "chart-line", forecast: "chart-line",
  code: "code", develop: "code", developer: "code", program: "code", commit: "git-branch", git: "git-branch", merge: "merge", cloud: "cloud", queue: "list-ordered", rank: "list-ordered", schedule: "calendar", plan: "calendar", calendar: "calendar", date: "calendar",
  search: "search", find: "search", query: "search", lookup: "search", discover: "search", upload: "upload", import: "upload", download: "download", export: "download", lock: "lock", encrypt: "lock", privacy: "lock",
  login: "log-in", signin: "log-in", enter: "log-in", start: "play", begin: "play", kickoff: "play", trigger: "zap", event: "zap", finish: "flag", end: "flag", milestone: "flag", goal: "target", target: "target", aim: "target",
  measure: "ruler", price: "dollar-sign", cost: "dollar-sign", revenue: "dollar-sign", profit: "dollar-sign", budget: "wallet", wallet: "wallet", spend: "wallet", bank: "landmark", government: "landmark", loan: "banknote", cash: "banknote",
  invest: "piggy-bank", saving: "piggy-bank", tax: "percent", discount: "percent", phone: "phone", call: "phone", document: "file-text", file: "file-text", contract: "file-check", sign: "file-check", policy: "file-check",
  image: "image", picture: "image", photo: "camera", camera: "camera", video: "video", film: "video", location: "map-pin", address: "map-pin", place: "map-pin", map: "map", travel: "plane", flight: "plane", plane: "plane",
  time: "clock", deadline: "timer", timer: "timer", delay: "hourglass", idea: "lightbulb", insight: "lightbulb", brainstorm: "lightbulb", design: "pen-tool", draft: "pen-tool", write: "pen-tool", edit: "pen-tool",
  setting: "settings", config: "settings", configure: "settings", setup: "settings", install: "settings", network: "network", internet: "wifi", wifi: "wifi", cpu: "cpu", compute: "cpu", gpu: "cpu", hardware: "cpu",
  gateway: "door-open", entry: "door-open", door: "door-open", bug: "bug", issue: "bug", incident: "bug", defect: "bug", ai: "sparkles", llm: "sparkles", prompt: "sparkles", generate: "sparkles", magic: "sparkles",
  layer: "layers", stack: "layers", tier: "layers", service: "boxes", microservice: "boxes", cluster: "boxes", inventory: "boxes", stock: "boxes", container: "container", docker: "container", kubernetes: "container",
  key: "key-round", token: "key-round", credential: "key-round", store: "store", shop: "store", retail: "store", factory: "factory", manufacture: "factory", production: "factory", energy: "zap", power: "zap", electricity: "zap",
  battery: "battery-charging", charge: "battery-charging", solar: "sun", sun: "sun", light: "sun", rain: "cloud-rain", weather: "cloud-rain", water: "droplet", liquid: "droplet", ocean: "droplet", fire: "flame", burn: "flame",
  heat: "thermometer", temperature: "thermometer", cell: "microscope", biology: "microscope", bacteria: "microscope", gene: "dna", dna: "dna", atom: "atom", physics: "atom", brain: "brain", think: "brain", mind: "brain",
  doctor: "stethoscope", patient: "stethoscope", diagnosis: "stethoscope", clinic: "stethoscope", medicine: "pill", drug: "pill", vaccine: "syringe", injection: "syringe", hospital: "hospital", car: "car", vehicle: "car", drive: "car",
  train: "train-front", rail: "train-front", bike: "bike", cycle: "bike", world: "globe", global: "globe", international: "globe", home: "house", house: "house", office: "briefcase", job: "briefcase", work: "briefcase", hire: "briefcase",
  deal: "handshake", partner: "handshake", sale: "handshake", negotiate: "handshake", marketing: "megaphone", campaign: "megaphone", announce: "megaphone", advertise: "megaphone", loop: "repeat", repeat: "repeat", iterate: "repeat",
  retry: "refresh-cw", sync: "refresh-cw", update: "refresh-cw", refresh: "refresh-cw", speed: "gauge", performance: "gauge", load: "gauge", check: "list-checks", checklist: "list-checks", task: "list-checks", todo: "list-checks",
  verify: "badge-check", validate: "badge-check", validation: "badge-check", approve: "badge-check", confirm: "badge-check", legal: "scale", law: "scale", compare: "scale", balance: "scale", archive: "archive", backup: "archive",
  folder: "folder", directory: "folder", delete: "trash", remove: "trash", copy: "copy", duplicate: "copy", terminal: "terminal", shell: "terminal", cli: "terminal", command: "terminal", automate: "workflow", automation: "workflow",
  calculate: "calculator", math: "calculator", estimate: "calculator", award: "trophy", win: "trophy", prize: "trophy", rating: "star", review: "star", favorite: "heart", love: "heart", care: "heart", health: "heart-pulse",
  mic: "mic", voice: "mic", audio: "mic", speak: "mic", screen: "monitor", display: "monitor", dashboard: "monitor", mobile: "smartphone", app: "smartphone", laptop: "laptop", computer: "laptop", satellite: "satellite", space: "satellite",
  disk: "hard-drive", save: "save", print: "printer", scan: "scan", tag: "tag", label: "tag", category: "tag", bag: "shopping-bag", buy: "shopping-bag", product: "box", item: "box", food: "utensils", meal: "utensils",
  cook: "chef-hat", recipe: "chef-hat", kitchen: "chef-hat", coffee: "coffee", plant: "sprout", grow: "sprout", seed: "sprout", farm: "sprout", tree: "tree-pine", forest: "tree-pine", mountain: "mountain", wind: "wind", air: "wind",
  snow: "snowflake", ice: "snowflake", cold: "snowflake", money: "coins", coin: "coins", crypto: "coins", school: "school", university: "school", qr: "qr-code",
};
const stems = (w: string) => [w, w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, ""), w.replace(/ed$/, ""), w.replace(/d$/, ""), w.replace(/ing$/, ""), w.replace(/ing$/, "e"), w.replace(/ment$/, ""), w.replace(/ion$/, "e"), w.replace(/ion$/, "")];

/** The icon a single word of the title points at, if any. */
function wordIcon(title: string): string | undefined {
  for (const raw of title.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (raw.length < 2) continue;
    for (const w of stems(raw)) if (w.length > 1 && WORDS[w]) return WORDS[w];
  }
  return undefined;
}

export function uiMeaning(title: string) {
  const match = topics.find(([rule]) => rule.test(title));
  return { icon: match?.[1] ?? wordIcon(title), tone: match?.[2] };
}

/** Every icon the title inference can return (checked against the core set in tests). */
export const MEANING_ICONS: readonly string[] = [...new Set([...topics.map((t) => t[1]), ...Object.values(WORDS)])];

// Use only built-in vector paths, registered icons or one safe glyph. Never
// interpolate the model's markup into an SVG in the parent document.
export function topicIcon(title: string, explicit: unknown, size: number, monogram: boolean | string = false): string {
  if (explicit === false || explicit === "none") return "";
  const requested = typeof explicit === "string" ? explicit.trim().slice(0, 60) : "";
  const inferred = uiMeaning(title).icon;
  if (requested && resolveIcon(requested).exact) return renderIcon(requested, { size });
  if (inferred === "lungs")
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2v8l-5 5m5-5 5 5M9 9V7q-1-3-4 2C2 14-1 23 6 20l2-1q1-.5 1-3M15 9V7q1-3 4 2c3 5 6 14-1 11l-2-1q-1-.5-1-3"/></svg>`;
  if (inferred || requested) return renderIcon(inferred || requested, { size });
  // A role icon (start, branch, end) beats a letter when the caller knows where the box sits.
  if (typeof monogram === "string" && monogram && resolveIcon(monogram).exact) return renderIcon(monogram, { size });
  const glyph = monogram && title.match(/[\p{Letter}\p{Number}]/u)?.[0];
  return glyph
    ? `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="6" fill="currentColor" opacity=".14"/><text x="12" y="17" text-anchor="middle" font-size="14" font-weight="650" fill="currentColor">${glyph}</text></svg>`
    : "";
}
